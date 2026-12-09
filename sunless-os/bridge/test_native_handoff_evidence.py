import unittest

from native_handoff_evidence import ExpectedSpec, fold_handoff_evidence


def _spec(**overrides):
    base = dict(
        assignment_id="asgn-rolesift-pilot",
        attempt_id="att-1",
        bot_key="bot-native-proof",
        routine_key="routine-rolesift-observe",
        role="read_only_observer",
        expected_source="grok.webhook",
        expected_recipient="owner-test-sink",
        dispatch_not_before=1_700_000_000.0,
        expires_at=1_700_000_600.0,
        reference_now=1_700_000_300.0,
    )
    base.update(overrides)
    return ExpectedSpec(**base)


def _ev(stage: str, ts: float, **extra):
    base = dict(
        evidence_kind="vendor",
        receipt_id=f"{stage}-{int(ts)}",
        event_type=stage,
        source="grok.webhook",
        recipient="owner-test-sink",
        assignment_id="asgn-rolesift-pilot",
        attempt_id="att-1",
        bot_key="bot-native-proof",
        routine_key="routine-rolesift-observe",
        role="read_only_observer",
        observed_at=ts,
    )
    if stage == "http_acceptance":
        base["http_status"] = 200
    if stage == "run_result":
        base["terminal_status"] = "matched"
    base.update(extra)
    return base


class FoldHandoffEvidenceTests(unittest.TestCase):
    def test_complete_matched_chain(self):
        events = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("native_run", 1_700_000_020.0, native_run_id="run-abc"),
            _ev("run_result", 1_700_000_050.0, result_run_id="run-abc"),
        ]
        s = fold_handoff_evidence(_spec(), events)
        self.assertEqual(s.status, "complete")
        self.assertNotIn("run-abc", str(s))
        self.assertIsNone(s.failure_class)

    def test_identical_replay_deduped_still_complete(self):
        chain = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("native_run", 1_700_000_020.0, native_run_id="run-abc"),
            _ev("run_result", 1_700_000_050.0, result_run_id="run-abc"),
        ]
        s = fold_handoff_evidence(_spec(), chain + chain)
        self.assertEqual(s.status, "complete")

    def test_partial_acceptance_only(self):
        s = fold_handoff_evidence(_spec(), [_ev("http_acceptance", 1_700_000_010.0)])
        self.assertEqual(s.status, "partial")
        self.assertEqual(s.highest_stage, "http_acceptance")
        self.assertEqual(s.failure_class, "absent")
        self.assertEqual(s.failure_reason, "awaiting_native_run")

    def test_partial_native_run_no_result(self):
        events = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("native_run", 1_700_000_020.0, native_run_id="run-x"),
        ]
        s = fold_handoff_evidence(_spec(), events)
        self.assertEqual(s.status, "partial")
        self.assertEqual(s.failure_class, "absent")
        self.assertNotIn("run-x", str(s))

    def test_expired_timestamp(self):
        events = [_ev("http_acceptance", 1_700_000_900.0)]
        s = fold_handoff_evidence(_spec(reference_now=1_700_001_000.0), events)
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "expired")

    def test_future_timestamp(self):
        s = fold_handoff_evidence(
            _spec(reference_now=1_700_000_005.0),
            [_ev("http_acceptance", 1_700_000_010.0)],
        )
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "malformed")

    def test_mismatch_bot_key(self):
        ev = _ev("http_acceptance", 1_700_000_010.0, bot_key="other-bot")
        s = fold_handoff_evidence(_spec(), [ev])
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "malformed")

    def test_conflicting_attempt_id(self):
        ev = _ev("http_acceptance", 1_700_000_010.0, attempt_id="att-2")
        s = fold_handoff_evidence(_spec(), [ev])
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "conflict")

    def test_out_of_order_dispatch(self):
        events = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("run_result", 1_700_000_040.0, result_run_id="run-1"),
        ]
        s = fold_handoff_evidence(_spec(), events)
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "order")

    def test_duplicate_stage_conflict(self):
        events = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("http_acceptance", 1_700_000_015.0),
        ]
        s = fold_handoff_evidence(_spec(), events)
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "conflict")

    def test_result_run_id_mismatch(self):
        events = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("native_run", 1_700_000_020.0, native_run_id="run-a"),
            _ev("run_result", 1_700_000_040.0, result_run_id="run-b"),
        ]
        s = fold_handoff_evidence(_spec(), events)
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "conflict")

    def test_spoofed_sdk_evidence_kind(self):
        ev = _ev("http_acceptance", 1_700_000_010.0, evidence_kind="sdk_receipt")
        s = fold_handoff_evidence(_spec(), [ev])
        self.assertEqual(s.status, "rejected")
        self.assertEqual(s.failure_class, "spoof")

    def test_no_events_absent(self):
        s = fold_handoff_evidence(_spec(), [])
        self.assertEqual(s.status, "partial")
        self.assertEqual(s.failure_class, "absent")

    def test_proof_fixture_only_matches_spec(self):
        """Synthetic vendor fixture; does not prove a real native run."""
        events = [
            _ev("http_acceptance", 1_700_000_010.0),
            _ev("native_run", 1_700_000_020.0, native_run_id="run-proof"),
            _ev("run_result", 1_700_000_050.0, result_run_id="run-proof"),
        ]
        s = fold_handoff_evidence(_spec(), events)
        self.assertEqual(s.status, "complete")
        self.assertNotIn("run-proof", str(s.failure_reason or ""))

    def test_malformed_inputs_and_bounds(self):
        for invalid in (None, {}, [None], [True], [_ev("http_acceptance", 1_700_000_010)] * 17):
            with self.subTest(invalid=type(invalid).__name__):
                self.assertEqual(fold_handoff_evidence(_spec(), invalid).status, "rejected")
        for ts in (True, float("nan"), float("inf"), "1700000010", [], 2**5000):
            ev = _ev("http_acceptance", 1_700_000_010, observed_at=ts)
            self.assertEqual(fold_handoff_evidence(_spec(), [ev]).status, "rejected")

    def test_extra_fields_are_not_retained_or_accepted(self):
        ev = _ev("http_acceptance", 1_700_000_010, arbitrary_prompt="PRIVATE")
        response = fold_handoff_evidence(_spec(), [ev])
        self.assertEqual(response.status, "rejected")
        self.assertNotIn("PRIVATE", repr(response))

    def test_same_receipt_id_with_conflicting_content(self):
        ev = _ev("http_acceptance", 1_700_000_010)
        different = dict(ev, observed_at=1_700_000_011)
        self.assertEqual(fold_handoff_evidence(_spec(), [ev, different]).failure_reason,
                         "reused_receipt_id")

    def test_failed_terminal_result_not_labelled_complete(self):
        chain = [_ev("http_acceptance", 1_700_000_010),
                 _ev("native_run", 1_700_000_020, native_run_id="r-test"),
                 _ev("run_result", 1_700_000_030, result_run_id="r-test", terminal_status="failed")]
        response = fold_handoff_evidence(_spec(), chain)
        self.assertEqual(response.status, "failed")
        self.assertNotIn("r-test", repr(response))

    def test_arrival_order_and_deadline(self):
        first = _ev("http_acceptance", 1_700_000_010)
        run = _ev("native_run", 1_700_000_020, native_run_id="r-test")
        self.assertEqual(fold_handoff_evidence(_spec(), [run, first]).failure_class, "order")
        self.assertEqual(fold_handoff_evidence(_spec(), [first, dict(run, observed_at=first["observed_at"])]).failure_class, "order")
        self.assertEqual(fold_handoff_evidence(_spec(reference_now=1_700_000_601), [first, run]).failure_class, "expired")


if __name__ == "__main__":
    unittest.main()