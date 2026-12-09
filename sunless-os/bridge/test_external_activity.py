#!/usr/bin/env python3
import datetime as dt
import json
import os
import shutil
import stat
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import external_activity as ea

_FROZEN_UTC = dt.datetime(2025, 1, 1, 15, 0, 0, tzinfo=dt.timezone.utc)


class ExternalActivityBridgeTests(unittest.TestCase):
    def setUp(self):
        self._utc_patcher = patch.object(ea, '_utc_now', return_value=_FROZEN_UTC)
        self._utc_patcher.start()
        self.addCleanup(self._utc_patcher.stop)

    def _store(self, *, ledger_mode: int = 0o755) -> Path:
        root = Path(tempfile.mkdtemp(prefix="sunless-test-ea-"))
        self.addCleanup(lambda: shutil.rmtree(root, ignore_errors=True))
        os.chmod(root, ledger_mode)
        return root

    def _sidecar(self, store: Path) -> Path:
        return store / ea.ACTIVITY_DIR_NAME / ea.FILENAME

    def _write(self, store: Path, **kwargs):
        parser = ea.build_parser()
        args = parser.parse_args(
            [
                "--store",
                str(store),
                "write",
                "--source",
                kwargs.get("source", "sdk"),
                "--task-id",
                kwargs["task_id"],
                "--label",
                kwargs.get("label", "Test label"),
                "--state",
                kwargs.get("state", "running"),
            ]
            + (["--observed-at", kwargs["observed_at"]] if "observed_at" in kwargs else [])
            + (["--heartbeat"] if kwargs.get("heartbeat") else []),
        )
        return args.func(args)

    def test_monotonic_observation_advance(self):
        store = self._store()
        self.assertEqual(self._write(store, task_id="t1", state="queued", observed_at="2025-01-01T10:00:00.000Z"), 0)
        self.assertEqual(self._write(store, task_id="t1", state="running", observed_at="2025-01-01T10:00:01.000Z"), 0)
        doc = json.loads(self._sidecar(store).read_text(encoding="utf-8"))
        states = [item["state"] for item in doc["observations"]]
        self.assertEqual(states, ["running"])

    def test_older_observation_ignored(self):
        store = self._store()
        self._write(store, task_id="t2", state="completed", observed_at="2025-01-01T12:00:00.000Z")
        self._write(store, task_id="t2", state="running", observed_at="2025-01-01T11:00:00.000Z")
        doc = json.loads(self._sidecar(store).read_text(encoding="utf-8"))
        self.assertEqual(doc["observations"][0]["state"], "completed")

    def test_terminal_not_reverted_by_late_heartbeat(self):
        store = self._store()
        self._write(store, task_id="t3", state="completed", observed_at="2025-01-01T12:00:00.000Z")
        self._write(
            store,
            task_id="t3",
            state="running",
            observed_at="2025-01-01T12:00:05.000Z",
            heartbeat=True,
        )
        doc = json.loads(self._sidecar(store).read_text(encoding="utf-8"))
        self.assertEqual(doc["observations"][0]["state"], "completed")

    def test_owner_0755_root_with_private_child(self):
        store = self._store(ledger_mode=0o755)
        self.assertEqual(self._write(store, task_id="wide-root", state="running"), 0)
        activity = store / ea.ACTIVITY_DIR_NAME
        self.assertTrue(activity.is_dir())
        self.assertEqual(stat.S_IMODE(os.stat(activity).st_mode), 0o700)
        self.assertEqual(stat.S_IMODE(os.stat(store).st_mode), 0o755)

    def test_store_symlink_rejected_before_resolve(self):
        store = self._store()
        link = store / "store-link"
        link.symlink_to(store)
        with self.assertRaises(ValueError):
            ea.write_observation(
                link,
                source="sdk",
                task_id="symlink",
                label="x",
                state="running",
            )

    def test_group_writable_store_rejected(self):
        store = self._store()
        os.chmod(store, 0o775)
        with self.assertRaises(ValueError):
            ea.write_observation(store, source="sdk", task_id="mode", label="x", state="running")

    def test_sidecar_symlink_rejected(self):
        store = self._store()
        ea.write_observation(store, source="sdk", task_id="seed", label="x", state="queued")
        activity = store / ea.ACTIVITY_DIR_NAME
        target = activity / "real.json"
        target.write_text('{"version":1,"observations":[]}\n', encoding="utf-8")
        os.chmod(target, 0o600)
        (activity / ea.FILENAME).unlink()
        (activity / ea.FILENAME).symlink_to(target)
        with self.assertRaises(ValueError):
            ea.write_observation(store, source="sdk", task_id="side", label="x", state="running")

    def test_lock_symlink_rejected(self):
        store = self._store()
        ea.write_observation(store, source="sdk", task_id="seed", label="x", state="queued")
        activity = store / ea.ACTIVITY_DIR_NAME
        real_lock = activity / "real.lock"
        real_lock.write_text("", encoding="utf-8")
        os.chmod(real_lock, 0o600)
        (activity / ea.LOCK_NAME).unlink()
        (activity / ea.LOCK_NAME).symlink_to(real_lock)
        with self.assertRaises(ValueError):
            ea.write_observation(store, source="sdk", task_id="lock", label="x", state="running")
        self.assertEqual(real_lock.read_text(encoding="utf-8"), "")

    def test_fifo_sidecar_rejected(self):
        store = self._store()
        activity = store / ea.ACTIVITY_DIR_NAME
        os.mkdir(activity, 0o700)
        fifo = activity / ea.FILENAME
        os.mkfifo(fifo)
        with self.assertRaises(ValueError):
            ea.write_observation(store, source="sdk", task_id="fifo", label="x", state="running")

    def test_malformed_entry_keys_skipped_not_keyerror(self):
        store = self._store()
        activity = store / ea.ACTIVITY_DIR_NAME
        os.mkdir(activity, 0o700)
        path = activity / ea.FILENAME
        path.write_text(
            json.dumps(
                {
                    "version": 1,
                    "observations": [
                        {"source": "sdk", "taskId": "ok", "label": "fine", "state": "running", "observedAt": "2025-01-01T10:00:00Z"},
                        {"source": "sdk", "label": "missing task"},
                        {"taskId": "x"},
                    ],
                }
            )
            + "\n",
            encoding="utf-8",
        )
        os.chmod(path, 0o600)
        code = self._write(store, task_id="ok", state="running", observed_at="2025-01-01T10:00:01Z")
        self.assertEqual(code, 0)

    def test_boolean_version_rejected(self):
        store = self._store()
        activity = store / ea.ACTIVITY_DIR_NAME
        os.mkdir(activity, 0o700)
        path = activity / ea.FILENAME
        path.write_text(json.dumps({"version": True, "observations": []}) + "\n", encoding="utf-8")
        os.chmod(path, 0o600)
        with self.assertRaises(ValueError):
            ea._load_document(path)

    def test_atomic_write_leaves_mode_without_post_chmod(self):
        store = self._store()
        ea.write_observation(store, source="grok-bot", task_id="m1", label="mode", state="queued")
        mode = stat.S_IMODE(os.stat(self._sidecar(store)).st_mode)
        self.assertEqual(mode, 0o600)


if __name__ == "__main__":
    unittest.main()