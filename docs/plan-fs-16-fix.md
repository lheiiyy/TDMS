# Plan: fs-16-fix

Issue #118. Task ID for commits: `FS-16-FIX` (every commit, including the plan commit). A fix after FS-16, its own slice (not a ROADMAP row), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Status documents: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; Code updates them, no new status file.

## Goal

- Problem: staging runs on free hosting. The Render API and the Neon database sleep, so the first `GET /auth/me` after a pause can take 30 to 60 seconds. The screen shows only "Loading", with no explanation, no time limit and no retry (found by Leo on staging, 2026-12-03). Leo chose the message fix; a paid plan and a keep-alive pinger are out of scope.
- Users: Leo (owner, tests on phone, tablet and desktop); later every TDMS user.
- Scope (one PR, `apps/web` plus docs): (1) a time-aware loading state; (2) a time limit on every client request; (3) one automatic retry of the start-up `me` check, then a retry screen; (4) a write timeout is never retried automatically; (5) security as in FS-16; (6) tests.
- Out of scope: `apps/api`, `db/`, hosting, a keep-alive pinger, a paid plan, screens other than the retry state, permissions, FS-17, any new dependency.
- Decisions (made in this plan, for Leo to confirm with APPROVED):
  - Time limits, named constants in `client.ts`: `ME_TIMEOUT_MS = 90_000` for the start-up `me` check (a cold Render start plus a Neon wake is about 60 s, so 90 s leaves a margin without hanging forever); `REQUEST_TIMEOUT_MS = 30_000` for every other call (the server is awake by then, and 30 s is longer than any normal reply). `STARTING_MESSAGE_DELAY_MS = 5_000` for the "server is starting" text.
  - Worst case at start-up: 90 s, one retry, 90 s, then the retry screen.
  - A timeout or network failure of `me` is never "signed out" and never "signed in": it opens a new state `unreachable` with its own screen.
  - Sign-out with a timeout or network failure does not sign the person out locally: the person stays signed in, sees "The request took too long. Check your connection and try again." (or "The server could not be reached."), and retries by hand. A 401 on sign-out still means signed out (API-CONTRACT section 12; unchanged).
  - The "server is starting" text also shows while a sign-in is pending (same delay), inside the sign-in screen, so a cold-start sign-in is explained too.
  - No DECISIONS entry is needed (no authority or contract change); the constants and their reasons live in code comments and this plan.
- Success: every request item below has a named file and test; the acceptance commands exit 0; CI green on the exact head.
- Risks: a wrong state transition could show a signed-out screen while the session is valid, or the reverse (mitigation: reducer tests for every transition); an auto-retried write could double-submit (mitigation: the retry exists only in the `me` start-up path, and a test proves it); `page.clock` in Playwright may not drive the abort timers (mitigation: the browser test uses delayed mocked routes; any deviation is reported).
- Effort: S to M (one PR, six tasks).

## Tasks

1. Plan file (Lead). Check: `check_plan.py` passes; no secret or real ID. Files: `docs/plan-fs-16-fix.md`.
2. Client timeout (Code, /tdd): in `apps/web/src/auth/client.ts` add the three constants, a per-call `timeoutMs` option and a test-only `timers` option (injected clock), an `AbortController` timer cleared in `finally`; an abort returns `{ ok: false, error: { code: 'TIMEOUT', status: 0 } }`, a network failure stays `NETWORK`; `authApi.me` uses `ME_TIMEOUT_MS`, the other calls `REQUEST_TIMEOUT_MS`. In `errors.ts` map `TIMEOUT` to "The request took too long. Check your connection and try again." and add the helper `isUnreachableError` (TIMEOUT or NETWORK). Check: Vitest in `core.test.ts` with a fake fetch and fake timers, no real waiting.
3. Session state (Code, /tdd): in `session.ts` add the status `unreachable` and the actions `unreachable` and `retry`; `retry` goes back to `loading`. `AuthProvider.tsx`: the start-up effect retries `me` once after TIMEOUT or NETWORK, then dispatches `unreachable`; expose `retry`; `signIn` and `changePassword` return the TIMEOUT message and never retry; `signOut` on TIMEOUT or NETWORK keeps the state and returns the message; 401 handling, cookie and CSRF unchanged; `useAuth.ts` gets the new members. Check: Vitest reducer and mapping tests, including "a timeout never produces signed-out or signed-in".
4. Screens (Code): new `useSlowAfter.ts` (a hook with an injectable delay) and `AuthGate.tsx`: `loading` shows "Loading", and after 5 s "The server is starting. This can take up to a minute." in a `role="status"` `aria-live="polite"` region; `unreachable` shows "The server could not be reached. Try again in a moment." and a "Try again" button of at least 44 px; `SignInPage.tsx` shows the starting text while a sign-in is pending; the shell and the change-password screen show the sign-out or write-timeout message in a `role="alert"` line. No other screen changes. Check: Vitest `renderToString` tests for each state and the message timing.
5. Playwright (Code): extend `apps/web/e2e/auth.e2e.ts` (mocked routes, Chromium): a slow `me` shows the starting message; a timed-out `me` shows the retry screen after the one automatic retry; "Try again" with a good reply signs in; a sign-in timeout shows the write message and no second request is sent. Screenshots of the retry screen at 360, 768 and 1280 px in `docs/screens/fs-16-fix/`. The existing FS-16 tests keep passing.
6. Docs (Code): this plan's Status section, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: only these docs and `docs/screens/fs-16-fix/` change under `docs/`.

Model plan: build opus; review opus (sensitive session code in apps/web/src/auth, Risk: high); fix opus, opus on a second attempt

Per D083, Code checks this plan against the request first; the phase 2 result carries `Plan check: N of N request items covered`. Request items (N = 9): 1 starting message after about 5 s (named constant, polite live region, "Loading" first); 2 time limit on every request (named constants, 90 s start-up `me`, 30 s others, reasons in the plan); 3 typed `TIMEOUT` result, never an exception; 4 one automatic retry of the start-up `me` after a timeout or network failure; 5 the retry screen with the exact text and a 44 px "Try again" button; 6 no automatic retry of a write, with the exact write message; 7 security as in FS-16 (a timeout is never signed in or signed out; cookie, CSRF and 401 handling unchanged; no password, token or cookie value in any state or message); 8 Vitest (injected clock and fetch, message timing, TIMEOUT mapping) and Playwright (slow `me`, timeout to retry screen, successful retry), existing FS-16 tests keep passing, no new dependency; 9 the diff limited to `apps/web` and the listed docs.

## Tests

- Vitest (`npm test` runs `test:workspaces`): `core.test.ts` (timeout, retry, mapping, reducer) and `screens.test.tsx` (`renderToString` per state, message timing), node environment, injected fetch and timers, no real waiting.
- Playwright (`npm run e2e -w apps/web`, not part of `npm test`): the browser cases in task 5 at 360, 768 and 1280 px in Chromium; WebKit only if it installs (UNVERIFIED otherwise, said in the PR).
- "Tests pass" means: `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps` and `npm run build` exit 0, `npm run e2e -w apps/web` passes in Chromium, CI is green on the exact head, and `git diff origin/main` stays inside Files in scope.
- Cannot run in a cloud session: a real cold start of Render and Neon (Leo checks it on staging after the merge).

## Merge plan

- Branches: `claude/fs-16-fix` for this plan; build branch `claude/fs-16-fix-build` from updated `main`. One PR, no stacked PRs.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, CI green on that head, the owner-proxy audit `PASS`, and Leo's own Merge tap (Risk: high, D084; the builder never merges).
- Release policy: no deploy.
- Commits: FS-16-FIX: <what changed>

Risk: high
CI required: yes
Files in scope: docs/plan-fs-16-fix.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/screens/fs-16-fix/, apps/web/

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repo access, labels, skill, issue form | READY | readiness.py: all present |
| FS-16 code (client, session, provider, gate, e2e) | READY | on main; read for this plan |
| CI (GitHub Actions, 3 workflows) | READY | found by readiness.py |
| Merge method | READY | merge commits allowed |
| Open PRs touching `apps/web/src/auth` | READY | 0 open |
| New dependency or external service | NOT REQUIRED | none |
| Playwright Chromium | READY | `apps/web/e2e/auth.e2e.ts` exists from FS-16 |
| WebKit for Playwright | UNVERIFIED | the cloud session may not install it |
| Rulesets, branch protection | NOT REQUIRED | private repo on a free plan; the loop merge gate is the check |
| Real cold start on staging | UNVERIFIED | only Leo can test it after deploy |

Leo's steps: reply `APPROVED`; later tap Merge after the Lead's APPROVED verdict, green CI and the proxy audit `PASS`; after the merge, redeploy the web staging service and test a cold start (leave the app idle 15 minutes, open it, expect the starting message, then the sign-in screen).

## Status

- 2026-12-03: approved by Leo with two amendments, now part of this plan: (1) the automatic retry of the start-up `me` waits `RETRY_DELAY_MS = 3_000` (also after a network failure) and uses `REQUEST_TIMEOUT_MS` (30 s), not 90 s, so the worst case is 90 s + 3 s + 30 s before the retry screen; (2) on the start-up `me`, a 502, 503 or 504 without a TDMS envelope, or any reply that is not a TDMS envelope (`BAD_RESPONSE`), is handled like `NETWORK` (one retry, then `unreachable`), never signed out; a 503 with the envelope (`CONFIG_MISSING`) keeps the FS-16 message; on a write the same reply shows "The server could not be reached. Try again in a moment." with no automatic retry.
- Tasks 2 to 6 built on `claude/fs-16-fix`: `client.ts` (time limits, `TIMEOUT`), `errors.ts` (`isUnreachableError`, messages), `session.ts` (`unreachable`, `retry`), new `startup.ts` (start-up check and sign-out outcome, pure apart from the injected calls), `AuthProvider.tsx`, `useAuth.ts`, new `useSlowAfter.ts`, `AuthGate.tsx`, `SignInPage.tsx`, `ChangePasswordPage.tsx`, and the shell's alert line for a sign-out message (`Shell.tsx`, `AccountControls.tsx` type only).
- Behaviour changes to FS-16, as this plan requires: a reply that is not an envelope now reads "The server could not be reached. Try again in a moment." (before: "Something went wrong. Try again." or, for a 503 page, "The service is not ready. Try again later."); such a reply never counts as signed out, even with status 401; a sign-out without an answer (timeout, no reply, gateway page) keeps the person signed in (before: signed out locally). A 401 on sign-out still signs out.
- Deviation from the Risks line: `page.clock` does drive the time limits, because the client aborts from its own `setTimeout` (not `AbortSignal.timeout`), so the browser tests use the page clock with held or never-answered routes instead of real delays.
- Open: WebKit UNVERIFIED; a real cold start of Render and Neon UNVERIFIED until Leo's staging test.

APPROVED by Leo on 2026-12-03
