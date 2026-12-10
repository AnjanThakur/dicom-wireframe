# UC04 — Stage A extraction display

**Mode**: `happy`  
**Goal**: implement centerline, diameter-profile, landmark, and TIC visualization.

## API sequence

```text
POST /api/v1/cases/{case_id}/jobs       body: {"type":"stage_a","series_id":"ser-0001"}
GET  /api/v1/jobs/{job_id}              poll every 2–3 s
GET  /api/v1/cases/{case_id}/extraction
```

The seeded `case-0001` already has a completed Stage A job, so `GET /extraction` works immediately.

## Fixture facts

`fixtures/oracle_spline_single/extraction_display.json` contains:

- 200 centerline points in both mm and pixels
- 200 diameter values, range about 0.908–4.988 mm
- 200 arc-length positions, max about 126.705 mm
- 10 geometry landmarks
- 19 TIC samples
- 87 time points per TIC
- reference frame 16

## Acceptance criteria

- Centerline overlay aligns with the dark/contrasted vessel path on frame 16.
- The UI states or implies that pixel overlay coordinates are reference-frame coordinates.
- Diameter plot x-axis uses arc length in mm; y-axis may use geometric mm.
- TIC plot y-axis is normalized intensity, never pressure.
- User can select or hover a TIC sample and see its sample kind/arc fraction/quality.
- Arrival, time-to-peak, and MTT may be shown as extraction metrics with units seconds.
- `missing` or `degraded` sample quality is visually distinct if present.

## Common mistakes

- Do not interpret TIC shape as a pressure curve.
- Do not invent diagnostic interpretation text for extraction artifacts.
- Do not expect the centerline pixel overlay to be valid on every moving frame; it is referenced to frame 16 in this package.
