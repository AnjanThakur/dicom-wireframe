"""Validate the UI intern handoff package.

Run from anywhere:
    python validation/validate_package.py
Optional smoke test against a running mock server:
    python validation/validate_package.py --smoke
"""
import argparse
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ORACLE = ROOT / "fixtures" / "oracle_spline_single"
FORBIDDEN_KEYS = {
    "pressure_mmHg", "pressure_loss_mmHg", "distal_value", "distal_index",
    "fused_score", "treat_defer", "treat_defer_recommendation",
}


def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def walk_keys(value):
    if isinstance(value, dict):
        for key, child in value.items():
            yield key
            yield from walk_keys(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk_keys(child)


def check(errors, condition, message):
    if not condition:
        errors.append(message)


def validate_static():
    errors = []
    check(errors, (ROOT / "api" / "openapi.yaml").exists(), "missing api/openapi.yaml")
    check(errors, (ROOT / "mock_server" / "main.py").exists(), "missing mock_server/main.py")
    check(errors, ORACLE.exists(), "missing oracle_spline_single fixtures")

    forbidden_files = [
        str(p.relative_to(ROOT)) for p in ROOT.rglob("*")
        if p.is_file() and (p.suffix in {".h5", ".npz"} or ".INTERNAL" in p.name)
    ]
    check(errors, not forbidden_files, f"internal/raw oracle files leaked into package: {forbidden_files[:5]}")

    frames = sorted((ORACLE / "frames").glob("frame_*.png")) if ORACLE.exists() else []
    check(errors, len(frames) == 87, f"expected 87 oracle frames, found {len(frames)}")
    if frames:
        sig = frames[0].read_bytes()[:8]
        check(errors, sig == b"\x89PNG\r\n\x1a\n", "first frame is not a PNG")

    results = load_json(ORACLE / "results_happy_s0.json")
    extraction = load_json(ORACLE / "extraction_display.json")
    series = load_json(ORACLE / "series_meta.json")
    selection = load_json(ORACLE / "vessel_selection_reference.json")
    virtual = load_json(ORACLE / "virtual_stent_examples.json")

    curve = results["curve"]
    n = len(curve["delta_p"])
    check(errors, n == 200, f"expected 200 curve points, found {n}")
    for key in ("arc_length_mm", "ci_low", "ci_high"):
        check(errors, len(curve[key]) == n, f"curve.{key} length mismatch")
    check(errors, curve["delta_p"][0] == 0.0, "delta_p does not start at 0")
    check(errors, curve["delta_p"][-1] == 1.0, "delta_p does not end at 1")
    check(errors, all(curve["delta_p"][i] <= curve["delta_p"][i + 1] for i in range(n - 1)), "delta_p is not nondecreasing")
    check(errors, all(curve["ci_low"][i] <= curve["delta_p"][i] <= curve["ci_high"][i] for i in range(n)), "CI does not bracket delta_p")

    geom = extraction["vessel_geometry_display"]
    check(errors, len(geom["centerline_mm"]) == 200, "centerline_mm length mismatch")
    check(errors, len(geom["centerline_px"]) == 200, "centerline_px length mismatch")
    check(errors, len(geom["diameter_mm"]) == 200, "diameter_mm length mismatch")
    check(errors, len(geom["arc_length_mm"]) == 200, "geometry arc_length_mm length mismatch")
    width, height = extraction["frame_size_px"]
    check(errors, [width, height] == [512, 512], f"unexpected frame size {width}x{height}")
    check(errors, all(0 <= p["x_px"] < width and 0 <= p["y_px"] < height for p in geom["centerline_px"]), "centerline pixel outside frame")
    check(errors, all(0 <= s["x_px"] < width and 0 <= s["y_px"] < height for s in selection["vessel_seeds"]), "vessel seed outside frame")

    samples = extraction["transit_display"]["samples"]
    check(errors, len(samples) == 19, f"expected 19 TIC samples, found {len(samples)}")
    check(errors, all(len(s["tic"]) == 87 for s in samples), "not all TICs have 87 time points")
    check(errors, all(s["normalization"] == "baseline_subtracted_peak_normalized" for s in samples), "unexpected TIC normalization")
    check(errors, series["n_frames"] == 87, "series metadata frame count mismatch")
    check(errors, abs(series["fps"] - extraction["transit_display"]["fps"]) < 1e-9, "series/transit fps mismatch")
    check(errors, len(virtual["virtual_stents"][0]["simulated_curve"]["delta_p"]) == 200, "virtual curve length mismatch")
    check(errors, virtual["virtual_stents"][0]["labeled_simulated"] is True, "virtual stent missing labeled_simulated=true")

    for path in ORACLE.glob("*.json"):
        payload = load_json(path)
        hits = sorted(set(walk_keys(payload)) & FORBIDDEN_KEYS)
        check(errors, not hits, f"{path.name} contains forbidden keys: {hits}")

    try:
        import yaml  # type: ignore
        api = yaml.safe_load((ROOT / "api" / "openapi.yaml").read_text(encoding="utf-8"))
        check(errors, "/cases/{caseId}/extraction" in api.get("paths", {}), "openapi missing extraction endpoint")
        check(errors, "ExtractionDisplay" in api.get("components", {}).get("schemas", {}), "openapi missing ExtractionDisplay schema")
    except ImportError:
        text = (ROOT / "api" / "openapi.yaml").read_text(encoding="utf-8")
        check(errors, "/cases/{caseId}/extraction:" in text, "openapi missing extraction endpoint")

    scenario_dirs = [p for p in (ROOT / "fixtures" / "scenarios").glob("scenario_*") if p.is_dir()]
    check(errors, len(scenario_dirs) == 17, f"expected 17 behavior scenarios, found {len(scenario_dirs)}")
    return errors


def smoke(errors, base):
    def get(url):
        with urllib.request.urlopen(url, timeout=5) as response:
            return response.status, response.read()

    try:
        status, body = get(base + "/api/v1/health")
        health = json.loads(body)
        check(errors, status == 200 and health["status"] == "ok", "health endpoint failed")
        status, body = get(base + "/api/v1/cases/case-0001/extraction")
        extraction = json.loads(body)
        check(errors, status == 200 and len(extraction["transit_display"]["samples"]) == 19, "extraction endpoint failed")
        status, body = get(base + "/api/v1/cases/case-0001/series/ser-0001/frames/16")
        check(errors, status == 200 and body.startswith(b"\x89PNG"), "frame endpoint failed")
    except Exception as exc:
        errors.append(f"smoke test could not reach mock server at {base}: {exc}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--smoke", action="store_true", help="also test a running mock server")
    parser.add_argument("--base-url", default="http://127.0.0.1:8100", help="mock server base URL for --smoke")
    args = parser.parse_args()
    errors = validate_static()
    if args.smoke:
        smoke(errors, args.base_url)
    report = {
        "package_root": str(ROOT),
        "static_validation_passed": not errors,
        "smoke_requested": args.smoke,
        "smoke_base_url": args.base_url if args.smoke else None,
        "errors": errors,
    }
    out = ROOT / "validation" / "VALIDATION_REPORT.json"
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        json.dump(report, f, indent=2)
        f.write("\n")
    if errors:
        print("VALIDATION FAILED")
        for error in errors:
            print("-", error)
        return 1
    print("VALIDATION PASSED")
    print(f"report: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
