# UC01 — Case list and upload

**Mode**: `happy`  
**Goal**: implement the operator landing page and first-case creation flow.

## API sequence

```text
GET  /api/v1/me
GET  /api/v1/cases?limit=50
POST /api/v1/cases                 body: {"label":"Intern test case"}
POST /api/v1/cases/{case_id}/series  multipart file upload
GET  /api/v1/cases/{case_id}
```

The mock accepts an arbitrary uploaded file and returns the synthetic oracle series metadata.

## Fixture facts

Expected series metadata:

- `n_frames`: 87
- `fps`: 19.770115
- `pixel_spacing_mm`: `[0.2916666666666667, 0.2916666666666667]`
- quality display: synthetic oracle `spline_single`

## Acceptance criteria

- Case list renders server-provided `derived_status` without local reinterpretation.
- Case labels are operator-local; no patient-name field is introduced.
- After upload, series metadata is shown using `quality_metrics_display` verbatim.
- Archived, empty, and processing states are visually distinct.
- Any non-2xx response renders the standard error envelope message.

## Common mistakes

- Do not infer case status from the presence or absence of local files.
- Do not treat upload acceptance as quality-gate approval.
