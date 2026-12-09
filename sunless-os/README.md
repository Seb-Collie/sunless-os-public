# Sunless OS · Connected local realm (0.5.1)

Double-click **Sunless OS.app** in `~/Applications`, or use the project shortcut. The native Mac app loads bundled files; no hosting or localhost server is required. It reads this project's `.sunless/state.json` once per second.

## Message Sunless directly

Enter **Forgotten Spire**, click Sunless or the realm table, write a goal, select its workspaces, and choose **Send to Sunless**. Sunless plans the goal using a real model, then runs separate shadow tasks in the selected workspaces. Managing shadows can create up to two helpers for independent work. Up to four model turns run concurrently; each goal has a ten-task limit including Sunless, its shadows, and helpers. Helpers cannot spawn another level. Activity is visible directly in the realm. Click a shadow for details, or open **Command** for results and output files. No follow-up Dot message is needed.

The app launches its own `codex app-server --stdio` through the signed runtime bundled with ChatGPT.app, using its existing authentication. It does not attach to or import existing Dot chats. The app and ledger run locally; model requests require internet access and the account's model access. No API key is copied into Sunless.

Sunless plans read-only. Shadow tasks use the project's workspace-write sandbox. Requests for additional permission appear inside Sunless OS with **Allow once**, **Decline**, and **Stop work** choices. Approval is never automatic. **Stop work** requests a real turn interruption; the animation pause button only pauses visuals. Keep the app open while work runs. Interrupted owned work is marked on recovery and can be retried; it is not silently resumed.

## Command, results, and connection

Open **Command** for searchable goals and tasks with Active, Needs attention, Queued, and Finished filters. Select a goal for its linked shadow tasks, recorded outcome, and files. Completion requires successful model turns and explicit task results; elapsed time never invents a percentage. Output links must point to existing files inside the project.

Legacy queued goals can be edited or cancelled. Failed or cancelled goals can be tried again with Sunless. New-goal drafts survive navigation and reopening. **Connection** shows the Sunless runtime, native bridge, ledger and optional hook diagnostics. If the runtime stops, reopen Sunless OS and retry the interrupted goal.

Existing Dot hook activity remains a separate optional observation source. Hook delivery is verified per chat; the owned runtime executes Spire goals independently of those hooks. Hook tasks labelled **Turn ended** do not prove a whole goal succeeded. Sunless's own process disables those hooks to avoid duplicate event records; it records its own authoritative events directly.

Back / Escape returns to the realm. Clicking a hub enters its animated workspace; clicking a shadow shows its real assignments. Animation speed and pause do not accelerate or pause execution.

## Watching work in the realm

Working islands show pulsing beacons, moving dispatch routes, and markers for their real tasks. Queued, blocked, failed, and unconfirmed activity have distinct symbols as well as colors. An island can show ongoing work and an attention warning together when only part of its team is blocked.

Inside a workspace, shadows move to the station associated with their reported phase: planning, delegating, reading, writing, running tools, or reviewing. Their gestures change on arrival. Blocked or failed work stops its current journey. Helper figures appear only for real child tasks, retain their own statuses, and can be clicked for details. Pause, speed, background suspension, and reduced motion apply to these animations.

**Activity** opens recent work on demand; the feed stays closed by default. **Recent goals** in the Spire is also click-to-expand. Live updates preserve your choice. Command shows which shadow directed each helper and links the parent's and helpers' results.

Nested delegation keeps the same workspace sandbox and approval controls. Cancelling a goal reaches all its running helpers. A helper failure prevents its manager from reporting a successful overall result. Shadows decide when delegation is useful; trivial tasks do not need extra agents.

## Design

The cinematic design update adds a dedicated workspace rail, an event-driven Realm Pulse, a seven-character portrait dock, and a redesigned inspection surface. Use **1–6** to enter workspaces, **Escape** to close inspection / return to the map, and the top navigation to toggle Shadows or Activity. On narrow screens, readable workspace launchers supplement the map.

Each shadow now has original vector artwork and a matching portrait: Saint's carved armor, Serpent's coils, Nightmare's antlers, Fiend's molten core, Mimic's articulated archive chest, Wisp's luminous spirit, and Sunless's gilded mantle. Rooms have their own architectural compositions, materials, installations, and station props. All assets are local and available offline. Motion uses the display frame loop and lightweight decorative transforms; pause and system reduced-motion preferences are respected. Inspection and live activity update when actual events arrive.

Screenshots and validation are in `../reports/design-20261207/`. The implementation layers are `cinematic-shell.*`, `shadow-design.*`, and `realm-art.*`; the native build includes all of them.


Six unique environments: Forgotten Spire (orchestration), Bright Castle (creation), Chained Isles (research), Nameless Temple (memory), Godgrave (engineering), Hollow Mountains (strategy). Two delegated design agents added original scenery, interior details, atmospheric animation, polished panels, accessible inspection, and live state markers. Reduced-motion preferences are respected.

## Storage and local boundaries

The live ledger lives in `~/Library/Application Support/Sunless OS/stores/<project-id>/`, outside synced Documents. `.sunless` is a compatibility symlink; `.sunless-location.json` identifies the canonical store independently of that link. Both project entries are excluded from Git. Relocation uses an atomic directory/link swap, preserving open locks and every existing file.

Writers commit checksummed, compressed snapshots to `.ledger.sqlite3` with full synchronization before publishing `state.json`. Every committed snapshot and event is retained; the UI only shows the latest 300 events. Missing, corrupt, or regressed JSON is preserved as diagnostic evidence and recovered from the journal on the next bridge read/write. Record IDs, prompt history, outcome history, and artifact references cannot be removed by an ordinary write. Already-loaded older workers may contribute forward snapshots only if they retain known records and evidence. Relaunch Sunless OS after an update to load the new runtime and native safeguards.

A missing, damaged, or rolled-back journal fails closed instead of creating an empty replacement. Preserve the complete store and consult the recovery copies before attempting a repair; do not delete its journal or initialization marker. Run `python3 sunless-os/bridge/sunless.py status` from the project to read/recover the JSON snapshot without manufacturing an event. Recovery copies for this repair are under `~/Library/Application Support/Sunless OS/recovery/`. Journal growth is intentional; backups still matter for disk failure or deletion of the entire store. These protections cannot reconstruct records lost before journaling was installed.

The native reader rejects revision rollback, unversioned changes, and disappearing task/mission/request IDs, keeps the last accepted display, and blocks edits while storage is unhealthy. No private transcript/hidden-reasoning scraping occurs. Hooks record submitted goals and tool names, not tool arguments or output. The native UI accepts messages only from its bundled main frame and only opens allowed project output files. The bridge uses `/usr/bin/python3` supplied by this Mac's developer tools for inbox writes; browsing the realm does not need a server.

Workspace labels/goals remain local WebKit settings. Existing prototype browser-storage simulation data is left intact but is no longer rendered as real work. The app uses a baked-in project path, so moving the app is fine; moving the checkout requires rebuilding. The browser-only index.html is a visual preview and has no native bridge.

## Cinematic realm and interiors

The realm overview uses an original aerial environment depicting all six workspaces. Fixed labels and hit targets remain separate from the atmospheric artwork. On phones, the overview accompanies the existing compact workspace launchers. Returning from a room restores focus to its visible entry point.

The six interiors now use original full-perspective environment artwork with textured stone, wood, metal, reflective floors and cinematic lighting. Live layers add pointer-responsive camera drift, fog, shafts, dust or embers, and independently animated shadow figures. Seven transparent character sculptures replace the simple figures inside rooms and in inspection portraits. Each uses masked anatomy layers and distinct motion/effects; these are 2D cinematic compositions, not a real-time 3D engine.

Use **Focus view** to hide room overlays, **Escape** to restore them, and **⌘K / Ctrl+K** for the compact finder. The finder navigates to workspaces or opens the existing Command task/goal detail. It reuses `SunlessWork` lifecycle labels, including `Turn ended` and `Status unconfirmed`. No new execution state is inferred. Pause and reduced motion stop scene and character animation; leaving the room or opening Command stops its frame loop.

Workspace transitions retain the previous environment until the next room and its resident characters have decoded. Rapid switching cannot reveal a stale scene, and an asset failure retains the original controls. The finder preserves its selected record through live updates and accepts multiword or multiline pasted queries. Command preserves expanded history and reading position when evidence changes; its contextual Back returns from linked work without losing filters.

Animation speed now applies to both procedural atmosphere and CSS character performances. Hidden fallback scenes stop updating, and Command suspends decorative motion while event ingestion continues.

- `immersive-rooms.*`: composition, live station controls, particles, parallax, focus view and responsive layouts.
- `shadow-performance.*`: character articulation and effects.
- `quick-find.*`: keyboard search/navigation into existing views.
- `realm-cinema.*` and `assets/realm/overview.png`: original aerial realm, fixed workspace navigation and truthful active-task counts.
- `motion-coordination.*`: consistent animation speed and hidden-surface suspension.
- `assets/interiors/*.png` and `assets/shadows/*.png`: six environments and seven transparent characters, generated with the built-in image tool.
- `../reports/cinematic-v2/`: screenshots, motion preview and verification evidence.
- `../reports/cinematic-v3/`: aerial realm, transition, keyboard, motion and reading-context verification.
- `command-polish.css`, `inspection-polish.css`, `compact-layout.css`: refined existing work surfaces, character inspection and reachable portrait-tablet controls.
- `../reports/cinematic-v4/`: integrated animation verification, work-surface previews, compact hit-testing and native inspection/context checks.
- `tests/native-cinema.js`: native WKWebView smoke test for local textures, masked figures, stations, pause, cleanup and finder. Run through the existing isolated `--verify-ui` harness.

## Development and checks

- `app.js`, `index.html`, `style.css`: interface and live-state adapter.
- `realm-art.*`, `interface-polish.*`: additive design layers.
- `bridge/sunless.py`: event CLI and atomic ledger.
- `bridge/hook.py`: notification-only project hook adapter.
- `native/main.swift` and `native/RuntimeController.swift`: WKWebView window, local polling, owned worker process bridge.
- `bridge/runtime.py`: Sunless planner, concurrent shadow turns, approval handling and durable outcomes.
- `./native/build.sh`: rebuild native bundle (Apple command-line tools required).
- `PYTHONPYCACHEPREFIX=/private/tmp/sunless-pycache python3 -m unittest discover -s bridge -p 'test_*.py'`: isolated ledger tests (from this folder).
- `Sunless OS.app/Contents/MacOS/SunlessOS --verify`: native local loading and ledger ingestion check.

Use a unique `/private/tmp` directory with `--store` for tests. Never inject fixture tasks into the user's live ledger. Rebuild after web-source changes; the app uses bundled copies. Native artifact opening and goal submission use narrow typed messages, never arbitrary shell commands.

### Regression checks for Command

- `node --test sunless-os/tests/work-model.test.cjs` (from the project root).
- `python3 -B -m unittest discover -s sunless-os/bridge -p 'test_*.py'`.
- `python3 sunless-os/tests/run_native.py` runs native UI, real ledger failure/recovery, and held-lock timeout checks against temporary stores.
- Native `--verify-inbox` uses a fresh temporary store without seeding a ledger.
- Native `--verify-ui` uses `SUNLESS_TEST_STORE=/private/tmp/sunless-test-UNIQUE` and `SUNLESS_UI_TEST_SCRIPT` pointing to a copy of `tests/native-ui.js` in that isolated directory. It checks submission, draft persistence, editing, cancellation, retry, search, focus, and connection states. Verification uses nonpersistent WebKit storage. Never point a fixture at `.sunless`.

### Signed app location

The native build installs the signed bundle in `~/Applications/Sunless OS.app`, outside the synced Documents project. The project's `Sunless OS.app` is a symbolic link, so existing launchers and verification commands continue to work. The bridge still reads this project's `.sunless` ledger.

`native/build.sh` stages a fresh bundle, copies file contents without source metadata, signs it, verifies the installed copy, and then updates the project shortcut. It serializes concurrent builds and preserves replaced bundles in `~/Applications/.sunless-backups`. It refuses to overwrite an app belonging to another project. It does not stop running apps, alter hook trust, or change the ledger.

This avoids recurring file-provider metadata on the executable bundle; it does not disable macOS signature checks or repeatedly strip attributes in the background. Apple documents why FinderInfo and resource forks are rejected in [QA1940](https://developer.apple.com/library/archive/qa/qa1940/_index.html).

### Owned runtime verification

`python3 sunless-os/tests/run_runtime.py` starts the actual native app with a disposable ledger and workspace. Its WKWebView clicks the Spire station, submits a two-workspace goal, observes real working states, checks the displayed results, and verifies the two files written by real shadow turns, then stops a second real turn through the app. Evidence is saved in `../reports/owned-runtime-e2e/`. This check uses authenticated model access. Ordinary unit and UI checks use isolated fixtures and do not require models.

### Explicit local goal submission

While Sunless OS is open, `python3 sunless-os/bridge/control.py status`
reports whether its owner-only socket is ready. From an authorized local
assistant, save the explicitly requested goal once in a private temporary
file, generate a UUID, then submit it with that UUID:

```sh
python3 sunless-os/bridge/control.py submit --goal-file PATH --provider auto --id UUID
python3 sunless-os/bridge/control.py wait --id UUID --timeout 60
python3 sunless-os/bridge/control.py job --id UUID
```

Optional bounded read-only verification adds a second same-provider check
after one draft. Pass `--verify-file` with JSON only:
`{"criteria":"…", "evidence":"…"}` (text fields; the file is capped at 4 KiB).
Use provider **auto** or **grok-build** only, with no workspaces: Grok Build
runs one follow-up prompt against the draft and your criteria/evidence.
Evidence is not shown in Command job snapshots. An attempt is single-shot;
reusing the submission UUID returns the prior receipt, and Command does not
offer **Retry** once verification stages have been recorded. Scope is
text-only verification, not tool use, delegation, or open-ended re-runs.

### Durable receipt recovery (read-only)

`job` and `wait` always try the owner-only socket first. Only on definitive
transport loss (`timeout`, `ECONNREFUSED`, `ENOENT`, `ECONNRESET`, or `EPIPE`)
do they read the already-published `state.json` in the ledger directory
passed as `--store` (the resolved store path, not a parent `.sunless` folder).
Recovery never opens the SQLite ledger, never writes, never submits or starts
work, and never follows symlinks (bounded 8 MiB read, regular file owned by
you). Replies name `local-control` intake and an exact UUID only; other rows,
malformed JSON, or permission errors fail closed. Offline snapshots include
`cached: true`, `connection: "offline"`, `active: false`, and
`recordedStatus` from disk. Live socket answers add `cached: false` and
`connection: "live"`.

Non-terminal saved rows are reported as `status: "unconfirmed"` even if the
file still says `working` or `queued`; Sunless does not treat a stale running
label as proof of completion. A cached terminal receipt is returned only when the saved row status and
`outcome.status` both match the same terminal value (`complete`, `failed`, or
`cancelled`) and `outcome.at` is a non-empty saved timestamp; contradictory or
missing outcome fields are reported as `unconfirmed` with no outcome returned.
`verificationStages` from bounded verification are preserved on the receipt.
Criteria, evidence, and other goals are omitted. Explicit denials, protocol
errors, and `EACCES` do not trigger recovery; `submit` and `status` never
fall back.

`wait` uses the same path without retries or new submissions. While offline
and still unconfirmed it may keep polling the saved snapshot within the
timeout budget. A strictly matching terminal cached receipt ends `wait` with
`saved: true`; reconnecting to a live socket clears the cached markers. If no
durable row exists, `wait` exits with a safe unavailable/not-found error.
Reconnect does not auto-replay jobs.

Command labels disconnected views as last saved ledger data without live
confirmation, distinguishes unknown goals, idle lists, and `local-control`
intake, and does not imply that stale status animation means work is running.

The default is Automatic. Override only when requested; Codex accepts an
explicit workspace list (e.g. `--hubs 1,4`), while Grok Build takes no
workspaces. Await the exact job rather than resubmitting: an uncertain
connection or a wait timeout never starts another run. Reusing the same
UUID with matching goal, provider and scope returns the existing receipt;
mismatches are rejected. The owner-only socket can report an exact
locally submitted job and its outcome, but cannot approve work, accept
chat traffic automatically, or expose other goals. Command displays the
same job. An assistant can relay its outcome through the original private
chat after observing the matching terminal receipt.


### Activity and nested-delegation checks

`python3 sunless-os/tests/run_runtime.py --nested` uses the actual native Spire and real model turns in a disposable workspace. It checks two helper-produced files, parent verification, visible helpers and travel, and cascading cancellation. Evidence is in `../reports/nested-runtime-e2e/`. `tests/native-workstation.js` and `tests/native-island-activity.js` check the visual status mappings using isolated in-memory fixtures. `tests/capture_activity.py` creates clearly simulated visual QA screenshots under `../reports/realm-activity/`; it never adds tasks to the live ledger.

### Offline provider integration check

The normal app still uses Codex. The integration copy includes an explicitly simulated, network-free provider for a native UI acceptance check. It requires an isolated test store and does not start the Codex App Server. The third-party SDK and its credentials are not part of this offline test.

From this folder on macOS:

```sh
build_dir="$(mktemp -d /private/tmp/sunless-provider-app.XXXXXX)"
test_store="$(mktemp -d /private/tmp/sunless-test-provider.XXXXXX)"
python3 -B native/build.py --applications-dir "$build_dir"
cp tests/native-provider-simulation.js "$test_store/test.js"
SUNLESS_TEST_STORE="$test_store" SUNLESS_UI_TEST_SCRIPT="$test_store/test.js" \
  "$build_dir/Sunless OS.app/Contents/MacOS/SunlessOS" --verify-runtime --simulate-provider
```

Use a fresh store on each run. This tests a Spire submission, one run per action, progress and results in Command, failure, cancellation, and reopening the successful result. The temporary build stays separate from the ordinary installed app.


### Grok Build (formerly Cursor) provider verification

Describe the goal in Spire and submit it. **Automatic** routing is the
default: Sunless chooses Grok Build for clear text-only prompts when it is
set up, and Codex for workspace, tool and ambiguous goals. Matching happens
locally; no routing prompt goes to an external model. Grok Build receives
only the submitted prompt, with no files, tools or delegation. Command
records the chosen provider and why. An optional **Provider override** is
available, and retries keep the original route. No automatic provider
fallback occurs after a request is dispatched.

The Grok Build SDK adapter has been
verified through Spire and Command for one narrowly scoped live read-only test.
The diagnostic mode exposes only a synthetic fixture. Ordinary Grok Build
prompts get an empty in-memory filesystem and no tools or workspace access.
An explicit request is never switched to a different provider after routing.

The optional Node adapter lives in `bridge/grok-build/` and requires Node
22.13 or later. Install its pinned dependencies with
`npm ci --ignore-scripts` from that folder. If needed, `node authorize.mjs`
opens the vendor's SDK authorization flow; the desktop login is separate.
Do not paste API keys into project files or chat. Live verification can consume
Grok Build usage, so do not run or repeat it without authorization. The ordinary
Mac app can launch without Node, Grok Build, or the optional SDK.

### Goal lifecycle and provider capabilities

Sunless publishes planning, delegation, monitoring, and review events as a
goal advances. The final review checks that each assignment returned one
result and that reported files still exist inside the project. A failed or
interrupted step is not presented as complete or retried automatically.

The provider capability registry is a declaration of what the existing
adapters support, not a permission grant. Grok Build remains prompt-only.
MCP server registration and the bounded read-only follow-up are separate,
unreleased work. See the [orchestration roadmap](../docs/ORCHESTRATION.md)
for the order and acceptance tests.

### Background window behavior

Closing the window leaves Sunless and its local worker running; clicking the
Dock icon opens the window again. Use normal Quit only when you want to stop
Sunless and its owned work. Native verification runs do not activate their
window unless you opt in with `--show-verification`. The normal app can be
launched with `--background` to start without opening a window.

### Mac export and app artwork

The source icon is `native/SunlessIcon.png`. The build creates a multi-size
`.icns` and embeds it before signing. For an export without changing the
installed app or the project shortcut, run:

```sh
python3 -B native/build.py --export-app-dir /path/to/output
python3 -B native/package_dmg.py ~/Downloads/"Sunless OS 0.5.1.dmg"
```

These are ad-hoc-signed, project-linked development builds for the Mac
with this checkout. The disk image contains the bundled app and Read Me,
not credentials, ledgers, chat data, or the source tree. A portable,
Developer ID-signed and notarized release is a separate task.
