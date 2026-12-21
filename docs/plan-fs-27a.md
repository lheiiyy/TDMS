# Plan: fs-27a

Task ID for commits: `FS-27a` (every commit, the plan commit included). Issue #193 was split by Leo's CONTINUE: A on 2026-12-21: FS-27a is the API slice (this plan, Risk: high) and FS-27b is the web screens (planned after FS-27a merges, in a new issue). Repo confirmed: lheiiyy/tdms, started from updated `main` (fe7516b). Items marked **Leo decides** need Leo's separate OK; each has a recommended option. Supervisor stays hidden for Settings (AMB-07 default: Admin configures; Manager and Senior view; Supervisor hidden until Leo decides, recorded in PLAN section 15).

## Goal

- Problem: the FS-27 web screens need data the API does not give yet. `auth.me` and sign-in return no capabilities, scope, flags or `acting_as` (API-CONTRACT section 12), and there are no read routes for settings, holidays, the users list and detail, or generic lookups. Without them the web navigation would be hard-coded by role.
- Users: any signed-in user (own capabilities and own acting-as); System Admin (users, settings reads); the roles named in L1 (lookups and holidays reads).
- Scope (request items):
  1. **Additive `auth.me` and sign-in response.** Add `capabilities` (the PERM ids the user may do now, each with its scope kind, computed with the existing `PermissionService.checkUser` over the own role plus active delegated roles, read from the database on the request, AR-08), `scope` (the widest scope kind), `flags` (own FLAG-001 value only) and `acting_as` (`{delegation_id, role, delegator, until}` when a delegation is in force, else absent) to both `POST /api/v1/auth/sign-in` and `GET /api/v1/auth/me`. No field is removed or renamed. API-CONTRACT section 12 (line 519 and the two rows) is updated in the same PR.
  2. **Read routes, each on an existing PERM id (see L1):** `GET /api/v1/admin/users` (list, cursor paging) and `GET /api/v1/admin/users/:id` (detail), `GET /api/v1/settings` and `GET /api/v1/settings/:key` (definitions, value in force, history), `GET /api/v1/lookups` and `GET /api/v1/lookups/:group`, `GET /api/v1/holidays`. Reads write no audit row. No personal data beyond what the Admin users screen needs (no password hash, session, reset token or e-mail address in any response).
  3. **Pure rules** in `packages/shared/src/capabilities-rules.ts`: build the capability list and `acting_as` block from verdicts and delegation data. No I/O and no clock; unit tests.
  4. **Constraints kept:** no schema change, no new dependency, no new PERM id (unless Leo picks L1 option B or L2 option B), no global error mapping change, no write route.
  5. **Tests** and **status documents** in the same PR (below).
- Out of scope: any web screen (FS-27b); any write route (user create, role change, deactivate: FS-21; settings, lookup and holiday writes are already built in FS-10, FS-11 and FS-12 services but get no new route here); a new PERM id; a schema change; the matrix editor UI; the `audit_log` columns `acting_as_role` and `delegation_id` (PLAN section 15 item 12(a)).
- Success: every item has a named passing test; every acceptance command exits 0; CI green on the exact head.
- Risks: the `auth.me` change touches authentication code, so this PR is Risk: high and Opus-reviewed; capabilities leaking more than the guard allows (they are computed from the same `checkUser`, and a test proves list equals guard for every PERM id and role); personal data in the users reads (field allow-list, test that no secret field is present); cost of computing every PERM id per request (one matrix read per call, measured in the build; cached only within the request).
- Effort: M. One PR. If the diff is too large to review, Code stops after T3 and proposes two PRs (me and sign-in first; read routes second); no stacked PRs.

### Leo decides

- **L1. PERM ids for the read routes.** The matrix has no read-only id for settings, users, lookups or holidays. Recommended (A, defers nothing that exists): reuse existing ids with no matrix change: users list and detail on PERM-110 (Admin only); settings reads on PERM-112 (Admin only); lookups and holidays reads on PERM-061 (master data: Officer and Supervisor view, Manager, Senior and Admin full). Store Head and Area Manager get no lookups or holidays read (no PERM-061 cell). Option B: add one new read id (for example PERM-119, "View configuration") with a seed row, giving lookups and holidays to every role (API-CONTRACT 8.3 says "all roles") and settings to Manager, Senior and Admin (AMB-07 default). B needs a matrix seed change and a PERMISSIONS row, so it is a permission change with its own OK. Option C: defer the lookups, holidays and settings reads to a later slice and build only item 1 and the users reads now.
- **L2. Manager and Senior viewing Settings (AMB-07 default).** With L1 A, only Admin can read settings, so FS-27b hides Settings for Manager and Senior until a read id exists. Recommended (A): accept that, and record it in PLAN section 15. Option B: take L1 B so Manager and Senior view settings now.
- **L3. Capability shape.** Recommended: `capabilities: [{perm: "PERM-nnn", scope: "all|brand|stores|own"}]`, only allowed ids listed (a denied id is absent). Option B: also list denied ids with `allowed:false` (bigger payload, no benefit for the nav).
- **Other points (no decision needed):** `flags` carries only the caller's own FLAG-001; FLAG-001 is never delegated (AMB-14), so `acting_as` carries no flag; the paging bound for the users list is 50 per page and the cursor is opaque; `GET /api/v1/settings` answers `CONFIG_MISSING`-style rows as "not set" and never falls back to a default (FS-11 decision 5).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-27a`, on branch `claude/fs-27a`.

1. **T1 Pure rules (item 3).** `packages/shared/src/capabilities-rules.ts`, test file, export in `index.ts`. Check: unit tests for the capability list (own role only; own plus delegated role takes the widest scope; none allowed gives an empty list), `acting_as` (no delegation, one active, ended or future ignored); `npm run lint:layers` exits 0.
2. **T2 `auth.me` and sign-in (item 1).** `apps/api/src/auth/auth.controller.ts`, `auth-http.ts`, a small service in `apps/api/src/authz/` that computes the block using `PermissionService` and the delegation repository; unit and HTTP tests. Check: the old fields are unchanged (snapshot of the previous body keys), the new fields are present on both routes, the capability list equals what the guard enforces for every PERM id and each of the five roles, a delegated role widens the list and an ended delegation does not, no secret appears.
3. **T3 Users reads (item 2).** `apps/api/src/admin/users-read.controller.ts`, a service and a repository method (the only SQL) with a field allow-list. Check: Admin allowed; every other role and no session refused; no hash, token or e-mail in the response; stale or unknown id gives `NOT_FOUND`; cursor paging stable.
4. **T4 Settings, lookups and holidays reads (item 2).** Read-only controllers over the existing settings, lookups and holidays services (no service logic change). Check: values and history match the service; denied roles refused; a read writes no audit row; no write method added.
5. **T5 PERM registry and docs (items 1, 2).** `apps/api/src/authz/perm-registry.spec.ts` lists every new route with its PERM id (and the public list is unchanged); API-CONTRACT section 12 and 8.3 rows; then the status documents. Check: `npm test` and `npm run test:db` pass.

Model plan: build sonnet; review opus (high risk, touches authentication); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): `capabilities-rules` tests.
- Integration (`apps/api`, CI Postgres, `npm run test:db`): sign-in and me bodies (old keys intact, new keys present, capabilities equal the guard for all PERM ids and roles, delegation widens and ends, FLAG-001 own only); the users reads (allow-list, paging, denied roles); the settings, lookups and holidays reads (match the services, no audit row); PERM registry (new routes listed, public list unchanged: health, ready, sign-in, and the two password-reset routes already public).
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head. Nothing needs an external account.

## Merge plan

- Branch `claude/fs-27a`; merge method: merge commit (not squash); conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit, then Leo taps Merge (Risk: high). Code does not merge.
- Release policy: no deploy.
- Commits: every message starts with `FS-27a`, for example `FS-27a T2: capabilities and acting_as on auth.me and sign-in`.
- Status documents in the same PR: the FS-27a row in the Slice status table (FS-27 stays open as "FS-27b planned"), the PROJECT-STATE paragraph, "Recently merged" and "Next slices", `docs/CHANGELOG.md`, `docs/PLAN.md` section 15 (Supervisor hidden for Settings per AMB-07; the L1 and L2 outcome; what is deferred to FS-21), `docs/API-CONTRACT.md`.

Risk: high
CI required: yes
Files in scope: apps/api/src/auth/, apps/api/src/authz/, apps/api/src/admin/, apps/api/src/settings/, apps/api/src/lookups/, apps/api/src/holidays/, apps/api/src/app.module.ts, packages/shared/src/, docs/plan-fs-27a.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md

## Request coverage

| Request item (CONTINUE: A, issue #193) | Task(s) |
| --- | --- |
| 1. Split into FS-27a (API, Risk: high) and FS-27b (web, planned after FS-27a merges); FS-27a first under #193 | this plan; Merge plan |
| 2. Reuse existing PERM ids and route patterns | T3, T4, T5, L1 |
| 3. Capabilities, scope, flags and `acting_as` on `auth.me` and sign-in, additive only, API-CONTRACT line 519 updated | T1, T2, T5, L3 |
| 4. Read routes for settings, holidays, users list and detail, and lookups, each on an existing PERM id | T3, T4, T5, L1 |
| 5. No schema change, no new dependency, no global error mapping change | all tasks; Scope item 4 |
| 6. A new PERM id or schema change is listed as "Leo decides" with a deferring option first | L1 (option C defers), L2 |
| 7. Supervisor hidden for Settings (AMB-07 default) | header; L2; PLAN section 15 in T5 |
| Acceptance (`npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `check:deps`, `lint:layers`, `npm ls --all`, no 100755, CI green, `FS-27a` commits) | all tasks, Tests, Merge plan |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| Postgres 16 in CI | READY | `ci.yml` service `postgres:16`, `TEST_DATABASE_URL` | |
| Read PERM ids for settings, users, lookups, holidays | NEEDS SETUP | only PERM-110, PERM-112 and PERM-061 exist | L1 and L2 |
| Delegation data for `acting_as` | READY | FS-20 (`delegations.repository.ts`) | |
| Secrets, accounts, hosting, external APIs, costs | NOT REQUIRED | API only, no screen | |

Owner checklist: answer L1 to L3 (or reply `APPROVED` to take every recommended option: L1 A, L2 A, L3 shape as recommended).

APPROVED by lheiiyy on 2026-12-21 (L1, L2, L3 option A)

## Status

Built T1 to T5 on `claude/fs-27a`. Deviation noted: PERM-061 view cells of Officer and Supervisor are qualified and denied by the matrix, so lookups and holidays reads work for Manager, Senior and Admin only (PLAN section 15 item 14). Tests: see the PR.
