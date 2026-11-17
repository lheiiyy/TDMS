# Plan: fs-04

Issue #86. Task ID for commits: `FS-04` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-04), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /execute-plan. Status document: `docs/PROJECT-STATE.md` (and `docs/CHANGELOG.md`); Code updates them, no new status file. `docs/STAGING.md` is a new runbook (requested), not a status file.

## Goal

- Problem: TDMS has no staging. PLAN FS-04 acceptance: staging reachable over HTTPS; `/health` ok; the app refuses to start with a missing or mismatched setting; secrets only in host settings; deploy is from GitHub, not by hand. Hosting is decided (D082): web on Cloudflare Pages, API on a Render free web service (Singapore), PostgreSQL on Neon free (Singapore), standard PostgreSQL through `DATABASE_URL` with `sslmode=require`, host-neutral code (Dockerfile and environment variables).
- Users: Leo (owner, does the host steps by hand on a tablet); Lead and Code tasks; later slices (FS-14 authentication, FS-16 web sign-in) that run on staging.
- Scope: (a) repo changes by Code in four PRs (below); (b) a click-by-click checklist for Leo in `docs/STAGING.md`, with Leo's steps L1 to L5 and a stop point after each. Code never sees a secret, token or connection string.
- Out of scope: real data of any kind (D082, FS-33), the nightly encrypted `pg_dump` to R2, authentication and session cookies (FS-14), email (FS-17), the status dashboard hosting, custom domains, paid plans, production (FS-40), any schema change, any change to permissions, any new npm dependency.
- Success: every request item below has a named test or a documented check; `npm test`, lint, typecheck, `lint:layers` and `check:deps` exit 0 on every PR; after Leo's steps, `https://<render host>/health` returns `{"status":"ok"}` and the Pages URL serves the web page over HTTPS.
- Risks: (1) Render free services sleep after idle time, so the first request can take up to about a minute (acceptable for staging; noted in STAGING.md). (2) Render free has no pre-deploy command, so a migration "on deploy" runs at container start (decision 2). (3) Pages (`*.pages.dev`) and Render (`*.onrender.com`) are different sites, so a session cookie set by the API is a third-party cookie that iOS Safari blocks; FS-14 and FS-16 must choose a custom domain or a header token. This slice sets no cookie and only records the risk (decision 6). (4) A Docker base image is a new external artifact (decision 4).

## Decisions that need Leo's OK (listed, not decided)

1. Setting names (proposal). API: `APP_ENV` (already used by the FS-09 SeedRunner: `development`, `test`, `staging`, `production`), `DATABASE_URL`, `WEB_ORIGIN` (the one allowed web origin, for CORS), `PORT` (Render sets it), `NODE_ENV` (set to `production` in the image). Web build: `VITE_API_BASE_URL` (public, no secret). Confirm or rename.
2. Migrations on staging: (a) run at container start, `node tools/migrate.mjs up` then the API (the runner holds an advisory lock and a repeated `up` is a no-op; a failed migration stops the start, so the old deploy keeps serving); or (b) by hand from Leo's computer with the Neon connection string. Recommended: (a), because (b) puts the connection string on a second machine. `down` stays refused under `NODE_ENV=production`; SeedRunner stays refused for `production` (unchanged). Choose (a) or (b).
3. Validation rules at start (proposal; a failure exits with code 1 and a message that names the setting, never its value): every required setting is present and not blank (no default for `DATABASE_URL` or `WEB_ORIGIN`); `APP_ENV` is one of the four values; `APP_ENV=production` is refused in this slice (no production exists until FS-40); outside `development` and `test`, `DATABASE_URL` must carry `sslmode=require` and must not point at `localhost`, and `WEB_ORIGIN` must be `https://` with no path and not `localhost`; `PORT` is a whole number from 1 to 65535. Confirm or change.
4. Docker base image: `node:22-bookworm-slim` pinned to an exact version tag (Code picks the newest 22.x tag older than 7 days and records it in the Dockerfile), multi-stage, runs as the `node` user, `.dockerignore` keeps `.env*`, `.git` and `archive/` out. Confirm the image.
5. Docker check in CI: add one step to `.github/workflows/ci.yml` that builds the image and runs it with no settings, expecting a non-zero exit and the setting name in the output. This is a `.github/` change (risk path; a cloud push of workflow files may be refused, then Leo uploads the file). Alternative: the documented command in STAGING.md only. Recommended: the CI step. Choose.
6. CORS and cookies: CORS allows only `WEB_ORIGIN` (Nest `enableCors`, built in; no new package). No cookie is set in this slice (no authentication until FS-14); the cross-site cookie risk above goes to FS-14 as an open item. Confirm.
7. `/ready` (D085) stays public with its fixed body next to `/health`; no other public endpoint is added. Confirm.

## Tasks

Four PRs, each Risk: high: the Lead reviews on the Opus tier, the proxy session audits (`PASS` or `FIX`), Leo taps Merge. After each PR Code stops until Leo merges it, then branches the next from updated `main` (no stacked PRs). Each PR adds its line to `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` and ends with a report of at most 10 lines. Code builds PR 1 to PR 3 first; Leo's steps start after PR 2 is merged.

1. PR 1, startup configuration validation (Code), branch `claude/fs-04-config`: pure rule `packages/shared/src/config-rules.ts` (the list of settings in one place and `validateConfig(env)` returning the names and reasons, never values; no I/O, no clock) with vectors; the reader `apps/api/src/startup/` (reads `process.env`, calls the rule, prints the named errors and exits 1 before Nest starts); `apps/api/src/main.ts` uses it and enables CORS for `WEB_ORIGIN` only; `.env.example` gets the new names with placeholders. Check: a test per rule in decision 3 (missing, blank, wrong `APP_ENV`, production refused, no `sslmode=require`, localhost outside development, non-https origin, bad port); a test that no value appears in any message; a CORS test (allowed origin gets the header, another origin does not); `/health` still returns exactly `{"status":"ok"}`.
2. PR 2, Dockerfile and blueprint (Code), branch `claude/fs-04-docker`: `apps/api/Dockerfile` (decision 4), `.dockerignore`, `render.yaml` (service type, region `singapore`, plan `free`, Docker path, branch `main`, auto deploy on, health check `/health`, every setting with `sync: false`, so no value is in the file), the start command per decision 2, and the CI step if decision 5 says so. Check: `docker build` succeeds; `docker run` with no settings exits non-zero and names `DATABASE_URL`; `docker history` and the file show no secret; `render.yaml` holds no value.
3. PR 3, web API base URL (Code), branch `claude/fs-04-web`: `apps/web/src/api-base.ts` reads `import.meta.env.VITE_API_BASE_URL` (https and no trailing path required in a production build, `http://localhost` allowed in dev), a typed env declaration, and `vite.config.ts` only if needed. Check: Vitest cases for a valid, missing and non-https value; `npm run build -w apps/web` passes with the variable set.
4. PR 4, docs and rollback (Code), branch `claude/fs-04-docs`: `docs/STAGING.md`: setting names and where each lives (never values); Leo's steps L1 to L5, one step per line, what to copy and where to paste it, what the screen shows when it worked, and a stop point after each; Cloudflare Pages build settings (root, build command `npm ci && npm run build -w packages/shared && npm run build -w apps/web`, output `apps/web/dist`, branch `main`, `VITE_API_BASE_URL`); deploy from GitHub (both hosts build from `main` on merge; no deploy by hand); rollback (Render: redeploy the previous commit; Pages: roll back to the previous deployment; a migration is never rolled back on staging, a fix goes forward); the cold-start note; the FS-14 cookie risk. Then `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and this plan's Status. Check: no value, host ID or e-mail address in the docs (grep); every setting in `config-rules.ts` is named in STAGING.md (test or grep in the PR report).
5. Leo, manual (after PR 2 is merged; each step ends with Leo's reply on #86, no secret in the reply): L1 Neon project in Singapore, copy the direct (not pooled) connection string: turn "Connection pooling" off in the connection dialog, keep `sslmode=require` (corrected on #86: `tools/migrate.mjs` takes a session advisory lock, which a `-pooler` host in transaction mode does not keep); stop. L2 Render: New, Blueprint, this repository; paste `DATABASE_URL`, set `APP_ENV=staging` and `WEB_ORIGIN` (placeholder until L3); stop. L3 Cloudflare Pages: connect the repository with the PR 4 build settings and `VITE_API_BASE_URL` = the Render URL; stop. L4 Render: set `WEB_ORIGIN` to the Pages URL and redeploy; stop. L5 Leo posts the two public URLs (not secrets) on #86.
6. Verify (Lead): open `https://<render host>/health` (expects `{"status":"ok"}`) and the Pages URL over HTTPS; record the result in PROJECT-STATE through a short docs PR only if PR 4 is already merged. Check: both answer over HTTPS; the slice closes.

Commits: one per task, each starting `FS-04:`; the plan commit is `FS-04: plan (awaiting approval)`. Per D083, Code checks this plan against the request first; each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 startup validation, one list, names never values, mismatch stops the start, pure rule, no secret default; 2 Dockerfile multi-stage non-root, blueprint with no secret, migration step decided, SeedRunner refused for production; 3 web base URL from a build variable, Pages settings in docs; 4 CORS for the staging origin only, cookie settings, `/health` the only public endpoint with its fixed body; 5 deploy from GitHub on merge, rollback note; 6 PROJECT-STATE, CHANGELOG, STAGING.md, `.env.example` names only; 7 Leo's manual checklist with stop points, Code never sees a secret; 8 small PRs, Risk: high; 9 out of scope respected and Leo's decisions listed, not decided; 10 checks per PR and a report of at most 10 lines; so N = 10).

Model plan: build opus (sensitive files: .env.example, deploy and configuration); review opus (risk path .env.example, Risk: high); fix opus, opus on a second attempt

## Tests

- Jest in `apps/api`, Vitest in `apps/web` and the `packages/shared` tests (`npm test`); `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`. No `test:db` change (no schema); it still runs in CI. Docker: `docker build` and a `docker run` with no settings (CI step if decision 5 is (CI), else the documented command, run by Code and pasted in the PR).
- "Tests pass" means: all of the above exit 0 on the exact head with green CI; every request item has a named test or check; the diff stays within Files in scope.
- Cannot run in a cloud session: the hosts themselves (Neon, Render, Pages) and HTTPS reachability; they are checked in step 6 after Leo's steps. Docker may be unavailable in a cloud session; then CI or Leo runs the documented command.

## Merge plan

- Branches: `claude/fs-04` for this plan; build branches `claude/fs-04-config`, `claude/fs-04-docker`, `claude/fs-04-web`, `claude/fs-04-docs`, each from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head, the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Release policy: no deploy. The loop deploys nothing; after Leo connects the hosts (L2, L3), the hosts build `main` on each merge by themselves.
- Commits: FS-04: <what changed>

Risk: high
CI required: yes
Files in scope: docs/plan-fs-04.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/STAGING.md, .env.example, .dockerignore, render.yaml, .github/workflows/ci.yml, packages/shared/src/config-rules.ts, packages/shared/src/config-rules.test.ts, packages/shared/src/index.ts, apps/api/src/startup/, apps/api/src/main.ts, apps/api/Dockerfile, apps/api/package.json, apps/web/src/, apps/web/vite.config.ts

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repository, labels, skill, issue form, CI workflows, merge commits | READY | `readiness.py` on 2026-11-17; 0 open PRs |
| Hosting decision and account owner | READY | D082 (Leo, 2026-11-10/11) |
| Setting names, migration step, validation rules, base image, CORS | NEEDS SETUP | decisions 1 to 7 need Leo's OK; block PR 1 and PR 2 |
| Docker in CI | NEEDS SETUP | runner has Docker (compose step in `ci.yml`); a `.github/` push may be refused; decision 5 |
| Neon, Render, Cloudflare accounts and projects | NEEDS SETUP | Leo creates them by hand (L1 to L4); blocks step 6 only, not PR 1 to PR 4 |
| Secrets in host settings | NEEDS SETUP | Leo pastes them in Render and Pages; never in git, chat, a log or an issue |
| HTTPS reachability | UNVERIFIED | checked in step 6 after L5 |
| Rulesets | UNVERIFIED | cannot be read on this GitHub plan; no effect on the build |
| Cost | READY | free tiers only (D082); no paid plan |

Leo's checklist: (1) answer decisions 1 to 7; (2) reply `APPROVED`; (3) after each PR's verdict and proxy `PASS`, tap Merge; (4) after PR 2 is merged, do L1 to L5 from `docs/STAGING.md` (or this plan until PR 4 lands) and reply after each.

## Status

- Decisions (Leo on #86, 2026-11-17): 1 names confirmed (`APP_ENV`, `DATABASE_URL`, `WEB_ORIGIN`, `PORT`, `NODE_ENV`, `VITE_API_BASE_URL`); 2 (a) migrations at container start; 3 rules confirmed, plus one added: outside development and test the `DATABASE_URL` host must not contain `-pooler` (session advisory lock in `tools/migrate.mjs`; L1 corrected to the direct connection string); 4 `node:22-bookworm-slim`, exact tag, at or above node 22.12; 5 CI Docker step (if a cloud push of `ci.yml` is refused: documented command, reported as a deviation, Leo uploads the file); 6 CORS for `WEB_ORIGIN` only, no cookie, cross-site cookie risk to FS-14; 7 `/ready` stays public with its fixed body, no other public endpoint.
- PR 1 (branch `claude/fs-04-config`, in review): `packages/shared/src/config-rules.ts` (`API_SETTINGS`, `validateConfig`; codes MISSING, NOT_ALLOWED, PRODUCTION_REFUSED, FORMAT, SSL_REQUIRED, LOCALHOST, POOLED_HOST, NOT_HTTPS; messages name the setting, never the value; an unknown `APP_ENV` gets the strict checks), `apps/api/src/startup/` (`loadConfigOrExit` exits 1 before Nest starts; `enableWebCors` for `WEB_ORIGIN` only, no credentials), `main.ts`, `.env.example` names. Tests: 15 rule tests, 4 startup tests, 4 CORS tests (allowed origin, other origins, preflight, `/health` body).
- Next: PR 2 (Dockerfile, `.dockerignore`, `render.yaml`, migration at start, CI Docker step) after Leo merges PR 1.

APPROVED by lheiiyy on 2026-11-17
