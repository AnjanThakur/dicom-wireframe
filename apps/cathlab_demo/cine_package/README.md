# Cine Physiology — UI Intern Package

**Package version**: `1.0.0-ui-freeze`  
**Purpose**: isolated UI development against a frozen control-plane API, realistic synthetic oracle data, and a local mock server.

This package is self-contained. It contains synthetic data only: no PHI, no real patient data, no oracle HDF5/NPZ internals, and no dimensional pressure payloads.

## Quick start

Windows:

```bat
cd mock_server
run_mock.bat
```

Unix-like shell:

```sh
cd mock_server
sh run_mock.sh
```

Or manually:

```sh
cd mock_server
python -m pip install -r requirements.txt
python main.py
```

The server runs at:

```text
http://localhost:8100
```

If port 8100 is already occupied, choose another port before starting the server:

```sh
PORT=8101 python mock_server/main.py
```

On Windows cmd.exe:

```bat
set PORT=8101
python mock_server\main.py
```

Interactive FastAPI docs:

```text
http://localhost:8100/docs
```

A seeded demo case exists as `case-0001` with series `ser-0001`. Stage A is already complete in the seeded case so extraction data is available immediately.

## Validate the package

```sh
python validation/validate_package.py
```

With the mock server running:

```sh
python validation/validate_package.py --smoke
```

## Package layout

```text
api/                    frozen OpenAPI contract, narrative contract, behavior rules, reason registry
mock_server/            self-contained FastAPI mock server
fixtures/
  oracle_spline_single/ realistic synthetic cine/extraction/curve display fixtures
  scenarios/            numbered behavior scenarios for edge cases and failure copy
use_cases/              systematic intern work items and acceptance criteria
validation/             package validator and validation report
```

## Mock modes

The frozen clinical API is only the `/api/v1` surface documented in `api/openapi.yaml`.

For development convenience, the mock also exposes control endpoints outside the frozen contract:

```text
POST /__mock__/reset
POST /__mock__/mode/happy
POST /__mock__/mode/stage_a_tic_failed
POST /__mock__/mode/inversion_failed
POST /__mock__/mode/no_call
POST /__mock__/mode/partial_result
POST /__mock__/mode/system_down
```

These `/__mock__` endpoints are test harness controls only. Do not treat them as part of the product API and do not design production UI behavior around them.

## Non-negotiable UI rules

1. The server is the source of truth for job/case state.
2. `no_call` is a successful clinical outcome and must be rendered neutrally, never as an error.
3. The pressure-loss curve is non-dimensional shape data. Never label it in mmHg.
4. No numeric readout of curve values, no distal scalar, no aggregate index, no fused score, and no treat/defer recommendation.
5. Simulated virtual-stent results must always be visually distinct and labeled simulated.
6. Clinical message copy comes from API payloads/reason registry verbatim.
7. Job progress is stage plus elapsed time; there is no percent-complete.

## Data provenance and limitations

The realistic data is derived from the immutable `spline_single` synthetic oracle:

- 87 frames, 512×512 grayscale
- 19 normalized TIC samples, each with 87 time points
- 200-point centerline, diameter, arc-length geometry
- 200-point non-dimensional pressure-loss shape
- focal display interval approximately 26.344–41.001 mm

The oracle is noiseless and has no natural uncertainty estimate. The confidence band in these fixtures is a deterministic synthetic display band included only so CI rendering can be developed. It is not statistical or clinical uncertainty truth.

Virtual-stent examples are deterministic display-only curve transformations, not hemodynamic solver output.

## Who to ask before changing anything

Do not change API field names, state machines, reason copy, suppression behavior, or fixture semantics locally. If the UI appears to need a prohibited value or a new clinical concept, stop and escalate to the product/engineering owner.
