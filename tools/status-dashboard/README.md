# Status dashboard

Read-only live page for the TDMS loop and the platform plan (spec: `docs/design-status-dashboard.md`, task TDMS-STATUS-DASH). Static files, no backend, no build step, no dependency. It never writes to GitHub.

## Files

- `index.html`: markup, styles, Content-Security-Policy (`connect-src https://api.github.com` only).
- `core.js`: pure rules (`parsePlan`, `fsDone`, `turnOf`, `needsYou`, `parseLoopHeader`, `riskOf`, `stale`, `planProgress`). Tested by `core.test.mjs`.
- `app.js`: the only file with `fetch`, the clock and `localStorage`. Refresh runs every minute and pauses while the tab is hidden.

## Token steps (done by hand, never in git or in chat)

1. On GitHub: Settings, Developer settings, Fine-grained tokens, Generate new token.
2. Resource owner: the repository owner. Repository access: only this repository. Expiry: 90 days.
3. Read-only permissions: Metadata, Contents, Issues, Pull requests, Actions, Checks.
4. Open the page, enter `owner/name` and the token, and tap Save. Both stay in this browser (`localStorage`). "Forget token" clears them.

## Run the tests

`npm run test:status` (or `node --test tools/status-dashboard/core.test.mjs`).
