# CathLab research workstation

## Scope and operation

This revision targets the authenticated dicom-2 workstation. The research path measures the displayed image plane of a selected frame. The supplied clinical-style results use the existing API, separate from the practice calculations. The local provider serves synthetic data. Use only synthetic, de-identified test files. The preview and its archive are unsuitable for patient care.

On the configured Windows machine, open [the practice angiogram](http://127.0.0.1:18443/?case=trace-practice). Sign in with the existing test account. A refresh loads the updated assets. The local launch command, if stopped, requires the existing PostgreSQL service on 15489 and the CathLab Keycloak realm on 18080. Run in PowerShell at the dicom-2 checkout.

```powershell
Set-Location 'D:/Pune-Internship/dicom-wireframe-dicom2-check'
& .\tmp\m5-native\python\Scripts\python.exe -B .\tmp\m5-native\launch-cathlab-preview.py
```

The launcher uses local configuration and credentials excluded from Git. The standalone synthetic viewer can also be started using the cine requirements described in the README and `python -m apps.cathlab_demo.cine --port 8766` at [practice](http://127.0.0.1:8766/practice). This second launch does not include the authenticated archive.

1. Open **Cases** and select the synthetic training cine or an uploaded DICOM. For saved work, use **New case** and **Browse Files** to add a supported, de-identified DICOM. **Manage case** lets you rename or archive saved cases. **Show archived cases** exposes the restore action.
2. Review available metadata, inspect the cine, pause and choose the reference frame. **Analyze selected frame** opens those pixels in the trace workspace. Synthetic training edits stay in the current tab, with separate work for each frame. A missing timing value leaves manual navigation available.
3. Click ordered points along one vessel. Review the centerline and correct the landmarks using drag, undo, redo or the magnified one-pixel controls. The proposal is editable. Start branches at an existing junction. **Analyze** accepts the reviewed trace.
4. Review the edge warnings, coverage and sensitivity. Use **Edit walls** only where image evidence supports a correction. Cancel preserves the accepted analysis. Applying changes recalculates affected geometry and clears dependent simulations.
5. Choose the vessel and optionally a second profile. Set P and D on the graph, angiogram or sliders, inspect neighboring widths, then enter a target in pixels. All spans must pass before **Simulate width** is available.
6. Use **Compare** for two synchronized views and a width-change curve. Select an earlier simulation to restore its inputs. Export JSON for numerical work or use **Print view** to download a self-contained HTML report. Open the file locally to print or save as PDF. Both formats embed image pixels that could contain burned-in text. Handle exports as sensitive files.

## Reported issues and resolution

| Observation | Resolution and boundary |
| --- | --- |
| Old results alongside new targets and boundaries | Each path has a measurement revision. Immutable plan history captures the full set of spans and targets. Choosing a record restores its parameters. Old records failing current checks become unavailable. |
| Changing width leaves stale output | Target, span or stent-set edits detach the current result. The overlay and comparison close. Measured-only exports have no selected simulation. Historical arrays remain explicitly identified. |
| Changing marks or contours | Reanalysis rebuilds affected paths. A confirmed wall edit issues a new revision. Unchanged independent paths retain their work. Cancelling an edit returns to accepted geometry. |
| Work disappears across pages | Back, Forward and the worklist restore frame-specific work. Temporary practice keeps a bounded 24-entry in-memory cache per tab. It is cleared on refresh or logout. Saved angiograms use the existing operator-scoped archive and revision checks. Wait for Saved before closing. A failed or conflicted save requires review. |
| Missing or uncertain edges | A span containing missing, nonpositive or tracked widths is blocked, even within a multi-span plan. Warnings remain visible elsewhere. The app excludes uncertain tracked samples from reference suggestions. |
| Negative, zero, excessively large or out-of-range inputs | Guard finite values, ordering, image limits and minimum span. The target range is a conservative software guard. Clinical plausibility cannot be inferred from pixels. |
| Abstain still resembles guidance | Conflicting synthetic regions explain lack of a reliable location. Review landing is unavailable. Manual simulation is explicitly educational. No physiological result is inferred. |
| Certainty label changes without evidence | A schematic contrasts matching and disagreeing example regions. No probability or high-certainty classification is assigned. |
| Frame labels differ | Visible numbers start at 1. Internal array and API indices remain zero-based. |
| Blank cine loading | Keep the preceding raster during same-series loads, with stale annotations suppressed and actions guarded. Failed reads provide recovery. |
| Multiple highlighted pages | A single current page or workflow step is indicated, with separate completed states. Analyze opens the selected frame for tracing. Synthetic cine is listed with the other cases. |
| Old instructions and clutter | The draft panel gives way to results. Labels emphasize endpoints, junctions and selected points. Details and optional controls are contextual. |
| Third redundant comparison image | Comparison uses two synchronized canvases, linked plots, shared zoom, width-change cards and the selected settings. |
| Unclear report provenance | JSON records case, acquisition, one-based frame, size, path revisions, landmarks, edits, calibration, method, quality, selected parameters and images. HTML shows the selected scenario and its limitations. Temporary imports receive a per-import UUID. |

## Computation and remaining validation

- The existing profile samples 101 cross-sections along the user path. It uses the existing direct, pooled and tracked edge search and local median width estimator. Missing measurements remain gaps. Edge coverage includes tracked sections. The separate review count includes tracked and missing positions. Pooled support remains an estimate. A section can have apparently good contrast and still follow the wrong vessel.
- Four additional measurements translate the entire trace by one pixel in each axial direction before manual corrections. Display the maximum absolute change where all four repeats succeeded. This tests translation sensitivity only. It cannot estimate uncertainty from observer variation, wall corrections, frame selection or acquisition bias.
- A deterministic 300 by 160 synthetic image has an 8 px reference region and a 4.4 px central narrowing. At contrast 9 the profile returned 8.0304 and 4.7513 px. At contrast 68 it returned 8.0426 and 4.5303 px. All four identical runs per image agreed exactly. The largest changes under translation were 0.6417 and 0.3063 px respectively across 101 supported positions. The test checks the existing 0.6 px central tolerance. These observations cover two synthetic conditions only.
- A span must cover at least 5% of the trace. The image-plane target starts at 1.5 px and is capped by the shorter image dimension and twice the maximum supported local width, including 8% of trace length on either side. These are engineering guardrails. They do not establish safe device dimensions. Geometric widening blends at the boundaries and never shrinks an existing width. Overlaps take the larger width. Zero widening is possible.
- The signed-in research archive validates point bounds for all paths, revision format, plan IDs, history consistency, range and ownership before storing input. It stores source data and plans. Reopening remeasures the image in the browser and checks plan eligibility again. The backend does not certify pixel-level measurements. Legacy unversioned practice records are recalculated using the current method. Archived files were not migrated. Unknown method versions require review.
- Only valid GEOMETRY or FIDUCIAL spacing supports projected measurements. Simulation remains in pixels. Acquisition tags cannot establish raw pixel integrity, end diastole, sufficient wash-in, freedom from motion or valid two-view registration. Inspect each image for overlap, contrast, foreshortening, frame suitability and artifacts.
- No new physiological model, QFR, FFR, treatment decision, lesion classification, 3D reconstruction or outcome prediction is provided. The supplied API test curves, contrast samples, example agreement and image widths have separate meanings. Before clinical use, independent reference data, vessel-specific calibration and segmentation studies, repeated-reader studies, validated exclusion criteria and a representative usability evaluation would be required. Include branch crossings, diffuse and multiple narrowings, acquisition devices and poor image quality. Security, regulatory and clinical review remain separate work.

## Sources and design rationale

The linked video could not be replayed directly. The local [prior walkthrough](UI_UX_DESIGN.md) and [wireframe](wireframe.pdf) informed stage order. The [Medis QFR manual](https://medisimaging.com/wp-content/uploads/2025/04/QFRUserManual_3.0.36.6_en_CE.pdf) informed review of frame selection, contour correction and virtual planning. No proprietary calculations were reproduced. The [expert roundtable on angiographic assessment](https://pmc.ncbi.nlm.nih.gov/articles/PMC13005402/) informed the image-quality limitations. The [FDA human factors overview](https://www.fda.gov/medical-devices/device-advice-comprehensive-regulatory-assistance/human-factors-and-medical-devices) informed the emphasis on preventing mismatched results and on actionable feedback. These references do not validate this prototype.

## Changed files

- `apps/cathlab_demo/web/` contains the revised `cine.html`, `cine.js`, `workstation.css`, `practice.mjs`, `viewer-overlay.mjs`, `acquisition-gallery.mjs` and `navigation-trail.mjs`.
- The synthetic archive uses `apps/auth_gateway/tests/practice_archive.py` and `synthetic_upstream.py`. Its tests include `test_workstation.py` and `browser/authenticated.spec.cjs`.
- In `apps/cathlab_demo/tests/`, numerical checks use `practice.test.mjs` and `profile.test.mjs`. Browser specs changed for annotation editing, cine viewer, linked selection, ownership, phase one acceptance, practice, status recovery and workstation.
- Documentation includes this review, `PROGRESS.md`, `REQUIREMENTS_MATRIX.md` and `CONTRACT_ISSUES.md`. The bundled contract, test oracle, clinical messages and original package are unchanged.

## Verification

- 64 JavaScript and 13 Python unit tests passed. The saved-geometry validation test passed. The bundled contract static check and HTTP smoke check passed.
- The standalone Chromium suite ran 144 scenarios and identified 12 failures. Focused reruns passed all 12 after fixes. A final practice run passed 10 scenarios and the workstation run passed 13.
- The signed-in gateway tests verified saved DICOMs, separate operator cases, session expiry and cleanup, frame selection, report transport and navigation. The final layout scenario passed at 1920 × 1080, 1440 × 900, 1280 × 720, 1024 × 768, 820 × 1024 and 390 × 844. Smaller screens use vertical scrolling. The multi-screen layout scenario checks desktop page height, horizontal overflow, navigation overlap and browser errors.
- The local preview reached its Keycloak login form. Authenticated regression scenarios used the separate synthetic gateway and identity fixture. Patient datasets, clinical agreement and production identity deployment are outside this verification.
