# FS-40 checklist: foundation exit and pre-live check

Prepared by slice FS-40-PREP (issue #236, documents only). This file does not do FS-40. It lists, in order, what must be true before real personal data is loaded, the Milestone M3 exit and the tag `schema-foundation` ([PLAN](PLAN.md) §11, FS-40 row; M3 in §12). Nothing here was run against production: no production environment, account, secret, deploy, tag or restore drill exists yet. Leo runs groups (b) and (c) himself.

How to read it: tick `[ ]` to `[x]` when done and write the date. "Result is read at" says where the answer shows. A line marked **Leo decides** gives options and a pick. Never paste a secret, a connection string or a real name in an issue, a chat or this file; use the host settings pages.

Stop rule: if a step shows something that is not in "Expected", stop and report it on an issue. Do not load real data to "see if it works".

## 0. Blockers found while writing (read first)

These are gaps in the repository, not in this checklist. Each one stops a step below until a slice fixes it. Each is also a new open item in [PLAN](PLAN.md) §15, item 25.

| Id | Gap | Where it was found | Stops |
| --- | --- | --- | --- |
| B1 | **Timing decided by Leo on 2026-12-28 (D102): the lift is its own slice at the very end, after the R2 staging trial and the other pre-live items and before the production deploy; not done, still refused.** The API refuses `APP_ENV=production` with `PRODUCTION_REFUSED` ("production is not available yet (FS-40)"). A production API cannot start until a slice lifts this with its own tests. Security impact: Risk: high, needs Leo's OK. That slice must lift the refusal in two places: this start rule and the file store rule, which refuses `r2` when `APP_ENV` is `production` (`R2_ENVS` in `apps/api/src/files/files.config.ts`, FS-40-FILESTORE decision 1). | `packages/shared/src/config-rules.ts` (lines 211 and 212), [STAGING](STAGING.md) Settings table | B-2, B-5 |
| B2 | **Adapter built in FS-40-FILESTORE, not verified on a real bucket; R2 picked as the production file store by Leo on 2026-12-28 (D101).** `FILE_STORE_PROVIDER=r2` (Cloudflare R2) is accepted when `APP_ENV` is `development`, `test` or `staging`; it was tested only against a local test server. Still open, by Leo: the account, the private bucket, the limited key and the staging trial ([STAGING](STAGING.md), "File store on Cloudflare R2"); `production` is refused until B1. Original finding: no production file store; `FILE_STORE_PROVIDER` accepted `off`, `fake` or `local` only, and `local` is for development and test (a redeploy erases a host disk). Uploads and backups need it (PLAN §15 items 10 and 13(a)). | `apps/api/src/files/files.config.ts`, `apps/api/src/files/r2.object-client.ts`, PLAN §15 item 10 and 13 | B-5, B-7, B-8 |
| B3 | **Fixed in FS-40-GAPS PR 2 (verify on the host; not run against a real backup).** `npm run restore:drill -w apps/api -- <backup id>` runs the service for the operator and [RESTORE-PROCEDURE](RESTORE-PROCEDURE.md) is the written manual procedure. Original finding: no operator route or npm script for the restore drill. `RestoreDrill` exists as a service and runs in the CI integration test (`apps/api/src/backup/restore-drill.int.spec.ts`); the service file says "There is no route for it". The written manual restore procedure (PLAN §15 item 13(d)) does not exist yet. | `apps/api/src/backup/restore-drill.service.ts` | B-7 |
| B4 | **Fixed in FS-40-GAPS PR 3 (verify on the host; Leo runs it on his computer).** `npm run ship-check` runs group A (A-1 to A-8, A-10 to A-13). Original finding: no `/ship-check` command exists in the repository. [CLAUDE](../CLAUDE.md) and PLAN name it, but `.claude/` holds only `skills/` and none of them is `ship-check`. Group (a) uses a named stand-in until Leo supplies it. | `.claude/skills/`, CLAUDE.md "Skills" | A-9 |
| B5 | **Fixed in FS-40-GAPS PR 1 (verify on the host; not verified on production).** The API sets the headers in `apps/api/src/startup/security-headers.ts` and the static site entry of `render.yaml` carries matching `headers`; Leo checks the real response headers on the staging host. Original finding: no security response headers are set anywhere in the code (no Content-Security-Policy, X-Content-Type-Options, frame protection or HSTS), and the static site entry of `render.yaml` sets none. A search of `apps/api/src` and `render.yaml` finds none. Hosts may add some; that is not documented. | search of `apps/api/src`, `render.yaml` | section D, row XS-4 |

## A. What Claude can verify in the repository now

Run these from the repository root after `npm ci` (Node 22.12 or newer). Claude runs them in a session; Leo can run them on his computer too. Each line says where the result is read.

| Step | Command | Expected | Result is read at |
| --- | --- | --- | --- |
| A-1 | `npm ci` | exit 0 | the terminal; "added N packages" |
| A-2 | `npm run lint` | exit 0 (workspaces, `lint:layers`, ESLint on `tools`, Prettier check) | the terminal; CI job `test`, step "npm run lint" |
| A-3 | `npm run typecheck` | exit 0 | the terminal; CI step "npm run typecheck" |
| A-4 | `npm run build` | exit 0 | the terminal; CI step "npm run build" |
| A-5 | `npm test` | exit 0 (archived Apps Script suite, dependency check, tools, loop evals, status and roadmap pages, every workspace test) | the terminal; CI step "npm test" |
| A-6 | `npm run test:db` | exit 0; needs `TEST_DATABASE_URL` (see `.env.example` and `docker-compose.yml`); runs the migration test and the API integration tests, including the restore drill test | the terminal; CI step "Integration tests (PostgreSQL service)" |
| A-7 | `npm audit --omit=dev` | `found 0 vulnerabilities` | the terminal; CI step "Audit production dependencies" |
| A-8 | `npm audit` and `node tools/audit-exceptions.mjs` | the second command prints "no high or critical advisory outside the allowlist"; the plain `npm audit` lists moderate advisories only (see "Recorded run" below). FS-40 passes when no high or critical advisory is unaddressed | the terminal; CI step "Audit all dependencies"; the allowlist is `tools/audit-exceptions.json` (empty now) |
| A-9 | `npm run ship-check` | **Fixed in FS-40-GAPS PR 3 (B4).** Runs A-1 to A-8 and A-10 to A-13 in order, stops at the first failure, prints one PASS or FAIL line per step and the commit hash; needs `TEST_DATABASE_URL`, Docker and network for `npm ci` and `npm audit`. A-8 runs `node tools/audit-exceptions.mjs` only. A-14 to A-16 and the review in section D stay manual. Expected: last line `ship-check PASS on commit <hash>` | this file, ticked and dated |
| A-10 | `npm ls --all` | exit 0 (no missing or invalid package) | the terminal |
| A-11 | `npm run check:deps` | exit 0; every dependency is in `tools/approved-dependencies.json` with an exact pin | the terminal; included in `npm test` |
| A-12 | `npm run lint:layers` | exit 0; no layer calls upward | the terminal; included in `npm run lint` |
| A-13 | `docker compose config -q` | exit 0 (the compose file is valid; CI also starts it) | the terminal; CI step "Compose file works" |
| A-14 | Secret scan of git history (see below) | no secret found | this file |
| A-15 | CI on the exact head of `main`: jobs `test` and `e2e` | both green | GitHub, Actions tab, the latest run on `main` |
| A-16 | No file with mode 100755 added: `git diff --summary origin/main...HEAD \| grep "mode change\|create mode 100755"` | no output | the terminal |

### Recorded run (2026-12-27, branch `claude/fs-40-prep`, no code change from `main` at 1d13c1e)

- A-1: exit 0.
- A-7: `found 0 vulnerabilities`.
- A-8: `node tools/audit-exceptions.mjs` printed "Audit check passed: no high or critical advisory outside the allowlist (0 ignored)". Plain `npm audit` printed "29 moderate severity vulnerabilities". A moderate advisory does not fail the FS-40 rule ("no unaddressed high finding"); Leo may still ask for each to be reviewed.
- A-10: `npm ls --all` exit 0.
- A-14: see the next section.
- A-2 to A-6, A-11 to A-13, A-15: run on the exact PR head; the result is in the PR description and in CI. They are not repeated here, because this file would then go stale at the next commit.

Re-run every line on the exact commit that is tagged. A recorded run is evidence for one commit only.

### A-14 Secret scan of git history

- Tool status: no scanner (`gitleaks`, `trufflehog`, `detect-secrets`, `git-secrets`) is installed in the cloud shell. `pip` is available there, but installing a scanner is a new tool in the project, so Claude did not do it (CLAUDE.md: a new dependency needs Leo's OK; a scanner outside `package.json` is still a scope question).
- Stop-gap done on 2026-12-27: a pattern search over all 845 commits (`git log --all -p`) for private key headers, AWS key ids, GitHub tokens, Slack tokens and `sk-` style keys found 0 matches; the only secret-like file name ever added is `.clasp.json.template` (a template). This is a stop-gap, not a scan: it finds only those patterns.
- **Leo decides:** how the real scan is done.
  - Option 1 (pick): turn on GitHub secret scanning and push protection for the repository. The repository is public, so it is free. Click path: GitHub, repository, Settings, Code security (or "Advanced Security"), Secret scanning: Enable; Push protection: Enable. On 2026-12-27 the repository settings showed both as `disabled`. Expected: the Security tab shows "Secret scanning" with zero open alerts.
  - Option 2: ask a Claude session to run `gitleaks detect --source . --log-opts="--all"` after Leo approves installing it for that run only.
  - Option 3: skip. Not advised: the repository is public and has 845 commits.
- Pass when: one of the options was done on the commit to be tagged, with zero findings or each finding rotated and recorded.

## B. What only Leo can do

Do these in order. Stop after each step and write what the screen showed on the FS-40 issue, without any secret. Steps B-2, B-5, B-6 and B-7 are blocked by the gaps in section 0 until their slices are merged.

| Step | Action (exact path or command) | Expected | Blocked by |
| --- | --- | --- | --- |
| B-1 | **Decided by Leo on 2026-12-28 (D098): Render API, Render static site (same-origin `/api` rewrite) and Neon on a paid plan, region Singapore.** Nothing is created or bought yet; Leo writes the chosen plans on the FS-40 issue when he buys them. | One line on the issue: web host, API host, database host, region. | none |
| B-2 | Create the production database. Neon (as staging, L1 of [STAGING](STAGING.md)): Neon, New project, name `tdms-production`, Postgres 16, region as picked in B-1, then the connection dialog, direct connection (no `-pooler`), keep `sslmode=require` or use `sslmode=verify-full`. Keep the string only in the host settings. | A connection string whose host has no `-pooler` and ends with `sslmode=...`; not pasted anywhere. | B1 (for the API start) |
| B-3 | **File store picked by Leo on 2026-12-28 (D101): Cloudflare R2; not yet created or verified on a real bucket.** Create the production file store for private files and backups on Cloudflare R2 (D082 (1)). Do the staging trial first (steps 1 to 8 of "File store on Cloudflare R2" in [STAGING](STAGING.md)), then make a second, separate private bucket and a key limited to that bucket for production. | The staging trial passed; a private production bucket and a scoped key; the key is stored only in the host settings. | none for the bucket and key; B1 before production can use them |
| B-4 | Accounts. Confirm 2-step verification is on for every host account (GitHub, Render, Neon, Cloudflare; G-08, D095). **Leo decides** the owner account: the personal Gmail stays (the D097 answer, a deviation from D082 (3)) or the accounts move to a company account before real data. See follow-up C-2. | One line on the issue: "owner account: stays" or "moved on <date>". | none |
| B-5 | Create the production API service (as L2 of STAGING, with a new Blueprint or service name such as `tdms-api-production`): New, Blueprint or Web Service, this repository, set `APP_ENV=production`, `DATABASE_URL`, `WEB_ORIGIN` and the file store settings on the service's Environment page. Do not put them in git. | The deploy log shows the settings check passing and the migrations applied; `<api address>/health` returns `{"status":"ok"}` and `/ready` returns `{"status":"ready"}`. | B1, B2 |
| B-6 | Create the production web site (as L3 of STAGING): static site, build command `npm ci && npm run build -w packages/shared && npm run build -w apps/web`, publish directory `apps/web/dist`, `NODE_VERSION=22.12.0`, `VITE_API_BASE_URL` = the site's own address, rewrite `/api/*` to the production API (same-origin, D092). Auto-Deploy: After CI Checks Pass. | The production web address opens over HTTPS and shows the sign-in screen. | B-5 |
| B-7 | Backup and restore drill, dated. (1) Write the date: `backup-date: yyyy-mm-dd`. (2) Take a backup: sign in as Admin and call `POST /api/v1/admin/backups` (API-CONTRACT, FS-26 routes; Admin only, PERM-114), or run `npm run backup:nightly -w apps/api` on your computer with the production settings set for that one run. (3) Check `GET /api/v1/admin/backups`: the newest backup lists a manifest with a hash. (4) Create an empty, migrated test database that is NOT production (for example a local PostgreSQL 16 from `docker-compose.yml` with a superuser role; a managed host usually fails with `42501`) and run the restore drill against it with [RESTORE-PROCEDURE](RESTORE-PROCEDURE.md) (`npm run restore:drill -w apps/api -- <backup id>`). (5) Compare the counts and hashes with the manifest. | The restore drill reports `ok: true`, `problems: []` and every table count equal to the manifest. The date is written on the issue. The drill refuses the main database by design. | B2, B3 |
| B-8 | Schedule the nightly backup on the host (a Render cron job that runs `npm run backup:nightly -w apps/api` once a day with the settings, as PLAN §15 item 13(b) says), then confirm after one night that a new backup exists. | `GET /api/v1/admin/backups` shows a backup dated the next day; the newest 14 are kept (CFG-093). | B-5, B2 |
| B-9 | Create the first production Admin (as "First Admin on staging" in STAGING, run on your own computer, never by Claude or CI). Use a real HR number only after the follow-ups in section C are closed; until then use only synthetic values. Sign in, change the temporary password. | The script prints one user ID; sign-in works and the temporary password no longer does. | B-5 |
| B-10 | Email: **Leo decided CD-01 on 2026-12-28 (D100): Option A, no email provider yet.** Leave `MAIL_PROVIDER` unset on production; the people who forget a password ask the System Admin for a temporary password (the sign-in screen says so). | `MAIL_PROVIDER` unset: a reset request is answered and no mail is sent. | none |
| B-11 | Run the UAT script ([UAT-PLATFORM](UAT-PLATFORM.md)) on staging with synthetic data, then re-run steps U-01, U-02 and U-04 on production with the synthetic Admin only. Tick every box and write the date. | Every step passes, or each failure is an issue. | B-6, B-9 |
| B-12 | Deploy to live. Only when every box in sections A to D passes and the follow-ups in section C are closed or accepted in writing by Leo. Take the dated backup of B-7 immediately before (CLAUDE.md: deploy only when Leo says so, after a dated backup). | Production runs the tagged commit; `/health` and `/ready` pass. | all above |
| B-13 | Tag the commit once everything passes. On your computer: `git fetch origin` then `git tag -a schema-foundation <merge commit of main> -m "Foundation exit, Milestone M3"` then `git push origin schema-foundation`. Or in GitHub: Releases, Draft a new release, Choose a tag, type `schema-foundation`, Target `main`, Publish. | The tag shows under Releases and Tags on GitHub. The tag name is exactly `schema-foundation`. | all above |
| B-14 | Update [PROJECT-STATE](PROJECT-STATE.md): FS-40 row to Done and the M3 line. This is a slice of its own (a Claude session does it after Leo reports B-13). | The status row says Done with the date. | B-13 |

### Hosting pick (decided by Leo on 2026-12-28: Option A, D098)

D082 (1) chose free tiers for staging and the pilot; D090 moved the staging web to a Render static site; "the production web host is decided later (FS-40)". [PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md) §3 says the free tiers must be checked before any real data.

- Option A (pick): the same hosts as staging (Render API, Render static site, Neon), on a paid plan that gives at least the database backups and encryption terms in writing, region Singapore. Reason: nothing new to learn and the runbook already fits; the gate asks for host terms before real data.
- Option B: the staging free tiers unchanged. Not advised for real data: the gate lists "free tiers acceptable for real data" as an open question (C-3).
- Option C: another host. Needs a new runbook and a new slice.

### CD-01 pick (decided by Leo on 2026-12-28: Option A, D100)

[PLAN](PLAN.md) §15 item 4: CD-01 stays on the D069 interim sender until go-live; a transactional email provider with a role address on `figaro.ph` needs SPF and DKIM from company IT.

- Option A (pick for go-live of the platform): no email provider yet. Leave `MAIL_PROVIDER` unset; the System Admin issues temporary passwords. No domain work, no cost, no new secret. The platform parts do not depend on mail.
- Option B: a transactional provider by SMTP. Needs company IT for SPF and DKIM, a paid or free account and one secret (`MAIL_SMTP_PASSWORD`). Then set `MAIL_PROVIDER=smtp` and `MAIL_SEND_ENABLED=on` (STAGING Settings).

## C. Personal-data follow-ups (from the signed gate)

Source: [PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md), "Follow-ups before real data" (signed by Leo 2026-12-26, D096, D097). Real personal data stays refused until FS-40 and every item below is closed. The "Status as recorded" column is copied from the gate; no status here is new. Where the gate names no owner, the owner column says so and shows who the gate asks to answer. Nobody has recorded any of these as closed. Leo ticks the last column when he closes one and writes the date and where it is recorded.

| Id | Follow-up (gate section) | Owner as recorded | Status as recorded | Closed (date, where recorded) |
| --- | --- | --- | --- | --- |
| C-1 | Field-level visibility slice: HR number, mobile number and birth date visible to higher roles only. A PERMISSIONS change, possibly a new permission id, Risk: high. Confirm or change the assumption "higher roles" = S, M, Sr, A (item 2) | Leo; "needs Leo's OK then" | Open. Not built; PERMISSIONS and code unchanged | [ ] |
| C-2 | Personal Gmail ownership: the deviation from D082 (3) is revisited before FS-40 and before real data (item 3) | Leo | Open. Leo's answer: accounts stay on the personal Gmail; D082 (3) is NOT met | [ ] |
| C-3 | Host encryption at rest and region: production region, whether data residency in the Philippines is expected, host terms and data processing agreements; whether the free tiers are acceptable for real data; whether Cloudflare R2 or Pages is in use (item 3) | Leo; company IT or the host documents | Open. Not answered | [ ] |
| C-4 | Production backup location, region, encryption and credentials; a written manual restore procedure (item 5; PLAN §15 item 13) | Leo (System Admin runs restores, as answered) | Open. Production backup target UNVERIFIED | [ ] |
| C-5 | Retention periods per category and an erasure path; ask the company DPO. CD-25 purge stays deferred (item 4) | Leo asks the company DPO | Open. No erasure path; no retention periods | [ ] |
| C-6 | Breach response names: the decider and the contact, with deputies; the NPC 72-hour rule confirmed by the company DPO or legal (item 7) | Leo; the company DPO or legal | Open. Names, deputies and the host contact path are blank | [ ] |
| C-7 | DPO name, registration status and the DPO review of the gate; owner of the privacy notice and consent wording (item 8) | The company holds the DPO duty; Leo asks HR | Open. DPO name and registration status not recorded | [ ] |
| C-8 | Erasure approver and answer time (item 4) | Leo; not named in the gate | Open | [ ] |
| C-9 | Free tiers and Cloudflare use (item 3) | Leo | Open (same as C-3; kept because the gate lists it twice) | [ ] |
| C-10 | Restore notices and AO-05 file backup (item 5) | Leo | Open. Files are not part of the backup | [ ] |
| C-11 | Nightly schedule on the host before real data (item 5) | Leo | Open. Nothing is scheduled on Render or Neon (PLAN §15 item 13(b)) | [ ] |
| C-12 | Host contact path for a breach (item 7) | Leo | Open | [ ] |
| C-13 | Completeness of the inventory, sensitive categories and number of people (item 1) | Leo | Open. Not answered | [ ] |
| C-14 | AMB-04 (who may add or edit one person or employee) and the written purpose statement (item 2) | Leo | Open. AMB-04 stays open | [ ] |
| C-15 | How a real HR masterlist reaches production without passing through any Claude session (G-09), and who runs it (item 6) | Leo | Open until FS-40 | [ ] |
| C-16 | Re-confirm G-08 and G-09 on the day of go-live (item 9; D095) | Leo | Confirmed 2026-12-26; re-confirm at go-live | [ ] |

Other open items that the gate or PROJECT-STATE ties to real users (not in the gate's numbered list, listed so none is lost):

- iPhone (iOS Safari) test of the staging sign-in: not done, deferred by Leo 2026-12-04, "required before real users" (PROJECT-STATE, open follow-ups; owner Leo). Add it as a UAT run on a real iPhone (U-01).
- `training_type` lookup values are not seeded; Admin adds them before real use (PROJECT-STATE, FS-29; owner Leo).
- Imported accounts need a digits-only HR number (PLAN §15 item 22(a)); Leo decides before the real run whether the handle rule widens.
- The HR masterlist file size limit of 2,000 rows (PLAN §15 item 23(b)); Leo decides a lower cap or a higher `max_locks_per_transaction` before a larger real run.

## D. Scoped security review: questions, code areas and tests

How to use it: each row is one question. "Code area" is where the answer lives; "Covered by" is a test file that exists in the repository (checked by file search on 2026-12-27); "Not covered" is a gap found while writing. A gap is not a failure of FS-40 by itself; each is a new open item in [PLAN](PLAN.md) §15 (item 25) or an existing one. The review passes when Leo (or the Lead and the proxy audit he asks for) has read each row and every "Not covered" cell is fixed, accepted in writing by Leo, or tracked in §15.

The tests were located by file search and the titles of the key cases were read; the reviewer reads each test before ticking a row. "None found in this pass" means no gap was seen, not that none exists. All paths below start at the repository root. Integration specs (`*.int.spec.ts`) run under `npm run test:db`; the others run under `npm test`.

### D1 Authentication

| Id | Question | Code area | Covered by | Not covered |
| --- | --- | --- | --- | --- |
| AU-1 | Does a wrong password, an unknown ID and a deactivated user give the same answer? | `apps/api/src/auth/auth.service.ts` | `apps/api/src/auth/auth.http.int.spec.ts` ("an unknown ID, a wrong password and a deactivated user get the same status, body and headers"; "comparable time") | Timing over a real network is not measured; the test compares one argon2id verify each |
| AU-2 | Is sign-in throttled, and does the pause end by itself? | `apps/api/src/auth/auth.service.ts`, `packages/shared/src/auth-rules.ts`; settings CFG-001 to CFG-003 | `apps/api/src/auth/auth.http.int.spec.ts` ("pauses an existing ID after CFG-002 failures"), `packages/shared/src/auth-rules.test.ts` | Throttle is per user ID; the sign-in route in `auth.controller.ts` shows no per-address limit (the reset route has one) |
| AU-3 | Are passwords stored with argon2id and tokens only as a hash? | `apps/api/src/auth/password-hasher.ts`, `apps/api/src/auth/tokens.ts` | `apps/api/src/auth/password-hasher.spec.ts`, `apps/api/src/auth/auth.http.int.spec.ts` ("only the hash is stored") | Argon2id cost on the production CPU is not measured |
| AU-4 | Is the session cookie `__Host-` prefixed, Secure, HttpOnly, SameSite=Lax outside development and test? | `apps/api/src/auth/session-cookie.ts` | `apps/api/src/auth/auth-http.spec.ts`, `apps/api/src/auth/auth.http.int.spec.ts` | That the cookie survives the production same-origin rewrite: proven only on staging by the FS-16 checklist (STAGING, Known risks); the iPhone test is not done |
| AU-5 | Does every write need the CSRF header and a matching Origin, and does CORS allow only `WEB_ORIGIN`? | `apps/api/src/auth/csrf.guard.ts`, `apps/api/src/startup/cors.ts` | `apps/api/src/auth/auth.http.int.spec.ts` ("refuses a write without the CSRF header or from a foreign Origin"; "CORS allows credentials ... for WEB_ORIGIN only"), `apps/api/src/startup/cors.spec.ts` | none found in this pass |
| AU-6 | Do idle timeout, sign-out and deactivation end access at once? | `apps/api/src/auth/session.guard.ts`, `apps/api/src/auth/sessions.repository.ts` | `apps/api/src/auth/auth.http.int.spec.ts` ("idle timeout"; "a deactivated user's next request is refused at once"; "sign-out ends the session") | none found in this pass |
| AU-7 | Does password reset avoid revealing which IDs exist, work once, and stay rate limited? | `apps/api/src/auth/password-reset.service.ts`, `apps/api/src/auth/reset-rate-limiter.ts` | `apps/api/src/auth/password-reset.http.int.spec.ts`, `apps/api/src/auth/password-reset.service.int.spec.ts`, `apps/api/src/auth/reset-rate-limiter.spec.ts` | `TRUSTED_PROXY_HOPS` behind the production proxy is unverified (STAGING, Known risks): until Leo sets it, all callers may share one limit; no real mail provider path is tested (CD-01) |
| AU-8 | Is a temporary password forced to change, and is it never logged? | `apps/api/src/auth/temporary-password.ts`, `apps/api/src/auth/auth.service.ts` | `apps/api/src/auth/temporary-password.spec.ts`, `apps/api/src/auth/auth.http.int.spec.ts` ("forced change") | none found in this pass |
| AU-9 | Do logs, error bodies, audit rows and the email log hold no token, password or address? | `apps/api/src/observability/redact.ts` | `apps/api/src/auth/auth.logging.int.spec.ts`, `apps/api/src/observability/redact.spec.ts`, the last case of `apps/api/src/auth/password-reset.http.int.spec.ts` | Host log retention and who can read host logs are not documented |
| AU-10 | Does the first Admin script refuse a non-empty database, CI and production-by-mistake? | `apps/api/src/scripts/bootstrap-admin.ts` | `apps/api/src/scripts/bootstrap-admin.int.spec.ts` | Production use is refused by B1 until the settings rule is lifted |

### D2 Authorization

| Id | Question | Code area | Covered by | Not covered |
| --- | --- | --- | --- | --- |
| AZ-1 | Does every endpoint carry a PERM id, apart from the three public ones? | `apps/api/src/authz/perm.decorator.ts`, `apps/api/src/authz/authz.guard.ts` | `apps/api/src/authz/perm-registry.spec.ts` ("every controller endpoint of the app carries a PERM id, or is one of the listed exceptions"), `apps/api/src/authz/authz.guard.int.spec.ts` ("a route with no marker is refused") | none found in this pass |
| AZ-2 | Does the server decide the role from the session only (never from the body, a header or a query)? | `apps/api/src/authz/authz.guard.ts` | `apps/api/src/authz/authz.guard.int.spec.ts` ("a role named in the body, a header or a query value is ignored") | none found in this pass |
| AZ-3 | Does the seeded matrix equal [PERMISSIONS](PERMISSIONS.md)? | `apps/api/src/authz/permission-matrix.seed.ts` | `apps/api/src/authz/permission-matrix.doc.spec.ts`, `apps/api/src/authz/permission-seed.int.spec.ts`, `apps/api/src/authz/permission-matrix.int.spec.ts` | Many PERMISSIONS cells are still `?` or qualified (AMB-03, AMB-04, AMB-07 and others); production roles act on denied-by-default cells |
| AZ-4 | Does the scope rule (own, stores, all) apply to list, count and single read alike? | `apps/api/src/authz/scope.ts` | `apps/api/src/authz/scope.int.spec.ts`, `apps/api/src/authz/not-in-scope-envelope.spec.ts` | Store Head and Area Manager scope waits for `user_locations` (PLAN §15 item 15(d)); those roles have no accounts yet |
| AZ-5 | Is the matrix editable by Admin only, with an audit row, and does a change apply on the next request? | `apps/api/src/authz/matrix-admin.service.ts` | `apps/api/src/authz/matrix-admin.int.spec.ts`, `apps/api/src/authz/authz.guard.int.spec.ts` ("a later matrix row takes effect on the next request") | none found in this pass |
| AZ-6 | Are users administered by Admin only, with no self role change, a reason for sensitive actions, and an audit row? | `apps/api/src/admin/users-admin.service.ts` | `apps/api/src/admin/users-admin.int.spec.ts`, `apps/api/src/admin/users-read.http.int.spec.ts`, `apps/api/src/admin/execom-flag.int.spec.ts` | none found in this pass |
| AZ-7 | Does nobody decide their own approval, and does a delegation give only the delegated role for its dates? | `apps/api/src/approvals/approvals.service.ts`, `apps/api/src/delegations/delegations.service.ts` | `apps/api/src/approvals/approvals.int.spec.ts`, `apps/api/src/delegations/delegations.int.spec.ts` | PERM-102 cells for M, Sr and A stay denied (PLAN §15 items 11 and 12); the delegation audit columns `acting_as_role` and `delegation_id` are not built (item 12(a)) |
| AZ-8 | Are HR number, mobile number and birth date hidden from roles that may not see them? | `apps/api/src/persons/`, `apps/api/src/employees/` | `apps/api/src/persons/persons.http.int.spec.ts`, `apps/api/src/employees/employees.http.int.spec.ts` (module and action level only) | **Field-level visibility is not built** (gate C-1). Today only roles holding PERM-061 read persons and employees (Manager, Senior, Admin; Officer and Supervisor are denied, PLAN §15 item 19(a)), so the exposure is limited by role, not by field |
| AZ-9 | Is the audit log readable by Senior and Admin only, and immutable? | `apps/api/src/audit/audit.controller.ts`, `apps/api/src/database/audit.writer.ts` | `apps/api/src/audit/audit.int.spec.ts`, `apps/api/src/database/audit-log.int.spec.ts`, `apps/api/src/database/audit.writer.spec.ts` | The yearly archive read is not built (PLAN §15 item 8) |
| AZ-10 | Does a denied call write an audit row, and a missing session none? | `apps/api/src/authz/authz.guard.ts` | `apps/api/src/authz/authz.guard.int.spec.ts` ("a denied role gets FORBIDDEN 403 and one audit row"; "no session gives AUTH_REQUIRED 401 and no audit row") | none found in this pass |
| AZ-11 | Are backup, integrity and recycle bin routes Admin only? | `apps/api/src/backup/backup.controller.ts`, `apps/api/src/recycle/recycle.controller.ts` | `apps/api/src/backup/backup.http.int.spec.ts`, `apps/api/src/recycle/recycle.int.spec.ts` | none found in this pass |

### D3 Files

| Id | Question | Code area | Covered by | Not covered |
| --- | --- | --- | --- | --- |
| FI-1 | Is every upload and download checked by PERM-130 and then by the owning record's rule? | `apps/api/src/files/files.controller.ts`, `apps/api/src/files/files.service.ts`, `apps/api/src/files/file-owner.registry.ts` | `apps/api/src/files/files.http.int.spec.ts` ("refuses a role the owning record does not let attach"; "the owning record scope applies") | The PERM-130 role cells are blank in the matrix, so no role can open a file until Admin saves them (PLAN §15 item 10); check this on production before the library slice |
| FI-2 | Are the type, size and magic bytes checked, and the limits read from approved settings? | `packages/shared/src/file-rules.ts`, `apps/api/src/files/files.service.ts` | `packages/shared/src/file-rules.test.ts`, `apps/api/src/files/files.http.int.spec.ts` ("size boundary"; "photo limit"; "fails closed with CONFIG_MISSING") | The allowed list is fixed (pdf, jpeg, png, docx); no per-category list yet (PLAN §15 item 10) |
| FI-3 | Does a hostile client file name stay out of the storage key and the path? | `apps/api/src/files/files.service.ts`, `apps/api/src/files/local.file-store.ts` | `apps/api/src/files/files.http.int.spec.ts` ("sanitises a hostile client name"), `apps/api/src/files/file-store.spec.ts` | none found in this pass |
| FI-4 | Does a response never carry a storage key, path or URL, and is a changed object refused? | `apps/api/src/files/files.service.ts` | `apps/api/src/files/files.http.int.spec.ts` ("no response carries a key, path or URL"; "a stored object that no longer matches its sha256 is not served") | none found in this pass |
| FI-5 | Is the upload body size limited only on the upload route? | `apps/api/src/startup/upload-body-limit.ts` | `apps/api/src/startup/upload-body-limit.spec.ts` | Host-level request size limits are not documented |
| FI-6 | Is a stray or orphaned file reported to Admin only and never deleted by the report? | `apps/api/src/files/orphan-report.service.ts` | `apps/api/src/files/files.http.int.spec.ts` ("orphan report") | none found in this pass |
| FI-7 | Is an uploaded file scanned for malware? | none | none | **Not built** (PLAN §15 item 10). Files are checked by type and magic bytes only |
| FI-8 | Are uploaded files backed up, and does production keep them off a disk a redeploy erases? | `apps/api/src/files/files.config.ts` | `apps/api/src/files/file-store.spec.ts`, `apps/api/src/files/r2.object-client.spec.ts` (the adapters only) | **Partly:** `r2` keeps files off the host disk and passes the same contract tests as the other adapters, but it is not verified on a real bucket and is refused on production (B1, B2). Files are not part of the backup (AO-05; PLAN §15 item 13(c)) |
| FI-9 | Is the import CSV kept as private evidence with a hash and linked by a `files` row? | `apps/api/src/imports/imports.service.ts` | `apps/api/src/imports/imports.int.spec.ts` | Retention of import evidence (raw rows hold names and mobile numbers, gate item 1) is not decided (C-5) |

### D4 Cross-site scripting (XSS) and browser safety

| Id | Question | Code area | Covered by | Not covered |
| --- | --- | --- | --- | --- |
| XS-1 | Does the web app avoid raw HTML output? Search result on 2026-12-27: `grep -rn "dangerouslySetInnerHTML\|innerHTML\|eval(" apps/web/src` finds no match outside tests. React escapes text by default | `apps/web/src/` | `apps/web/src/noRawHtml.test.ts`, `apps/web/src/*/hostile.test.tsx` | Closed by FS-40-XSSTEST (issue #255, 2026-12-30): hostile strings show as escaped text on the People, Users, Settings, Backups, store, brand, import review, acting banner and account surfaces, server error messages are never displayed, and no raw HTML sink exists in `apps/web/src` outside tests. Re-run the search on the tagged commit |
| XS-2 | Does the API accept only known fields and answer JSON only, never echoing a bad value? | `packages/shared/src/validate.ts`, controllers | `packages/shared/src/validate.test.ts`, `apps/api/src/auth/auth.http.int.spec.ts` ("a body that is not valid gives VALIDATION and never echoes a value") | none found in this pass |
| XS-3 | Are untrusted CSV cells (names, mobile numbers, notes) shown only as text on the import review screen? | `apps/web/src/imports/RowTable.tsx`, `apps/web/src/imports/ImportsScreen.tsx` | `apps/web/src/imports/imports.test.tsx` | The hostile-string case is covered by FS-40-XSSTEST (`apps/web/src/imports/hostile.test.tsx`). No spreadsheet export route exists today; when one is built, formula injection (a cell starting with `=`, `+`, `-` or `@`) must be checked in that slice |
| XS-4 | Are security response headers set (Content-Security-Policy, `X-Content-Type-Options: nosniff`, frame protection, `Strict-Transport-Security`) and is `X-Powered-By` off? | `apps/api/src/main.ts`, `apps/api/src/observability/configure-app.ts`, `render.yaml` | `apps/api/src/startup/security-headers.spec.ts`, `tools/render-blueprint.test.mjs` | **Fixed in FS-40-GAPS PR 1, verify on the host (B5).** API: `apps/api/src/startup/security-headers.ts` (test `security-headers.spec.ts`); static site: `headers` in `render.yaml` (test `tools/render-blueprint.test.mjs`). HSTS on the API only on a secure request outside development and test; on the static site it is left to the host. Check the real response headers on the host. Not verified on production |
| XS-5 | Can a script read the session token? | `apps/api/src/auth/session-cookie.ts` | `apps/api/src/auth/auth-http.spec.ts` (HttpOnly flag) | none found in this pass |
| XS-6 | Does the page load any third-party script or style? | `apps/web/index.html`, `apps/web/src/` | none | Checked by reading on 2026-12-27: `index.html` loads only the app's own module; no external URL appears in `apps/web/src` outside tests. No automated check keeps it so |
| XS-7 | Does the web build hold no secret? | `apps/web/`, `render.yaml` | `tools/render-blueprint.test.mjs` (names only, `sync: false`) | `VITE_API_BASE_URL` is public by design; no scan of the built `dist` for secret patterns |

### D5 Review sign-off

- Reviewer: ______ (Leo, or the Lead with the proxy audit Leo asks for). Date: ______.
- Rows read: AU 10, AZ 11, FI 9, XS 7 (37 in all).
- "Not covered" cells accepted in writing by Leo, with the PLAN §15 item that tracks each: ______.
