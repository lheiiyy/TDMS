# db/migrations

The SQL files here are the single schema source (PLAN section 3). Prisma is only the query client: `apps/api/prisma/schema.prisma` is generated from a migrated database with `npm run db:pull -w apps/api` and is never used to change the schema.

This folder is empty on purpose. FS-03 ships the tool; the first tables arrive in FS-08, each slice with Leo's schema OK.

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
