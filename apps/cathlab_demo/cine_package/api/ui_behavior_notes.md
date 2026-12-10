# UI Behavior Notes — One-Pager

**Version**: 1.0.0-ui-freeze · companions: `ui_api_contract.md`, `state_machine.md`, `../reason_codes.json`
**Rule zero**: all user-facing clinical copy comes from the API (`user_message` fields). The UI never writes its own clinical text. Layout, styling, and chrome copy ("Upload", "Cancel") are yours; meaning is ours.

---

## 1. Rendering rules by severity

| Severity | How to render | Dismissible? |
|----------|---------------|--------------|
| `info` | Neutral inline note near the relevant control | yes |
| `warning` | Amber/yellow banner or inline panel | yes |
| `error` | Prominent banner; blocks the affected workflow step only | yes, but state persists on refresh |
| `hard_stop` | Prominent banner + terminal state for that analysis chain. **Never a "Retry" button** — remediation is a new action (re-select, different acquisition) | no — remains until superseded by new analysis version |

## 2. Status → message/controls matrix

| API state | Show | Enable | Disable / hide |
|-----------|------|--------|----------------|
| `derived_status: empty` | "Upload a cine series to begin" | upload | everything else |
| `needs_precheck` | series list + "Run pre-check" | pre-check, frame scrubber | vessel selection, run analysis |
| `needs_vessel_selection` | scrubber + click instructions | vessel clicking, frame slider | run analysis |
| `ready_for_analysis` | "Ready" state | **Run analysis** button | virtual stent, results |
| `queued` (job) | "Position N in queue" | cancel | run |
| `processing` (job) | stage + elapsed time, **no percent** | cancel | run |
| `extraction_failed` | hard_stop copy verbatim | vessel re-selection, new series | run stage B, results, virtual stent |
| `analysis_failed` | error copy verbatim | re-run submission (new analysis) | — |
| `results_available` | full results view | drag, virtual stent, report export, provenance | — |
| `analysis_indeterminate` | neutral "analysis could not produce usable output" + reasons | new analysis | results view |

## 3. The `no_call` rule (most important)

Residual pattern `no_call` is a **successful, complete outcome**. Render it as neutral information, e.g. a gray/neutral badge reading "No confident classification". **Never red, never in an error banner, never alongside failure copy.** Fixture: `scenario_08_no_call`.

## 4. Suppression rules (constitutional)

- The curve plot's vertical axis is **unitless** — label it as relative disturbance or leave unlabeled; never pressure units, never numeric index interpretation.
- No numeric readout of curve points. Hover tooltips may show position (mm along vessel) but **not** curve values.
- Nothing anywhere displays a single scalar "score" — if a design seems to want one, stop; that is a prohibited fused index.
- Simulated (virtual-stent) results are always visually distinct: different line style + persistent "Simulated" label (`labeled_simulated` is always true).

## 5. Extraction visualization

- `GET /extraction` is available only after Stage A completes successfully. Before that, keep extraction-visualization controls disabled or empty; do not poll it as a job-status shortcut.
- Centerline pixel coordinates are valid for the stated `reference_frame_index`. If overlaying on other frames, either avoid overlaying or implement motion-aware behavior only if a future contract provides it.
- TIC plots are normalized intensity plots. Label axes as time/frame and normalized intensity; never pressure units.
- Geometry and TIC displays are extraction-quality visualizations. Do not attach diagnostic interpretation text or infer clinical success/failure from their shapes.
- Diameter plots may use millimetres because vessel diameter is geometric input data, not pressure information.

## 6. Interaction notes

- **Vessel selection clicks**: echo each click immediately (optimistic, before server validation). Vessel seeds are ordered proximal→distal, minimum 6, and later become the displayed TIC landmarks. Branch seeds are visually distinct and grouped by `branch_group_id`; support both parent-downstream and daughter-origin/direction click roles. On 200, replace with server-echoed typed seeds. On 422, show validation copy and keep the selection UI active. Fixture: `scenario_16_invalid_selection`.
- **After re-selection**: `analysis_version` increments. Clear or visually mark prior results as superseded — they belong to the old version.
- **Landing-zone drag**: debounce ≥300 ms, fire `POST /landing-zone` on release. `EVAL.INTERVAL_DOES_NOT_CLEAR` renders inline next to the interval control, not as a banner. Fixture: `scenario_14`.
- **Virtual stent button**: disabled until results exist for the current analysis version. Diameter input bounds 0.5–6.0 mm (server-validated).
- **Cancel**: after clicking, keep polling — cancel is best-effort and the job may complete first. The final polled state is truth.
- **Run button**: disable after click until job terminal — but the server is idempotent anyway (double-submit returns the same job).

## 7. System states

- `/health` failing or `compute_available: false` → system banner: "Analysis service temporarily unavailable" — infrastructure phrasing, never implying a data problem. Fixture: `scenario_12`.
- `401` on any call → redirect to SSO. Mid-session expiry should preserve the case URL for return.
- Frame scrubber: `frames/{n}` PNGs are 0-indexed; preload lazily around the current frame.

## 8. Copy ownership summary

| Copy type | Owner |
|-----------|-------|
| Clinical messages, warnings, remediation | **us** — verbatim from API |
| Results interpretation text | **us** — verbatim from API |
| Button labels, navigation, layout chrome | you |
| "Simulated" watermark phrasing | **us** — exact string provided in behavior review |
