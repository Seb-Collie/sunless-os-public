#!/usr/bin/env python3
"""Offline importer for owner-submitted Grok Bot mission status (SAMPLE-FEED-01).

Local status display only. Coordination status must be reviewed outside this
application; this path does not fetch, scrape, or interpret raw issue comments.

The caller is responsible for verifying the report source and claimed
evidence against normalized rows. This importer is not authentication: it records
only explicitly submitted fields as ``grok-bot`` observations in the external
activity sidecar. It does not emit heartbeats and does not control execution.

Input contract (stdin via explicit CLI ``import``)::

    {"version":1,"reports":[{"missionId":"SAMPLE-NEXT-01","state":"running",
      "observedAt":"2026-12-08T17:47:00Z"}]}

Allowlisted mission IDs use static safe labels. States: queued, running, completed,
failed, cancelled. ``observedAt`` must be the original UTC ISO-8601 event instant;
refresh or sync time must never substitute for it.

The full batch is validated before any sidecar writes. Invalid input exits nonzero
with a safe error message and never prints private or raw payload content.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path
from typing import Any

from external_activity import STATES, write_observation

VERSION = 1
MAX_INPUT_BYTES = 32_768
PAST_SKEW = dt.timedelta(days=7)

ENVELOPE_KEYS = frozenset({"version", "reports"})
REPORT_KEYS = frozenset({"missionId", "state", "observedAt"})

MISSION_LABELS: dict[str, str] = {
    "SAMPLE-NEXT-01": "Mission NEXT-01 status",
    "SAMPLE-FEED-01": "Mission FEED-01 status",
    "SAMPLE-ROSTER-01": "Mission ROSTER-01 status",
    "SAMPLE-PILOT-01": "Mission PILOT-01 status",
}
ALLOWED_MISSIONS = frozenset(MISSION_LABELS.keys())

_STRICT_UTC_INSTANT = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|\+00:00)$"
)


def _utc_now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _parse_instant(value: str) -> dt.datetime:
    if not _STRICT_UTC_INSTANT.fullmatch(value):
        raise ValueError("observedAt must be UTC ISO-8601")
    normalized = value[:-1] + "+00:00" if value.endswith("Z") else value
    parsed = dt.datetime.fromisoformat(normalized)
    if parsed.tzinfo is None or parsed.utcoffset() != dt.timedelta(0):
        raise ValueError("observedAt must be UTC ISO-8601")
    return parsed


def _validate_observed_at(raw: str, now: dt.datetime) -> str:
    try:
        moment = _parse_instant(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError("observedAt must be UTC ISO-8601") from exc
    if moment > now:
        raise ValueError("observedAt must not be in the future")
    if moment < now - PAST_SKEW:
        raise ValueError("observedAt is too far in the past")
    text = moment.astimezone(dt.timezone.utc).isoformat()
    if text.endswith("+00:00"):
        return text[:-6] + "Z"
    return text


def _read_stdin_bounded(limit: int) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while total < limit + 1:
        piece = sys.stdin.buffer.read(min(8192, limit + 1 - total))
        if not piece:
            break
        chunks.append(piece)
        total += len(piece)
    if total > limit:
        raise ValueError("input exceeds size limit")
    return b"".join(chunks)


def _object_pairs_hook(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    seen: set[str] = set()
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in seen:
            raise ValueError("duplicate JSON key")
        seen.add(key)
        obj[key] = value
    return obj


def _parse_envelope(raw: bytes) -> dict[str, Any]:
    if not raw.strip():
        raise ValueError("empty input")
    try:
        data = json.loads(
            raw.decode("utf-8"), object_pairs_hook=_object_pairs_hook
        )
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid JSON") from exc
    except ValueError as exc:
        if str(exc) == "duplicate JSON key":
            raise
        raise ValueError("invalid JSON") from exc
    if not isinstance(data, dict):
        raise ValueError("invalid envelope")
    return data


def _validate_envelope(data: dict[str, Any], now: dt.datetime) -> list[dict[str, str]]:
    if set(data.keys()) != ENVELOPE_KEYS:
        raise ValueError("invalid envelope")
    version = data["version"]
    if isinstance(version, bool) or not isinstance(version, int) or version != VERSION:
        raise ValueError("unsupported envelope version")
    reports_raw = data["reports"]
    if not isinstance(reports_raw, list):
        raise ValueError("reports must be a list")
    seen_missions: set[str] = set()
    normalized: list[dict[str, str]] = []
    for item in reports_raw:
        if not isinstance(item, dict):
            raise ValueError("invalid report entry")
        if set(item.keys()) != REPORT_KEYS:
            raise ValueError("invalid report entry")
        mission_id = item["missionId"]
        state = item["state"]
        observed_at = item["observedAt"]
        if not isinstance(mission_id, str) or mission_id not in ALLOWED_MISSIONS:
            raise ValueError("unsupported missionId")
        if not isinstance(state, str) or state not in STATES:
            raise ValueError("unsupported state")
        if not isinstance(observed_at, str):
            raise ValueError("observedAt must be UTC ISO-8601")
        observed_at = _validate_observed_at(observed_at, now)
        if mission_id in seen_missions:
            raise ValueError("duplicate mission in batch")
        seen_missions.add(mission_id)
        normalized.append(
            {
                "missionId": mission_id,
                "state": state,
                "observedAt": observed_at,
            }
        )
    return normalized


def import_grok_bot_reports(
    store: Path,
    raw: bytes,
    *,
    now: dt.datetime | None = None,
) -> int:
    """Validate ``raw`` JSON and write grok-bot observations. Returns count written."""
    if len(raw) > MAX_INPUT_BYTES:
        raise ValueError("input exceeds size limit")
    moment = now if now is not None else _utc_now()
    data = _parse_envelope(raw)
    reports = _validate_envelope(data, moment)
    for report in reports:
        write_observation(
            store,
            source="grok-bot",
            task_id=report["missionId"],
            label=MISSION_LABELS[report["missionId"]],
            state=report["state"],
            observed_at=report["observedAt"],
            heartbeat=False,
        )
    return len(reports)


def cmd_import(args: argparse.Namespace) -> int:
    try:
        raw = _read_stdin_bounded(MAX_INPUT_BYTES)
        count = import_grok_bot_reports(args.store, raw)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except OSError:
        print("could not write external activity file", file=sys.stderr)
        return 1
    json.dump({"ok": True, "written": count}, sys.stdout)
    sys.stdout.write("\n")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument(
        "--store",
        type=Path,
        required=True,
        help="Ledger store directory (same parent as state.json)",
    )
    sub = parser.add_subparsers(dest="command", required=True)
    imp = sub.add_parser("import", help="Import normalized mission reports from stdin")
    imp.set_defaults(func=cmd_import)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())