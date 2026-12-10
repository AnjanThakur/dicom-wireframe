# scenario_05_stage_a_tic_failed: Stage A hard stop: RECON.TIC_FAILED

Contrast transit extraction fails inside the authoritative Stage A. The job FAILS with hard_stop severity. Stage B never exists — note there is no stage_b fixture in this scenario. UI must not offer retry; remediation copy guides toward a different acquisition.

Replay the numbered JSON files in order to simulate time passing.
