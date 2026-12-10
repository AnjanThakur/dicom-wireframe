# UC09 — Hard-stop and analysis failures

**Modes**: `stage_a_tic_failed`, `inversion_failed`  
**Goal**: implement terminal failure rendering and workflow gating.

## Stage A hard stop

```text
POST /__mock__/mode/stage_a_tic_failed
GET  /api/v1/jobs/{stage_a_job_id}
GET  /api/v1/cases/case-0001
```

The seeded Stage A job transitions to `Failed` with `RECON.TIC_FAILED` and `hard_stop` severity.

Acceptance criteria:

- Render `user_message` and remediation verbatim.
- Use prominent hard-stop styling.
- Do not show a retry button.
- Keep Stage B, results, and virtual-stent controls disabled.
- Offer only semantically new actions where available, such as re-select vessel or use a different acquisition.

## Stage B inversion failure

```text
POST /__mock__/mode/inversion_failed
POST /api/v1/cases/{case_id}/jobs       body: {"type":"stage_b","series_id":"ser-0001"}
GET  /api/v1/jobs/{job_id}
```

Acceptance criteria:

- Stage B failure renders as an analysis failure, distinct from Stage A extraction hard stop.
- Extraction data may remain viewable if the product copy allows it, but results/virtual-stent controls remain disabled.
- Error copy comes from the API verbatim.

## Common mistakes

- Do not infer hard-stop severity from job status alone; inspect reason objects.
- Do not merge infrastructure failure and clinical/compute failure into one generic red banner.
