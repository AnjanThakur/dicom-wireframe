# UC05 — Results curve display

**Mode**: `happy`  
**Goal**: implement the non-dimensional pressure-loss curve view.

## API sequence

```text
POST /api/v1/cases/{case_id}/jobs       body: {"type":"stage_b","series_id":"ser-0001"}
GET  /api/v1/jobs/{job_id}              poll every 3–5 s
GET  /api/v1/cases/{case_id}/results
```

## Fixture facts

Baseline result file: `fixtures/oracle_spline_single/results_happy_s0.json`

- 200 curve points
- arc length max about 126.705 mm
- `delta_p[0] = 0`
- `delta_p[-1] = 1`
- focal display interval approximately 26.344–41.001 mm
- synthetic fixed-width CI band for rendering practice

## Acceptance criteria

- Curve renders as a shape/profile over vessel arc length.
- CI band renders behind or around the main curve.
- Vertical axis is unitless or labeled as relative disturbance/loss distribution.
- Horizontal hover may show arc position in mm.
- Hover must not show numeric curve values.
- No distal scalar, aggregate index, pressure unit, or fused score appears anywhere.
- Initial landing interval is visible on the curve using `landing_interval` from the response.
- Residual and envelope panels render only the fields supplied by the API.

## Common mistakes

- Do not use the oracle's internal dimensional pressure values; they are intentionally absent.
- Do not normalize or rescale the curve again client-side.
- Do not treat the CI band width as statistically meaningful; in this package it is display-only.
