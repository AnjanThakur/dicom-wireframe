# UC07 — Virtual-stent overlay

**Mode**: `happy`  
**Goal**: implement virtual-stent submission, polling, and simulated-curve comparison.

## API sequence

```text
POST /api/v1/cases/{case_id}/virtual-stent
body: {
  "proximal_arc_mm": 26.344,
  "distal_arc_mm": 41.001,
  "stent_diameter_mm": 3.0
}

GET /api/v1/jobs/{job_id}              poll about every 1 s
GET /api/v1/cases/{case_id}/virtual-stents
```

## Fixture facts

Example file: `fixtures/oracle_spline_single/virtual_stent_examples.json`

The virtual curve shares the same 200-point arc-length axis as the baseline curve, so direct overlay is possible.

## Acceptance criteria

- Virtual-stent controls are disabled until baseline results exist for the current analysis version.
- Stent diameter input is bounded to the API rule: greater than 0.5 and at most 6.0 mm.
- `stage_v` job shows stage plus elapsed time, never percent.
- Simulated curve is visually distinct from baseline at all times.
- The word or label `Simulated` is persistent, not only a hover tooltip.
- User can compare multiple virtual-stent records by parameter set.
- `labeled_simulated` is always true; if false/missing, treat the payload as invalid and escalate.

## Common mistakes

- Do not present virtual results as equivalent to baseline measured/analysis results.
- Do not resample or shift the virtual curve client-side; it is already on the baseline axis.
