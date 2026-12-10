# UC06 — Landing-zone drag

**Mode**: `happy`  
**Goal**: implement fast interactive landing interval selection.

## API sequence

```text
POST /api/v1/cases/{case_id}/landing-zone
body: {"proximal_arc_mm": 26.344, "distal_arc_mm": 41.001}
```

Then try a deliberately non-covering interval, for example:

```text
body: {"proximal_arc_mm": 31.3, "distal_arc_mm": 35.3}
```

## Behavior requirements

- Debounce drag input at least 300 ms.
- Fire the request on drag release, not continuously on every mouse move.
- This endpoint is synchronous; do not create a job or polling UI.
- Update residual and envelope panels from the response.

## Acceptance criteria

- An interval covering approximately 26.344–41.001 mm returns `clears_focal: true`.
- The short interval around the throat returns `clears_focal: false`.
- `EVAL.INTERVAL_DOES_NOT_CLEAR` renders inline near the interval control, not as a global error banner.
- Inverted or impossible intervals are rejected or safely ignored.
- The baseline curve remains visible and does not refetch unnecessarily during drag.

## Common mistakes

- Do not compute focal clearance in the UI; the server response is authoritative.
- Do not block dragging while a virtual-stent job is running; baseline drag is independent.
