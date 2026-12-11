# Design: TDMS live status dashboard

Task ID: `TDMS-STATUS-DASH`. Status: design for Leo's review (2026-11-09). No code is written until Leo approves this spec and the plan that follows it (CLAUDE.md, Batch approval per slice).

## 1. Purpose and success

Leo (Training Officer, owner) needs one page that shows, at a glance and live, where TDMS stands, without reading GitHub issues, pull requests or long chats.

The page is successful when Leo opens one URL on his tablet and, within five seconds, sees:

1. What needs him now (an approval, a merge, a decision, a stuck run).
2. The state of the autopilot loop (which issue, whose turn, CI, the last merge).
3. Progress of the platform plan FS-01..FS-41 (done, in progress, next, blocked).

It refreshes by itself at least once a minute, costs no Claude tokens to view, and puts no secret in git.

Sources of intent: Leo's request of 2026-11-09 ("live", "HTML or a better system", "base it on GitHub Radar"); his answers "Loop + plan progress" and "create our own, based on GitHub Radar".

## 2. Non-goals

- No write action. The page never comments, labels, merges or fires a task. Merging stays with Leo's explicit word (D073).
- No notifications or push messages.
- One repository only (`lheiiyy/tdms`). No history, trends or analytics.
- No GitHub Projects v2 data (it needs GraphQL and a classic token).
- No backend, no database, no build step, no new dependency (CLAUDE.md: a new dependency is a scope change).

## 3. Basis: GitHub Radar

[GitHub Radar](https://www.dsebastien.net/github-radar/) (MIT) shows that a browser-only page can read a private repository directly from `api.github.com` with a fine-grained personal access token that never leaves the browser. We reuse that idea, not its code: it has no loop board, no plan progress and no "needs you" list, and it is built on a framework we would have to add as a dependency.

## 4. Architecture

Static files, no server. The browser calls the GitHub REST API directly.

```
tools/status-dashboard/
  index.html    markup, styles (design tokens, light and dark), CSP meta
  app.js        fetching, refresh loop, rendering (DOM only; no innerHTML with data)
  core.js       pure functions, no I/O, no clock: parsing and derivation
  core.test.mjs node:test unit tests for core.js
  fixtures/     real excerpts: PLAN.md table, issue and PR JSON, loop comment headers
```

`core.js` is a classic script that sets `globalThis.StatusCore` and exports with CommonJS when `module` exists, so the browser and `node --test` use the same file. `app.js` is the only file that calls `fetch`, reads the clock or touches `localStorage`.

Units and their contracts:

| Unit                                   | Does                                                                                                                                                                                         | Uses                        |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `core.parsePlan(markdown)`             | FS rows: id, feature, blocked-by, size (any token, not only S, M or L), phase heading; must return all 41 rows                                                                               | plain text                  |
| `core.parseStatusTable(markdown, ids)` | Map of FS id to status and note from the `## Slice status` table of `docs/PROJECT-STATE.md` (TDMS-STATUS-LIVE); throws on an unknown word, an unknown id, a duplicate row or a missing table | plain text                  |
| `core.turnOf(issue)`                   | Who acts next: Lead, Owner, Code, none                                                                                                                                                       | labels                      |
| `core.needsYou(state)`                 | Ordered list of actions for Leo, each with text and link                                                                                                                                     | issues, PRs, comments, plan |
| `core.parseLoopHeader(body)`           | `{from, type, pr, head, verdict}` from `<!-- loop:v1 ... -->`                                                                                                                                | comment text                |
| `core.riskOf(comments)`                | `high`, `normal` or `low` from the latest Lead plan comment (`Risk:` line)                                                                                                                   | comments                    |
| `core.stale(issue, now)`               | `code-working` older than 90 minutes                                                                                                                                                         | labels event time, now      |
| `app.load(token, repo)`                | Calls the API, returns raw state, handles ETag                                                                                                                                               | `fetch`                     |
| `app.render(view)`                     | Writes the page with `textContent`                                                                                                                                                           | DOM                         |

## 5. Data and API calls (read-only)

All calls use `Authorization: Bearer <token>` and `Accept: application/vnd.github+json`. Conditional requests (`If-None-Match` with the stored ETag) keep a refresh from using the rate limit when nothing changed.

| Need                                   | Call                                                             |
| -------------------------------------- | ---------------------------------------------------------------- |
| Open issues and PRs with labels        | `GET /repos/{r}/issues?state=open&per_page=100`                  |
| Open PR detail (mergeable state, head) | `GET /repos/{r}/pulls?state=open`                                |
| CI on each open PR head                | `GET /repos/{r}/commits/{sha}/check-runs`                        |
| Latest loop comments and risk          | `GET /repos/{r}/issues/{n}/comments?per_page=100` per open issue |
| Label times (stale claim)              | `GET /repos/{r}/issues/{n}/events` per issue with `code-working` |
| Slice status table                     | `GET /repos/{r}/contents/docs/PROJECT-STATE.md` (Base64)         |
| Recent merges and main hash            | `GET /repos/{r}/commits?sha=main&per_page=5`                     |
| The plan                               | `GET /repos/{r}/contents/docs/PLAN.md` (Base64)                  |
| Loop health                            | `GET /repos/{r}/actions/runs?per_page=5`                         |

A typical refresh makes 8 to 15 calls. At one refresh a minute that is under 1,000 calls an hour against the 5,000 an authenticated token allows. Refresh pauses when the tab is hidden.

## 6. Derivation rules

**Whose turn** (from the labels in the github-loop skill):

| Label                  | Turn                                 |
| ---------------------- | ------------------------------------ |
| `to-code`, `to-review` | Lead                                 |
| `awaiting-approval`    | Leo                                  |
| `code-working`         | Code (stale after 90 minutes)        |
| `reviewed`             | Code, unless `needs-leo` is also set |
| `needs-leo`            | Leo                                  |
| `done`                 | none                                 |

**Needs you now** (ordered; each item has a link to the issue or PR):

1. `awaiting-approval`: "Reply `APPROVED` or `REVISE:` on #N".
2. `reviewed` and `needs-leo` with an open PR, risk `high`: "Tap Merge on PR #M (merge commit), then reply `CONTINUE: merged` on #N".
3. Same, risk `normal` or `low`: "Comment `OK i-merge #M`".
4. `needs-leo` without an open PR: "Answer #N with `CONTINUE:` or `REVISE:`" with the first line of the latest agent question.
5. Open PR with no loop issue: "Review PR #M".
6. Stale `code-working`: "No reply for N minutes; fire the Code task".
7. The next three FS rows that are not done and whose "Blocked by" names something other than FS ids (a real decision, such as "schema OK" or "CD-01"): "Decision needed: <blocked-by text>". A row blocked only by FS ids is not listed here; the Plan section shows it as "Waits for FS-06".

**Plan progress (TDMS-STATUS-LIVE).** FS rows come from the tables in `docs/PLAN.md`; the status of each row comes only from the `## Slice status` table in `docs/PROJECT-STATE.md` (Done, In progress, Next, Blocked; a slice not listed is Not started). A merged-PR title count (`fsDone`) is no longer used, so the two sources cannot disagree. An open issue or PR title that names an FS id lifts a Not started or Next slice to In progress, never a Done or Blocked one. A wrong table shows an error banner with the parser's message instead of numbers. The page also shows each slice's Note, the milestone line (PLAN §12; REL-1 names a phase, so it is not tracked) and the open Autopilot issues as current loop work. `FS-00` and `FS-00b` are ignored.

## 7. Interface

Mobile first, one column on a phone, two on a tablet in landscape. Design tokens on `:root`, a dark variant under `prefers-color-scheme`, no fixed widths, 16 px side gutters, tap targets of at least 44 px, no horizontal scroll. UI text is plain formal English (CLAUDE.md).

Order of sections: header (repo, main hash, last refresh time, Refresh button); **Needs you now**; **Loop** (issue cards grouped by whose turn, open PRs with CI and mergeable state, last Loop fire run, last five merges); **Plan** (overall bar, per-phase bars, Next, Blocked list). Colour is never the only signal: every status has a word.

First run shows a setup panel: repository (`owner/name`), token field, a short instruction for creating the token, and a Save button. Both values are stored in `localStorage`. A "Forget token" button clears them.

## 8. Token and security

- Fine-grained personal access token limited to the single repository, read-only: Metadata, Contents, Issues, Pull requests, Actions, Checks. Expiry 90 days. Created by Leo; never pasted into git, a chat or a commit.
- The token is sent only to `api.github.com`. A `Content-Security-Policy` meta tag restricts `connect-src` to `https://api.github.com` and blocks other origins.
- Issue titles, comments and PR text are untrusted input: rendered only with `textContent` and `setAttribute` on known attributes; links are built from numbers, never from text.
- The code contains no repository name, token or ID, so it is safe to host anywhere, including a public location. The repository name is entered at setup.
- `localStorage` access is wrapped in try/catch; the page works (asking for the token each load) when it is unavailable.
- A read-only token cannot change the repository, so a bug in the page cannot merge, comment or deploy.

## 9. Errors and degraded states

Each panel loads independently and shows its own message; the page is never blank.

- `401`: show the setup panel with "Token rejected or expired".
- `403` with rate-limit headers: show the reset time and keep the last good data.
- `403` on one endpoint (for example the token lacks Checks): that panel says "No permission for this panel" and the rest keep working.
- Offline or a server error: keep the last good data and show "Stale since HH:MM".
- `docs/PLAN.md` changes shape and `parsePlan` finds no FS row: the Plan panel says so instead of showing 0%.

## 10. Hosting

**Update (TDMS-STATUS-LIVE):** the page is hosted as a free Render static site that publishes only `index.html`, `app.js` and `core.js`; Leo's steps are in `tools/status-dashboard/README.md` (values UNVERIFIED until he sees the form). The options below are the original analysis.

Leo must be able to open one link on his tablet. Two options, decided by a cheap check first.

1. **Check (Lead, before any code, with Leo's OK):** publish a tiny test page as a Claude Artifact that calls `https://api.github.com/rate_limit` (no token) and show whether the browser allows it. This is not yet verified; a published page may block outside network calls.
2. **If it works:** publish the dashboard as an Artifact. It is private to Leo until he shares it.
3. **If it is blocked:** host the same static files from a separate public repository on GitHub Pages (free). That is safe because the files hold no data and no secret. Creating that repository and enabling Pages need Leo's explicit OK at that time.

Deploying to either place is outside this repository's deploy rules and is a separate OK from Leo; this slice only delivers the files and tests.

## 11. Testing

- `core.test.mjs` (node:test), written first: `parsePlan` on a real `docs/PLAN.md` excerpt (41 rows, the header line, a changed shape); `parsePlan` returns 41 rows (a row whose size is not S, M or L, such as FS-08, must not be dropped); `turnOf` for every label; `needsYou` for each of the seven rules and their order; `riskOf`; `stale` at 89 and 91 minutes; `parseLoopHeader` on a plan, result and verdict header.
- A guard test: `core.js` contains no `fetch`, `Date`, `localStorage` or `document`.
- Manual check on the finished page with mocked responses at 390 px and 768 px widths (screenshots), both colour schemes, and with the token missing, wrong and rate-limited.
- Wiring: a `test:status` script runs `node --test tools/status-dashboard/core.test.mjs`, added to the `test` chain in `package.json`. CI already runs `npm test`.

## 12. Slice and risk

One slice, one pull request, from a `claude/` branch:

1. Tests first (`core.test.mjs`, fixtures), then `core.js`.
2. `app.js` and `index.html`.
3. `package.json` test script, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, a short `tools/status-dashboard/README.md` (token steps).

Expected `Risk: normal` (new tooling folder, no auth, schema, permissions or `.github/` change); the Lead confirms it when writing the plan. Files in scope for the plan: `tools/status-dashboard/`, `package.json`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/design-status-dashboard.md`. Not deployed by this slice.

## 13. Assumptions to confirm

- A fine-grained read-only token can read Actions runs and check runs on this private repository. If a panel is denied, it degrades as in section 9.
- Hosting follows the check in section 10; the choice is made after the check, not before.
- The loop labels and the `Risk:` line in the Lead plan comment stay as in the github-loop skill; if they change, `core.js` and its tests change with them.
