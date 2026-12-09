# Local delegation evidence prototype

This pure module is not loaded by Sunless. It creates no records, launches no workers, and does not expose prompts, file paths, raw identifiers or tool payloads.

The source is the existing runtime ledger. In `Runtime.run_goal`, a delegated event records the assigned child task after the orchestrator creates it. The prototype requires explicit `parentTaskId`, runtime provenance, parent agent 6 at depth 0, child agent 0–5 at depth 1, and the same persisted mission and request associations. The UI could later label this as **recorded assignment**, not as a delivered message, a worker heartbeat, or an agent-to-agent conversation.

`Runtime.handle_delegation` can create depth-2 helpers on the parent's shadow slot. These do not establish a second role and are excluded. Hook records, provider selection, timestamps alone and free-form descriptions cannot establish an edge.

Only recent connected ledger evidence is eligible. Missing, malformed, oversized, disconnected, future and ambiguous associations fail closed. Outputs are bounded to the latest 16 deduplicated receipts and contain only opaque keys, time, fixed classification, and fixed roles. Any eventual animation must separately suppress hydration and reconnect replay.
