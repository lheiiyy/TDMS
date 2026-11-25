# Plan: fs-14

Issue #103. Task ID for commits: `FS-14` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-14), so Leo's `APPROVED` on this plan is the slice approval for all four PRs, and it is also the explicit security OK that PLAN section 4 requires. Choices below that Leo must pick are marked **Leo decides**; where Leo replies only `APPROVED`, the recommended option applies. Status documents: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; Code updates them, no new status file. The slice runs alone.

## Goal (business plan)

- Problem: the API has no sign-in. Every later slice (FS-16 web sign-in, FS-17 reset, FS-18 authorization, FS-21 users) needs a trusted caller identity first.
- Users: Leo (first Admin); later the TDD team roles (O, S, M, Sr, A).
- Value: a safe sign-in core (argon2id, opaque cookie session, throttle, forced change) before any real data (FS-33).
- Scope: `POST /api/v1/auth/sign-in`, `POST /api/v1/auth/sign-out`, `GET /api/v1/auth/me`, `POST /api/v1/auth/change-password`; migration `0007` (`roles`, `users`, `sessions`); pure rules in `packages/shared`; the session guard, CSRF check and cookie; the owner-run first-Admin bootstrap script; log redaction for secrets; docs.
- Out of scope (as the request): web screens (FS-16), reset and mail (FS-17), authorization guards, PERM registry and scope engine, `capabilities` and `scope` in responses (FS-18), user administration and role changes (FS-21), delegations (FS-20), real employee data, any deploy or hosting change, picomatch and effect handling.
- Success: each PLAN acceptance item has a named test (section 4); every per-PR check exits 0; Leo's security OK is recorded.
- Risks: account takeover (PLAN risk table); a native dependency failing in the Render image; a cross-site cookie on staging (decision 3); the lock message revealing an ID (decision 4). Residual risks are named, not hidden.
- Effort: L (four PRs).

## 2. Architecture and the decisions for Leo's OK

Sources read: PLAN sections 4, 5 and 12; DATA-MODEL ENT-020, 024, 025 and 030; CONFIGURATION CFG-001 to CFG-003 and FX-002; API-CONTRACT sections 4 and 5; STAGING; the API Dockerfile; migrations 0001 to 0006; `cors.ts`, `setting-registry.ts`, `redact.ts`, `ids.ts`.

Flow: `AuthController` (sign-in is public; sign-out, me and change-password need a session) -> `SessionGuard` and `CsrfGuard` -> `AuthService` -> `PasswordHasher` port (argon2id adapter), `UsersRepository`, `SessionsRepository`, `SettingsService` (CFG-001 to CFG-003), `Clock`, `AuditWriter` -> pure rules in `packages/shared` (`authRules`). Only repositories touch the database. Rules do no I/O and never read the clock (the caller passes `now`).

### Decision 1: the argon2id package (new dependency) - Leo decides

| Option | Package | Notes |
| --- | --- | --- |
| A (recommended) | `@node-rs/argon2` `2.2.2` | Rust, N-API, published 2026-10-06 (more than two weeks old). The prebuilt binary for each platform comes as an optional package (`linux-x64-gnu` and `linux-arm64-gnu` cover the `node:22.23.4-bookworm-slim` image). No install script and no compiler, so it works with the Dockerfile's `npm ci --ignore-scripts` unchanged. Returns standard PHC strings. |
| B | `argon2` `0.45.1` (node-argon2) | C reference code, published 2026-07-21. Ships prebuilds loaded by `node-gyp-build`; expected to work with `--ignore-scripts`, but it falls back to a compiler when a platform has no prebuild, and the slim image has none. 0.45.2 is only 17 days old, so 0.45.1 is the safe pin. |
| C | `hash-wasm` `4.12.0` | Pure WebAssembly, no native part, no platform risk; about 2 to 3 times slower than native, which is a cost on a free Render instance. |

Why A: the smallest deployment risk (nothing to compile, nothing to run at install). Before installing, Code runs `npm view @node-rs/argon2@2.2.2` and, after the install on the branch, `npm audit --omit=dev`; any advisory on this package or its platform packages stops the slice (BLOCKED). The advisory status is UNVERIFIED in this planning run: Code checks it. Nothing is installed before Leo's OK. The OK'd exact pin goes into `tools/approved-dependencies.json` (`apps/api` dependencies). No other new package: cookies use Express's built-in `res.cookie`, the `Cookie` header is read by a small local function, tokens use `node:crypto` (`randomBytes(32)`, `createHash('sha256')`).

Parameters (a security choice; Leo's OK on this plan covers it): argon2id, memory 19 MiB (19456 KiB), 2 passes, 1 lane (the OWASP minimum profile), a 16-byte random salt, a 32-byte output, stored as a PHC string in `users.password_hash`. They are constants in the adapter (not a CFG key). Each hash carries its own parameters, so a later change can rehash at the next sign-in.

### Decision 2: schema, migration `0007_auth` (Leo's schema OK)

- `roles` (ENT-025, seed): `role_code` primary key, `name`, `is_tdd_role`; seven rows (officer, supervisor, manager, senior, admin, storehead, area). Added here because `users.role_code` references it and no earlier slice owns it.
- `users` (ENT-024, MUT, ID prefix `USR-`): `user_id`, `person_id` (**nullable, no foreign key**, see below), `hr_employee_no` (text, digits only, unique), `short_name` (unique among active), `email` (nullable, unique among active when set), `role_code` -> `roles`, `password_hash`, `must_change_password`, `failed_attempts` (default 0), `cooldown_until`, `last_login_at`, `execom_officer` (default false), `status` (`active` or `deactivated`), `row_version`, and the standard MUT columns used by the existing tables. The DATA-MODEL text "salted, repeated hashing" is updated to argon2id.
- `sessions` (ENT-030): `id` (uuid primary key; ENT-030 has no ID prefix), `token_hash` (bytea, 32 bytes, unique; only the SHA-256 of the token), `user_id` -> `users`, `created_at`, `last_activity`, `ended_at`, `ended_reason` (`sign_out`, `idle`, `password_changed`, `deactivated`). No IP address or browser string is stored (not in the packet). The purge trigger of ENT-030 is deferred (open item).
- `audit_log.user_id` gets the foreign key to `users` that migration `0001` promised for FS-14. The migration fails loudly if an existing audit row holds a user id that is not a user.
- The `id_counters` CHECK is extended with `USR`, as `0006` did for `SBV` and `SBM`; `down` restores it.
- `persons` (ENT-020) does not exist yet. **Leo decides:** A (recommended) `users.person_id` is a nullable text column with no foreign key now, and the persons slice adds the key; B add a minimal `persons` table here (a table beyond this packet, needs its own schema OK); C stop until persons exists (blocks FS-14). With A, the bootstrap Admin has no person row, which is acceptable for a first or synthetic Admin.
- **ID width conflict (Leo decides):** the request says 6 digits, but DATA-MODEL section 2 and `packages/shared/src/ids.ts` state `USR` as `USR-nnnn` (4 digits). Recommended: keep the stated registry (`USR-0001`); 6 digits would change an authority document.
- No other column or table is added. Anything else stops the slice with `BLOCKED — REASON — DECISION REQUIRED`.

### Decision 3: cookie, CSRF, CORS - Leo decides the open item

- Cookie name `__Host-tdms_session` in staging and production (the prefix forces `Secure`, `Path=/` and no `Domain`). In `development` and `test` only, the name is `tdms_session` and `Secure` is off, so http://localhost works. Flags: `HttpOnly; Secure; SameSite=Lax; Path=/`. No `Max-Age`: a browser-session cookie; the real limit is the server-side idle rule (CFG-001). Value: 32 random bytes in base64url; only its SHA-256 is stored. Sign-out clears the cookie and ends the row. Every sign-in issues a new token (no fixation).
- No absolute session lifetime is in the request or in CONFIGURATION, so none is built (a hard-coded one would be a hidden rule). **Open item for Leo:** add a CFG for an absolute cap later if wanted.
- Idle: a session is valid while `now - last_activity <= CFG-001 minutes`, checked at the next request (N4). `last_activity` is written at most once a minute per session (API-CONTRACT, `auth.me`), so idle is accurate to about one minute. An expired session gets `SESSION_EXPIRED` and its row is ended with reason `idle`.
- CSRF (option A, recommended): every `POST`, `PUT`, `PATCH` and `DELETE`, sign-in included, must carry the header `X-TDMS-CSRF: 1`, and when an `Origin` header is present it must equal `WEB_ORIGIN`; otherwise `FORBIDDEN` and no change. A custom header cannot be sent cross-origin without a CORS preflight, and CORS allows only `WEB_ORIGIN`. Option B: a per-session synchronizer token returned by sign-in and `me` (more state and more client code). Safe methods never change state.
- CORS: `cors.ts` changes to `credentials: true` for the single `WEB_ORIGIN` and allows the `Content-Type` and `X-TDMS-CSRF` headers. The web client (FS-16) must send `credentials: 'include'` on every call and the CSRF header on writes.
- **Staging open item (for FS-16, not a silent assumption):** the staging API and web are `tdms-api-staging.onrender.com` and `tdms-web-staging.onrender.com`. `onrender.com` is on the Public Suffix List, so these are two different sites. A `SameSite=Lax` cookie is not sent on a cross-site `fetch` or XHR, so sign-in would look fine but every next call would arrive unauthenticated. This slice's tests run same-origin and cannot show it. Options before FS-16: (1) one custom domain with `app.` and `api.` subdomains (same site; a domain has a cost, Leo decides); (2) serve the API under the web origin through a Render rewrite (UNVERIFIED that a static-site rewrite can proxy to an external URL); (3) `SameSite=None`, which contradicts the fixed rule and meets third-party cookie blocking on iOS Safari; not recommended. Recommendation: (1). FS-14 changes no hosting.

### Decision 4: throttle - Leo decides one point

- Counters sit on the user row. A wrong password for an active user, in one transaction with its audit row, adds 1 to `failed_attempts` (row locked, so concurrent tries all count). At CFG-002 failures the service sets `cooldown_until = now + CFG-003 minutes`, resets `failed_attempts` to 0 and audits `AUTH.LOCKED`. While `cooldown_until > now`, sign-in is refused without checking the password. Any success clears the counter.
- CFG-001, CFG-002 and CFG-003 are registered in the setting registry (this slice owns them) and read through `SettingsService`; no number is in code. No row gives `CONFIG_MISSING` (fail closed, as FS-11), so the three values must exist in `settings` before sign-in works; the bootstrap script inserts the documented defaults (30, 5, 15) through `SettingsService` when none exist. CONFIGURATION marks the CFG-001 range 5 to 240 as "not approved": the rule only requires a whole number of 1 or more, and Leo confirms the range separately.
- Same response (acceptance): an unknown ID, a wrong password and a deactivated user return the same status, body and `AUTH_FAILED` message. The service always runs one argon2id verify: for an unknown ID or a deactivated user it verifies against a fixed dummy hash made at start with the same parameters, so the work and the timing class match. No early return before the verify.
- **Leo decides what a paused account sees:** A (recommended, follows API-CONTRACT) `AUTH_LOCKED` with `retry_after` seconds for an existing, paused ID. This shows that the ID exists to someone who already failed CFG-002 times; accepted because an Employee ID is not a secret. B one generic message with no `retry_after` for everything (hides existence, the user cannot see the wait; changes API-CONTRACT). C also throttle unknown IDs in a separate table (full hiding; a table beyond the packet). Wrong ID and wrong password stay identical before the pause under every option.
- Audit events: `AUTH.SIGNIN`, `AUTH.FAILED`, `AUTH.LOCKED`, `AUTH.SIGNOUT`, `AUTH.PASSWORD_CHANGED`. The failed row for an unknown ID stores no ID and no value (the field could hold a typed password). Code checks that `audit_log.user_id` may be null; if not, it stops (schema beyond the packet).

### Decision 5: forced password change

- While `must_change_password` is set, the guard refuses every endpoint except `me`, `change-password` and `sign-out` with `FORBIDDEN`. `me` returns the flag.
- Password rule: FX-002 (CFG-006) in CONFIGURATION: at least 8 characters, letters and numbers, not equal to the current password. It is defined, so there is no stop. Pure rule `authRules.checkPassword`; "not equal to current" is checked by verifying the new password against the current hash. **Leo decides:** an upper bound of 128 characters as an input guard against slow-hash abuse (not a policy; recommended).
- Change: needs the current password; a wrong current password counts on the same failed-attempt counter; success clears the flag, ends the user's other sessions (reason `password_changed`) and writes the audit row.

### Decision 6: owner-run first-Admin bootstrap

- `apps/api/src/scripts/bootstrap-admin.ts`, compiled to `apps/api/dist/scripts/bootstrap-admin.js`, run by Leo only. It reuses the hasher, rules and repositories, so the layers stay intact. Claude and CI never run it against staging or production.
- Inputs: the Employee ID and short name from arguments or environment; the temporary password from `BOOTSTRAP_ADMIN_PASSWORD` or, if unset, a hidden terminal prompt (it refuses without a terminal). Never from git, chat or logs. The temporary password must pass FX-002.
- It creates one user with role `admin` and `must_change_password = true`, one audit row `AUTH.BOOTSTRAP` (no secret) and the CFG defaults if absent, and prints only the new user id.
- It refuses (exit 1, no write) when: any user row exists (any environment); `APP_ENV=production` and any user exists (a named message; production itself is refused by the loader until FS-40); the `CI` variable is set; the settings are invalid. Staging and development use a synthetic Admin only (no real employee data before FS-33).

### Decision 7: logging

No password, hash, token or cookie value appears in any log, `error_log` row, audit row or error message. `redact.ts` gains the keys `password`, `current`, `new`, `new_password`, `password_hash`, `token`, `token_hash`, `cookie`, `set-cookie` and `authorization`. Validation errors never echo a submitted value. A test plants a password and a token, runs sign-in, failures, change and sign-out, then searches the captured logs, `error_log`, `audit_log`, every response body and every header.

### Endpoints and PERM ids

PLAN: every endpoint carries a PERM id except `GET /health`. These four are the pre-authorization methods of API-CONTRACT section 5 and have no PERM id in PERMISSIONS. FS-18 owns the registry, so this slice adds two documented placeholder decorators in `apps/api/src/auth/`: `@PublicAuthEndpoint()` (sign-in only) and `@SessionOnlyEndpoint()` (sign-out, me and change-password: any signed-in user, any role). It builds no authorization. **Leo decides:** `POST /api/v1/auth/sign-in` is a second public endpoint besides `GET /health`; CLAUDE.md requires Leo's OK for it. The FS-18 PERM test must list both. API-CONTRACT gets an appendix for the REST mapping; `capabilities` and `scope` are left out of the sign-in and me bodies until FS-18, and the session token is in the cookie, never in the body.

## Tasks (task breakdown)

Four PRs, one at a time, each branched from updated `main` after the previous merge, no stacked PRs. Five tasks.

1. **PR 1, schema (Code).** Migration `0007_auth` up and down (`roles` seed, `users`, `sessions`, the `audit_log` foreign key, `USR` in the `id_counters` CHECK); DATA-MODEL notes; migration README notes. Files: `db/migrations/0007_auth.up.sql`, `db/migrations/0007_auth.down.sql`, `db/migrations/README.md`, `docs/DATA-MODEL.md`, `apps/api/src/database/auth-schema.int.spec.ts`, `apps/api/src/database/schema-lint.int.spec.ts`, `apps/api/prisma/schema.prisma` (regenerated by `db:pull`, if tracked). Check: `npm run test:db` proves up, down and up again, the unique and check constraints, the foreign keys, and that `audit_log` is still append-only.
2. **PR 1, same PR, pure rules and settings keys (Code, /tdd).** `authRules`: `checkPassword` (FX-002 and the 128 bound), `failedAttempt`, `isPaused`, `retryAfterSeconds` (CFG-002 and CFG-003 arithmetic), `isIdleExpired`, `shouldTouch` (CFG-001, once a minute); CFG-001 to CFG-003 registered in `setting-registry.ts` with the rule "whole number of 1 or more". Files: `packages/shared/src/auth-rules.ts`, `packages/shared/src/auth-rules.test.ts`, `packages/shared/src/index.ts`, `apps/api/src/settings/setting-registry.ts` and its spec. Check: unit tests for each rule with the boundaries (exactly CFG-002 failures, exactly the pause end, exactly the idle limit); rules take `now` as an argument.
3. **PR 2, hasher and auth service (Code; adds the dependency only after Leo's OK).** The dependency pin, the `PasswordHasher` port and argon2id adapter, the dummy hash, `UsersRepository`, `SessionsRepository`, `AuthService` (sign-in, sign-out, session lookup, change password, throttle, audit in the same transaction), token helpers. No HTTP yet. Files: `apps/api/package.json`, `package-lock.json`, `tools/approved-dependencies.json`, `apps/api/src/auth/` (hasher, repositories, service, module, specs), `apps/api/src/app.module.ts`. Check: service integration tests (`test:db`) for throttle, lock and release, idle, deactivated user and change password; `npm run check:deps` and `npm audit --omit=dev` exit 0; a `docker build` of `apps/api/Dockerfile` loads the module (UNVERIFIED if Docker is not available; then Leo's staging deploy is the check).
4. **PR 3, endpoints (Code).** `AuthController` (four routes under `/api/v1/auth`), `SessionGuard`, `CsrfGuard`, the forced-change gate, the cookie builder and parser, the placeholder decorators, CORS with credentials, the `redact.ts` keys, envelope and error codes (`AUTH_FAILED`, `AUTH_LOCKED`, `AUTH_REQUIRED`, `SESSION_EXPIRED`, `FORBIDDEN`, `VALIDATION`). No new setting. Files: `apps/api/src/auth/` (controller, guards, cookie, decorators, specs), `apps/api/src/startup/cors.ts` and `cors.spec.ts`, `apps/api/src/observability/redact.ts` and `redact.spec.ts`, `apps/api/src/app.module.ts`, `docs/API-CONTRACT.md`. Check: the HTTP integration tests of section 4; `npm run lint:layers` exits 0.
5. **PR 4, bootstrap script and docs (Code).** The script, its tests, a runbook section in `docs/STAGING.md` for Leo, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and this plan's Status section. Files: `apps/api/src/scripts/bootstrap-admin.ts`, `apps/api/src/scripts/bootstrap-admin.int.spec.ts`, `apps/api/package.json` (script entry only), `docs/STAGING.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/plan-fs-14.md`. Check: the bootstrap tests of section 4.

Model plan: build opus; review opus (hard stop: risk path db/migrations/0007_auth.up.sql); fix opus, opus on a second attempt

Note: the request says Code builds on sonnet and escalates on a second failed attempt; the router rates this change (migration, authentication, session code, dependency list) as a big sensitive change and picks opus. Leo can write `REVISE: build on sonnet` to follow the request wording.

Per D083, Code checks this plan against the request first; each phase 2 result carries `Plan check: N of N request items covered`. Request items (N = 16): 1 argon2id package decision with exact pin and `approved-dependencies.json`; 2 schema 0007 (`users`, `sessions`, `roles` seed, `persons` handling, ID prefix); 3 cookie and CSRF details (name, flags, Max-Age); 4 CORS and WEB_ORIGIN and how FS-16 uses them; 5 the staging cross-origin open item; 6 throttle design and what a paused account sees; 7 same response and timing for an unknown ID; 8 forced change gate and the password rule source; 9 owner-run bootstrap with its refusals and audit row; 10 logging redaction and its test; 11 PERM placeholder and the public endpoint note; 12 shared-rule unit tests; 13 integration tests per acceptance item; 14 the PR split, one at a time, no stacked PRs; 15 per-PR checks, commits citing FS-14, docs updates; 16 the out-of-scope list respected.

## Tests (test plan)

Tooling: Vitest in `packages/shared`; Jest in `apps/api` with Nest's testing module and real HTTP requests against `app.listen(0)` using Node's built-in `fetch` (no new package), Postgres 16 through `TEST_DATABASE_URL`.

| Acceptance item | Test (file) |
| --- | --- |
| Wrong ID and wrong password give the same response | HTTP: same status, same body and same headers (except `Date`) for an unknown ID, a wrong password and a deactivated user (`auth.http.int.spec.ts`) |
| Comparable timing class | the three cases are timed over 20 runs each; each median stays within 3 times of the others and above a floor that shows an argon2id verify ran (generous bounds, not a benchmark) |
| Lock after CFG-002 failures, release after CFG-003 | `auth.service.int.spec.ts` with a fixed Clock: failures 1 to CFG-002 minus 1 give `AUTH_FAILED`; failure CFG-002 pauses; a correct password during the pause is refused; just after the pause the correct password works and the counter resets; the values are read from `settings` and changed in the test |
| Cookie flags verified | the `Set-Cookie` header: `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`; `Secure` and the `__Host-` prefix in staging mode (cookie builder unit test with `APP_ENV=staging`); the token is not in the body, and only its SHA-256 is in `sessions` |
| CSRF | a write without `X-TDMS-CSRF` and a write with a foreign `Origin` are refused and change nothing; sign-in too |
| Idle timeout enforced | the session is valid at exactly CFG-001 and expired one second later: `SESSION_EXPIRED`, row ended `idle`; the touch happens at most once a minute |
| A deactivated user's session is refused at once | set `users.status` to deactivated; the next request with the old cookie is refused with no wait |
| Sign-out ends the session | the cookie is cleared and the same token is refused afterwards |
| Forced change blocks other endpoints | with the flag set, a stub guarded route returns `FORBIDDEN`; `me`, `change-password` and `sign-out` work; after the change the stub works and the other sessions are ended |
| Password rule | unit: 7, 8, 128 and 129 characters, letters only, digits only, equal to current; integration: the rule is applied on change |
| Bootstrap refuses on a populated database | `bootstrap-admin.int.spec.ts`: with one user present, non-production and `APP_ENV=production` both refuse with exit 1 and no write; an empty database gets one Admin with the flag set and one audit row; `CI` set refuses; no terminal and no environment password refuses |
| No password in any log | plants a password and a token, then searches the captured logs, `error_log`, `audit_log`, responses and headers (`auth.logging.int.spec.ts`) |
| Layers and endpoints | `npm run lint:layers`; a test that lists the four auth routes and their placeholder decorator |

"Tests pass" means: `npm test`, `npm run test:db`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps` and `npm run build` exit 0; `npm audit --omit=dev` finds 0; CI is green on the exact head; the diff stays within Files in scope. Cannot run in a cloud session: a real Render deploy, a browser sign-in over two origins and, if Docker is missing, the image build.

## 5. Merge plan

- Branches: `claude/fs-14` for this plan; build branches `claude/fs-14-schema`, `claude/fs-14-service`, `claude/fs-14-endpoints` and `claude/fs-14-bootstrap`, each from updated `main` after the previous PR merged. No stacked PRs.
- Method: merge commit. Conditions for each PR: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, CI green on that head, the proxy audit `PASS`, and Leo's own Merge tap (Risk: high, the builder never merges).
- Release policy: no deploy. Leo runs the bootstrap on staging himself after PR 4 merges; staging redeploys on its own after CI.
- Commits: `FS-14: <what changed>`, one per task.

Risk: high
CI required: yes
Files in scope: docs/plan-fs-14.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/DATA-MODEL.md, docs/API-CONTRACT.md, docs/STAGING.md, db/migrations/, packages/shared/, apps/api/, package-lock.json, tools/approved-dependencies.json

## 6. Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repository, labels, loop skill, issue form | READY | readiness check, 2026-11-20 |
| CI workflows (Postgres 16 service, `test:db`) | READY | 2 workflows found; CLAUDE.md lists the steps |
| Migration runner and `test:db` | READY | `tools/migrate.mjs`, migrations 0001 to 0006 |
| ID allocator and audit writer | READY | FS-09 and FS-08 merged |
| Settings service and Clock | READY | FS-10 to FS-12 merged |
| argon2id package | NEEDS SETUP | Leo's OK on decision 1; advisory check UNVERIFIED until Code runs it |
| `persons` table | NEEDS SETUP | absent; decision 2 option A defers it |
| CFG-001 to CFG-003 values in `settings` | NEEDS SETUP | registry keys are added here; the bootstrap inserts the defaults |
| Staging cross-origin cookie | BLOCKED (for FS-16 only) | decision 3 open item; it does not block FS-14 |
| Docker for the image build | UNVERIFIED | not checked in this run |
| Hosting, secrets, external APIs, costs | NOT REQUIRED | no deploy, no new service, no cost in this slice (a custom domain would be a later cost) |
| Rulesets | UNVERIFIED | private repository on a free plan; `loop_gh.py merge` is the gate |

Leo's checklist (by hand):

1. Reply `APPROVED` to approve the plan and every recommended option, or `REVISE: <notes>` naming the decisions to change: 1 package, 2 `persons` handling and the `USR` width, 3 CSRF option and the staging origin plan, 4 what a paused account sees, 5 the 128-character bound, 6 the bootstrap design, and the public sign-in endpoint.
2. After PR 4 merges, run the bootstrap yourself on staging with a temporary password you choose (never paste it in a chat or issue), then sign in and change it.
3. Before FS-16, choose the staging same-site plan (decision 3 open item).

APPROVED by Leo on 2026-11-20

## Status

PR 1 (schema and shared rules): built; `npm run test:db` 22 suites, 229 tests green, and tools/migrate.int.test.mjs 8 of 8.

Scope additions for PR 1, approved by Leo's proxy on issue #103 (test-only, no production code, no test weakened):
- `tools/migrate.int.test.mjs`: `0007_auth`, tables `roles`, `sessions`, `users`, version `0007` added to its lists.
- `apps/api/src/database/audit-log.int.spec.ts`, `apps/api/src/holidays/holidays.service.int.spec.ts`, `apps/api/src/lookups/lookup.service.int.spec.ts`: a synthetic `users` row is inserted before audit rows are written, because `audit_log.user_id -> users` is now enforced.
- `apps/api/src/test-support/test-user.ts`: the shared helper that inserts that row (synthetic values only).

PR 2 (hasher and auth service): built; `npm run test:db` 23 suites, 245 tests green; `npm test`, lint, typecheck, lint:layers, check:deps, build exit 0; `npm audit --omit=dev` 0 vulnerabilities. Dependency `@node-rs/argon2` 2.2.2 added in this PR only (`tools/approved-dependencies.json`). Docker image build UNVERIFIED (no daemon in the run); a production install with `--ignore-scripts` loads the native binary. Scope addition (inside `apps/api/`, not named in the task's file list): `Clock.now()` in `apps/api/src/settings/clock.port.ts`, with `FixedClock.at()` for tests. Deviation: `sessions.id` is a bigint identity (migration 0007), not a uuid as the plan text says. Not built in this PR (as planned): rehash on parameter change.

PR 3 (endpoints): built; `npm test` (api 169 tests), `npm run test:db` 25 suites and 259 tests, lint, typecheck, lint:layers exit 0. Files: `apps/api/src/auth/` (controller, `CsrfGuard`, `SessionGuard`, cookie helpers, placeholder decorators, specs), `apps/api/src/app.module.ts`, `apps/api/src/startup/cors.ts`, `apps/api/src/observability/all-exceptions.filter.ts` and `redact.ts`, `docs/API-CONTRACT.md` section 12. Placeholder decorators: `@PublicAuthEndpoint()` (sign-in) and `@SessionOnlyEndpoint()` (the other three). Deviations and additions, all inside `apps/api/`: (1) the exception filter maps the auth codes and `VALIDATION` to their HTTP status with the failure envelope (CONFLICT already did); (2) four existing specs changed because of that and of the global CSRF guard: `logging.spec.ts` and `error-log.int.spec.ts` send the CSRF header, `cors.spec.ts` expects credentials, and the `error-log.int.spec.ts` privacy test now expects 400 and no `error_log` row (FS-08 logs 401, 403, 409 and 5xx only; payload shaping stays covered by `error-log-entry.spec.ts`), and it still checks that no seed text is in any `error_log` row; no test was skipped. Docker image build UNVERIFIED (no daemon). Staging cross-site cookie: still open for FS-16.

PR 4 (bootstrap script and docs): built. `bootstrap-admin.ts` and 16 integration tests; `database/open-database.ts` (the script reaches the database only through `src/database`, layer rule); `UsersRepository.lockAndCount` and `insertBootstrapAdmin`; fold-ins (trimmed config, CONFIG_MISSING 503, API-CONTRACT notes, CLAUDE.md public endpoints). Scope notes: `docs/CHANGELOG.md`, `CLAUDE.md` and `apps/api/src/observability/` and `apps/api/src/auth/` guards were named in Leo's CONTINUE of 2026-11-24 (CLAUDE.md is outside the plan's Files in scope line, so the merge gate sends it to Leo's tap, as Risk: high already does). Status: complete.
