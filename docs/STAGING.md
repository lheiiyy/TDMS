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

The API reads one list of settings (`API_SETTINGS` in `packages/shared/src/config-rules.ts`), and the optional ones in `OPTIONAL_API_SETTINGS` (FS-13 `JOBS_WORKER_ENABLED`, FS-17 `TRUSTED_PROXY_HOPS` and mail settings), each with a safe default when unset. At start the API checks them and stops with exit code 1 if one is missing or wrong; the message names the setting and the reason, never the value.

| Setting             | Where it lives                                               | Secret     | Rule outside development and test                                                                    |
| ------------------- | ------------------------------------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------- |
| `APP_ENV`           | Render, `tdms-api-staging`, Environment                      | no         | `staging` (`production` is refused until FS-40)                                                      |
| `DATABASE_URL`      | Render, `tdms-api-staging`, Environment                      | yes        | `postgresql://`, `sslmode=require` or `sslmode=verify-full`, not `localhost`, host without `-pooler` |
| `WEB_ORIGIN`        | Render, `tdms-api-staging`, Environment                      | no         | `https://` origin with no path, not `localhost`; the only origin CORS allows                         |
| `PORT`              | set by Render itself; do not add it                          | no         | whole number from 1 to 65535                                                                         |
| `NODE_ENV`          | set to `production` in the image (`apps/api/Dockerfile`)     | no         | `development` or `test` `APP_ENV` is refused under it                                                |
| `VITE_API_BASE_URL` | Render, `tdms-web-staging`, Environment (read at build time) | no, public | `https://` origin with no path                                                                       |
| `NODE_VERSION`      | Render, `tdms-web-staging`, Environment                      | no         | `22.12.0`                                                                                            |
| `MAIL_PROVIDER`     | Render, `tdms-api-staging`, Environment (FS-17; optional)    | no         | `off` (default when unset), `fake` or `smtp`; leave it unset on staging until Leo decides |
| `MAIL_SEND_ENABLED` | Render, `tdms-api-staging`, Environment (FS-17; optional)    | no         | `on` or `off` (default `off`); the real-send gate, set only by Leo                                   |
| `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME` | Render, `tdms-api-staging`, Environment (FS-17; optional) | no | one address; one line of at most 100 characters (interim D069 sender until CD-01) |
| `MAIL_SMTP_HOST`, `MAIL_SMTP_PORT`, `MAIL_SMTP_USER`, `MAIL_SMTP_SECURE` | Render, `tdms-api-staging`, Environment (FS-17 PR 2; optional) | no | used only when `MAIL_PROVIDER` is `smtp`; host and port are then required; `MAIL_SMTP_SECURE` is `on` or `off` (default `off`, STARTTLS required) |
| `MAIL_SMTP_PASSWORD` | Render, `tdms-api-staging`, Environment (FS-17 PR 2; optional) | yes | used only when `MAIL_PROVIDER` is `smtp`; set together with `MAIL_SMTP_USER`, or both unset |
| `TRUSTED_PROXY_HOPS` | Render, `tdms-api-staging`, Environment (FS-17 PR 2; optional) | no | `0`, `1` or `2` (default `0`); see the known risk on the reset limit below |
| `APP_BASE_URL`      | Render, `tdms-api-staging`, Environment (FS-17; optional)    | no         | `https://` origin with no path, not `localhost`; required unless `MAIL_PROVIDER` is `off`             |
| `FILE_STORE_PROVIDER` | Render, `tdms-api-staging`, Environment (FS-25, FS-40-FILESTORE; optional) | no | `off` (default when unset; uploads, downloads and backups are refused), `fake` (memory, lost at every restart) or `r2`; `local` is refused on a host; `r2` is refused when `APP_ENV` is `production` |
| `FILE_STORE_R2_ENDPOINT` | Render, `tdms-api-staging`, Environment (FS-40-FILESTORE; optional) | no, but it holds the account ID: do not post it | required for `r2`; `https://` origin with no path and no trailing slash |
| `FILE_STORE_R2_BUCKET` | Render, `tdms-api-staging`, Environment (FS-40-FILESTORE; optional) | no, but do not post it | required for `r2`; 3 to 63 lower-case letters, digits and hyphens |
| `FILE_STORE_R2_ACCESS_KEY_ID`, `FILE_STORE_R2_SECRET_ACCESS_KEY` | Render, `tdms-api-staging`, Environment (FS-40-FILESTORE; optional) | yes | required for `r2`; a key limited to the one bucket |

The file store settings are read by `apps/api/src/files/files.config.ts` when the API starts. A wrong one stops the start with `File store settings refused: <NAME> <CODE>.`, which never holds a value.

`render.yaml` lists `APP_ENV`, `DATABASE_URL` and `WEB_ORIGIN` (API) and `VITE_API_BASE_URL` and `NODE_VERSION` (web site, FS-04-BP) with `sync: false`, so it holds no value; Render asks for them once when the Blueprint is created or synced.

## How a deploy happens

- Both Render services build from `main` and wait for green checks: each redeploys on a merge to `main` only after the commit's CI checks pass. While CI on `main` is red, neither service moves.
- API: `autoDeployTrigger: checksPass` in `render.yaml`.
- Web: `autoDeployTrigger: checksPass` on `tdms-web-staging` in `render.yaml` (FS-04-BP); the live site still has the Auto-Deploy setting "After CI Checks Pass" that Leo set by hand (L3 step 5).
- The CI job `e2e` (Chromium and WebKit) is one of those checks, so a merge to `main` deploys only after `e2e` passes (it adds about 4 minutes before a deploy starts). On a failed run the Playwright report and traces are the `playwright-report` artifact of that workflow run (kept 7 days).
- A rollback (Manual Deploy of the previous commit, see Rollback) is the only manual deploy action.
- The API container runs, in order: the settings check (`check-config.js`), `node tools/migrate.mjs up`, then the API. A failed check or migration stops the start, and the previous deploy keeps serving.
- The web static site is now described in `render.yaml` (FS-04-BP: build command, publish folder, Auto-Deploy, setting names and the `/api/*` rewrite). FS-04-BP changed no live service setting. Leo's one manual step, only when Leo chooses and after a staging check: in Render, sync or re-link the Blueprint. It is never automatic.
- Render does not accept a region on a static site ("static sites cannot have a region"), so the `tdms-web-staging` entry in `render.yaml` has no `region` key; the web site's location is chosen by Render (FS-04-BP2). Render does not accept a plan on a static site either ("no such plan free for service type web"); static hosting has no plan to choose in the Blueprint, so that entry has no `plan` key (FS-04-BP3). Only the API entry sets `region: singapore` and `plan: free`. FS-04-BP2 changed no live Render, Neon or service setting.
- Render free services sleep after idle time, and the Neon free database sleeps too. The first load after a sleep takes 30 to 60 seconds. This is expected on staging. Since FS-16-FIX the web app shows a "server is starting" message while it waits, and a retry screen with a Try again button if the server still does not answer; wait a moment and tap Try again.

## Leo's steps (done 2026-11-18)

One action per line. Stop after each step and reply on the issue with what the screen showed. Never paste a secret in the reply.

### L1 Neon database

1. Neon: create a project named `tdms-staging`, Postgres 16, region AWS Singapore, free plan.
2. Open the connection dialog and copy the connection string.
3. Use the direct connection, not the pooled one. If the "Connection pooling" toggle cannot be switched off (it could not on a tablet), remove `-pooler` from the host name by hand before you paste it. The API refuses a pooled host anyway (`POOLED_HOST`), because `tools/migrate.mjs` holds a session advisory lock.
4. Keep `sslmode=require` in the string (the startup rule also accepts `sslmode=verify-full`; `require` is the current staging value).
5. Worked when: you hold a connection string whose host has no `-pooler` and ends with `sslmode=require` (or `sslmode=verify-full`). Stop.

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
4. Environment: `NODE_VERSION` = `22.12.0`; `VITE_API_BASE_URL` = the web site's own address from the table above (same-origin setup, D092; the API address is not used here).
5. Settings > Build & Deploy > Auto-Deploy: After CI Checks Pass. (Added after the review on 2026-11-18; Leo set it by hand. Since FS-04-BP the same settings are described in `render.yaml`; the live site is unchanged until Leo syncs the Blueprint.)
6. Worked when: `https://tdms-web-staging.onrender.com` shows the web page over HTTPS and Auto-Deploy shows "After CI Checks Pass". Stop.

Cloudflare Pages was tried first and failed on every attempt with "Failed: an internal error occurred" before the build started; see D090.

### L4 Allowed web origin

1. Render, `tdms-api-staging`, Environment: set `WEB_ORIGIN` to the web address from the table above.
2. Save; Render redeploys the API.
3. Worked when: the redeploy is live and `/health` still returns `{"status":"ok"}`. Stop.

### L5 Report

1. Post the two public addresses on the issue (they are not secrets). Done on #86.
2. Worked when: both addresses are on the issue and each opens over HTTPS. Stop.

## Permission matrix on staging (FS-40-PERMSEED)

Migration 0026 loads the permission matrix of PERMISSIONS Appendix A when the API starts (the container runs the migrations before it starts). Nothing needs a computer. After the deploy, sign in as the staging Admin on your tablet or phone and open Users or Backups: the Admin screens now show. Later changes are made in the Permission matrix screen and are never overwritten by the migration.

## Default settings on staging (FS-40-SETTINGSEED)

Migration 0027 loads the documented default of every setting that has no value yet when the API starts: working weekdays (CFG-108), files per finding (CFG-062.photos_per_finding, 5), the file size in MB (CFG-062.max_file_size_mb, 10), the longest delegation (CFG-105, 30 days) and the backups kept (CFG-093, 14). A value that is already set (for example the sign-in settings from the first Admin script) is not changed. Nothing needs a computer. After the deploy, on your tablet or phone: open Admin, Settings, and check that no row says "Not set"; then open Backups and tap Take backup, which should now succeed. To change a value later, tap Edit on its row, enter the new value and the effective date (today or later) and tap Save value; the earlier value stays in the history.

## First Admin on staging (run by Leo only)

Note (2026-12-30): the permission matrix and the default settings are now loaded by migrations 0026 and 0027 (FS-40-PERMSEED, FS-40-SETTINGSEED), so a staging Admin gets the Admin screens and Settings shows the documented defaults without manual steps. Leo's staging trial of 2026-12-30 confirmed it: Admin sees the Admin screens and Settings shows all defaults.

FS-14 adds a script that creates the first Admin account. Only Leo runs it. Claude and CI never run it. Staging holds a synthetic Admin only: no real employee data before FS-33.

What it does: creates one user with the role Admin and "must change password" on, writes one audit row (`AUTH.BOOTSTRAP`) and adds the sign-in settings CFG-001 (30), CFG-002 (5) and CFG-003 (15) if they are not set. It prints only the new user ID. It refuses when the database already holds any user, when `CI` is set and when `APP_ENV` is `production`.

Render free web services have no Shell and no one-off jobs, so Leo runs the script on his own computer against the staging database. Nothing is written to a file in the repository.

Steps:

1. On your computer, with Node 22 and a clone of the repository, run these three commands in order. The API imports the shared package from its built files, so the shared package must be built first:
   ```
   npm ci
   npm run build -w @tdms/shared
   npm run build -w @tdms/api
   ```
2. Set these variables for the one run only: `APP_ENV`, `DATABASE_URL` and `WEB_ORIGIN`. `PORT` is not needed for the script, because it opens no port; if `PORT` is set anyway it must still be a whole number from 1 to 65535. Never put them in a file in the repository, a chat, an issue or a commit. `CI` must not be set. `DATABASE_URL` is the Neon staging connection string from the Neon dashboard; use the direct host (no `-pooler`) with `sslmode=require` (the same rule as the API).
3. Run the script with a made-up Employee ID (digits only), not a real one. Use the block that matches your terminal; placeholders only, replace them on your own computer.

   macOS or Linux (bash):

   ```
   APP_ENV=staging DATABASE_URL='<neon staging connection string>' WEB_ORIGIN='https://tdms-web-staging.onrender.com' node apps/api/dist/scripts/bootstrap-admin.js --employee-no <made-up digits> --short-name "<name>"
   ```

   Windows PowerShell:

   ```
   $env:APP_ENV = 'staging'
   $env:DATABASE_URL = '<neon staging connection string>'
   $env:WEB_ORIGIN = 'https://tdms-web-staging.onrender.com'
   node apps/api/dist/scripts/bootstrap-admin.js --employee-no <made-up digits> --short-name "<name>"
   Remove-Item Env:DATABASE_URL
   Remove-Item Env:APP_ENV
   Remove-Item Env:WEB_ORIGIN
   ```

   Close the terminal afterwards. Do not save the connection string in a file or in the shell history file if it can be avoided.

4. The script asks for the temporary password twice and does not show it. Choose one that has at least 8 characters, with letters and numbers. Never paste it in a chat, an issue or a commit.
5. The script prints the new user ID, for example `USR-0001`. Note it. If it prints a refusal, nothing was saved; read the line, see the list below and stop.
6. Sign in with `POST /api/v1/auth/sign-in` (the web screen comes with FS-16), then call `POST /api/v1/auth/change-password`. Until the password is changed, every other endpoint answers `FORBIDDEN`.

Windows notes (found when Leo ran this on Windows):

- PowerShell may refuse to run `npm` with a message that `npm.ps1` cannot be loaded because running scripts is disabled. Either run this once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or type `npm.cmd` instead of `npm` in step 1.
- The `argon2` native module needs the Microsoft Visual C++ Redistributable (x64) on Windows. If the script stops with a message that a DLL or the module cannot be loaded, install it from Microsoft and run the script again.

Notes:

- The Neon free database sleeps when idle, and the first connection can take several seconds. A first connection to a sleeping database can fail once with a connection error: run the same command again.
- Migrations ran at the last staging deploy (the API applies them at start). The script needs migration 0007. If it is missing, the script prints only the generic line below. The usual cause is a database that has not been migrated, so first check that the last staging deploy succeeded, then run the script again.
- Render's paid Shell is another way to run the script. It costs money, so it is Leo's decision. This runbook does not need it.
- The first Admin is needed only from FS-16.

Main messages the script can print (nothing is saved after any of them):

- `Refused: the database already holds a user.` A user already exists; the bootstrap only creates the first one.
- `Refused: no password. Set BOOTSTRAP_ADMIN_PASSWORD, or run in a terminal to be asked for it.` There is no terminal to type the password in.
- `Refused: the two passwords did not match.` The two typed passwords differ; run it again.
- `Refused: the bootstrap does not run in CI.` The `CI` variable is set; unset it.
- `Refused: configuration is missing or invalid.` followed by problem lines: a variable in step 2 is missing or wrong.
- `Bootstrap failed (<error name>). Nothing was saved.` A generic failure, for example a database that cannot be reached or has not been migrated (see the notes).

Worked when: the script printed one user ID, sign-in works and the temporary password no longer does after the change. To start over on staging, ask Leo's Claude session for a reset plan; do not edit the database by hand.

## FS-16 web sign-in: Leo's steps and test checklist

Do this after the FS-16 PR is merged and the staging web has redeployed.

1. Render, `tdms-web-staging`, Environment: set `VITE_API_BASE_URL` to `https://tdms-web-staging.onrender.com` (the web's own address, not the API address). Confirm the rewrite rule `/api/*` to `https://tdms-api-staging.onrender.com/api/*` (Redirects/Rewrites tab, action Rewrite). Save and redeploy; a Vite build variable is read at build time.
2. Run the first-Admin bootstrap on your own computer (section "First Admin on staging" above). Use a synthetic Employee ID and a temporary password you type yourself; never put them in chat, git or a log.
3. On a phone, a tablet and a desktop, open `https://tdms-web-staging.onrender.com` and check:
   - Sign in with the synthetic ID and the temporary password: the change-password screen is the only screen shown.
   - Change the password (a wrong current password shows the same message as a wrong sign-in; a weak new password shows the rule).
   - The shell appears with the short name and a Sign out button; reload the page: you stay signed in.
   - Sign out: the sign-in screen returns; reload: still signed out.
   - Wrong password: "The Employee ID or password is not correct." Repeat until paused: "Too many attempts. Try again in N minutes."
   - No sideways scrolling at any width; buttons are easy to tap.
4. If the page returns to sign-in right after a successful sign-in, the browser did not keep the session: stop and report BLOCKED.

## File store on Cloudflare R2: Leo's steps (FS-40-FILESTORE)

Status: **staging trial passed on 2026-12-30, steps 1 to 7 done** (Leo's statement in chat: the bucket and a bucket-scoped token were created, the five `FILE_STORE_*` variables were set on the Render staging API, `/health` returned ok, Admin Take backup succeeded and two backup objects appear in the bucket under `backups/`). Verified on STAGING only, with synthetic data only: the R2 adapter and a real backup write on a real R2 bucket. Still UNVERIFIED: read-back and restore from R2 (the restore drill on real R2), file uploads to R2 from the app, the production bucket, production credentials, a scheduled nightly job, and B1 (`PRODUCTION_REFUSED` and `R2_ENVS` stay refused; D102). The steps below stay as the record and for a repeat. Only Leo does them. Synthetic data only. Never paste an endpoint, bucket name or key in an issue, a chat or git. The names of the Cloudflare screens may differ.

1. Cloudflare: open R2 Object Storage. Check first whether Cloudflare asks for a payment method; if it does, that is your decision, so stop there if you do not want it.
2. Create a bucket for staging only. The name has 3 to 63 lower-case letters, digits and hyphens.
3. Bucket, Settings: public access stays off (no public development address, no custom domain).
4. R2, API tokens: create a token with object read and write permission, limited to this one bucket. Cloudflare shows the Access Key ID, the Secret Access Key and the S3 endpoint once.
5. Render, `tdms-api-staging`, Environment: set `FILE_STORE_R2_ENDPOINT` (only `https://` and the host; remove a bucket name or a slash at the end), `FILE_STORE_R2_BUCKET`, `FILE_STORE_R2_ACCESS_KEY_ID`, `FILE_STORE_R2_SECRET_ACCESS_KEY`, and last `FILE_STORE_PROVIDER` = `r2`. Save; Render redeploys the API.
6. Worked when: the deploy is live and `/health` returns `{"status":"ok"}`. If the start is refused, the log names the setting; correct it.
7. Trial: signed in as Admin, take one backup (`POST /api/v1/admin/backups`), then read the list (`GET /api/v1/admin/backups`). There is no screen for this; ask a Claude session for the exact call, and never give it the session cookie or a password.
8. Worked when: the new backup is in the list and two objects under `backups/` are in the bucket. Write only "passed" or the error code on the issue. Until then the behaviour on real R2 stays UNVERIFIED.

If a call answers with an error: the API never says why (no detail of the store is shown). Check the endpoint, the bucket name and the permission and bucket of the key. To stop using the store, set `FILE_STORE_PROVIDER` to `off`; nothing in the bucket is deleted.

## Rollback

- API: in Render, `tdms-api-staging`, Events, pick the previous successful deploy and roll back to it (or Manual Deploy of the previous commit). A rollback is the only manual deploy action.
- Web: in Render, `tdms-web-staging`, Events, roll back to the previous deploy.
- A migration is never rolled back on staging (`down` is refused under `NODE_ENV=production`). A fix goes forward as a new migration in a new PR.
- Settings: change the value on the service's Environment page; Render redeploys.

## Known risks and open items

- Cookies (FS-14, FS-16, D092): staging is same-origin through the Render rewrite `/api/*` on `tdms-web-staging`. That the session cookie passes through the proxy is proven only by the FS-16 checklist above; if it fails, stop and report BLOCKED (the custom domain option is Leo's cost decision).
- TLS mode (FS-04-SSL): the startup rule accepts exactly `sslmode=require` or `sslmode=verify-full` and refuses every other mode. `require` is the current staging value and is unchanged. `verify-full` is the target, because the `pg` driver warns that `require` will be weaker in `pg` 9. Leo changes `DATABASE_URL` in Render to `verify-full` later, after a staging check; that is a separate step and no setting, `render.yaml` or `pg` version was changed by FS-04-SSL.
- Staging deploys wait for green CI on `main`; see the open items in `docs/PROJECT-STATE.md`.
- Production hosting is not decided (FS-40).
- Password reset limit per client address (FS-17): the API does not set Express `trust proxy`, so behind the Render proxy every caller may share one address and the limit of 10 calls a minute would then apply to all callers together. To check on staging before real users; FS-17 PR 2 adds the setting `TRUSTED_PROXY_HOPS` (default `0`, which keeps the socket address); Leo sets it to `1` on the host once the single Render hop is confirmed, and the limiter then uses the entry the proxy appended to `X-Forwarded-For`, never a value the caller can forge.
- Mail on staging (FS-17): `MAIL_PROVIDER` unset means `off`, so a reset request is answered and queued but no mail is sent (the `mail.send` job ends `Failed` with `MAIL_DISABLED` when the worker runs). Nothing sends until Leo sets the mail settings himself: for a real send `MAIL_PROVIDER` is `smtp` and `MAIL_SEND_ENABLED` is `on` (FS-17 PR 2); with `MAIL_SEND_ENABLED` off the SMTP adapter opens no connection. With `JOBS_WORKER_ENABLED` off the queued mail is never sent; a queued mail is dropped, with its raw token, as soon as its reset is used or replaced, and an expired token is dead anyway.
