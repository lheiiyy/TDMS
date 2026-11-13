# db/migrations

The SQL files here are the single schema source (PLAN section 3). Prisma is only the query client: `apps/api/prisma/schema.prisma` is generated from a migrated database with `npm run db:pull -w apps/api` and is never used to change the schema.

FS-03 shipped the tool; the tables arrive from FS-08 on, each slice with Leo's schema OK. `0001_audit_and_error_log` (FS-08 PR 1) creates `audit_log` (append-only, enforced by a trigger) and `error_log`; `0002_history_tables` (FS-08 PR 2) creates `status_history` and `record_history`, append-only the same way; `0003_settings_lookups_holidays` (PR 3) creates `settings` (insert-only), `lookups` and `holidays`.

## Conventions

- Two files per migration: `NNNN_name.up.sql` and `NNNN_name.down.sql` (four-digit version, lower-case name with underscores). A migration without both files is refused.
- Versions only go up. A migration older than the latest applied one is refused.
- Do not edit a migration that has been applied anywhere: its checksum is stored in `_meta` and a change is refused. Add a new migration instead.
- Each migration runs in one transaction together with its `_meta` row, so a failure leaves nothing half applied.
- `down` is for local development and tests. It refuses to run when `NODE_ENV=production`.

## Commands

```
DATABASE_URL=... node tools/migrate.mjs up [--steps n]
DATABASE_URL=... node tools/migrate.mjs down [--steps n]   # default 1
DATABASE_URL=... node tools/migrate.mjs status
```

The URL is read from `DATABASE_URL` only (see `.env.example`) and is never printed. Sample migrations used by the tests live in `tools/fixtures/migrations/`.
