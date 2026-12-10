# UC11 — Provenance and report

**Mode**: `happy`  
**Goal**: implement provenance viewing and report export presentation without exposing internals.

## API sequence

```text
GET /api/v1/cases/{case_id}/provenance
GET /api/v1/cases/{case_id}/report
```

## Acceptance criteria

- Provenance is presented as audit/traceability information, not as a second clinical results page.
- Hashes are rendered as opaque identifiers with copy-to-clipboard behavior if desired.
- Internal artifact names may appear only if already present in the API payload; do not infer or reconstruct internal content.
- Report export is clearly associated with the correct `analysis_version`.
- Re-selection or a new analysis version invalidates/supersedes old report/provenance views.
- No dimensional pressure or scalar/fused physiology value appears in the report view.

## Common mistakes

- Do not treat provenance as a debugging console for end users.
- Do not expose stack traces, machine paths, or implementation internals even if a malformed payload contains them; capture and escalate instead.
