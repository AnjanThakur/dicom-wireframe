# UC02 — Pre-check and frame scrubber

**Mode**: `happy`  
**Goal**: implement cine browsing and advisory pre-check polling.

## API sequence

```text
POST /api/v1/cases/{case_id}/series/{series_id}/precheck
GET  /api/v1/jobs/{job_id}       repeat about every 1 s until terminal
GET  /api/v1/cases/{case_id}/series/{series_id}/frames/0
GET  /api/v1/cases/{case_id}/series/{series_id}/frames/16
GET  /api/v1/cases/{case_id}/series/{series_id}/frames/86
```

Frames are zero-indexed PNGs.

## Fixture facts

- 87 frames exist: `frame_0000.png` through `frame_0086.png`
- frame size: 512×512 grayscale
- reference frame for vessel selection/extraction overlay: 16

## Acceptance criteria

- User can scrub smoothly through all 87 frames.
- Lazy/preloaded frames do not block interaction.
- Precheck job shows `Queued`, then `Running` with stage/elapsed time, then `Complete`.
- No percent-complete indicator is shown.
- Passed pre-check is phrased as advisory, not as a guarantee of clinical compute success.
- A missing frame response renders a non-destructive error or placeholder.

## Common mistakes

- Do not hardcode 30 or 64 frames; those were older mock values.
- Do not use one-based frame indexing.
