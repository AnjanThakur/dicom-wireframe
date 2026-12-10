# Intern Use Cases

Work the use cases in order. Each file gives the exact API sequence, fixture data, and acceptance criteria.

| ID | Use case | Primary mode | Main UI skill |
|----|----------|--------------|---------------|
| UC01 | Case list and upload | happy | case navigation, upload state |
| UC02 | Pre-check and frame scrubber | happy | polling, image scrubber |
| UC03 | Vessel selection | happy | click echo, validation, overlays |
| UC04 | Stage A extraction display | happy | centerline, diameter, TIC plots |
| UC05 | Results curve display | happy | non-dimensional curve + CI |
| UC06 | Landing-zone drag | happy | debounce, interval feedback |
| UC07 | Virtual-stent overlay | happy | simulated visual distinction |
| UC08 | `no_call` neutral rendering | no_call | critical clinical-outcome distinction |
| UC09 | Hard-stop failures | stage_a_tic_failed / inversion_failed | failure copy, disabled workflow |
| UC10 | Invalid input, ordering, cancellation, system down | happy / system_down | robustness and error envelopes |
| UC11 | Provenance and report | happy | audit/provenance display |

## Common rules across all use cases

- Poll jobs, do not fabricate local state transitions.
- Render API copy verbatim for clinical warnings/failures.
- Never show percent-complete.
- Never show pressure units or numeric curve values.
- Treat `labeled_simulated=true` as mandatory visual distinctness.
- If an API response seems inconsistent, capture the response and ask; do not silently compensate in the UI.
