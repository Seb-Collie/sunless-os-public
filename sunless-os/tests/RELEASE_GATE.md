# Sunless browser release gate

From the repository root:

```sh
node sunless-os/tests/sunless-release-gate.cjs
```

Requires **Node.js 22+**, **Google Chrome**, and a locally resolvable **Playwright** installation (the existing suites launch the Chrome channel, not a Playwright-downloaded browser). If Playwright lives in a separate test workspace, point at its package directory:

```sh
SUNLESS_PLAYWRIGHT_PATH=/path/to/test-workspace/node_modules/playwright node sunless-os/tests/sunless-release-gate.cjs
```

The gate does not install dependencies. Unit tests run even if Playwright or Chrome is unavailable. Before the browser suites, the gate launches and closes an isolated headless browser so missing dependencies or desktop restrictions fail explicitly.

| Required check | Evidence |
| --- | --- |
| Unit | All discovered `.test.cjs` files; zero skipped or todo tests |
| Command motion | 390 px and 1280 px; normal and reduced motion; no replay on routine refresh |
| Activity reading | 390 px and 1280 px; filters, Show latest, reading anchor and focus |
| Activity evidence motion | 390 px and 1280 px; no replay on duplicates, hidden receipts or reconnect |
| Activity Trace return | 390 px and 1280 px; exact return plus safe fallback on saved/evicted records |
| Global Quick Find | 390 px and 1280 px; four canonical destinations, keyboard and pointer |
| Always-open Core | 1280 px; no duplicate redraws, hidden/paused animation writes, or strike replay on return |

The gate runs suites serially so the timing checks do not compete for frames. A missing fixture, incomplete coverage proof, nonzero exit, or timeout fails the gate. It prints suite/viewport summaries, not raw fixture diagnostics. A failure names the individual script to rerun locally.

This checks the static browser UI with loopback-only synthetic ledgers. It does not run the installed app, write user ledgers, or start providers. Passing this gate is **not** a signed macOS release approval: separately verify the isolated signed package in WKWebView, including launch and permission behavior, before offering an installation.
