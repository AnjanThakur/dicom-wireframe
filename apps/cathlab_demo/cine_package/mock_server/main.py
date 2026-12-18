"""Cine Physiology — mock control-plane server (FastAPI).

Serves the frozen UI contract (openapi.yaml) backed by fixture data plus a
time-based job-state simulation engine, so the UI team can develop against
realistic polling behavior.

This is a MOCK: it implements the contract surface, not the real control
plane. Real implementation notes: control_plane/docs/implementation_notes.md

Run:  python mock_server/main.py     (serves on http://localhost:8100)
"""
import json
import os
import sys
import time
import copy
import hashlib
from datetime import datetime, timezone

from fastapi import FastAPI, UploadFile, File
from fastapi.responses import JSONResponse, FileResponse

CP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(CP)
FIXTURES = os.path.join(CP, "fixtures")
sys.path.insert(0, ROOT)

app = FastAPI(title="Cine Physiology — MOCK control plane", version="1.0.0-ui-freeze")

reason_path = os.path.join(CP, "reason_codes.json")
if not os.path.exists(reason_path):
    reason_path = os.path.join(CP, "api", "reason_codes.json")
with open(reason_path, encoding="utf-8") as f:
    REGISTRY = json.load(f)

ORACLE = os.path.join(FIXTURES, "oracle_spline_single")


def fixture(scenario, name):
    direct = os.path.join(FIXTURES, scenario, name)
    nested = os.path.join(FIXTURES, "scenarios", scenario, name)
    path = direct if os.path.exists(direct) else nested
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def reason_obj(code):
    entry = REGISTRY["codes"][code]
    out = {"code": code, "severity": entry["severity"], "origin": entry["origin"],
           "user_message": entry["user_message"]}
    if entry.get("remediation"):
        out["remediation"] = entry["remediation"]
    return out


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def error(code, message, status, details=None):
    return JSONResponse(status_code=status,
                        content={"error": {"code": code, "message": message, "details": details or {}}})


# ---------------------------------------------------------------- state store

STATE = {
    "cases": {},
    "jobs": {},          # job_id -> job dict with _timeline metadata
    "virtual_stents": {},
    "selections": {},    # case_id -> selection
    "uploads": {},       # case_id -> series list
    "mode": "happy",
}
JOB_COUNTER = {"n": 0}

# simulated durations per job type: (queued_secs, running_secs)
TIMELINE = {"precheck": (1, 2), "stage_a": (1, 8), "stage_b": (2, 15), "stage_v": (1, 5)}


def new_job(case_id, jtype, analysis_version, vs_params=None):
    JOB_COUNTER["n"] += 1
    jid = f"job-{jtype}-{JOB_COUNTER['n']:04d}"
    j = {
        "job_id": jid, "case_id": case_id, "type": jtype, "status": "Queued",
        "analysis_version": analysis_version, "created_at": now_iso(), "reasons": [],
        "queue_position": 1, "stage": None, "elapsed_seconds": None,
        "outcome": None, "virtual_stent_params": vs_params,
        "_t0": time.time(),
    }
    STATE["jobs"][jid] = j
    return j


STAGE_NAMES = {"precheck": "quality_metrics", "stage_a": "extraction",
               "stage_b": "inversion", "stage_v": "forward_solve"}


def advance(j):
    """Time-based lifecycle simulation: Queued -> Running -> Complete."""
    if j["status"] in ("Complete", "Failed", "Cancelled"):
        return j
    qs, rs = TIMELINE[j["type"]]
    elapsed = time.time() - j["_t0"]
    if elapsed < qs:
        j["status"] = "Queued"
        j["queue_position"] = 1
    elif elapsed < qs + rs:
        j["status"] = "Running"
        j["queue_position"] = None
        j["stage"] = STAGE_NAMES[j["type"]]
        j["elapsed_seconds"] = round(elapsed - qs, 1)
    else:
        mode = STATE.get("mode", "happy")
        failures = {
            ("stage_a_tic_failed", "stage_a"): "RECON.TIC_FAILED",
            ("stage_a_diameter_failed", "stage_a"): "RECON.DIAMETER_EXTRACTION_FAILED",
            ("precheck_low_fps", "stage_a"): "CINEIO.LOW_FPS",
            ("inversion_failed", "stage_b"): "FUSION.INVERSION_FAILED",
            ("system_timeout", "stage_b"): "SYSTEM.JOB_TIMEOUT",
            ("hashgate_failure", "stage_a"): "PERSIST.STARTUP_HASH_MISMATCH",
        }
        failure = failures.get((mode, j["type"]))
        if failure:
            j["status"] = "Failed"
            j["queue_position"] = None
            j["stage"] = None
            j["outcome"] = None
            j["reasons"] = [reason_obj(failure)]
            return j
        j["status"] = "Complete"
        j["queue_position"] = None
        j["stage"] = None
        extraction_only = j["type"] in ("precheck", "stage_a")
        partial = mode == "partial_result" and j["type"] == "stage_b"
        if partial:
            j["reasons"] = [reason_obj("FUSION.ENVELOPE_UNAVAILABLE")]
        if j["type"] == "precheck":
            warning = {"precheck_low_fps": "PRECHECK.LOW_FPS",
                       "precheck_motion": "PRECHECK.MOTION_DETECTED"}.get(mode)
            if warning:
                j["reasons"] = [reason_obj(warning)]
            for series in STATE["uploads"][j["case_id"]]:
                if series["series_id"] == j.get("_series_id"):
                    series["precheck_status"] = "passed_with_warnings" if warning else "passed"
        j["outcome"] = {
            "status": "partial" if partial else "success",
            "reason_codes": [reason["code"] for reason in j["reasons"]],
            "has_curve": not extraction_only,
            "has_residual": not extraction_only,
            "has_envelope": (not extraction_only) and not partial,
        }
    return j


def public_job(j):
    return {k: v for k, v in advance(j).items() if not k.startswith("_")}


def case_summary(c):
    return {k: c[k] for k in ("case_id", "label", "derived_status", "archived", "created_at", "analysis_version")}


def derive_status(case_id):
    c = STATE["cases"][case_id]
    jobs = current_jobs(case_id)
    if any(j["status"] == "Running" for j in jobs):
        return "processing"
    if any(j["status"] == "Queued" for j in jobs):
        return "queued"
    if not STATE["uploads"].get(case_id):
        return "empty"
    if not any(s["precheck_status"] in {"passed", "passed_with_warnings", "failed"}
               for s in STATE["uploads"][case_id]):
        return "needs_precheck"
    if case_id not in STATE["selections"]:
        return "needs_vessel_selection"
    a = [j for j in jobs if j["type"] == "stage_a"]
    b = [j for j in jobs if j["type"] == "stage_b"]
    if not a:
        return "ready_for_analysis"
    if a[-1]["status"] == "Failed":
        return "extraction_failed"
    if not b:
        return "extraction_complete"
    if b[-1]["status"] == "Failed":
        return "analysis_failed"
    if b[-1]["status"] == "Complete":
        st = (b[-1].get("outcome") or {}).get("status")
        return "results_available" if st in ("success", "partial") else "analysis_indeterminate"
    return "processing"


def get_case_or_404(case_id):
    c = STATE["cases"].get(case_id)
    if not c:
        return None
    c["derived_status"] = derive_status(case_id)
    return c


# ---------------------------------------------------------------- system

@app.get("/api/v1/health")
def health():
    return {"status": "ok", "api_version": "1.0.0-ui-freeze",
            "registry_version": REGISTRY["registry_version"], "compute_available": STATE.get("mode") != "system_down"}


@app.get("/api/v1/reason-codes")
def reason_codes():
    return REGISTRY


@app.get("/api/v1/me")
def me():
    return {"user_id": "op-mock-001", "display_name": "Mock Operator", "roles": ["operator"]}


# ---------------------------------------------------------------- cases

@app.post("/api/v1/cases", status_code=201)
def create_case(body: dict):
    label = (body or {}).get("label")
    if not label:
        return error("VALIDATION.LABEL_REQUIRED", "A case label is required.", 422)
    cid = f"case-{len(STATE['cases']) + 1:04d}"
    c = {"case_id": cid, "label": label, "accession_number": body.get("accession_number"),
         "derived_status": "empty", "archived": False, "created_at": now_iso(), "analysis_version": 1}
    STATE["cases"][cid] = c
    STATE["uploads"][cid] = []
    return case_detail(c)


def case_detail(c):
    cid = c["case_id"]
    jobs = [public_job(j) for j in STATE["jobs"].values() if j["case_id"] == cid]
    by_type = {}
    for j in jobs:
        by_type[j["type"]] = j  # last write wins; mock simplicity
    detail = {**case_summary(c), "accession_number": c["accession_number"],
              "series": STATE["uploads"].get(cid, []), "jobs": list(by_type.values()),
              "active_notices": []}
    selection = STATE["selections"].get(cid)
    if selection:
        detail["vessel_selection"] = {
            "series_id": selection["_series_id"],
            "analysis_version": c["analysis_version"],
            "frame_size_px": [512, 512],
            "selection_hash": selection["selection_hash"],
            "frame_index": selection["frame_index"],
            "vessel_seeds": selection["vessel_seeds"],
            "branch_seeds": selection["branch_seeds"],
        }
    return detail


@app.get("/api/v1/cases")
def list_cases(limit: int = 50, offset: int = 0, include_archived: bool = False):
    cases = [get_case_or_404(cid) for cid in STATE["cases"]]
    cases = [c for c in cases if include_archived or not c["archived"]]
    page = cases[offset:offset + limit]
    return {"cases": [case_summary(c) for c in page], "total": len(cases), "limit": limit, "offset": offset}


@app.get("/api/v1/cases/{case_id}")
def get_case(case_id: str):
    c = get_case_or_404(case_id)
    if not c:
        return error("RESOURCE.NOT_FOUND", "Case not found.", 404)
    return case_detail(c)


@app.post("/api/v1/cases/{case_id}/archive")
def archive_case(case_id: str):
    c = get_case_or_404(case_id)
    if not c:
        return error("RESOURCE.NOT_FOUND", "Case not found.", 404)
    c["archived"] = True
    return case_detail(c)


# ---------------------------------------------------------------- series

SERIES_META = fixture("oracle_spline_single", "series_meta.json")


@app.post("/api/v1/cases/{case_id}/series", status_code=201)
async def upload_series(case_id: str, file: UploadFile = File(...)):
    c = get_case_or_404(case_id)
    if not c:
        return error("RESOURCE.NOT_FOUND", "Case not found.", 404)
    if c["archived"]:
        return error("STATE.ARCHIVED", "This case is archived and accepts no new uploads.", 409)
    used_ids = {s["series_id"] for s in STATE["uploads"][case_id]}
    number = 1
    while f"ser-{number:04d}" in used_ids:
        number += 1
    sid = f"ser-{number:04d}"
    meta = {**SERIES_META, "series_id": sid, "case_id": case_id, "uploaded_at": now_iso(),
            "precheck_status": "not_run"}
    STATE["uploads"][case_id].append(meta)
    return meta


@app.get("/api/v1/cases/{case_id}/series")
def list_series(case_id: str):
    return {"series": STATE["uploads"].get(case_id, [])}


@app.get("/api/v1/cases/{case_id}/series/{series_id}")
def get_series(case_id: str, series_id: str):
    for s in STATE["uploads"].get(case_id, []):
        if s["series_id"] == series_id:
            return s
    return error("RESOURCE.NOT_FOUND", "Series not found.", 404)


@app.delete("/api/v1/cases/{case_id}/series/{series_id}", status_code=204)
def delete_series(case_id: str, series_id: str):
    consumed = any(j["case_id"] == case_id for j in STATE["jobs"].values())
    if consumed:
        return error("STATE.SERIES_CONSUMED",
                     "This series has been used by an analysis job and cannot be deleted (provenance).", 409)
    STATE["uploads"][case_id] = [s for s in STATE["uploads"].get(case_id, [])
                                 if s["series_id"] != series_id]
    return None


@app.get("/api/v1/cases/{case_id}/series/{series_id}/frames/{frame_index}")
def get_frame(case_id: str, series_id: str, frame_index: int):
    if not any(s["series_id"] == series_id for s in STATE["uploads"].get(case_id, [])):
        return error("RESOURCE.NOT_FOUND", "Series not found.", 404)
    path = os.path.join(ORACLE, "frames", f"frame_{frame_index:04d}.png")
    if frame_index < 0 or not os.path.exists(path):
        return error("RESOURCE.NOT_FOUND", "Frame not found.", 404)
    return FileResponse(path, media_type="image/png")


@app.post("/api/v1/cases/{case_id}/series/{series_id}/precheck", status_code=202)
def precheck(case_id: str, series_id: str):
    case = get_case_or_404(case_id)
    series = next((s for s in STATE["uploads"].get(case_id, []) if s["series_id"] == series_id), None)
    if not case or not series:
        return error("RESOURCE.NOT_FOUND", "Series not found.", 404)
    if case["archived"]:
        return error("STATE.ARCHIVED", "This case is archived and accepts no new jobs.", 409)
    for current in STATE["jobs"].values():
        if current["case_id"] == case_id and current["type"] == "precheck" and current.get("_series_id") == series_id:
            if public_job(current)["status"] in ("Queued", "Running"):
                return public_job(current)
    j = new_job(case_id, "precheck", case["analysis_version"])
    j["_series_id"] = series_id
    series["precheck_status"] = "queued"
    return public_job(j)


# ---------------------------------------------------------------- selection

@app.post("/api/v1/cases/{case_id}/series/{series_id}/vessel-selection")
def vessel_selection(case_id: str, series_id: str, body: dict):
    c = get_case_or_404(case_id)
    if not c:
        return error("RESOURCE.NOT_FOUND", "Case not found.", 404)
    series = next((s for s in STATE["uploads"].get(case_id, []) if s["series_id"] == series_id), None)
    if not series:
        return error("RESOURCE.NOT_FOUND", "Series not found.", 404)
    if c["archived"]:
        return error("STATE.ARCHIVED", "This case is archived and accepts no new selections.", 409)
    if series["precheck_status"] in ("not_run", "queued", "running"):
        return error("STATE.ORDERING_VIOLATION", "Complete the pre-check before selecting a vessel.", 409)
    vessel_seeds = (body or {}).get("vessel_seeds", [])
    branch_seeds = (body or {}).get("branch_seeds", [])
    if len(vessel_seeds) < 6:
        return error("VALIDATION.SEEDS_TOO_FEW",
                     "Select at least six points along the vessel, from proximal to distal.",
                     422, {"min_seeds": 6, "received": len(vessel_seeds)})
    for s in list(vessel_seeds) + list(branch_seeds):
        if not (0 <= s.get("x_px", -1) < 512 and 0 <= s.get("y_px", -1) < 512):
            return error("VALIDATION.SEED_OUT_OF_BOUNDS",
                         "One or more selected points are outside the image area.", 422,
                         {"frame_size": [512, 512]})
    frame = body.get("frame_index")
    if not isinstance(frame, int) or not 0 <= frame < series["n_frames"]:
        return error("VALIDATION.FRAME_OUT_OF_BOUNDS", "The selected frame is outside the series.", 422)
    c["analysis_version"] += 1
    selection = {
        "frame_index": body.get("frame_index", 0),
        "vessel_seeds": vessel_seeds,
        "branch_seeds": branch_seeds,
    }
    canonical = json.dumps(selection, sort_keys=True, separators=(",", ":"))
    selection["selection_hash"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    selection["_series_id"] = series_id
    STATE["selections"][case_id] = selection
    return {"accepted": True,
            "vessel_seeds": selection["vessel_seeds"],
            "branch_seeds": selection["branch_seeds"],
            "selection_hash": selection["selection_hash"],
            "frame_index": selection["frame_index"],
            "analysis_version": c["analysis_version"],
            "validation": {"valid": True, "reasons": []}}


# ---------------------------------------------------------------- jobs

def active_job(case_id, jtype):
    for j in current_jobs(case_id):
        if j["type"] == jtype and j["status"] in ("Queued", "Running"):
            return j
    return None


@app.post("/api/v1/cases/{case_id}/jobs", status_code=201)
def submit_job(case_id: str, body: dict):
    c = get_case_or_404(case_id)
    if not c:
        return error("RESOURCE.NOT_FOUND", "Case not found.", 404)
    if c["archived"]:
        return error("STATE.ARCHIVED", "This case is archived and accepts no new jobs.", 409)
    if STATE.get("mode") == "system_down":
        return error("SYSTEM.WORKSTATION_UNAVAILABLE",
                     "The analysis service is temporarily unavailable. This is a system issue, not a problem with the uploaded data.",
                     503)
    jtype = (body or {}).get("type")
    if jtype not in ("stage_a", "stage_b"):
        return error("VALIDATION.JOB_TYPE", "type must be stage_a or stage_b (use /virtual-stent for stage_v).", 422)
    series_id = body.get("series_id")
    if not any(s["series_id"] == series_id for s in STATE["uploads"].get(case_id, [])):
        return error("RESOURCE.NOT_FOUND", "Series not found.", 404)

    existing = active_job(case_id, jtype)
    if existing:
        return JSONResponse(status_code=200, content=existing)

    if jtype == "stage_a" and STATE["selections"].get(case_id, {}).get("_series_id") != series_id:
        return error("STATE.ORDERING_VIOLATION",
                     "Extraction cannot start because no vessel has been selected.", 409,
                     {"required": "vessel selection"})
    if jtype == "stage_b":
        a_ok = any(j["type"] == "stage_a" and public_job(j)["status"] == "Complete"
                   and (public_job(j).get("outcome") or {}).get("status") == "success"
                   and STATE["jobs"][j["job_id"]].get("_series_id") == series_id
                   for j in current_jobs(case_id))
        if not a_ok:
            return error("STATE.ORDERING_VIOLATION",
                         "Hemodynamic analysis cannot start because extraction has not completed successfully.",
                         409, {"required": "stage_a complete with outcome success"})
    job = new_job(case_id, jtype, c["analysis_version"])
    job["_series_id"] = series_id
    return public_job(job)


@app.get("/api/v1/cases/{case_id}/jobs")
def list_jobs(case_id: str):
    jobs = [public_job(j) for j in STATE["jobs"].values() if j["case_id"] == case_id]
    return {"jobs": sorted(jobs, key=lambda j: j["created_at"], reverse=True)}


@app.get("/api/v1/jobs/{job_id}")
def get_job(job_id: str):
    j = STATE["jobs"].get(job_id)
    if not j:
        return error("RESOURCE.NOT_FOUND", "Job not found.", 404)
    return public_job(j)


@app.post("/api/v1/jobs/{job_id}/cancel")
def cancel_job(job_id: str):
    j = STATE["jobs"].get(job_id)
    if not j:
        return error("RESOURCE.NOT_FOUND", "Job not found.", 404)
    cur = public_job(j)
    if cur["status"] in ("Complete", "Failed", "Cancelled"):
        return error("STATE.TERMINAL", "Job is already in a terminal state and cannot be cancelled.", 409)
    j["status"] = "Cancelled"
    j["reasons"] = [{"code": "SYSTEM.CANCELLED_BY_USER", "severity": "info", "origin": "system",
                     "user_message": REGISTRY["codes"]["SYSTEM.CANCELLED_BY_USER"]["user_message"]}]
    if j["type"] == "precheck":
        for series in STATE["uploads"].get(j["case_id"], []):
            if series["series_id"] == j.get("_series_id"):
                series["precheck_status"] = "not_run"
    j["_t0"] = 0  # freeze
    return public_job(j)


# ---------------------------------------------------------------- results

RESULTS = fixture("oracle_spline_single", "results_happy_s0.json")
PROVENANCE = fixture("scenario_01_happy_s0", "12_provenance_200.json")
EXTRACTION = fixture("oracle_spline_single", "extraction_display.json")
DRAG_OK = fixture("oracle_spline_single", "landing_zone_covers_focal.json")
DRAG_SHORT = fixture("oracle_spline_single", "landing_zone_too_short.json")
VS_LIST = fixture("oracle_spline_single", "virtual_stent_examples.json")
FIXTURE_PROVENANCE = fixture("oracle_spline_single", "PROVENANCE.json")


def current_jobs(case_id):
    case = STATE["cases"].get(case_id)
    if not case:
        return []
    return [public_job(j) for j in STATE["jobs"].values()
            if j["case_id"] == case_id and j["analysis_version"] == case["analysis_version"]]


def require_results(case_id):
    b_done = any(j["type"] == "stage_b" and j["status"] == "Complete"
                 and (j.get("outcome") or {}).get("has_curve") for j in current_jobs(case_id))
    if not b_done:
        return error("STATE.NO_ANALYSIS", "No completed analysis exists for this case yet.", 409)
    return None


def require_extraction(case_id):
    a_done = any(j["type"] == "stage_a" and public_job(j)["status"] == "Complete"
                 and (public_job(j).get("outcome") or {}).get("status") == "success"
                 for j in current_jobs(case_id))
    if not a_done:
        return error("STATE.NO_ANALYSIS", "No successful extraction exists for this case yet.", 409)
    return None


@app.get("/api/v1/cases/{case_id}/extraction")
def extraction(case_id: str, version: int = None):
    err = require_extraction(case_id)
    if err:
        return err
    out = copy.deepcopy(EXTRACTION)
    job = next(j for j in reversed(current_jobs(case_id)) if j["type"] == "stage_a"
               and j["status"] == "Complete" and j["outcome"]["status"] == "success")
    out["series_id"] = STATE["jobs"][job["job_id"]]["_series_id"]
    if version is not None and version != STATE["cases"][case_id]["analysis_version"]:
        return error("STATE.NO_ANALYSIS", "Extraction is unavailable for this analysis version.", 409)
    out["analysis_version"] = STATE["cases"][case_id]["analysis_version"]
    return out


@app.get("/api/v1/cases/{case_id}/results")
def results(case_id: str, version: int = None):
    err = require_results(case_id)
    if err:
        return err
    if version is not None and version != STATE["cases"][case_id]["analysis_version"]:
        return error("STATE.NO_ANALYSIS", "Results are unavailable for this analysis version.", 409)
    r = copy.deepcopy(fixture("scenario_02_happy_s1", "05_results_200.json")
                      if STATE["mode"] == "happy_s1" else RESULTS)
    mode = STATE.get("mode", "happy")
    if mode == "no_call":
        r["residual"] = {"category": "no_call", "confidence": 0.31}
    elif mode == "partial_result":
        r["outcome_status"] = "partial"
        r["envelope"] = None
    r["analysis_version"] = STATE["cases"][case_id]["analysis_version"]
    return r


@app.post("/api/v1/cases/{case_id}/landing-zone")
def landing_zone(case_id: str, body: dict):
    err = require_results(case_id)
    if err:
        return err
    prox = body.get("proximal_arc_mm", 0)
    dist = body.get("distal_arc_mm", 0)
    baseline = results(case_id)
    if not 0 <= prox < dist <= baseline["curve"]["arc_length_mm"][-1]:
        code = "EVAL.INTERVAL_INVERTED" if prox >= dist else "EVAL.INTERVAL_OUT_OF_VESSEL"
        return error(code, reason_obj(code)["user_message"], 422)
    baseline_interval = baseline["landing_interval"]
    clears = prox <= baseline_interval["proximal_arc_mm"] and dist >= baseline_interval["distal_arc_mm"]
    out = copy.deepcopy(DRAG_OK if clears else DRAG_SHORT)
    out["interval"]["proximal_arc_mm"] = prox
    out["interval"]["distal_arc_mm"] = dist
    out["interval"]["clears_focal"] = clears
    if STATE["mode"] == "no_call":
        out["residual"] = baseline["residual"]
    if STATE["mode"] == "partial_result":
        out["envelope"] = None
    return out


def simulated_fixture_curve(curve, proximal, distal):
    """Apply the package's display-only attenuation on the supplied baseline axis."""
    arc = curve["arc_length_mm"]
    values = curve["delta_p"]
    attenuation = FIXTURE_PROVENANCE["virtual_stent_placeholder"]["attenuation_factor"]
    half_width = FIXTURE_PROVENANCE["synthetic_ci"]["half_width"]
    cumulative = [0.0]
    for i in range(1, len(values)):
        midpoint = (arc[i - 1] + arc[i]) / 2
        increment = values[i] - values[i - 1]
        cumulative.append(cumulative[-1] + increment * (attenuation if proximal <= midpoint <= distal else 1))
    if cumulative[-1] <= 0:
        return copy.deepcopy(curve)
    display = [value / cumulative[-1] for value in cumulative]
    return {"arc_length_mm": list(arc), "delta_p": display,
            "ci_low": [max(0, value - half_width) for value in display],
            "ci_high": [min(1, value + half_width) for value in display]}


@app.post("/api/v1/cases/{case_id}/virtual-stent", status_code=202)
def virtual_stent(case_id: str, body: dict):
    err = require_results(case_id)
    if err:
        return err
    d = body.get("stent_diameter_mm", 0)
    if not (0.5 < d <= 6.0):
        return error("VALIDATION.STENT_DIAMETER", "Stent diameter must be > 0.5 and ≤ 6.0 mm.", 422)
    if body.get("distal_arc_mm", 0) <= body.get("proximal_arc_mm", 0):
        return error("VALIDATION.INTERVAL", "distal_arc_mm must be greater than proximal_arc_mm.", 422)
    c = STATE["cases"][case_id]
    if c["archived"]:
        return error("STATE.ARCHIVED", "This case is archived and accepts no new jobs.", 409)
    if STATE["mode"] == "system_down":
        reason = reason_obj("SYSTEM.WORKSTATION_UNAVAILABLE")
        return error(reason["code"], reason["user_message"], 503)
    baseline = results(case_id)["curve"]
    if body["proximal_arc_mm"] < 0 or body["distal_arc_mm"] > baseline["arc_length_mm"][-1]:
        reason = reason_obj("EVAL.INTERVAL_OUT_OF_VESSEL")
        return error(reason["code"], reason["user_message"], 422)
    j = new_job(case_id, "stage_v", c["analysis_version"],
                vs_params={"proximal_arc_mm": body["proximal_arc_mm"],
                           "distal_arc_mm": body["distal_arc_mm"],
                           "stent_diameter_mm": d})
    rec = copy.deepcopy(VS_LIST["virtual_stents"][0])
    if baseline["arc_length_mm"] != rec["simulated_curve"]["arc_length_mm"] or any(
        abs(body[field] - rec["params"][field]) > 0.001 for field in ("proximal_arc_mm", "distal_arc_mm")
    ):
        rec["simulated_curve"] = simulated_fixture_curve(baseline, body["proximal_arc_mm"], body["distal_arc_mm"])
    rec["virtual_stent_id"] = j["job_id"].replace("job-stage_v-", "vs-", 1)
    rec["params"] = j["virtual_stent_params"]
    rec["analysis_version"] = c["analysis_version"]
    rec["created_at"] = now_iso()
    rec["_job_id"] = j["job_id"]
    STATE["virtual_stents"].setdefault(case_id, []).append(rec)
    return public_job(j)


@app.get("/api/v1/cases/{case_id}/virtual-stents")
def list_virtual_stents(case_id: str):
    completed = {j["job_id"] for j in current_jobs(case_id)
                 if j["type"] == "stage_v" and j["status"] == "Complete"}
    return {"virtual_stents": [{k: v for k, v in record.items() if not k.startswith("_")}
                               for record in reversed(STATE["virtual_stents"].get(case_id, []))
                               if record["_job_id"] in completed]}


@app.get("/api/v1/cases/{case_id}/provenance")
def provenance(case_id: str):
    err = require_results(case_id)
    if err:
        return err
    return PROVENANCE


@app.get("/api/v1/cases/{case_id}/report")
def report(case_id: str):
    err = require_results(case_id)
    if err:
        return err
    return {"report_version": "0.1.0", "exported_at": now_iso(),
            "analysis_version": STATE["cases"][case_id]["analysis_version"],
            "results": results(case_id), "provenance": PROVENANCE}


# ---------------------------------------------------------------- seed data

def seed():
    """Pre-seed one happy-path case mid-flight so the UI has content on first load."""
    c = {"case_id": "case-0001", "label": "Demo case — mid-LAD", "accession_number": None,
         "derived_status": "empty", "archived": False, "created_at": now_iso(), "analysis_version": 1}
    STATE["cases"]["case-0001"] = c
    STATE["uploads"]["case-0001"] = [dict(SERIES_META)]
    oracle_selection = fixture("oracle_spline_single", "vessel_selection_reference.json")
    STATE["selections"]["case-0001"] = {
        "_series_id": SERIES_META["series_id"],
        "frame_index": oracle_selection["frame_index"],
        "vessel_seeds": oracle_selection["vessel_seeds"],
        "branch_seeds": oracle_selection["branch_seeds"],
        "selection_hash": oracle_selection["selection_hash"],
    }
    # pre-completed stage_a so stage_b can be submitted immediately
    j = new_job("case-0001", "stage_a", 1)
    j["_series_id"] = SERIES_META["series_id"]
    if STATE["mode"] not in {"stage_a_tic_failed", "stage_a_diameter_failed",
                            "hashgate_failure", "precheck_low_fps", "precheck_motion"}:
        j["_t0"] = time.time() - 100  # long ago — already complete on first poll
    else:
        del STATE["jobs"][j["job_id"]]
        STATE["uploads"]["case-0001"][0]["precheck_status"] = "not_run"


seed()


MOCK_MODES = {"happy", "happy_s1", "precheck_low_fps", "precheck_motion", "stage_a_tic_failed",
              "stage_a_diameter_failed", "inversion_failed", "no_call", "partial_result",
              "system_down", "system_timeout", "hashgate_failure"}


def reset_mock_state(mode="happy"):
    STATE["cases"] = {}
    STATE["jobs"] = {}
    STATE["virtual_stents"] = {}
    STATE["selections"] = {}
    STATE["uploads"] = {}
    STATE["mode"] = mode
    JOB_COUNTER["n"] = 0
    seed()


@app.post("/__mock__/reset")
def mock_reset():
    reset_mock_state("happy")
    return {"ok": True, "mode": "happy", "note": "mock control endpoint; not part of frozen /api/v1 contract"}


@app.post("/__mock__/mode/{mode}")
def mock_mode(mode: str):
    if mode not in MOCK_MODES:
        return error("VALIDATION.MOCK_MODE", "Unknown mock mode.", 422, {"allowed": sorted(MOCK_MODES)})
    reset_mock_state(mode)
    return {"ok": True, "mode": mode, "note": "mock control endpoint; not part of frozen /api/v1 contract"}


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", "8100"))
    print(f"MOCK control plane on http://localhost:{port} - docs at /docs")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
