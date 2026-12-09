#!/usr/bin/env python3
"""Tests for grok_bot_report offline importer."""
from __future__ import annotations

import datetime as dt
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import grok_bot_report
from external_activity import _load_document


class GrokBotReportTests(unittest.TestCase):
    FROZEN = dt.datetime(2026, 12, 8, 18, 0, 0, tzinfo=dt.timezone.utc)

    def setUp(self) -> None:
        self._grok_now = mock.patch(
            "grok_bot_report._utc_now", return_value=self.FROZEN
        )
        self._grok_now.start()
        self.addCleanup(self._grok_now.stop)
        try:
            import external_activity
        except ImportError:
            return
        self._ea_now = mock.patch(
            "external_activity._utc_now", return_value=self.FROZEN
        )
        self._ea_now.start()
        self.addCleanup(self._ea_now.stop)

    def _store_path(self) -> Path:
        root = tempfile.mkdtemp()
        self.addCleanup(lambda: self._rm_tree(root))
        return Path(root)

    @staticmethod
    def _rm_tree(root: str) -> None:
        for dirpath, dirnames, filenames in os.walk(root, topdown=False):
            for name in filenames:
                os.unlink(os.path.join(dirpath, name))
            for name in dirnames:
                os.rmdir(os.path.join(dirpath, name))
        os.rmdir(root)

    def _activity_file(self, store: Path) -> Path:
        return store / ".external-activity" / "external-activity.json"

    def test_success_writes_grok_bot_observation(self) -> None:
        store = self._store_path()
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "running",
                        "observedAt": "2026-12-08T17:47:00Z",
                    }
                ],
            }
        ).encode()
        count = grok_bot_report.import_grok_bot_reports(
            store, payload, now=self.FROZEN
        )
        self.assertEqual(count, 1)
        doc = _load_document(self._activity_file(store))
        self.assertEqual(len(doc["observations"]), 1)
        obs = doc["observations"][0]
        self.assertEqual(obs["source"], "grok-bot")
        self.assertEqual(obs["taskId"], "SAMPLE-FEED-01")
        self.assertEqual(obs["label"], "Mission FEED-01 status")
        self.assertEqual(obs["state"], "running")
        self.assertEqual(obs["observedAt"], "2026-12-08T17:47:00Z")
        self.assertNotIn("heartbeatAt", obs)

    def test_invalid_input_safe_error_no_sidecar_write(self) -> None:
        store = self._store_path()
        secret_marker = "PRIVATE-ISSUE-BODY-xyzzy-SECRET"
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "running",
                        "observedAt": "2026-12-08T17:47:00Z",
                        "comment": secret_marker,
                    }
                ],
            }
        ).encode()
        with self.assertRaises(ValueError) as ctx:
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertNotIn(secret_marker, str(ctx.exception))
        path = self._activity_file(store)
        self.assertFalse(path.exists())

    def test_replay_preserves_submitted_timestamp_not_sync_time(self) -> None:
        store = self._store_path()
        observed = "2026-12-08T16:00:00Z"
        base = {
            "version": 1,
            "reports": [
                {
                    "missionId": "SAMPLE-NEXT-01",
                    "state": "running",
                    "observedAt": observed,
                }
            ],
        }
        grok_bot_report.import_grok_bot_reports(
            store,
            json.dumps(base).encode(),
            now=self.FROZEN,
        )
        later_sync = self.FROZEN + dt.timedelta(hours=2)
        updated = {
            "version": 1,
            "reports": [
                {
                    "missionId": "SAMPLE-NEXT-01",
                    "state": "completed",
                    "observedAt": "2026-12-08T17:30:00Z",
                }
            ],
        }
        grok_bot_report.import_grok_bot_reports(
            store,
            json.dumps(updated).encode(),
            now=later_sync,
        )
        doc = _load_document(self._activity_file(store))
        obs = next(
            o for o in doc["observations"] if o["taskId"] == "SAMPLE-NEXT-01"
        )
        self.assertEqual(obs["state"], "completed")
        self.assertEqual(obs["observedAt"], "2026-12-08T17:30:00Z")
        self.assertNotEqual(obs["observedAt"], "2026-12-08T20:00:00Z")

    def test_duplicate_mission_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-PILOT-01",
                        "state": "queued",
                        "observedAt": "2026-12-08T17:00:00Z",
                    },
                    {
                        "missionId": "SAMPLE-PILOT-01",
                        "state": "running",
                        "observedAt": "2026-12-08T17:01:00Z",
                    },
                ],
            }
        ).encode()
        with self.assertRaises(ValueError):
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertFalse(self._activity_file(store).exists())

    def test_future_observed_at_rejected(self) -> None:
        store = self._store_path()
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-ROSTER-01",
                        "state": "failed",
                        "observedAt": "2026-12-08T18:30:00Z",
                    }
                ],
            }
        ).encode()
        with self.assertRaises(ValueError) as ctx:
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertEqual(str(ctx.exception), "observedAt must not be in the future")
        self.assertFalse(self._activity_file(store).exists())

    def test_naive_observed_at_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "running",
                        "observedAt": "2026-12-08T17:47:00",
                    }
                ],
            }
        ).encode()
        with self.assertRaises(ValueError):
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertFalse(self._activity_file(store).exists())

    def test_date_only_observed_at_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "running",
                        "observedAt": "2026-12-08",
                    }
                ],
            }
        ).encode()
        with self.assertRaises(ValueError):
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertFalse(self._activity_file(store).exists())

    def test_non_utc_offset_observed_at_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "running",
                        "observedAt": "2026-12-08T17:47:00+05:30",
                    }
                ],
            }
        ).encode()
        with self.assertRaises(ValueError):
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertFalse(self._activity_file(store).exists())

    def test_observed_at_space_separator_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = (
            b'{"version":1,"reports":[{"missionId":"SAMPLE-FEED-01",'
            b'"state":"running","observedAt":"2026-12-08 17:47:00Z"}]}'
        )
        with self.assertRaises(ValueError):
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertFalse(self._activity_file(store).exists())

    def test_duplicate_envelope_json_key_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = b'{"version":1,"version":1,"reports":[]}'
        with self.assertRaises(ValueError) as ctx:
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertEqual(str(ctx.exception), "duplicate JSON key")
        self.assertFalse(self._activity_file(store).exists())

    def test_duplicate_report_json_key_rejected_before_write(self) -> None:
        store = self._store_path()
        payload = (
            b'{"version":1,"reports":[{"missionId":"SAMPLE-FEED-01",'
            b'"state":"running","observedAt":"2026-12-08T17:47:00Z",'
            b'"missionId":"SAMPLE-NEXT-01"}]}'
        )
        with self.assertRaises(ValueError) as ctx:
            grok_bot_report.import_grok_bot_reports(store, payload, now=self.FROZEN)
        self.assertEqual(str(ctx.exception), "duplicate JSON key")
        self.assertFalse(self._activity_file(store).exists())

    def test_oversized_payload_rejected_at_public_import(self) -> None:
        store = self._store_path()
        padding = b"x" * (grok_bot_report.MAX_INPUT_BYTES + 1)
        with self.assertRaises(ValueError) as ctx:
            grok_bot_report.import_grok_bot_reports(store, padding, now=self.FROZEN)
        self.assertEqual(str(ctx.exception), "input exceeds size limit")
        self.assertFalse(self._activity_file(store).exists())

    def test_cli_import_stdout_safe(self) -> None:
        store = self._store_path()
        stdin = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "cancelled",
                        "observedAt": "2026-12-08T17:47:00Z",
                    }
                ],
            }
        ).encode()
        with mock.patch(
            "grok_bot_report._read_stdin_bounded",
            return_value=stdin,
        ):
            with mock.patch("sys.stdout", new_callable=__import__("io").StringIO) as out:
                code = grok_bot_report.main(
                    ["--store", str(store), "import"],
                )
        self.assertEqual(code, 0)
        body = json.loads(out.getvalue())
        self.assertEqual(body, {"ok": True, "written": 1})

    def test_cli_reject_stderr_does_not_echo_input(self) -> None:
        store = self._store_path()
        secret_marker = "PRIVATE-ISSUE-BODY-xyzzy-SECRET"
        payload = json.dumps(
            {
                "version": 1,
                "reports": [
                    {
                        "missionId": "SAMPLE-FEED-01",
                        "state": "running",
                        "observedAt": "2026-12-08T17:47:00Z",
                        "rawComment": secret_marker,
                    }
                ],
            }
        ).encode()
        with mock.patch(
            "grok_bot_report._read_stdin_bounded",
            return_value=payload,
        ):
            with mock.patch("sys.stderr", new_callable=__import__("io").StringIO) as err:
                code = grok_bot_report.main(["--store", str(store), "import"])
        self.assertEqual(code, 1)
        self.assertNotIn(secret_marker, err.getvalue())
        self.assertFalse(self._activity_file(store).exists())


if __name__ == "__main__":
    unittest.main()