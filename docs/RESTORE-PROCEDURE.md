# Restore procedure (manual restore drill)

Written by FS-40-GAPS PR 2 (issue #238), closing checklist gap B3 and the restore-drill part of PLAN §15 item 13(d) (the manual drill procedure). It is for the System Admin (Leo), on the operator's own computer. It restores one stored backup into a clean, separate test database and proves that the data hash and the row count of every table equal the backup manifest. It is never run against the main database; the drill refuses it.

**WARNING: the restore ERASES the target database** (it empties every table before loading the backup). Point it only at a throwaway database that holds nothing you need. The script refuses to start unless you type the target database name again (`RESTORE_TARGET_CONFIRM_DB`), and it refuses a target with a host or port override in its query string or a pooled host.

Status: written and tested in CI against a fake file store and a throwaway database. It has not been run against a real backup target: the Cloudflare R2 adapter is built (FS-40-FILESTORE), but no bucket exists yet and it is not verified on a real one (checklist B2). The first real run is checklist step B-7.

## What you need

- A backup id, for example `BKP-20261221T010203Z-nightly` (listed by `GET /api/v1/admin/backups`, or printed by `npm run backup:nightly -w apps/api`).
- An empty, migrated PostgreSQL 16 database that is NOT the main database and has a different name from it (create a separate, empty database first, for example `tdms_drill`) on a direct (not pooled) connection, whose role is a superuser: the restore sets `session_replication_role`, which PostgreSQL allows only to a superuser (a plain role fails with `42501`). A local PostgreSQL 16 from `docker-compose.yml` is the recommended target; a managed host (for example Neon) usually gives no superuser and will probably fail. Run `node tools/migrate.mjs up` against it first, with `DATABASE_URL` pointing at it for that one command.
- The FileStore settings of the environment that holds the backup (`FILE_STORE_PROVIDER` and its variables).
- Node 22 and a clone of this repository with `npm ci` and `npm run build` done.

## Steps

1. Write the date on the FS-40 issue: `backup-date: yyyy-mm-dd`.
2. Set these for this one run only (in the terminal session, never in a file and never in git):
   - `DATABASE_URL`: the main database. The drill uses it only to refuse a restore into it.
   - `RESTORE_TARGET_DATABASE_URL`: the empty, migrated test database.
   - `RESTORE_TARGET_CONFIRM_DB`: the exact name of the target database again (it is erased).
   - `FILE_STORE_PROVIDER` and the file store variables. `local` needs `APP_ENV=development` or `test` plus `FILE_STORE_ROOT`. `r2` needs `APP_ENV=development`, `test` or `staging` plus `FILE_STORE_R2_ENDPOINT`, `FILE_STORE_R2_BUCKET`, `FILE_STORE_R2_ACCESS_KEY_ID` and `FILE_STORE_R2_SECRET_ACCESS_KEY` of the bucket that holds the backup.
3. Run: `npm run build -w apps/api` then `npm run restore:drill -w apps/api -- <backup id>`.
4. Read the four lines it prints (below). Copy them to the issue. Do not copy any connection string.
5. Unset the variables, and drop or empty the test database when you are done.

## What the script prints

```
backup: BKP-20261221T010203Z-nightly
ok: true
tables_checked: 35
problems: []
```

It never prints a connection string, a key or a row. Exit code 0 means the drill passed; 1 means it was refused, failed or the data did not match.

## What a pass looks like

- `ok: true` and `problems: []`.
- `tables_checked` equals the number of tables in the manifest.
- Exit code 0.

## What a refusal or failure means

| Output | Meaning | What to do |
| --- | --- | --- |
| `Refused: give exactly one backup id ...` or `the backup id is not in the expected form` | The argument is missing, extra or malformed. | Give one id as listed by the backup list. |
| `Refused: DATABASE_URL is missing or blank` or `RESTORE_TARGET_DATABASE_URL is missing or blank` | A setting is not set for this run. | Set both (step 2). |
| `Refused: set RESTORE_TARGET_CONFIRM_DB ...` | The confirmation is missing or is not the target database name (a swapped variable shows up here). | Type the target database name exactly (step 2). |
| `Refused: RESTORE_TARGET_DATABASE_URL must not carry a query-string override` or `must be a direct connection` | The target has a `host`, `port`, `hostaddr` or similar override, or is a pooled host. | Use a plain direct URL. |
| `Refused: the file store settings are missing or invalid.` | The FileStore variables are absent or wrong; `local` needs `APP_ENV=development` or `test` plus `FILE_STORE_ROOT`; `r2` needs the four `FILE_STORE_R2_` variables, an `https://` endpoint with no path, and `APP_ENV` that is not `production` or blank. | Set them as in step 2. |
| `Restore drill failed (ECONNREFUSED).` | The target (or main) database could not be reached. | Start the local PostgreSQL and check the host and port, then repeat. |
| `Restore drill failed (EXTERNAL).` | The file store is not available (for example `FILE_STORE_PROVIDER=off`; with `r2`: no network, a wrong endpoint, bucket or key, or no answer in time). The reason is never shown. | Check the file store variables of step 2 and the network, then repeat. |
| `Refused: the restore target database must have a different name ...` | The target database has the same name as the main database (a swap of the two variables is caught here, whatever the host). | Create a separate, empty database with a different name, for example `tdms_drill`. |
| `Refused: a database setting must use the postgres or postgresql connection scheme` | A URL uses another scheme. | Use a `postgres://` or `postgresql://` URL. |
| `Restore drill failed (42501).` | The target role is not a superuser (`session_replication_role` was refused). | Use a local PostgreSQL 16 with a superuser role. |
| `Restore drill failed (BLOCKED_BY_RULE).` | The target is the same host, port and database as `DATABASE_URL`. | Use a separate database. |
| `Restore drill failed (NOT_FOUND).` | The backup manifest or data was not found in the file store. | Check the id and the file store settings. |
| `ok: false` with a hash or size problem | The stored data does not match its manifest (tampered or damaged); nothing was loaded. | Use another backup; report it to Leo. |
| `ok: false` with a "target schema version" problem | The target was not migrated to the version of the backup. | Run `node tools/migrate.mjs up` against the target, then repeat. |
| `ok: false` with a row count problem | The restored table has a different count than the manifest. | Do not rely on that backup; report it to Leo. |

## Limits

- A restore into production is not part of this procedure. It needs its own reviewed steps, with the Admin, before FS-40 (PLAN §15 item 13(d)).
- Uploaded files are not in the backup (database only, G-02).
- The script does not schedule anything and has no HTTP route, so it needs no permission id.
