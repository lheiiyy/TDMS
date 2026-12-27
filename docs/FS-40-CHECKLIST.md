# FS-40 checklist: foundation exit and pre-live check

Prepared by slice FS-40-PREP (issue #236, documents only). This file does not do FS-40. It lists, in order, what must be true before real personal data is loaded, the Milestone M3 exit and the tag `schema-foundation` ([PLAN](PLAN.md) §6, FS-40 row; M3 in §10). Nothing here was run against production: no production environment, account, secret, deploy, tag or restore drill exists yet. Leo runs groups (b) and (c) himself.

How to read it: tick `[ ]` to `[x]` when done and write the date. "Result is read at" says where the answer shows. A line marked **Leo decides** gives options and a pick. Never paste a secret, a connection string or a real name in an issue, a chat or this file; use the host settings pages.

Stop rule: if a step shows something that is not in "Expected", stop and report it on an issue. Do not load real data to "see if it works".

## 0. Blockers found while writing (read first)

These are gaps in the repository, not in this checklist. Each one stops a step below until a slice fixes it. Each is also a new open item in [PLAN](PLAN.md) §15 (items 25 to 29).

| Id | Gap | Where it was found | Stops |
| --- | --- | --- | --- |
| B1 | The API refuses `APP_ENV=production` with `PRODUCTION_REFUSED` ("production is not available yet (FS-40)"). A production API cannot start until a slice lifts this with its own tests. Security impact: Risk: high, needs Leo's OK. | `packages/shared/src/config-rules.ts` (lines 211 and 212), [STAGING](STAGING.md) Settings table | B-2, B-5 |
| B2 | No production file store. `FILE_STORE_PROVIDER` accepts `off`, `fake` or `local` only, and `local` is for development and test (a redeploy erases a host disk). The object store, account, bucket and credentials are not selected (PLAN §15 items 10 and 13(a)). Uploads and backups need it. | `apps/api/src/files/files.config.ts`, PLAN §15 item 10 and 13 | B-3, B-6, B-7 |
| B3 | No operator route or npm script for the restore drill. `RestoreDrill` exists as a service and runs in the CI integration test (`restore-drill.int.spec.ts`); the service file says "There is no route for it". The written manual restore procedure (PLAN §15 item 13(d)) does not exist yet. | `apps/api/src/backup/restore-drill.service.ts` | B-7 |
| B4 | No `/ship-check` command exists in the repository. [CLAUDE](../CLAUDE.md) and PLAN name it, but `.claude/` holds only `skills/` and none of them is `ship-check`. Group (a) uses a named stand-in until Leo supplies it. | `.claude/skills/`, CLAUDE.md "Skills" | A-9 |
| B5 | No security response headers are set anywhere in the code (no Content-Security-Policy, X-Content-Type-Options, frame protection or HSTS), and the static site entry of `render.yaml` sets none. A search of `apps/api/src` and `render.yaml` finds none. Hosts may add some; that is not documented. | search of `apps/api/src`, `render.yaml` | D-section, row X-4 |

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
| A-9 | `/ship-check` | **Not available (B4).** Stand-in until Leo decides: A-1 to A-8, A-10 to A-13 and the review in section D, all green on one exact commit | this file, ticked and dated |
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

Do these in order. Stop after each step and write what the screen showed on the FS-40 issue, without any secret. Steps B-2, B-3, B-5, B-6 and B-7 are blocked by the gaps in section 0 until their slices are merged.

| Step | Action (exact path or command) | Expected | Blocked by |
| --- | --- | --- | --- |
| B-1 | **Leo decides** the hosting for production (see "Hosting pick" below). Write the choice on the FS-40 issue. | One line on the issue: web host, API host, database host, region. | none |
| B-2 | Create the production database. Neon (as staging, L1 of [STAGING](STAGING.md)): Neon, New project, name `tdms-production`, Postgres 16, region as picked in B-1, then the connection dialog, direct connection (no `-pooler`), keep `sslmode=require` or use `sslmode=verify-full`. Keep the string only in the host settings. | A connection string whose host has no `-pooler` and ends with `sslmode=...`; not pasted anywhere. | B1 (for the API start) |
| B-3 | Create the file store for private files and backups (the host's object store, for example Cloudflare R2 as D082 (1) named). Make a private bucket; make a key limited to that bucket. | A private bucket and a scoped key; the key is stored only in the host settings. | B2 (adapter not built) |
| B-4 | Accounts. Confirm 2-step verification is on for every host account (GitHub, Render, Neon, Cloudflare; G-08, D095). **Leo decides** the owner account: the personal Gmail stays (the D097 answer, a deviation from D082 (3)) or the accounts move to a company account before real data. See follow-up C-2. | One line on the issue: "owner account: stays" or "moved on <date>". | none |
| B-5 | Create the production API service (as L2 of STAGING, with a new Blueprint or service name such as `tdms-api-production`): New, Blueprint or Web Service, this repository, set `APP_ENV=production`, `DATABASE_URL`, `WEB_ORIGIN` and the file store settings on the service's Environment page. Do not put them in git. | The deploy log shows the settings check passing and the migrations applied; `<api address>/health` returns `{"status":"ok"}` and `/ready` returns `{"status":"ready"}`. | B1, B2 |
| B-6 | Create the production web site (as L3 of STAGING): static site, build command `npm ci && npm run build -w packages/shared && npm run build -w apps/web`, publish directory `apps/web/dist`, `NODE_VERSION=22.12.0`, `VITE_API_BASE_URL` = the site's own address, rewrite `/api/*` to the production API (same-origin, D092). Auto-Deploy: After CI Checks Pass. | The production web address opens over HTTPS and shows the sign-in screen. | B-5 |
| B-7 | Backup and restore drill, dated. (1) Write the date: `backup-date: yyyy-mm-dd`. (2) Take a backup: sign in as Admin and call `POST /api/v1/backups` (API-CONTRACT; Admin only, PERM-114), or run `npm run backup:nightly -w apps/api` on your computer with the production settings set for that one run. (3) Check `GET /api/v1/backups`: the newest backup lists a manifest with a hash. (4) Create an empty, migrated test database that is NOT production (for example a second Neon project) and run the restore drill against it with a reviewed procedure (not written yet; B3). (5) Compare the counts and hashes with the manifest. | The restore drill reports `ok: true`, `problems: []` and every table count equal to the manifest. The date is written on the issue. The drill refuses the main database by design. | B2, B3 |
| B-8 | Schedule the nightly backup on the host (a Render cron job that runs `npm run backup:nightly -w apps/api` once a day with the settings, as PLAN §15 item 13(b) says), then confirm after one night that a new backup exists. | `GET /api/v1/backups` shows a backup dated the next day; the newest 14 are kept (CFG-093). | B-5, B2 |
| B-9 | Create the first production Admin (as "First Admin on staging" in STAGING, run on your own computer, never by Claude or CI). Use a real HR number only after the follow-ups in section C are closed; until then use only synthetic values. Sign in, change the temporary password. | The script prints one user ID; sign-in works and the temporary password no longer does. | B-5 |
| B-10 | Email: **Leo decides** CD-01 (see "CD-01 pick" below). Until it is decided, leave `MAIL_PROVIDER` unset on production; the people who forget a password ask the System Admin for a temporary password (the sign-in screen says so). | `MAIL_PROVIDER` unset: a reset request is answered and no mail is sent. | none |
| B-11 | Run the UAT script ([UAT-PLATFORM](UAT-PLATFORM.md)) on staging with synthetic data, then re-run steps U-01, U-02 and U-04 on production with the synthetic Admin only. Tick every box and write the date. | Every step passes, or each failure is an issue. | B-6, B-9 |
| B-12 | Deploy to live. Only when every box in sections A to D passes and the follow-ups in section C are closed or accepted in writing by Leo. Take the dated backup of B-7 immediately before (CLAUDE.md: deploy only when Leo says so, after a dated backup). | Production runs the tagged commit; `/health` and `/ready` pass. | all above |
| B-13 | Tag the commit once everything passes. On your computer: `git fetch origin` then `git tag -a schema-foundation <merge commit of main> -m "Foundation exit, Milestone M3"` then `git push origin schema-foundation`. Or in GitHub: Releases, Draft a new release, Choose a tag, type `schema-foundation`, Target `main`, Publish. | The tag shows under Releases and Tags on GitHub. The tag name is exactly `schema-foundation`. | all above |
| B-14 | Update [PROJECT-STATE](PROJECT-STATE.md): FS-40 row to Done and the M3 line. This is a slice of its own (a Claude session does it after Leo reports B-13). | The status row says Done with the date. | B-13 |

### Hosting pick (Leo decides)

D082 (1) chose free tiers for staging and the pilot; D090 moved the staging web to a Render static site; "the production web host is decided later (FS-40)". [PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md) §3 says the free tiers must be checked before any real data.

- Option A (pick): the same hosts as staging (Render API, Render static site, Neon), on a paid plan that gives at least the database backups and encryption terms in writing, region Singapore. Reason: nothing new to learn and the runbook already fits; the gate asks for host terms before real data.
- Option B: the staging free tiers unchanged. Not advised for real data: the gate lists "free tiers acceptable for real data" as an open question (C-3).
- Option C: another host. Needs a new runbook and a new slice.

### CD-01 pick (Leo decides)

[PLAN](PLAN.md) §15 item 4: CD-01 stays on the D069 interim sender until go-live; a transactional email provider with a role address on `figaro.ph` needs SPF and DKIM from company IT.

- Option A (pick for go-live of the platform): no email provider yet. Leave `MAIL_PROVIDER` unset; the System Admin issues temporary passwords. No domain work, no cost, no new secret. The platform parts do not depend on mail.
- Option B: a transactional provider by SMTP. Needs company IT for SPF and DKIM, a paid or free account and one secret (`MAIL_SMTP_PASSWORD`). Then set `MAIL_PROVIDER=smtp` and `MAIL_SEND_ENABLED=on` (STAGING Settings).
