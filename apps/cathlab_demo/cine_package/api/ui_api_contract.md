# UI API Contract — Narrative Guide

**Version**: 1.0.0-ui-freeze · machine-readable form: `../openapi.yaml` (the yaml is normative; this document explains intent)
**Companion docs**: `state_machine.md` (lifecycle rules), `ui_behavior_notes.md` (rendering rules), `../reason_codes.json` (display copy registry)
**Fixtures**: `../fixtures/scenario_*/` — every situation below has a playable example

---

## 1. The Four Kinds of Information (read this first)

Every payload the API returns is exactly one of these four. They are structurally distinct on purpose — if you ever find yourself inferring one from another, stop and re-read this section.

| Kind | What it means | Where it appears |
|------|---------------|------------------|
| **Job lifecycle** | `Queued/Running/Complete/Failed/Cancelled` — the state of the *computation*. Nothing clinical. | `job.status` |
| **Clinical outcome** | `success/partial/indeterminate` — what the finished computation concluded. Exists only on Complete jobs. | `job.outcome`, `results.outcome_status` |
| **Reasons/notices** | Structured codes with verbatim display copy. Severity tells you how to render; `origin` tells you where it came from. | `job.reasons`, `case.active_notices`, landing-zone `notices` |
| **System notices** | Queue position, workstation down, timeouts. Infrastructure, never clinical. | `job.queue_position`, 503 errors, `/health` |

**The critical rule**: `no_call` residual classification is a **success**. It means the system completed its analysis and explicitly reports it cannot confidently classify. Render it as neutral information, never as an error, never with red styling. This is the single most important rule in this contract.

**The constitutional rule**: no payload contains dimensional pressure values, a distal scalar, or anything resembling a fused index. Curves are non-dimensional shape data. If you believe you need such a number, the answer is no — talk to us.

## 2. The Operator Journey (endpoint call sequence)

### 2.1 Session and case list
```
GET /me                        → identity; on 401 redirect to SSO
GET /cases?limit=50            → list with derived_status (render as-is)
POST /cases {label}            → create; label is operator-local, never patient name
```

### 2.2 Upload and inspect
```
POST /cases/{id}/series        → multipart upload, max 500 MB
   201 → series accepted       422 → upload-time rejection (not DICOM/corrupt/wrong modality)
   413 → too large             409 → case archived
GET /cases/{id}/series/{sid}   → metadata incl. quality_metrics_display (verbatim string)
GET .../frames/{n}             → PNG frames for the scrubber (0-indexed)
```

### 2.3 Pre-check (advisory)
```
POST .../series/{sid}/precheck → 202 + job (usually seconds)
GET  /jobs/{jobId}             → poll ~1s until terminal
```
Pre-check passing means "worth attempting" — it is **not** a guarantee; the authoritative gate runs inside Stage A. A failed pre-check shows warnings but does not hard-block vessel selection; the UI should communicate likelihood of failure, not forbid.

### 2.4 Vessel selection
```
POST .../vessel-selection
  body: {
    frame_index,
    vessel_seeds: [{seed_id, x_px, y_px}, ...ordered proximal→distal, min 6],
    branch_seeds: [{branch_seed_id, branch_group_id, role, x_px, y_px}, ...]
  }
  200 → {accepted, vessel_seeds, branch_seeds, selection_hash, analysis_version, validation}
```
Echo the accepted seeds back as overlay dots, with vessel seeds and branch seeds visually distinct. On validation failure, display reasons and let the operator re-click. **Every accepted selection increments analysis_version and invalidates downstream results** — after re-selection, previously displayed results must be cleared or marked superseded (see behavior notes).

Selection semantics:

- `vessel_seeds` are ordered proximal→distal along the diseased parent vessel. At least six are required. These same points become the canonical TIC landmarks later used for transit display and oracle comparison.
- `branch_seeds` identify daughter-vessel takeoff events. They do **not** create a branching-tree analysis. Supported roles are `parent_immediately_downstream_of_branch`, `daughter_ostium`, and `proximal_daughter_direction`; seeds belonging to the same physical branch share `branch_group_id`.
- Every downstream-of-branch location becomes an automatic canonical TIC sample because a contrast drop there may represent flow lost into the daughter vessel rather than a geometric/transport effect.

### 2.5 Analysis (the long jobs)
```
POST /cases/{id}/jobs {type: "stage_a", series_id}   → 201 (or 200 if already active — idempotent)
GET  /jobs/{jobId}    → poll 2–5s. Running: show stage + elapsed. Never show percent.
POST /cases/{id}/jobs {type: "stage_b", ...}         → only after stage_a Complete+success;
                                                       server returns 409 otherwise — disable the button instead
```
If stage_a **Fails with hard_stop severity**: the analysis chain ends. There is no retry — the remediation copy tells the operator what to do instead (different selection, different acquisition). Do not render a "Retry" button.

### 2.6 Extraction display (after Stage A)
```
GET /cases/{id}/extraction     → display-safe Stage A artifact: centerline in mm and reference-frame
                                 pixels, diameter/arc arrays, landmarks, normalized TIC samples
```
Use this for anatomy overlays, diameter plots, and TIC/transit visualization. It becomes available after `stage_a` is Complete with outcome `success`; before that the server returns 409. TIC values are normalized contrast intensity, not pressure data. This artifact supports extraction-quality visualization; do not add interpretive clinical copy beyond what the API provides.

### 2.7 Results
```
GET /cases/{id}/results        → curve (non-dim), residual, envelope, initial landing interval,
                                 vessel_geometry_display summary for anatomy context
GET /cases/{id}/provenance     → ledger (for the provenance viewer)
GET /cases/{id}/report         → export artifact for patient record
```

### 2.8 Interactive landing-zone drag (the fast path)
```
POST /cases/{id}/landing-zone {proximal_arc_mm, distal_arc_mm}
  → synchronous, < 2s, no job, no polling
```
This fires on drag release (debounce recommended, see behavior notes). `notices` may carry `EVAL.INTERVAL_DOES_NOT_CLEAR` — informational, render inline near the interval control.

### 2.9 Virtual stenting
```
POST /cases/{id}/virtual-stent {proximal_arc_mm, distal_arc_mm, stent_diameter_mm} → 202 + stage_v job
GET  /jobs/{jobId}                                  → poll ~1s (fast, ~10s total)
GET  /cases/{id}/virtual-stents                     → all simulations for comparison
```
Virtual curves share the baseline arc-length axis — overlay them directly on the baseline curve. `labeled_simulated` is always true: simulated results must be visually distinct at all times.

## 3. Error Handling — One Path

All non-2xx responses use the same envelope:
```json
{"error": {"code": "STATE.ORDERING_VIOLATION", "message": "user-safe copy", "details": {}}}
```
Render `message` as-is. Meaningful codes:

| HTTP | Code family | UI action |
|------|-------------|-----------|
| 401 | `AUTH.SESSION_EXPIRED` | redirect to SSO login |
| 403 | `AUTHZ.NOT_OWNER` | hide case, show message |
| 404 | `RESOURCE.NOT_FOUND` | return to case list |
| 409 | `STATE.ORDERING_VIOLATION`, `STATE.ARCHIVED`, `STATE.NO_ANALYSIS` | control should have been disabled — refresh case state |
| 413 | `UPLOAD.TOO_LARGE` | show remediation |
| 422 | `UPLOAD.*`, `VALIDATION.*` | show per-reason copy inline |
| 503 | `SYSTEM.WORKSTATION_UNAVAILABLE` | system banner, not clinical error |

If `/health` is unreachable or `compute_available` is false, show a system-status banner — this is infrastructure information and must never be phrased as a problem with the operator's data.

## 4. Polling Guidance

| Context | Interval | Notes |
|---------|----------|-------|
| precheck job | 1 s | completes in seconds |
| stage_a job | 2–3 s | ~1 min typical |
| stage_b job | 3–5 s | minutes possible |
| stage_v job | 1 s | ~10 s typical |
| landing-zone | none — synchronous | debounce drag input ≥300 ms |

Stop polling when the job reaches a terminal state, when the user navigates away, or when the case is archived.

## 5. Fixture Usage

Each `fixtures/scenario_*/` directory contains numbered response files (`01_*.json`, `02_*.json`…) in temporal order — replay them in sequence to simulate time passing. `frames/` subdirectories hold real PNG frames for scrubber testing. `README.md` in each scenario explains what the scenario exercises and which UI behaviors it should trigger. The mock server (`mock_server/`) serves all of this over real HTTP — prefer it over reading files.
