# Plan FS-16: web sign-in, forced password change, session wiring, error envelope handling

Task ID: FS-16 (docs/PLAN.md FS-16 row; Milestone M1). Issue #114. Risk: high (login and session handling).
Source: the Lead's plan on issue #114 (comment of 2026-11-26, re-confirmed 2026-12-01), approved by the owner (APPROVED, 2026-12-01).

## 1. Business plan

- Problem: the web app is a shell with placeholder pages (FS-15). Nobody can sign in. FS-14 delivered the API; FS-16 gives the first usable demo (Milestone M1).
- Users: every TDMS user; Leo tests on a phone, a tablet and a desktop.
- Value: sign in, change the temporary password and sign out work on staging with synthetic data.
- Scope (one PR, apps/web plus docs): a web API client, session state, a sign-in screen, a forced change-password screen, sign-out, a route guard, readable messages for every envelope error code.
- Out of scope: password reset and mail (FS-17), permissions and capability navigation (FS-18, FS-27), user admin screens, any schema change, any apps/api change, any real employee data, hosting changes.
- Success: PLAN acceptance. Sign in, forced change and sign out work against staging; 401, 403 and 409 are shown correctly; Android Chrome and iOS Safari; three widths.
- Risks: the session cookie may not pass through the Render proxy (proven only by Leo's staging test; if it fails, BLOCKED, a custom domain is Leo's cost decision); WebKit may not install for Playwright (UNVERIFIED in the PR).
- Effort: one PR.

## 2. Architecture

- Same-origin staging (Leo, 2026-11-26, option 1): the Render rewrite `/api/*` on `tdms-web-staging` makes web and API one origin. `VITE_API_BASE_URL` on the web service is the web staging origin (a step for Leo). The API `WEB_ORIGIN` stays that URL. No change to `api-base.ts` rules.
- The web API client (`apps/web/src/auth/client.ts`) is the only code that calls HTTP: it includes the session cookie on every call, sends `X-TDMS-CSRF: 1` on every write, unwraps the envelope and never throws on an API error.
- Session state is a reducer (`loading`, `signed-out`, `must-change`, `signed-in`) held by `AuthProvider`; it starts with `GET /auth/me`. The guard is in the web layer; the API gate is the authority.
- No password, token or cookie value in state, storage, URL, console or error text.
- No new dependency (no jsdom, Testing Library, router or form library). No schema or apps/api change. Open item (a): no API fix; any 401 means signed out. Open item (b): Leo runs the first-Admin bootstrap on his own computer (docs/STAGING.md).
- Deviation recorded in the build: the FX-002 password hint is a small local check in `apps/web/src/auth/passwordHint.ts` (8 to 128 characters, a letter and a number), a hint only; the server is the authority. Importing `@tdms/shared` into the web needs `apps/web/package.json`, `package-lock.json` and `tools/approved-dependencies.json`, which are outside the plan's files, so it is left for a later slice.

## 3. Tasks (one commit each, each cites FS-16)

1. Plan file. Check: file exists, no secret or real ID.
2. Pure client core (/tdd): `client.ts`, `errors.ts`, `session.ts`, `passwordHint.ts`. Check: Vitest.
3. State and guard: `AuthProvider.tsx`, `useAuth.ts`, `App.tsx`. Check: Vitest.
4. Screens: `SignInPage`, `ChangePasswordPage`, a Sign out control in the shell. Check: Vitest `renderToString`.
5. Playwright `apps/web/e2e/auth.e2e.ts` with mocked `/api/v1/auth/*`; screenshots in `docs/screens/fs-16/`.
6. Docs: DECISIONS, STAGING, API-CONTRACT section 12, PROJECT-STATE, CHANGELOG.

## 4. Test plan

Vitest (node, `react-dom/server`, pure functions). Playwright (Chromium; WebKit where it installs) with mocked auth routes at 360, 768 and 1280. "Tests pass" means exit 0 for the local checks below. CI is not available (decision 6): `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build` and `npm run e2e -w apps/web`; the PR pastes each result. If Actions works before the merge, the verdict also waits for CI green on the exact head.

## 5. Merge plan

- Branch `claude/fs-16-web-sign-in`; merge commit; one PR; Leo taps Merge (Risk: high). The builder never merges.
- Release policy: no deploy.

Risk: high
CI required: no
Files in scope: docs/plan-fs-16.md, docs/DECISIONS.md, docs/STAGING.md, docs/API-CONTRACT.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/screens/fs-16/, apps/web/

## 6. Readiness

| Item | Status |
| --- | --- |
| FS-14 auth API, FS-15 shell | READY |
| Staging rewrite `/api/*` | READY |
| Cookie passes through the proxy | UNVERIFIED (Leo's staging test) |
| GitHub Actions and CI | BLOCKED (decision 6: local checks) |
| WebKit for Playwright | UNVERIFIED |

Leo's steps after the merge: set `VITE_API_BASE_URL` on `tdms-web-staging` and redeploy; run the first-Admin bootstrap; test on phone, tablet and desktop with the checklist in docs/STAGING.md.

APPROVED by Leo (owner, on delegation) on 2026-12-01
