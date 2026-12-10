# scenario_01_happy_s0: Happy path, S0 tier — oracle-backed

Full successful chain: upload -> precheck pass -> vessel selection -> stage A -> stage B -> results with `in_stent_focal` residual. The core selection coordinates, geometry, and curve shape in the numbered JSON files are derived from the synthetic oracle `spline_single` fixture. The confidence band and virtual-stent transformations are display-only placeholders, not oracle uncertainty or solver truth.

The live mock server serves the canonical oracle frames from `fixtures/oracle_spline_single/frames/` (`frame_0000.png` through `frame_0086.png`). The small three-digit frame files in this scenario directory are legacy lightweight scrubber examples; new UI work should prefer the live mock server or canonical oracle frame set.

Replay the numbered JSON files in order to simulate time passing.
