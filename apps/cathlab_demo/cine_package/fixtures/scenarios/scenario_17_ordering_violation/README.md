# scenario_17_ordering_violation: Job ordering violation (submit stage_b early)

stage_b submitted before stage_a completed successfully — server responds 409. The correct UX is that the button is disabled in the first place; this fixture exists so the error path is handled gracefully anyway.

Replay the numbered JSON files in order to simulate time passing.
