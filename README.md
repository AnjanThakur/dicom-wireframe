# CathLab angiogram demo

## Cine Physiology workspace

The Cine Physiology workspace follows the 1.0.0 UI contract in `apps/cathlab_demo/cine_package/api/openapi.yaml`. The bundled fixture server exposes the API and a seeded synthetic LAD case. From the repository root:

```powershell
python -m pip install -r apps/cathlab_demo/requirements-cine.txt
python -m apps.cathlab_demo.cine --port 8766
```

The [local Cine workstation](http://127.0.0.1:8766/) opens **Practice angiogram** in synthetic mode. Mark at least six points along the dark vessel, then select **Analyze**. The width chart uses pixels and covers the segment between the first and last points. Use **Edit trace** to adjust the points or **Cases → Demo case — mid-LAD** to open the separate fixture-based physiology workflow. The practice case resets when reopened or reloaded.

In practice, **Inspect** links the image and width chart. **Plan stent** lets you drag P/D boundaries or move the sliders, set a target width, and add or remove practice stents. **Simulate width** produces an illustrative widening overlay for comparison with the measured pixel widths. **Download report** exports the measured trace and saved local simulations. Practice placement uses the synthetic frame and keeps all measurements in pixels.

**Use suggestion** fills the practice target with the average of two median widths measured just outside P and D. Each side looks within 8% of the traced length and needs at least three measured samples and 75% coverage. A boundary change updates the suggestion while preserving the entered target. If either side lacks measurements, adjust the boundaries, extend the trace, or enter a width manually.

The simulation uses the target at the midpoint and tapers it when both nearby widths are measurable. Widening fades into the measured vessel at each endpoint. The purple curve covers only the simulated spans. The report retains the full simulated width profile and the nearby reference widths when available.

The angiogram overlays measured edges in teal and simulated edges in dashed purple, with light shading only where the vessel was widened. The overlay applies the chart's width increase to the original measured walls on either side of the same centerline and leaves measurement gaps open. Use **Show simulated widening** to compare the image without changing the chart. Click the chart or use **Inspect** on the image to see the measured width, simulated width, and amount added at that point.

Open [Cine Physiology](http://127.0.0.1:8766/?case=case-0001). The seeded case opens on the reference frame. Use **Analyze** to view the pressure-loss profile, then **Plan stent** to choose the span and compare individual simulations. [Test view](http://127.0.0.1:8766/?test=1) provides provenance, the API contract, and scenario controls that reset the mock's in-memory cases. The contract, use cases and source fixtures live in `apps/cathlab_demo/cine_package/`.

The workspace supports case creation and archiving, cine scrubbing, advisory pre-check, parent and branch seeds, versioned extraction and analysis, simulated overlays, provenance and JSON reports. Cine uploads in this mode return the packaged synthetic frames. The confidence band and simulated curves are fixture outputs, and the mock uses an in-memory case store. The sign-in redirect can be configured with `CATHLAB_SIGN_IN_URL` when an identity provider is available.

The browser uses the server's job state and reason copy. Geometry can use millimetres, and the pressure-loss plot shows no numeric vertical axis or value in its hover tooltip. A combined multi-stent physiology simulation requires a separate API operation. The local geometric prototype supports a combined placement preview.

Run the mock regression suite with `python -m unittest discover -s apps/cathlab_demo/tests -p test_cine_mock.py`. With the server running, run the handoff smoke checks with `python apps/cathlab_demo/cine_package/validation/validate_package.py --smoke --base-url http://127.0.0.1:8766`. The handoff checker writes a validation report to its own directory.

### Live analysis mode

Serve CathLab and the real `/api/v1` service on the same HTTPS origin. Point the gateway's frontend routes at CathLab and its API and sign-in routes at the existing backend and identity provider.

```powershell
$env:CATHLAB_PUBLIC_HOST = 'cine-staging.example.org'
$env:CATHLAB_SIGN_IN_URL = '/sign-in'
python -m apps.cathlab_demo.cine --live --port 8766
```

- Replace the example hostname and sign-in path with the staging gateway's values. `CATHLAB_SIGN_IN_URL` may also be an HTTPS sign-in URL. The UI adds the current path and query as `return_to` on a 401 response.
- Route `/`, `/assets/*`, `/demo-config`, and optionally `/contract.yaml` to the CathLab listener. Route `/api/v1/*` and the sign-in and callback paths to their respective services. The backend should return JSON, including on authorization failures. The gateway issues or passes through the `session` cookie defined in the frozen API. The browser sends the cookie on same-origin requests.
- Verify `/api/v1/health` and `/api/v1/me` against the gateway, then run the case, pre-check, extraction, analysis, simulation and report workflow with an approved de-identified DICOM cine. Check the browser returns to the same case URL after session expiry.

Live mode serves the frontend and configuration. If `/api/v1` reaches the frontend listener, it reports a routing error. The package supplies the contract and synthetic fixtures. The analysis service, staging gateway, identity provider and validation study are separate inputs.

## Local geometric prototype

The geometric prototype reviews a DICOM angiogram, traces a coronary vessel, and compares its image-based narrowing profile with an illustrative virtual stent scenario.

From the repository root with Python 3.10 or newer:

```powershell
python -m pip install -r apps/cathlab_demo/requirements.txt
python -m apps.cathlab_demo
```

Open [CathLab](http://127.0.0.1:8765/). Use `--port 8766` if port 8765 is already in use.

1. The app opens a public X-ray angiogram with a hand-traced LAD overlay. Use **Hide trace** to inspect the image and **Show trace** to restore the overlay. Hover over the graph to find the corresponding point on the angiogram. Use **Examples → Synthetic example** to switch back to the pre-traced synthetic case.
2. Upload up to eight de-identified grayscale DICOM files at a time. The app shortlists up to two using contrast and image detail. For a cine file it ranks up to five sampled frames and opens the highest-scoring one. Use the frame controls to review the others. The footer includes synthetic single-frame and cine DICOMs for testing the upload path.
3. Click along the center of one vessel. Drag points to refine the path, use **Undo** or **Clear** to correct it, and optionally label the artery. Choose **Bright** if the vessel appears lighter than its surroundings. Confirm the trace to measure the profile. A trace and its results belong to the specific frame where the trace was made.
4. Set a custom span by dragging the sliders, typing the start and end percentages, or picking points on the graph. Select a fixed length to move both endpoints together. Use **Add stent** to place another span on the same vessel, then select a stent to edit its span and target width. Colored bars on the graph correspond to the stents marked on the image. Run the simulation to compare the combined plan with the baseline.

## What the graph shows

The app estimates apparent vessel width from transverse intensity profiles sampled along the trace. Where a single scan has weak contrast, it pools nearby scans over an 8-pixel window, adjusts for background slope and noise, and requires agreement between two groups of scans on both edges. Hollow dots mark estimates from pooled scans.

If a short interior segment still lacks width measurements, the app searches for both walls between neighboring edge measurements. It scores local intensity gradients and uses dynamic programming to find the lowest-cost path on each side. The costs favor image-supported edges near the tracked vessel and discourage abrupt movement to a nearby branch. Both paths must have an image-supported candidate at every recovered sample. Purple squares mark these tracked estimates. Hovering over the graph shows the corresponding edge locations on the angiogram. The app limits the search to runs of at most five samples with no more than 26 image pixels between their anchors.

The 80th percentile of the single-scan and pooled widths provides the within-trace reference. Narrowing is 100 × max(0, 1 − apparent width / reference width). The profile needs at least 61 supported points out of 101, and a simulation needs edge measurements at 75% or more of the span samples. These are demo coverage checks. Select **Edge details** to see the estimate markers and shaded gaps where the app could not measure both edges.

Dashed guides connect the measured points on either side of a gap of up to three samples. The shaded area remains unmeasured, with no width values for hover readouts, summaries or simulations. Longer gaps and gaps at the ends of a trace stay open.

The simulated curve uses the same narrowing metric and reference. At measurable points inside a span, the app raises the apparent width toward that stent's selected percentage of the reference and blends the change at both ends. Overlapping spans use the largest local widening from the original width, independently of stent order. Each span must pass the same edge-coverage check. The graph shows the baseline along the full trace and the simulated curve within the stent spans. Position and span are measured as fractions of the 2-D trace, with span length also shown in image pixels.

### Edge tracking references

- Perpendicular intensity profiles and minimum-cost edge detection informed the search along the manual trace. [*A deterministic approach to automated stenosis quantification*, 1999](https://pubmed.ncbi.nlm.nih.gov/10559828/).
- The wall tracker adapts the idea of dynamic programming over coronary edge candidates to short, anchored segments in one frame. [Zifan and Liatsis, *Patient-Specific Computational Models of Coronary Arteries Using Monoplane X-Ray Angiograms*, 2016](https://doi.org/10.1155/2016/2695962).
- This demo measures one traced vessel. Dedicated bifurcation QCA analyzes both daughter branches and their junction geometry, which requires a separate workflow and validation. [Reiber et al., *QCA, IVUS and OCT in interventional cardiology in 2011*](https://pmc.ncbi.nlm.nih.gov/articles/PMC3839131/).

The included edge tests use synthetic images with known wall positions, nearby vessel contrast, and regions with no visible vessel. Run them with `node --test apps/cathlab_demo/tests/profile.test.mjs`. The public LAD example has no annotated ground-truth widths.

## Demo boundaries

Use the built-in examples or de-identified inputs. The app serves its assets locally, binds to loopback, and processes uploads in memory. The browser holds selected files and trace state for the session. Reloading the page clears that state. The preview omits DICOM metadata, while any text burned into pixels remains visible.

The upload limit is 32 MiB per file, with 8- or 16-bit grayscale images between 32 and 2048 pixels per dimension and up to 300 frames. Uncompressed DICOM is the supported baseline. Compressed transfers depend on installed pixel decoders and a decoding failure prompts for an uncompressed export.

The demo uses manual artery labeling and frame-specific traces. It provides image-width measurements and illustrative geometric changes only. Device sizing, automatic vessel identification, cross-frame tracking, QFR, pressure, flow and clinical treatment prediction require separate development and validation.

## Public angiogram credit

The bundled single-frame JPEG is [High degree stenosis in proximal LAD.jpg by 6129bm, Wikimedia Commons](https://commons.wikimedia.org/wiki/File:High_degree_stenosis_in_proximal_LAD.jpg), licensed under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The copy in `apps/cathlab_demo/samples/public-lad.jpg` is unchanged. The app's displayed version applies a grayscale contrast stretch and draws a hand-marked trace as a separate overlay. The display adaptation is shared under the same license. The JPEG does not provide acquisition metadata or a verified measurement scale.


## Local authenticated workstation (M4)

The actual CathLab workstation is served at [127.0.0.1:8443](http://127.0.0.1:8443/) through the local OIDC/session gateway. Click **Sign in** and use the existing local Keycloak operator account. This profile supports read-only synthetic image/extraction review; unsupported clinical mutations and acquisition-unverified physiology/reports stay disabled. The unchanged standalone mock remains a separate regression fixture. See [M4 acceptance/startup instructions](docs/AUTH_M4_ACCEPTANCE.md), [M3 boundary evidence](docs/AUTH_M3_ACCEPTANCE.md) and [gateway components](apps/auth_gateway/README.md). No production/clinical approval or M5 implementation is implied.
