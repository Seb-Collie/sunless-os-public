#!/usr/bin/env python3
"""Opt-in writer for owner-local external activity observations (external-activity.json).

This file is separate from the ledger state.json. Orchestrators (Grok Build SDK,
Grok Bot reporters) call it explicitly; Sunless only reads a sanitized snapshot.

Files live only under ``<ledger>/.external-activity/`` (mode 0700). The ledger root
may be owner-writable group/other non-writable (e.g. 0755); it is never chmodded here.

Invocation::

    python3 sunless-os/bridge/external_activity.py --store /path/to/.sunless write \\
        --source sdk \\
        --task-id build-abc123 \\
        --label "Refactor module" \\
        --state running \\
        --heartbeat

    python3 sunless-os/bridge/external_activity.py --store /path/to/.sunless write \\
        --source grok-bot \\
        --task-id issue-42 \\
        --label "CI status" \\
        --state completed

Optional ``--observed-at`` accepts a UTC ISO-8601 timestamp when the caller already
observed the event; it must not be far in the future or ancient.

States: queued, running, completed, failed, cancelled.
"""
from __future__ import annotations

import argparse
import datetime as dt
import errno
import fcntl
import json
import os
import re
import stat
import sys
from pathlib import Path
from typing import Any

VERSION = 1
ACTIVITY_DIR_NAME = ".external-activity"
FILENAME = "external-activity.json"
LOCK_NAME = ".external-activity.lock"
ACTIVITY_DIR_MODE = 0o700
MAX_OBSERVATIONS = 32
MAX_LABEL = 120
MAX_TASK_ID = 200
MAX_FILE_BYTES = 256_000
FUTURE_SKEW = dt.timedelta(minutes=5)
PAST_SKEW = dt.timedelta(days=7)

SOURCES = frozenset({"sdk", "grok-bot"})
STATES = frozenset({"queued", "running", "completed", "failed", "cancelled"})
TERMINAL_STATES = frozenset({"completed", "failed", "cancelled"})

UNSAFE_LABEL = re.compile(
    r"(https?://|www\.|@\w|password|api[_-]?key|secret|token\s*=|-----BEGIN)",
    re.IGNORECASE,
)
TASK_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$")

_O_DIRECTORY = getattr(os, "O_DIRECTORY", 0)
_OPEN_DIR_FLAGS = os.O_RDONLY | os.O_NOFOLLOW | _O_DIRECTORY


def _utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _parse_instant(value: str) -> dt.datetime:
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    parsed = dt.datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def _format_instant(moment: dt.datetime) -> str:
    text = moment.astimezone(dt.timezone.utc).isoformat()
    if text.endswith("+00:00"):
        return text[:-6] + "Z"
    return text


def _safe_observed_at(raw: str | None) -> str:
    now = _utc_now()
    if raw is None:
        return _format_instant(now)
    try:
        moment = _parse_instant(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError("observed-at must be UTC ISO-8601") from exc
    if moment > now + FUTURE_SKEW:
        raise ValueError("observed-at is too far in the future")
    if moment < now - PAST_SKEW:
        raise ValueError("observed-at is too far in the past")
    return _format_instant(moment)


def _validate_label(label: str) -> str:
    cleaned = " ".join(label.split())
    if not cleaned:
        raise ValueError("label must be non-empty")
    if len(cleaned) > MAX_LABEL:
        raise ValueError(f"label must be at most {MAX_LABEL} characters")
    if UNSAFE_LABEL.search(cleaned):
        raise ValueError("label contains disallowed content")
    return cleaned


def _validate_task_id(task_id: str) -> str:
    if not task_id or len(task_id) > MAX_TASK_ID or not TASK_ID_RE.match(task_id):
        raise ValueError("task-id must be 1-200 characters of [A-Za-z0-9._:-]")
    return task_id


def _validate_source(source: str) -> str:
    if source not in SOURCES:
        raise ValueError("source must be sdk or grok-bot")
    return source


def _validate_state(state: str) -> str:
    if state not in STATES:
        raise ValueError("state must be one of: " + ", ".join(sorted(STATES)))
    return state


def _fstat_dir(fd: int) -> os.stat_result:
    st = os.fstat(fd)
    if not stat.S_ISDIR(st.st_mode):
        raise ValueError("expected a directory")
    return st


def _assert_owned_not_symlink(st: os.stat_result, *, what: str) -> None:
    if st.st_uid != os.getuid():
        raise ValueError(f"{what} must be owned by the current user")


def _assert_safe_ledger_dir_fd(fd: int) -> None:
    st = _fstat_dir(fd)
    _assert_owned_not_symlink(st, what="store")
    if st.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
        raise ValueError("store must not be group- or world-writable")


def _assert_activity_dir_fd(fd: int) -> None:
    st = _fstat_dir(fd)
    _assert_owned_not_symlink(st, what="external activity directory")
    if (st.st_mode & 0o777) != ACTIVITY_DIR_MODE:
        raise ValueError("external activity directory must be mode 0700")


def _open_ledger_dir(store: Path) -> int:
    if store.is_symlink():
        raise ValueError("store must not be a symbolic link")
    try:
        return os.open(store, _OPEN_DIR_FLAGS)
    except OSError as exc:
        raise ValueError("store must be an existing directory") from exc


def _ensure_activity_dir_fd(ledger_fd: int) -> int:
    _assert_safe_ledger_dir_fd(ledger_fd)
    try:
        activity_fd = os.open(
            ACTIVITY_DIR_NAME,
            _OPEN_DIR_FLAGS,
            dir_fd=ledger_fd,
        )
    except FileNotFoundError:
        try:
            os.mkdir(ACTIVITY_DIR_NAME, ACTIVITY_DIR_MODE, dir_fd=ledger_fd)
        except FileExistsError:
            pass
        except OSError as exc:
            raise ValueError("could not create external activity directory") from exc
        try:
            activity_fd = os.open(
                ACTIVITY_DIR_NAME,
                _OPEN_DIR_FLAGS,
                dir_fd=ledger_fd,
            )
        except OSError as exc:
            raise ValueError("could not open external activity directory") from exc
    try:
        _assert_activity_dir_fd(activity_fd)
    except ValueError:
        os.close(activity_fd)
        raise
    return activity_fd


def _assert_regular_sidecar_fd(fd: int) -> os.stat_result:
    st = os.fstat(fd)
    if not stat.S_ISREG(st.st_mode):
        raise ValueError("external activity path must be a regular file")
    if st.st_nlink != 1:
        raise ValueError("external activity path must not be hard-linked")
    if (st.st_mode & 0o777) != 0o600:
        raise ValueError("external activity file must be mode 0600")
    if st.st_uid != os.getuid():
        raise ValueError("external activity file must be owned by the current user")
    return st


def _ensure_store(store: Path) -> tuple[int, int]:
    store = store.expanduser()
    ledger_fd = _open_ledger_dir(store)
    try:
        activity_fd = _ensure_activity_dir_fd(ledger_fd)
    except Exception:
        os.close(ledger_fd)
        raise
    return ledger_fd, activity_fd


def _open_existing_sidecar_at(activity_fd: int, name: str) -> tuple[int | None, os.stat_result | None]:
    try:
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=activity_fd)
    except FileNotFoundError:
        return None, None
    except OSError as exc:
        raise ValueError("could not open external activity file") from exc
    try:
        st = _assert_regular_sidecar_fd(fd)
        return fd, st
    except ValueError:
        os.close(fd)
        raise


def _bounded_read_json(fd: int, st: os.stat_result) -> dict[str, Any]:
    if st.st_size > MAX_FILE_BYTES:
        raise ValueError("external activity file is too large")
    cap = min(int(st.st_size), MAX_FILE_BYTES) + 1
    chunks: list[bytes] = []
    total = 0
    while total < cap:
        try:
            piece = os.read(fd, cap - total)
        except OSError as exc:
            if exc.errno in (errno.EAGAIN, errno.EWOULDBLOCK):
                break
            raise ValueError("could not read external activity file") from exc
        if not piece:
            break
        chunks.append(piece)
        total += len(piece)
    if total > MAX_FILE_BYTES:
        raise ValueError("external activity file is too large")
    try:
        data = json.loads(b"".join(chunks).decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid external activity document") from exc
    if not isinstance(data, dict):
        raise ValueError("invalid external activity document")
    version = data.get("version")
    if isinstance(version, bool) or version != VERSION:
        raise ValueError("invalid external activity document")
    observations = data.get("observations")
    if not isinstance(observations, list):
        raise ValueError("invalid observations list")
    return {"version": VERSION, "observations": observations}


def _load_document_fd(activity_fd: int) -> dict[str, Any]:
    fd, st = _open_existing_sidecar_at(activity_fd, FILENAME)
    if fd is None or st is None:
        return {"version": VERSION, "observations": []}
    try:
        return _bounded_read_json(fd, st)
    finally:
        os.close(fd)


def _load_document(path: Path) -> dict[str, Any]:
    """Load via validated store path (used by tests and direct path callers)."""
    if path.is_symlink():
        raise ValueError("refusing symbolic link: " + str(path))
    if path.parent.name != ACTIVITY_DIR_NAME:
        raise ValueError("external activity path must live under .external-activity")
    store = path.parent.parent
    if not path.exists():
        ledger_fd, activity_fd = _ensure_store(store)
        try:
            return {"version": VERSION, "observations": []}
        finally:
            os.close(activity_fd)
            os.close(ledger_fd)
    if not path.is_file():
        raise ValueError("external activity path must be a regular file")
    ledger_fd, activity_fd = _ensure_store(store)
    try:
        return _load_document_fd(activity_fd)
    finally:
        os.close(activity_fd)
        os.close(ledger_fd)


def _obs_key(entry: dict[str, Any]) -> str:
    source = entry.get("source")
    task_id = entry.get("taskId")
    if not isinstance(source, str) or not isinstance(task_id, str):
        return ""
    return source + "\0" + task_id


def _sanitize_entry(entry: Any) -> dict[str, Any] | None:
    if not isinstance(entry, dict):
        return None
    source_raw = entry.get("source")
    task_raw = entry.get("taskId")
    label_raw = entry.get("label")
    state_raw = entry.get("state")
    observed_raw = entry.get("observedAt")
    if not isinstance(source_raw, str):
        return None
    if not isinstance(task_raw, str):
        return None
    if not isinstance(label_raw, str):
        return None
    if not isinstance(state_raw, str):
        return None
    if not isinstance(observed_raw, str):
        return None
    try:
        source = _validate_source(source_raw)
        task_id = _validate_task_id(task_raw)
        label = _validate_label(label_raw)
        state = _validate_state(state_raw)
        observed_at = _safe_observed_at(observed_raw)
    except ValueError:
        return None
    out: dict[str, Any] = {
        "source": source,
        "taskId": task_id,
        "label": label,
        "state": state,
        "observedAt": observed_at,
    }
    heartbeat = entry.get("heartbeatAt")
    if heartbeat is not None:
        if not isinstance(heartbeat, str):
            return out
        try:
            heartbeat_at = _safe_observed_at(heartbeat)
        except ValueError:
            return out
        if _parse_instant(heartbeat_at) > _utc_now() + FUTURE_SKEW:
            return out
        out["heartbeatAt"] = heartbeat_at
    return out


def _instant_key(value: str) -> tuple[int, int]:
    parsed = _parse_instant(value)
    return parsed.timestamp(), parsed.microsecond


def _observation_rank(entry: dict[str, Any]) -> tuple[tuple[int, int], tuple[int, int]]:
    heartbeat = entry.get("heartbeatAt")
    hb_rank = _instant_key(heartbeat) if isinstance(heartbeat, str) else (0, 0)
    return _instant_key(entry["observedAt"]), hb_rank


def _merge_observations(
    existing: list[dict[str, Any]],
    incoming: dict[str, Any],
) -> list[dict[str, Any]]:
    by_key: dict[str, dict[str, Any]] = {}
    for raw in existing:
        clean = _sanitize_entry(raw)
        if clean is None:
            continue
        key = _obs_key(clean)
        if not key:
            continue
        prev = by_key.get(key)
        if prev is None or _observation_rank(clean) >= _observation_rank(prev):
            by_key[key] = clean
    key = _obs_key(incoming)
    prev = by_key.get(key)
    if prev is not None:
        if _observation_rank(incoming) < _observation_rank(prev):
            return _bounded(list(by_key.values()))
        if prev["state"] in TERMINAL_STATES and incoming["state"] not in TERMINAL_STATES:
            return _bounded(list(by_key.values()))
    by_key[key] = incoming
    return _bounded(list(by_key.values()))


def _bounded(observations: list[dict[str, Any]]) -> list[dict[str, Any]]:
    observations.sort(key=lambda item: _instant_key(item["observedAt"]), reverse=True)
    return observations[:MAX_OBSERVATIONS]


def _open_lock_file(activity_fd: int) -> int:
    try:
        fd = os.open(
            LOCK_NAME,
            os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK,
            0o600,
            dir_fd=activity_fd,
        )
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise ValueError("external activity lock must not be a symbolic link") from exc
        raise
    try:
        _assert_regular_sidecar_fd(fd)
    except ValueError:
        os.close(fd)
        raise
    return fd


def _atomic_write(activity_fd: int, document: dict[str, Any]) -> None:
    import uuid

    tmp_name = f".external-activity.{uuid.uuid4().hex}.tmp"
    tmp_fd = os.open(
        tmp_name,
        os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
        0o600,
        dir_fd=activity_fd,
    )
    try:
        with os.fdopen(tmp_fd, "w", encoding="utf-8") as stream:
            json.dump(document, stream, separators=(",", ":"), sort_keys=True)
            stream.write("\n")
    except Exception:
        try:
            os.unlink(tmp_name, dir_fd=activity_fd)
        except OSError:
            pass
        raise
    try:
        os.replace(tmp_name, FILENAME, src_dir_fd=activity_fd, dst_dir_fd=activity_fd)
    except OSError:
        try:
            os.unlink(tmp_name, dir_fd=activity_fd)
        except OSError:
            pass
        raise
    verify_fd = os.open(
        FILENAME,
        os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK,
        dir_fd=activity_fd,
    )
    try:
        _assert_regular_sidecar_fd(verify_fd)
    finally:
        os.close(verify_fd)


def write_observation(
    store: Path,
    *,
    source: str,
    task_id: str,
    label: str,
    state: str,
    observed_at: str | None = None,
    heartbeat: bool = False,
) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "source": _validate_source(source),
        "taskId": _validate_task_id(task_id),
        "label": _validate_label(label),
        "state": _validate_state(state),
        "observedAt": _safe_observed_at(observed_at),
    }
    now = _format_instant(_utc_now())
    if heartbeat:
        if entry["source"] != "sdk":
            raise ValueError("heartbeat applies only to sdk observations")
        if entry["state"] != "running":
            raise ValueError("heartbeat applies only while state is running")
        entry["heartbeatAt"] = now
    ledger_fd, activity_fd = _ensure_store(store)
    try:
        lock_fd = _open_lock_file(activity_fd)
        merged: list[dict[str, Any]]
        try:
            with os.fdopen(lock_fd, "a", encoding="utf-8") as lock_stream:
                fcntl.flock(lock_stream, fcntl.LOCK_EX)
                document = _load_document_fd(activity_fd)
                observations = document["observations"]
                merged = _merge_observations(observations, entry)
                document = {"version": VERSION, "observations": merged}
                _atomic_write(activity_fd, document)
        finally:
            try:
                os.close(lock_fd)
            except OSError:
                pass
    finally:
        os.close(activity_fd)
        os.close(ledger_fd)
    obs_key = _obs_key(entry)
    stored = next((item for item in merged if _obs_key(item) == obs_key), entry)
    return stored


def cmd_write(args: argparse.Namespace) -> int:
    try:
        entry = write_observation(
            args.store,
            source=args.source,
            task_id=args.task_id,
            label=args.label,
            state=args.state,
            observed_at=args.observed_at,
            heartbeat=args.heartbeat,
        )
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except OSError as exc:
        if exc.errno in (errno.EPERM, errno.EACCES):
            print("could not write external activity file", file=sys.stderr)
        else:
            print(str(exc), file=sys.stderr)
        return 1
    json.dump({"ok": True, "observation": entry}, sys.stdout)
    sys.stdout.write("\n")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--store", type=Path, required=True, help="Ledger store directory (same parent as state.json)")
    sub = parser.add_subparsers(dest="command", required=True)
    write = sub.add_parser("write", help="Record or update one observation")
    write.add_argument("--source", required=True, choices=sorted(SOURCES))
    write.add_argument("--task-id", required=True)
    write.add_argument("--label", required=True)
    write.add_argument("--state", required=True, choices=sorted(STATES))
    write.add_argument("--observed-at", default=None, help="UTC ISO-8601 observation time (default: now)")
    write.add_argument(
        "--heartbeat",
        action="store_true",
        help="For sdk+running only: set heartbeatAt to now",
    )
    write.set_defaults(func=cmd_write)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())