# State Machine — Jobs, Cases, and Derived Status

**Version**: 1.0.0-ui-freeze (frozen for UI contract v1)
**Contract rule**: the server is the single source of truth. The UI never computes or caches state transitions; it renders what the API returns.

---

## 1. Job Lifecycle

Job types: `precheck | stage_a | stage_b | stage_v`

```
            ┌─────────┐
   create ─►│ Queued  │──cancel──┐
            └────┬────┘          ▼
              start│        ┌───────────┐
            ┌──────▼──────┐ │ Cancelled │ (terminal)
            │   Running   ├─►└───────────┘
            └──┬───┬───┬──┘
       complete│   │   └────cancel (as above)
        ┌──────▼┐ ┌▼──────┐
        │Complete│ │Failed │ (both terminal)
        └────────┘ └───────┘
```

### Legal transitions (exhaustive)

| From | To | Trigger | Payload changes |
|------|----|---------|-----------------|
| — | Queued | job creation | `queue_position` present |
| Queued | Running | worker claims job | `stage`, `elapsed_seconds` start; `queue_position` removed |
| Queued | Cancelled | user cancel | `reasons += SYSTEM.CANCELLED_BY_USER` |
| Running | Complete | job finishes | `outcome` object attached (see §3) |
| Running | Failed | error / hard stop / system failure | `reasons` with severity error or hard_stop |
| Running | Cancelled | user cancel | `reasons += SYSTEM.CANCELLED_BY_USER` |

**Any other transition is illegal.** Terminal states (`Complete | Failed | Cancelled`) never transition.

### Invariants
- `Failed` always carries ≥1 reason with severity `error` or `hard_stop`.
- `Complete` always carries an `outcome` object.
- `Queued` may carry `queue_position` (integer, 1-based).
- `Running` always carries `stage` (free-text machine stage, e.g. `"extraction"`, `"inversion"`) and `elapsed_seconds`. **No percent-complete is ever provided.**
- Cancellation is best-effort: the UI must handle a race where the job completes before the cancel lands (server returns the final state).

---

## 2. Clinical Outcome (exists only on Complete)

```json
"outcome": {
  "status": "success | partial | indeterminate",
  "reason_codes": ["..."],
  "has_curve": true,
  "has_residual": true,
  "has_envelope": false
}
```

- `success` — all outputs produced. **`no_call` residual classification is a success.** It means "the system looked and explicitly could not classify", which is information, not failure.
- `partial` — some outputs produced (e.g. curve yes, envelope no). Warnings explain what is missing.
- `indeterminate` — the job completed but no clinically usable output exists. Distinct from `Failed` (which means the computation itself broke).

---

## 3. Case Derived Status

The case has **no independent state machine**. Its displayed status is derived from its series and jobs by these rules, evaluated in order (first match wins):

| # | Rule (conditions in order) | Derived status string | Meaning |
|---|----------------------------|-----------------------|---------|
| 1 | Any job Running | `processing` | something is computing |
| 2 | Any job Queued | `queued` | waiting for compute |
| 3 | No series uploaded | `empty` | freshly created case |
| 4 | No successful precheck on any series | `needs_precheck` | upload done, not yet checked |
| 5 | Precheck passed but no vessel selection | `needs_vessel_selection` | |
| 6 | Vessel selected, no stage_a job yet | `ready_for_analysis` | |
| 7 | Latest stage_a Failed | `extraction_failed` | hard stop family |
| 8 | stage_a success, stage_b not yet run | `extraction_complete` | |
| 9 | Latest stage_b Failed | `analysis_failed` | |
| 10 | stage_b Complete+success/partial | `results_available` | |
| 11 | stage_b Complete+indeterminate | `analysis_indeterminate` | |

- The derived status string is computed server-side and included in case list/detail responses as `derived_status`.
- `archive` is the only case-level mutable state: archived cases keep all data and provenance but are hidden from the default case list and accept no new jobs (409).

---

## 4. Hard-Gate Ordering Rules (enforced server-side, 409 on violation)

1. `precheck` requires: series exists, case not archived.
2. `stage_a` requires: vessel selection exists for that series, case not archived.
3. `stage_b` requires: a stage_a job Complete with outcome success for the current analysis version.
4. `stage_v` requires: stage_b Complete with outcome success/partial (curve exists) for the current analysis version.
5. `GET /extraction` requires: a stage_a job Complete with outcome success for the requested/current analysis version.
6. New vessel selection (re-selection) increments `analysis_version` and invalidates the ordering chain: stage_b must be re-run against the new extraction before stage_v is allowed again.
7. Duplicate submission protection: `POST /jobs` for a type that is already Queued/Running for the same analysis version returns the existing job (200, not 201).

---

## 5. Concurrency Notes

- Landing-zone drag (`POST /landing-zone`) is independent of all running jobs — it operates on the sealed baseline curve and is always safe, including while a stage_v job runs.
- Multiple stage_v jobs may be Queued/Running concurrently (different stent parameters); each produces its own virtual-stent record.
- Only one stage_a and one stage_b per analysis version may be active at a time (enforced by rule 6 above).
