# UC03 — Vessel selection

**Mode**: `happy`  
**Goal**: implement ordered proximal-to-distal vessel seed clicking and validation.

## API sequence

```text
GET  /api/v1/cases/{case_id}/series/{series_id}/frames/16
POST /api/v1/cases/{case_id}/series/{series_id}/vessel-selection
```

Reference body: `fixtures/oracle_spline_single/vessel_selection_reference.json`.

The six oracle seed positions on frame 16 are approximately:

```text
seed_01  (340.1351, 136.4876)
seed_02  (308.5841, 206.6032)
seed_03  (260.9306, 267.9836)
seed_04  (206.9479, 325.6168)
seed_05  (155.2562, 386.0563)
seed_06  (117.4004, 454.2347)
```

## Acceptance criteria

- Each click echoes immediately as a local pending marker.
- Markers are ordered proximal to distal and numbered or otherwise ordered visually.
- At least six vessel seeds are required before submission.
- On success, pending markers are replaced by server-echoed seeds.
- On 422, validation copy is shown inline and the selection remains editable.
- Out-of-bounds coordinates are rejected using the 512×512 frame bounds.
- Re-selection increments `analysis_version`; old results/extraction displays are cleared or marked superseded.

## Acceptance test

Submit the six oracle coordinates in order. Expected response:

- `accepted: true`
- six vessel seeds echoed
- empty `branch_seeds`
- non-empty `selection_hash`
- `validation.valid: true`

## Common mistakes

- Do not reorder seeds client-side except in response to an explicit operator ordering interaction.
- Do not treat branch seeds as vessel seeds; this oracle case has no branch seeds.
