"""Regression checks for the fixture-backed Cine Physiology integration."""

import asyncio
import copy
import json
import unittest
from unittest.mock import patch

from apps.cathlab_demo.cine_package.mock_server import main as mock


CASE = "case-0001"
SERIES = "ser-0001"
SELECTION = mock.fixture("oracle_spline_single", "vessel_selection_reference.json")


class CineMockTests(unittest.TestCase):
    def setUp(self):
        mock.reset_mock_state()
        timelines = patch.dict(mock.TIMELINE, {kind: (0, 0) for kind in mock.TIMELINE})
        timelines.start()
        self.addCleanup(timelines.stop)

    def stage(self, kind, case=CASE):
        return mock.submit_job(case, {"type": kind, "series_id": SERIES})

    def assert_error(self, response, status, code):
        self.assertEqual(response.status_code, status)
        self.assertEqual(json.loads(response.body)["error"]["code"], code)

    def test_upload_check_select_extract_analyze_and_report(self):
        case = mock.create_case({"label": "Teaching case"})["case_id"]
        series = asyncio.run(mock.upload_series(case, None))
        self.assertEqual(series["n_frames"], 87)
        self.assertEqual(mock.get_case(case)["derived_status"], "needs_precheck")
        self.assertEqual(mock.precheck(case, SERIES)["status"], "Complete")
        self.assertEqual(mock.get_case(case)["series"][0]["precheck_status"], "passed")
        self.assertEqual(mock.get_frame(case, SERIES, 16).media_type, "image/png")
        selected = mock.vessel_selection(case, SERIES, SELECTION)
        self.assertEqual(selected["vessel_seeds"], SELECTION["vessel_seeds"])
        self.assertEqual(self.stage("stage_a", case)["status"], "Complete")
        data = mock.extraction(case)
        self.assertEqual(len(data["vessel_geometry_display"]["centerline_px"]), 200)
        self.assertEqual(len(data["transit_display"]["samples"]), 19)
        self.assertEqual(self.stage("stage_b", case)["outcome"]["status"], "success")
        report = mock.report(case)
        self.assertEqual(report["analysis_version"], selected["analysis_version"])
        self.assertEqual(len(report["results"]["curve"]["delta_p"]), 200)
        self.assertIn("input_hashes", report["provenance"])

    def test_s1_fixture_is_used(self):
        mock.reset_mock_state("happy_s1")
        self.stage("stage_b")
        expected = mock.fixture("scenario_02_happy_s1", "05_results_200.json")
        baseline = mock.results(CASE)["curve"]
        self.assertEqual(baseline, expected["curve"])
        landing = expected["landing_interval"]
        mock.virtual_stent(CASE, {**landing, "stent_diameter_mm": 3.0})
        simulated = mock.list_virtual_stents(CASE)["virtual_stents"][0]["simulated_curve"]
        self.assertEqual(simulated["arc_length_mm"], baseline["arc_length_mm"])

    def test_advisory_prechecks(self):
        for mode, code in [("precheck_low_fps", "PRECHECK.LOW_FPS"), ("precheck_motion", "PRECHECK.MOTION_DETECTED")]:
            with self.subTest(mode=mode):
                mock.reset_mock_state(mode)
                job = mock.precheck(CASE, SERIES)
                self.assertEqual(job["status"], "Complete")
                self.assertEqual(job["reasons"][0]["code"], code)
                self.assertEqual(mock.get_case(CASE)["series"][0]["precheck_status"], "passed_with_warnings")
                self.assertTrue(mock.vessel_selection(CASE, SERIES, SELECTION)["accepted"])

    def test_terminal_failures(self):
        scenarios = [
            ("stage_a_tic_failed", "stage_a", "RECON.TIC_FAILED"),
            ("stage_a_diameter_failed", "stage_a", "RECON.DIAMETER_EXTRACTION_FAILED"),
            ("inversion_failed", "stage_b", "FUSION.INVERSION_FAILED"),
            ("hashgate_failure", "stage_a", "PERSIST.STARTUP_HASH_MISMATCH"),
            ("system_timeout", "stage_b", "SYSTEM.JOB_TIMEOUT"),
        ]
        for mode, stage, code in scenarios:
            with self.subTest(mode=mode):
                mock.reset_mock_state(mode)
                if stage == "stage_a":
                    mock.precheck(CASE, SERIES)
                failure = self.stage(stage)
                self.assertEqual(failure["status"], "Failed")
                self.assertEqual(failure["reasons"][0]["code"], code)
                self.assert_error(mock.results(CASE), 409, "STATE.NO_ANALYSIS")

    def test_neutral_no_call_and_partial_results_survive_export(self):
        for mode, outcome in [("no_call", "success"), ("partial_result", "partial")]:
            with self.subTest(mode=mode):
                mock.reset_mock_state(mode)
                job = self.stage("stage_b")
                data = mock.results(CASE)
                evaluated = mock.landing_zone(CASE, {"proximal_arc_mm": 26, "distal_arc_mm": 42})
                self.assertEqual(mock.report(CASE)["results"], data)
                self.assertEqual(job["outcome"]["status"], outcome)
                if mode == "no_call":
                    self.assertEqual(evaluated["residual"]["category"], "no_call")
                else:
                    self.assertIsNone(evaluated["envelope"])

    def test_queue_idempotence_and_cancel(self):
        mock.get_case(CASE)  # Complete the seeded extraction before holding new jobs in queue.
        with patch.dict(mock.TIMELINE, {"stage_b": (60, 60)}):
            job = self.stage("stage_b")
            self.assertEqual(job["status"], "Queued")
            duplicate = self.stage("stage_b")
            self.assertEqual(json.loads(duplicate.body)["job_id"], job["job_id"])
            self.assertEqual(mock.cancel_job(job["job_id"])["status"], "Cancelled")
            self.assertEqual(mock.get_job(job["job_id"])["status"], "Cancelled")

    def test_service_unavailable(self):
        mock.reset_mock_state("system_down")
        self.assertFalse(mock.health()["compute_available"])
        self.assert_error(self.stage("stage_b"), 503, "SYSTEM.WORKSTATION_UNAVAILABLE")

    def test_virtual_records_are_per_request_and_publish_on_completion(self):
        self.stage("stage_b")
        params = {"proximal_arc_mm": 26, "distal_arc_mm": 42, "stent_diameter_mm": 3.0}
        with patch.dict(mock.TIMELINE, {"stage_v": (20, 20)}):
            self.assertEqual(mock.virtual_stent(CASE, params)["status"], "Queued")
            self.assertEqual(mock.list_virtual_stents(CASE)["virtual_stents"], [])
        for diameter in (3.5, 4):
            self.assertEqual(mock.virtual_stent(CASE, {**params, "stent_diameter_mm": diameter})["status"], "Complete")
        records = mock.list_virtual_stents(CASE)["virtual_stents"]
        self.assertEqual(len({item["virtual_stent_id"] for item in records}), 3)
        self.assertTrue(all(item["labeled_simulated"] for item in records))
        self.assertEqual(records[0]["params"]["stent_diameter_mm"], 4)

    def test_landing_zone_feedback(self):
        self.stage("stage_b")
        covered = mock.landing_zone(CASE, {"proximal_arc_mm": 26, "distal_arc_mm": 42})
        missed = mock.landing_zone(CASE, {"proximal_arc_mm": 31, "distal_arc_mm": 35})
        self.assertTrue(covered["interval"]["clears_focal"])
        self.assertFalse(missed["interval"]["clears_focal"])
        self.assertEqual(missed["notices"][0]["code"], "EVAL.INTERVAL_DOES_NOT_CLEAR")

    def test_invalid_selection_and_version_gate(self):
        self.stage("stage_b")
        fewer = {**SELECTION, "vessel_seeds": []}
        invalid = copy.deepcopy(SELECTION)
        invalid["vessel_seeds"][0]["x_px"] = 600
        self.assert_error(mock.vessel_selection(CASE, SERIES, fewer), 422, "VALIDATION.SEEDS_TOO_FEW")
        self.assert_error(mock.vessel_selection(CASE, SERIES, invalid), 422, "VALIDATION.SEED_OUT_OF_BOUNDS")
        self.assertEqual(mock.vessel_selection(CASE, SERIES, SELECTION)["analysis_version"], 2)
        self.assert_error(mock.results(CASE, version=1), 409, "STATE.NO_ANALYSIS")
        self.assert_error(self.stage("stage_b"), 409, "STATE.ORDERING_VIOLATION")
        self.assertEqual(mock.list_virtual_stents(CASE)["virtual_stents"], [])


if __name__ == "__main__":
    unittest.main()
