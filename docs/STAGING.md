# Staging

Runbook for the TDMS staging environment (slice FS-04, issue #86). It names every setting and where it lives, never a value. Secrets live only in the host settings pages; never in git, an issue, a chat, a log or this file.

Hosting (D082, amended for staging by D090): API on a Render free web service (Singapore), web on a Render free static site, PostgreSQL 16 on Neon free (AWS Singapore). Staging holds no real data of any kind (D082, FS-33).

## Addresses

These are public addresses, not secrets.

| Part     | Render name                                   | Address                                                                       |
| -------- | --------------------------------------------- | ----------------------------------------------------------------------------- |
| API      | `tdms-api-staging` (Blueprint `tdms-staging`) | `https://tdms-api-staging.onrender.com` (`/health` returns `{"status":"ok"}`) |
| Web      | `tdms-web-staging` (static site)              | `https://tdms-web-staging.onrender.com`                                       |
| Database | Neon project `tdms-staging`                   | none (reached only through `DATABASE_URL`)                                    |

## Settings

The API reads one list of settings (`API_SETTINGS` in `packages/shared/src/config-rules.ts`). At start the API checks them and stops with exit code 1 if one is missing or wrong; the message names the setting and the reason, never the value.

| Setting             | Where it lives                                               | Secret     | Rule outside development and test                                            |
| ------------------- | ------------------------------------------------------------ | ---------- | ---------------------------------------------------------------------------- |
| `APP_ENV`           | Render, `tdms-api-staging`, Environment                      | no         | `staging` (`production` is refused until FS-40)                              |
| `DATABASE_URL`      | Render, `tdms-api-staging`, Environment                      | yes        | `postgresql://`, `sslmode=require`, not `localhost`, host without `-pooler`  |
| `WEB_ORIGIN`        | Render, `tdms-api-staging`, Environment                      | no         | `https://` origin with no path, not `localhost`; the only origin CORS allows |
| `PORT`              | set by Render itself; do not add it                          | no         | whole number from 1 to 65535                                                 |
| `NODE_ENV`          | set to `production` in the image (`apps/api/Dockerfile`)     | no         | `development` or `test` `APP_ENV` is refused under it                        |
| `VITE_API_BASE_URL` | Render, `tdms-web-staging`, Environment (read at build time) | no, public | `https://` origin with no path                                               |
| `NODE_VERSION`      | Render, `tdms-web-staging`, Environment                      | no         | `22.12.0`                                                                    |

`render.yaml` lists `APP_ENV`, `DATABASE_URL` and `WEB_ORIGIN` with `sync: false`, so it holds no value; Render asks for them once when the Blueprint is created.

## How a deploy happens

- Both Render services build from `main` and wait for green checks: each redeploys on a merge to `main` only after the commit's CI checks pass. While CI on `main` is red, neither service moves.
- API: `autoDeployTrigger: checksPass` in `render.yaml`.
- Web: the Auto-Deploy setting "After CI Checks Pass" on the static site's Settings page (L3 step 5).
- A rollback (Manual Deploy of the previous commit, see Rollback) is the only manual deploy action.
- The API container runs, in order: the settings check (`check-config.js`), `node tools/migrate.mjs up`, then the API. A failed check or migration stops the start, and the previous deploy keeps serving.
- The web static site is not in `render.yaml`, so its Auto-Deploy setting lives only on its own Settings page in Render.
- Render free services sleep after idle time. The first request after a sleep can take up to about a minute. This is expected on staging.

## Leo's steps (done 2026-11-18)

One action per line. Stop after each step and reply on the issue with what the screen showed. Never paste a secret in the reply.

### L1 Neon database

1. Neon: create a project named `tdms-staging`, Postgres 16, region AWS Singapore, free plan.
2. Open the connection dialog and copy the connection string.
3. Use the direct connection, not the pooled one. If the "Connection pooling" toggle cannot be switched off (it could not on a tablet), remove `-pooler` from the host name by hand before you paste it. The API refuses a pooled host anyway (`POOLED_HOST`), because `tools/migrate.mjs` holds a session advisory lock.
4. Keep `sslmode=require` in the string.
5. Worked when: you hold a connection string whose host has no `-pooler` and ends with `sslmode=require`. Stop.

### L2 Render API

1. Render: connect GitHub and allow this repository.
2. After connecting GitHub, Render opens the "new web service" page by default. Go back and use New > Blueprint instead.
3. If an old service named `tdms-api-staging` exists, delete it first.
4. Pick this repository. Type the Blueprint name `tdms-staging`. Render reads the service from `render.yaml`.
5. `DATABASE_URL`: paste the string from L1.
6. `APP_ENV`: `staging`.
7. `WEB_ORIGIN`: a placeholder `https://` origin until L4.
8. Worked when: the deploy log shows the migrations applied and `https://tdms-api-staging.onrender.com/health` returns `{"status":"ok"}`. Stop.

### L3 Web static site

1. Render: New > Static Site, this repository, name `tdms-web-staging`, branch `main`.
2. Build command: `npm ci && npm run build -w packages/shared && npm run build -w apps/web`
3. Publish directory: `apps/web/dist`
4. Environment: `NODE_VERSION` = `22.12.0`; `VITE_API_BASE_URL` = the API address from the table above.
5. Settings > Build & Deploy > Auto-Deploy: After CI Checks Pass. (Added after the review on 2026-11-18; Leo sets it by hand.)
6. Worked when: `https://tdms-web-staging.onrender.com` shows the web page over HTTPS and Auto-Deploy shows "After CI Checks Pass". Stop.

Cloudflare Pages was tried first and failed on every attempt with "Failed: an internal error occurred" before the build started; see D090.

### L4 Allowed web origin

1. Render, `tdms-api-staging`, Environment: set `WEB_ORIGIN` to the web address from the table above.
2. Save; Render redeploys the API.
3. Worked when: the redeploy is live and `/health` still returns `{"status":"ok"}`. Stop.

### L5 Report

1. Post the two public addresses on the issue (they are not secrets). Done on #86.
2. Worked when: both addresses are on the issue and each opens over HTTPS. Stop.

## First Admin on staging (run by Leo only)

FS-14 adds a script that creates the first Admin account. Only Leo runs it. Claude and CI never run it. Staging holds a synthetic Admin only: no real employee data before FS-33.

What it does: creates one user with the role Admin and "must change password" on, writes one audit row (`AUTH.BOOTSTRAP`) and adds the sign-in settings CFG-001 (30), CFG-002 (5) and CFG-003 (15) if they are not set. It prints only the new user ID. It refuses when the database already holds any user, when `CI` is set and when `APP_ENV` is `production`.

Render free web services have no Shell and no one-off jobs, so Leo runs the script on his own computer against the staging database. Nothing is written to a file in the repository.

Steps:

1. On your computer, with Node 22 and a clone of the repository, run `npm ci`, then `npm run build -w @tdms/api`.
2. In a terminal, set these variables for the one command only. Never put them in a file in the repository, a chat, an issue or a commit:
   - `APP_ENV=staging`
   - `DATABASE_URL=<the Neon staging connection string>` from the Neon dashboard. Use the direct, non-pooled host with `sslmode=require` (the same rule as the API).
   - `WEB_ORIGIN=https://tdms-web-staging.onrender.com`
   - `CI` must not be set.
3. Run `node apps/api/dist/scripts/bootstrap-admin.js --employee-no <made-up digits> --short-name "<name>"`. Use a made-up Employee ID (digits only), not a real one.
4. The script asks for the temporary password twice and does not show it. Choose one that has at least 8 characters, with letters and numbers. Never paste it in a chat, an issue or a commit.
5. The script prints the new user ID, for example `USR-0001`. Note it. If it prints a refusal, nothing was saved; read the line, see the list below and stop.
6. Sign in with `POST /api/v1/auth/sign-in` (the web screen comes with FS-16), then call `POST /api/v1/auth/change-password`. Until the password is changed, every other endpoint answers `FORBIDDEN`.

Notes:

- The Neon free database wakes slowly: the first connection can take several seconds.
- Migrations ran at the last staging deploy (the API applies them at start). The script needs migration 0007. If it is missing, the script prints only the generic line below. The usual cause is a database that has not been migrated, so first check that the last staging deploy succeeded, then run the script again.
- Render's paid Shell is another way to run the script. It costs money, so it is Leo's decision. This runbook does not need it.
- The first Admin is needed only from FS-16.

Messages the script can print (nothing is saved after any of them):

- `Refused: the database already holds a user.` A user already exists; the bootstrap only creates the first one.
- `Refused: no password. Set BOOTSTRAP_ADMIN_PASSWORD, or run in a terminal to be asked for it.` There is no terminal to type the password in.
- `Refused: the two passwords did not match.` The two typed passwords differ; run it again.
- `Refused: the bootstrap does not run in CI.` The `CI` variable is set; unset it.
- `Refused: configuration is missing or invalid.` followed by problem lines: a variable in step 2 is missing or wrong.
- `Bootstrap failed (<error name>). Nothing was saved.` A generic failure, for example a database that cannot be reached or has not been migrated (see the notes).

Worked when: you hold a connection string whose host has no `-pooler` and ends with `sslmode=require`. Stop.

### L2 Render API

1. Render: connect GitHub and allow this repository.
2. After connecting GitHub, Render opens the "new web service" page by default. Go back and use New > Blueprint instead.
3. If an old service named `tdms-api-staging` exists, delete it first.
4. Pick this repository. Type the Blueprint name `tdms-staging`. Render reads the service from `render.yaml`.
5. `DATABASE_URL`: paste the string from L1.
6. `APP_ENV`: `staging`.
7. `WEB_ORIGIN`: a placeholder `https://` origin until L4.
8. Worked when: the deploy log shows the migrations applied and `https://tdms-api-staging.onrender.com/health` returns `{"status":"ok"}`. Stop.

### L3 Web static site

1. Render: New > Static Site, this repository, name `tdms-web-staging`, branch `main`.
2. Build command: `npm ci && npm run build -w packages/shared && npm run build -w apps/web`
3. Publish directory: `apps/web/dist`
4. Environment: `NODE_VERSION` = `22.12.0`; `VITE_API_BASE_URL` = the API address from the table above.
5. Settings > Build & Deploy > Auto-Deploy: After CI Checks Pass. (Added after the review on 2026-11-18; Leo sets it by hand.)
6. Worked when: `https://tdms-web-staging.onrender.com` shows the web page over HTTPS and Auto-Deploy shows "After CI Checks Pass". Stop.

Cloudflare Pages was tried first and failed on every attempt with "Failed: an internal error occurred" before the build started; see D090.

### L4 Allowed web origin

1. Render, `tdms-api-staging`, Environment: set `WEB_ORIGIN` to the web address from the table above.
2. Save; Render redeploys the API.
3. Worked when: the redeploy is live and `/health` still returns `{"status":"ok"}`. Stop.

### L5 Report

1. Post the two public addresses on the issue (they are not secrets). Done on #86.
2. Worked when: both addresses are on the issue and each opens over HTTPS. Stop.

## First Admin on staging (run by Leo only)

FS-14 adds a script that creates the first Admin account. Only Leo runs it. Claude and CI never run it. Staging holds a synthetic Admin only: no real employee data before FS-33.

What it does: creates one user with the role Admin and "must change password" on, writes one audit row (`AUTH.BOOTSTRAP`) and adds the sign-in settings CFG-001 (30), CFG-002 (5) and CFG-003 (15) if they are not set. It prints only the new user ID. It refuses when the database already holds any user, when `CI` is set and when `APP_ENV` is `production`.

Steps:

1. Open `tdms-api-staging` in Render, then Shell. The API settings (`APP_ENV`, `DATABASE_URL`, `WEB_ORIGIN`, `PORT`) are already there.
2. Run `node apps/api/dist/scripts/bootstrap-admin.js --employee-no 900001 --short-name "Staging Admin"` (from `/app`). Use a made-up Employee ID (digits only), not a real one.
3. The script asks for the temporary password twice and does not show it. Choose one that has at least 8 characters, with letters and numbers. Never paste it in a chat, an issue or a commit. (Without a terminal, set `BOOTSTRAP_ADMIN_PASSWORD` for that one command only, then remove it.)
4. The script prints the new user ID, for example `USR-0001`. If it prints a refusal, nothing was saved; read the line and stop.
5. Sign in with `POST /api/v1/auth/sign-in` (the web screen comes with FS-16), then call `POST /api/v1/auth/change-password`. Until the password is changed, every other endpoint answers `FORBIDDEN`.

Worked when: the script printed one user ID, sign-in works and the temporary password no longer does after the change. To start over on staging, ask Leo's Claude session for a reset plan; do not edit the database by hand.

## Rollback

- API: in Render, `tdms-api-staging`, Events, pick the previous successful deploy and roll back to it (or Manual Deploy of the previous commit). A rollback is the only manual deploy action.
- Web: in Render, `tdms-web-staging`, Events, roll back to the previous deploy.
- A migration is never rolled back on staging (`down` is refused under `NODE_ENV=production`). A fix goes forward as a new migration in a new PR.
- Settings: change the value on the service's Environment page; Render redeploys.

## Known risks and open items

- Cookies (FS-14, FS-16): the web and the API are on different `onrender.com` subdomains. `onrender.com` is a public suffix, so they are different sites and a session cookie set by the API is a third-party cookie that iOS Safari blocks. FS-14 now sets the session cookie (`SameSite=Lax`, `Secure`, `__Host-` prefix), which a cross-site call does not carry, so sign-in works from the web only when both are on one site. Recommendation: one custom domain with `app` and `api` subdomains. Leo decides before FS-16.
- TLS mode: the startup rule asks for `sslmode=require`; the `pg` driver warns that `require` will be weaker in `pg` 9. The rule should also accept `sslmode=verify-full` (open item in `docs/PROJECT-STATE.md`).
- Staging deploys wait for green CI on `main`; see the open items in `docs/PROJECT-STATE.md`.
- Production hosting is not decided (FS-40).
