# Optional automatic Dot activity notifications

The core Sunless bridge can receive explicit events from this project's agent instructions. These optional hooks additionally record documented Codex lifecycle events into the same local ledger, without needing an agent to publish each one.

## Enable

1. Review `hook.py` and `hooks.template.json` in this folder.
2. Replace the absolute-path placeholder for your checkout and review the template before manually adding it to your own project-local hook configuration. Do not commit that configuration.
3. In the desktop app, open **Settings → Hooks** (or **Review hooks** in the composer) and review/trust the Sunless definitions. In the CLI, use `/hooks`.
4. Begin a new turn in a chat using this project. Check Sunless for a new `dot-hook` task. A configuration file alone is not proof that the runtime loaded or trusted it.

Codex requires user review of the exact non-managed hook definitions. Changes can require another review. This template does not change hook trust, bypass approval policies, or install a background process. Do not assume hooks are active in the current running chat. Project hooks also do not monitor unrelated chats or other computers.

## Runtime support and live verification

Project-local command hooks apply to supported local-only Codex/Work orchestration. Enabling or trusting them does not prove that a particular Dot session loaded them. Cloud-orchestrated dots do not run local-directory command hooks; supported enterprise cloud hooks use managed Global MCP services instead. A local execution host alone does not establish the orchestration type.

The early live test on 7 December saw no automatic events in the older loaded chat. Follow-up diagnosis confirmed all seven definitions were enabled and trusted, and the project was trusted. A freshly loaded real project session subsequently produced automatic events, and an isolated ephemeral turn using the desktop's bundled runtime delivered `UserPromptSubmit` and `Stop` without any manual ledger writes. The native verification checks the exact automatic task ID, not only a task count.

The existing chat was reopened and its next exact message still did not appear. This rules out reopening as a verified fix. Its metadata identifies Codex Desktop with source `vscode`, the current bundled runtime version, and the correct project directory, but does not expose the loaded session’s hook execution path. Do not assert that this is a cloud-orchestration issue or a stale-runtime issue without further evidence. Do not change trust settings that already match.

For a dependable product integration, use a Sunless-owned `codex app-server --stdio` connection, submit Spire goals through its `thread/start` / `turn/start` APIs, and consume direct `turn/*` and `item/*` notifications. Hook observation of independent Dot chats remains an optional capability, not a proven primary execution connection.

Use `python3 sunless-os/bridge/verify_automatic.py` for a genuine end-to-end test. It uses `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`, runs an ephemeral read-only turn, validates the model's unique reply, waits for automatic completion, and asks the native app to confirm that same task ID. It does not read existing chat history or call `hook.py` manually. A private-history synchronization fallback was rejected by automatic review and is not implemented.

Transport diagnostics live in `.sunless/hook-health.json`: event name, receipt time, known schema field names, count, persistence outcome, and `lastPersistedAt`. An outcome of `persisted` is written only after a successful ledger commit. A failed notification records `failed` and a safe exception class in `errorType`, while retaining the last successful persistence time; schema rejections retain their specific reason such as `missing_turn`. Hook failure still never blocks a model turn. Prompt text, session IDs, unknown field names, tool arguments and tool outputs are excluded from that diagnostic file. The task ledger separately retains the submitted goal as described below.

## Recorded data

All records stay under this project's `.sunless` directory unless an explicit test store is used. Events whose `cwd` resolves outside this project are ignored.

- `UserPromptSubmit`: the submitted goal (up to 2,000 characters), session/turn identity mapped to stable IDs, and a Sunless turn task.
- `SubagentStart` / `SubagentStop`: child agent identity and lifecycle. Recognised shadow names are honoured; otherwise available shadows receive the agent, with a stable fallback when all six are occupied.
- `PreToolUse` / `PostToolUse`: tool name only, such as `Bash` or `apply_patch`. Without an explicit agent ID, tool events attach to Sunless's turn instead of guessing which child ran the tool.
- `Stop`: marks the observed turn complete with **Dot finished this turn**. This records lifecycle completion, not proof the user's overall goal succeeded.
- `Interrupt`: cancels the observed turn task. It does not infer that every child has stopped.

The adapter never reads transcript paths, private reasoning, tool arguments, command text, or tool outputs. It never returns instructions, approval decisions, or continuation requests. It prints `{}` and exits zero even if notification recording fails. Safe diagnostic errors name only the exception class.

IDs are idempotent per session, turn, and child agent. Writes use the bridge's file lock and atomic replacement. Replayed start events do not resurrect completed tasks. Hook-created entries are separate from explicitly published tasks, so enabling both can show both the coarse lifecycle and the more descriptive manual task records.

## Goal inbox lifecycle

Goal outcomes are explicit user-work records, separate from automatic turn telemetry. A hook `Stop` never completes a linked goal. The bridge supports these commands after `python3 sunless-os/bridge/sunless.py`:

- `request-edit ID --goal TEXT --hubs 2,4` edits only a queued goal.
- `request-cancel ID` cancels only a queued goal; it does not interrupt a running agent.
- `claim ID [--owner NAME]` atomically claims a queued goal.
- `request-link ID --task TASK_ID --mission MISSION_ID` links existing observed records to a claimed, working, or blocked goal. Both link flags are repeatable; at least one is required. Linking does not modify the referenced task or mission, including hook-owned records.
- `request-outcome ID --status working|blocked|complete|failed --detail TEXT [--artifact PATH]` explicitly records the current work status and evidence for a claimed, working, or blocked goal. Detail must be nonblank; artifacts must be existing project files and the flag is repeatable.
- `request-retry ID` requeues a failed or cancelled goal, preserving its history and evidence while clearing its current outcome and claim owner.

Requests retain linked `taskIds`, `missionIds`, `artifacts`, current `detail`, `updatedAt`, and an append-only transition `history`. A terminal `outcome` is an object with `status`, `detail`, and `at`; otherwise it is null. Existing requests are upgraded only when explicitly changed. Neither retries nor lifecycle commands erase ledger tasks or queued goals. Use these commands to record actual goal work, never to manufacture automatic events or infer success from a completed turn.

## Test without changing live tasks

Supply JSON on stdin and pass `--store /private/tmp/<unique-test-directory>` to `hook.py`. Use this project's actual absolute path as the fixture's `cwd`. A successful hook exits zero and prints `{}`. Inspect `state.json` in the test directory. Do not point fixtures at the default live ledger.

Official references: [Hooks](https://learn.chatgpt.com/docs/hooks) and [plugin hook support](https://developers.openai.com/plugins/build/plugins). Hosted tools and some specialised tool paths are not covered by local tool hooks; this is activity telemetry, not a complete audit or security boundary.

## Prompt capture and verification

Root prompts are preserved in each automatic mission's `promptCaptures` history, with the latest in `promptCapture`. Multiple submitted/steered prompts can share one turn, so a later prompt updates the display title without discarding earlier captures. Child-agent prompts stay on their own task. Late prompt delivery can update the title of a finished task without restarting its lifecycle.

CRLF and terminal newline differences are normalized; meaningful leading/trailing spaces are retained. Display text remains bounded to 2,000 characters. Each capture also records the SHA-256 identity and character count of the full normalized prompt, allowing exact long-message verification without persisting arbitrarily large text. Replayed captures are deduplicated within that turn.

Hook health retains per-event receipts in `events`, so `UserPromptSubmit` success or rejection remains visible after tool traffic. Diagnostics contain timestamps, outcomes, known field names, counts, and a prompt digest—not prompt text or raw session IDs. Connection details show the most recent prompt receipt separately from general activity.

`check_connection.py --message TEXT --native` verifies that message rather than substituting an unrelated test turn; optional `--mission-id` and `--received-after` restrict historical matches. `verify_automatic.py --long-prompt` runs a real read-only runtime turn with its identity marker beyond the display limit and verifies full prompt capture and completion in the native app. These changes cannot reconstruct prompts that were never delivered or were overwritten before capture history existed.

Desktop question replies may arrive as a `send_user_message_question_reply` JSON envelope. Capture retains the original envelope digest and records the answer identities separately; the interface displays the answer. The connection checker accepts only the `answer` fields, never text from the question, and requires the native app to hold the matching envelope digest. Complete pre-upgrade envelopes can be verified without rewriting their stored records.
