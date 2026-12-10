# UC10 — Invalid input, ordering, cancellation, and system down

**Modes**: `happy`, `system_down`  
**Goal**: implement robust non-happy-path interaction without confusing system and clinical states.

## Invalid vessel selection

Submit fewer than six seeds:

```text
POST /api/v1/cases/{case_id}/series/{series_id}/vessel-selection
```

Expected: 422 with `VALIDATION.SEEDS_TOO_FEW`.

Submit an out-of-bounds point for a 512×512 frame. Expected: 422 with `VALIDATION.SEED_OUT_OF_BOUNDS`.

## Ordering violation

Before Stage A exists or succeeds:

```text
POST /api/v1/cases/{case_id}/jobs
body: {"type":"stage_b","series_id":"ser-0001"}
```

Expected: 409 with `STATE.ORDERING_VIOLATION`.

## Cancellation

```text
POST /api/v1/cases/{case_id}/jobs       start stage_b
POST /api/v1/jobs/{job_id}/cancel
GET  /api/v1/jobs/{job_id}              poll final state
```

Cancellation is best-effort. If the job completes before cancellation lands, the final polled state is truth.

## System down

```text
POST /__mock__/mode/system_down
GET  /api/v1/health
POST /api/v1/cases/{case_id}/jobs
```

Expected:

- health has `compute_available: false`
- job submission returns 503 `SYSTEM.WORKSTATION_UNAVAILABLE`

## Acceptance criteria

- Validation errors render inline near the offending control.
- Ordering errors refresh case/job state and disable the inappropriate control.
- Cancellation never assumes success immediately; UI keeps polling.
- System unavailable is a neutral infrastructure banner, not a clinical/data failure.
- All non-2xx responses use the shared error-envelope rendering path.
