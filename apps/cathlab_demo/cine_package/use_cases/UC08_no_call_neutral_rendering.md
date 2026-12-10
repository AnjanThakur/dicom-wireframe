# UC08 — `no_call` neutral rendering

**Mode**: `no_call`  
**Goal**: prove that the UI does not treat an explicit no-classification result as a failure.

## Setup

```text
POST /__mock__/mode/no_call
```

Then run Stage B or use the seeded chain and call:

```text
GET /api/v1/cases/{case_id}/results
```

## Expected payload semantics

- Job lifecycle: `Complete`
- Clinical outcome: `success`
- Residual category: `no_call`
- Confidence is a number in `[0,1]`

## Acceptance criteria

- `no_call` renders as neutral information, for example a gray/neutral badge.
- No red error styling is used.
- No failure banner is shown solely because residual is `no_call`.
- Copy does not imply that the operator must retry.
- The rest of the valid results, including curve and envelope, remain visible.
- UI copy distinguishes "system could not confidently classify" from "computation failed" only using API-provided copy.

## Why this matters

This is the most important rendering rule in the contract. `no_call` means the analysis completed and explicitly reported insufficient confidence. It is information, not a computation failure.
