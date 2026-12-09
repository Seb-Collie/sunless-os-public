# Sunless OS delivery sequence

**P0. The orchestration loop.** An explicit user goal gets one local plan,
bounded assignments, observable monitoring, and deterministic review of
terminal results and existing outputs. Command must distinguish a stopped
goal from a completed one. A future follow-up may run at most once, only
when a typed, same-scope, no-side-effect verification signal admits it.
It must not resend an uncertain action or rerun after cancellation, errors,
quota, permission prompts, authentication, or missing output that would
need to be recreated. Retain the original mission and append-only evidence.
Verify cancellation wins over late completion, outcomes have deterministic
ordering, and results cannot cross mission or project boundaries.

**P1. Providers and connections.** Keep one registry of explicit
capabilities. No unknown provider receives a tool, endpoint, credential,
or new permission. Grok Build remains prompt-only; Codex remains the
workspace agent. Start with a mocked allowlisted reader and visible
connection status. Add real MCP registration only after testing identity,
scopes, per-use approval, failure behavior, revocation and redacted logs.
Do not auto-install integrations or broaden any adapter's current scope.

**P2. Make the loop easier to follow.** Link the returned Spire receipt to
its own Command record via a View in Command action; do not auto-navigate
or overwrite a newer draft. Show choosing, working, reviewing and stopped
states succinctly. Preserve keyboard focus, Escape, and the connected
village.

**P3. Animation.** Keep a character's path when updates leave it heading to
the same station. Replan from its current position when the destination
actually changes. Cancelled or held work stops naturally; arriving actors
stop walking. Reduced motion snaps to the correct position without
animation. Verify all six districts, the keyboard finder and focus return.

## Development and sign-off

Use a separate branch or worktree for each milestone; no direct agent
merges, releases or deployment. Review only that milestone's diff, run the
offline bridge and UI tests against disposable stores, verify the bundled
Mac app, then merge and package only a reviewed result. Never stage local
app bundles, node_modules, SDK credentials, project ledgers, hook trust,
private prompts, debugging captures or chat exports.
