# UI API Contract Freeze

**Frozen version**: `1.0.0-ui-freeze`  
**Normative machine contract**: `api/openapi.yaml`  
**Narrative guide**: `api/ui_api_contract.md`  
**Behavior rules**: `api/ui_behavior_notes.md`  
**Lifecycle rules**: `api/state_machine.md`  
**Reason registry**: `api/reason_codes.json`

## Frozen surface

Only endpoints under `/api/v1` are part of the frozen product contract.

The mock-only endpoints under `/__mock__` are explicitly outside the contract. They exist so interns can reset or switch fixture modes without a backend team.

## Extraction display amendment

The following additive endpoint was included before freezing:

```http
GET /api/v1/cases/{case_id}/extraction
```

It becomes available after Stage A completes successfully and returns display-safe extraction data:

- centerline in effective object-plane millimetres
- centerline in detector pixels for the reference frame
- diameter and arc-length arrays
- landmarks
- normalized TIC samples
- arrival time, time-to-peak, mean transit time, and sample quality

This endpoint contains normalized intensity and geometry only. It does not contain dimensional pressure values or sealed hemodynamic clinical interpretation.

## Constitutional prohibitions

No `/api/v1` payload may contain:

- dimensional pressure values or pressure units
- a scalar aggregate physiology index
- a distal scalar value
- a fused score
- a treat/defer recommendation
- operator-invisible internal solver artifacts

These prohibitions apply even if a future UI design appears visually simpler with such a value.

## Change control

The contract is frozen for intern work. Any additive or breaking change requires product/engineering owner review and a new contract version. Interns must not patch local copies of `openapi.yaml` to unblock themselves.

## Fixture caveats

- The oracle-derived baseline curve is a realistic synthetic shape, not clinical truth.
- The confidence interval is an artificial fixed-width display band because the noiseless oracle has no uncertainty estimate.
- Virtual-stent curves are display-only transformations, not solver output.
- Behavior scenarios are designed to exercise rendering and state handling; they are not validation evidence.
