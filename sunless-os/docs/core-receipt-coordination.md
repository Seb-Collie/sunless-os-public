# Core receipt coordination (bounded audit)

Scope: local delegated **roles**, SDK observations, reported native Bot status, and the separate experimental mission projection (`runtime.py` finish/receipt paths, `core-events.js`, `core-delegation-receipts.js`). No wiring changes implied.

| Evidence | Safe user-visible claim | NOT proven |
| --- | --- | --- |
| Ledger `delegated` + task graph: orchestrator (agent 6, depth 0) → shadow (agent 0–5, depth 1), shared mission/request, `sunless-runtime` source; prototype filters depth-2 helper rows (`handle_delegation` still writes `delegated` but receipt module excludes them). | “Recorded assignment” between fixed local roles when bridge health is **recent** (see `connectionFromHealth` / `lastReceiptAt` window). | Delivered message, inbox read, provider-native delegation transcript, or sender/recipient **pair** of receipts. |
| `core-events`: SDK `external.items` + live link → Grok Build **observed** / **stale** / **reported**; ledger kinds including `mission` → “Mission recorded” only. | Grok Build presence is **reported or heartbeat-observed**, not inferred from goal/task ledger alone. | That ledger `delegated` or `dynamicToolCall` UI activity equals a coordinated receipt Grok Build accepted or echoed. |
| Reported native Grok Bot status carried separately from SDK health. | “Reported”, with its observation time when present. | A live Bot session, message delivery, or a named provider worker's runtime. |
| `runtime.py`: `bounded.compose_receipt` on bounded verification goals; `run_goal` / `handle_delegation` emit ledger events and provider activity labels (`delegating`, `delegation` started/completed). | Sunless recorded planning/assignment and bounded verification summaries on finished goals. | Cross-party receipt coordination, mission-level sender/recipient objects, or adapter-signed delivery. |

**Next acceptance check:** Only after an authorized provider supplies distinct sender and recipient receipts, use one disposable delegation. Verify both receipts refer to the same assignment and attempt, in the correct order; reject a duplicate, mismatch, expiry or missing endpoint. Keep acceptance distinct from worker completion. Never join on names, timestamps alone or unverified comment wording.
