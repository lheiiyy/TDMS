# Status dashboard

Read-only live page for the TDMS loop and the platform plan (spec: `docs/design-status-dashboard.md`, task TDMS-STATUS-DASH). Static files, no backend, no dependency. Plan progress comes from the `## Slice status` table in `docs/PROJECT-STATE.md` (TDMS-STATUS-LIVE); a wrong table shows an error on the page instead of numbers. It never writes to GitHub.

## Files

- `index.html`: markup, styles, Content-Security-Policy (`connect-src https://api.github.com` only).
- `core.js`: pure rules (`parsePlan`, `parseStatusTable`, `parseMilestones`, `milestoneState`, `loopWork`, `turnOf`, `needsYou`, `parseLoopHeader`, `riskOf`, `stale`, `planProgress`). Tested by `core.test.mjs`.
- `app.js`: the only file with `fetch`, the clock and `localStorage`. Refresh runs every minute and pauses while the tab is hidden.

## Token steps (done by hand, never in git or in chat)

1. On GitHub: Settings, Developer settings, Fine-grained tokens, Generate new token.
2. Resource owner: the repository owner. Repository access: only this repository. Expiry: 90 days.
3. Read-only permissions: Metadata, Contents, Issues, Pull requests, Actions, Checks.
4. Open the page, enter `owner/name` and the token, and tap Save. Both stay in this browser (`localStorage`). "Forget token" clears them.

## Host it on Render (Leo, by hand, on the tablet)

The site must serve only `index.html`, `app.js` and `core.js`. The fixtures hold real issue and PR text from this private repository, so tests, fixtures, screenshots and this README are never published. Values marked UNVERIFIED could not be checked from the cloud session (render.com is blocked): if the Render form differs, say so and do not guess.

1. In the Render dashboard, tap New, then Static Site.
2. Repository: `<owner>/tdms`, where `<owner>` is the GitHub account that owns this repository (connect GitHub if asked, and pick the repository from the list; UNVERIFIED).
3. Name: any name, for example `tdms-status` (UNVERIFIED).
4. Branch: `main`.
5. Root Directory: leave empty.
6. Build Command (one line):

```
mkdir -p dist/status && cp tools/status-dashboard/index.html tools/status-dashboard/app.js tools/status-dashboard/core.js dist/status/
```

7. Publish Directory: `dist/status`.
8. Auto-Deploy: Yes (on every push to `main`). Add no environment variable.
9. Tap Create Static Site, wait for the first deploy, then open the `onrender.com` address. The page asks for the token (next section); it is kept only in that browser.
10. UNVERIFIED: the plan name (Free) and the exact labels of the form on a tablet.

## Run the tests

`npm run test:status` (or `node --test tools/status-dashboard/core.test.mjs`).
