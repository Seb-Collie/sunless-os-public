# Core preview event contract

Core receives an in-memory `sunless:core-state` from the existing bridge. There is no new store or dispatch path.

| Field | Meaning |
| --- | --- |
| `connection` | `recent` requires a connected, ready bridge with a valid receipt in the past eight seconds. `saved` is older or disconnected evidence; `unavailable` means no usable receipt. |
| `agents` | Named Sunless, Dot and Grok Build entries. Ready, reported, observed, stale and unknown are distinct. A fresh linked SDK heartbeat (45 seconds maximum) is required to show observed provider activity; never infer native Grok Bot execution. |
| `counts` | Counted observed providers, reported task records, and attention records. These are not parallel workers counted from task status. |
| `events` | At most 24 known, attributed events from the last 15 minutes, ordered and deduplicated using timestamps and opaque keys. Labels are fixed; no raw payload, task title, path or prompt is forwarded. |
| `delegations` | Bounded list (at most 16) of explicit local assignment records from verified ledger `delegated` events when the bridge connection is `recent`. Each item uses fixed classification `recorded-delegation`, ISO `at`, opaque digest, and endpoints `fromRole` `orchestrator` → `toRole` `shadow-0` … `shadow-5` only. Missing receipt helper, non-recent/saved/disconnected/stale bridge, invalid rows, or malformed roles/timestamps produce no entries—not provider delivery, worker status, or inferred communication. |

The Core records no events itself. New, recent, attributable task events can trigger one short signal, without replay on initial load, disconnect or reconnect. Reduced-motion mode still presents the status and history. Graph paths show a source's recorded event, not an inferred conversation or agent relationship. A future broader contract can add confirmed sender/recipient, artifact references and outcome classes once their genuine producers exist.
