"""Offline handoff receipt correlation. The caller verifies provenance out of band.

No transport, storage, authentication, retries, or authorization to dispatch.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass

MAX_EVENTS = 16
MAX_WINDOW_SECONDS = 15 * 60
_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,95}")
_STAGES = ("http_acceptance", "native_run", "run_result")
_COMMON = {
    "receipt_id", "evidence_kind", "event_type", "source", "recipient",
    "assignment_id", "attempt_id", "bot_key", "routine_key", "role", "observed_at",
}
_EXTRA = {
    "http_acceptance": {"http_status"},
    "native_run": {"native_run_id"},
    "run_result": {"result_run_id", "terminal_status"},
}


@dataclass(frozen=True)
class ExpectedSpec:
    assignment_id: str
    attempt_id: str
    bot_key: str
    routine_key: str
    role: str
    expected_source: str
    expected_recipient: str
    dispatch_not_before: float
    expires_at: float
    reference_now: float


@dataclass(frozen=True)
class HandoffSummary:
    status: str
    highest_stage: str
    failure_class: str | None = None
    failure_reason: str | None = None


def _id(value: object) -> bool:
    return type(value) is str and _ID.fullmatch(value) is not None


def _seconds(value: object) -> bool:
    # Restrict before converting so a huge integer or a Boolean never passes.
    return type(value) in (int, float) and 0 <= value < 2**40 and math.isfinite(value)


def fold_handoff_evidence(spec: ExpectedSpec, events: list[dict]) -> HandoffSummary:
    """Check one attempt in arrival order; only exact repeated receipts are duplicates."""
    highest = "none"

    def reject(kind: str, reason: str) -> HandoffSummary:
        return HandoffSummary("rejected", highest, kind, reason)

    if type(spec) is not ExpectedSpec or type(events) is not list or len(events) > MAX_EVENTS:
        return reject("malformed", "invalid_batch")
    match = {
        "assignment_id": spec.assignment_id, "attempt_id": spec.attempt_id,
        "bot_key": spec.bot_key, "routine_key": spec.routine_key, "role": spec.role,
        "source": spec.expected_source, "recipient": spec.expected_recipient,
    }
    if not all(_id(v) for v in match.values()):
        return reject("malformed", "invalid_spec")
    start, expiry, now = spec.dispatch_not_before, spec.expires_at, spec.reference_now
    if not all(_seconds(v) for v in (start, expiry, now)) or not (
        start <= now and 0 < expiry - start <= MAX_WINDOW_SECONDS
    ):
        return reject("malformed", "invalid_spec_window")

    seen: dict[str, dict] = {}
    index = 0
    previous = None
    run_id = None
    outcome = None
    for ev in events:
        if type(ev) is not dict:
            return reject("malformed", "invalid_event")
        stage = ev.get("event_type")
        if type(stage) is not str or stage not in _EXTRA:
            return reject("malformed", "invalid_event_fields")
        allowed = _COMMON | _EXTRA[stage]
        if len(ev) != len(allowed) or ev.keys() != allowed:
            return reject("malformed", "invalid_event_fields")
        kind = ev["evidence_kind"]
        if type(kind) is not str or kind not in ("vendor", "operator"):
            return reject("spoof", "unknown_evidence_kind")
        if stage == "http_acceptance" and (kind != "vendor" or type(ev["http_status"]) is not int or ev["http_status"] != 200):
            return reject("malformed", "not_transport_acceptance")

        rid = ev["receipt_id"]
        if not _id(rid) or not all(_id(ev[k]) for k in match):
            return reject("malformed", "invalid_identity")
        if ev["attempt_id"] != spec.attempt_id:
            return reject("conflict", "attempt_mismatch")
        if any(ev[k] != expected for k, expected in match.items()):
            return reject("malformed", "identity_mismatch")

        ts = ev["observed_at"]
        if not _seconds(ts) or ts > now:
            return reject("malformed", "invalid_observed_at")
        if ts < start or ts > expiry:
            return reject("expired", "outside_window")
        if stage == "native_run" and not _id(ev["native_run_id"]):
            return reject("malformed", "invalid_native_run")
        if stage == "run_result" and (
            not _id(ev["result_run_id"]) or type(ev["terminal_status"]) is not str or
            ev["terminal_status"] not in ("matched", "failed")
        ):
            return reject("malformed", "invalid_result")

        if rid in seen:
            if seen[rid] != ev:
                return reject("conflict", "reused_receipt_id")
            continue
        if stage in _STAGES[:index]:
            return reject("conflict", "second_stage_receipt")
        if index >= len(_STAGES) or stage != _STAGES[index] or (previous is not None and ts <= previous):
            return reject("order", "out_of_order_stage")
        if stage == "native_run":
            run_id = ev["native_run_id"]
        elif stage == "run_result":
            if ev["result_run_id"] != run_id:
                return reject("conflict", "result_run_mismatch")
            outcome = ev["terminal_status"]

        seen[rid] = ev.copy()
        previous, highest = ts, stage
        index += 1

    if outcome == "matched":
        return HandoffSummary("complete", highest)
    if outcome == "failed":
        return HandoffSummary("failed", highest, "terminal_failure", "native_run_failed")
    if now > expiry:
        return reject("expired", "missing_stage_at_deadline")
    return HandoffSummary("partial", highest, "absent", "awaiting_" + _STAGES[index])
