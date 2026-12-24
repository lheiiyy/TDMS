# Plan: fs-32

Task ID for commits: `FS-32` (every commit, the plan commit included). Issue #206. Repo confirmed: lheiiyy/tdms, started from updated `main` (b3caf99; FS-31 merged, PR #204 9fb77ff and PR #205 b3caf99). Phase 1 is this plan only; no code is changed.

## Goal

- Problem: FS-31 built the import framework and registers no importer, so `POST /api/v1/imports` refuses every kind. FS-32 loads brands, regions, stores (locations), positions and stations from a CSV copy through that framework, so the counts and a checksum can be compared with Leo's copy.
- Users: System Admin runs the import; a FLAG-001 holder who is not the submitter verifies, commits and rejects where the FS-31 rules say so (these five kinds are not `trainee`, so the FS-31 rule is the Admin path; the plan changes none of it). No personal data: synthetic fixtures only.
- Scope (request items):
  1. One importer per kind (brands, regions, stores, positions, stations) registered with `ImporterRegistry`; the CSV column contract per kind, with ordering and dependencies (brands and regions before stores), written in `docs/API-CONTRACT.md` (import section).
  2. Dry run reports counts per kind (new, unchanged, rejected) and a checksum of the source rows; the commit result repeats the counts and checksum.
  3. Idempotent by `legacy_ref`: the same file run twice creates no duplicate and reports the rows as unchanged.
  4. Tests on synthetic fixtures only: happy path per kind, a rejected row, a re-run, a dependency order error, counts and checksum equal.
  5. FS-31 follow-ups where files are touched: PROJECT-STATE and `docs/plan-fs-31.md` counts (380 web, 181 Playwright, screenshots committed); web `mayDecide` from `/me` (kind, role_code, flags.execom_officer); `errorText` for the `csv` and `kind` paths; Cancel clears `stale` in RowTable.
  6. Status documents in the same PR (slice row, PROJECT-STATE, CHANGELOG, PLAN section 15; API-CONTRACT and DATA-MODEL for the lines needed).
- Out of scope: real lists or any personal data, xlsx, a `pre_import` backup trigger, the FS-37 importer, the report signing (Leo's sign-off after the build), deploy, any change to authentication or existing permission cells.
- Success: each request item has a named passing test; a re-run creates zero records; `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers`, `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head.
- Risks: the migration (down file included); the upload size limit; the importers write through the owning services, and those services open their own transaction today (see S2), so the commit stays one transaction only if each service gains a transaction-bound create.
- Effort: M to L. Two PRs, no stacked PRs: **PR 1 (API)** T1 to T4; **PR 2 (web follow-ups and status)** T5 and T6, branched from `main` after PR 1 merges.

### Leo decides (nothing is built before APPROVED)

- **S1. Schema change (stop-rule item, so it needs your explicit OK).** `import_batches.kind` has a CHECK that allows only `trainee`, `hr_employee`, `history`, `other`, so the five kinds cannot be started. Recommended (A): migration `0022_import_master_kinds` (up and down) widens the CHECK to add `brand`, `region`, `store`, `position`, `station`; no new table or column. Option B: put every master list under the existing kind `other` (no migration, but one importer per kind is impossible, so rejected).
- **S2. Idempotency key and target tables.** The master tables have no `legacy_ref` column (FS-28/29 schema notes). Recommended (A): no column on the targets. Each importer's `findExisting` looks up the committed `import_rows` with the same `legacy_ref` key (`<kind>:<ref>`) and confirms the created record still exists, so a re-run reports `already_imported`. A row whose natural key (brand code; region, position or station name; store name inside the brand) is already used by a record made by hand is rejected with the services' existing `Already in use` code, never merged silently. Option B: add a nullable `legacy_ref` column with a unique index to the five tables (matches the MUT rule in DATA-MODEL, survives a rejected batch, larger migration and a change to five owning modules). Needs your pick.
- **S3. Writing through the owning services.** The services' `create(body, actor)` runs its own transaction, so it cannot join the framework's commit transaction. Recommended (A): add a thin `createIn(tx, body, actor)` to each of the five services (the existing body of `create`, extracted; `create` calls it), so audit, validation, field history and `row_version` rules stay identical and the batch commits or rolls back as one. Option B: call `create` per row (a failure half way leaves earlier records; rejected). This touches `apps/api/src/master-data/*` (cross-module in file terms, no behaviour change).
- **S4. Checksum.** Recommended (A): SHA-256 over the canonical source rows (the data rows after the header, columns in the contract's order, values trimmed, rows sorted by `legacy_ref`), shown in the dry run report and the commit result, computed by a pure function in `packages/shared`, so Leo can reproduce it from his copy with the one-line command in the docs. The existing `file_sha256` stays as the checksum of the raw file. Option B: only `file_sha256` (breaks if the copy is re-saved with other line endings).
- **L(a). Upload size limit** (PLAN section 15 item 16a). Recommended (A): a per-route limit of 2 MB for `POST /api/v1/imports/:id/upload` only, in `apps/api/src/startup/upload-body-limit.ts` (about 400 bytes a row at the 5,000-row cap; the master lists are far smaller). Every other route keeps the default 100 kb and no global change is made. Option B: 16 MB like the files route (not needed). Option C: leave 100 kb (about 20 bytes a row, too small for a real list). This file makes the PR Risk: high.
- **L(b). Where Leo's real lists come from at sign-off.** Recommended (A): you export each list from your own copy as CSV (UTF-8) with the columns of the contract and upload it on staging after the build; the build, the tests and the repository never hold them. The report you sign lists, per kind, the counts and the S4 checksum next to the figures from your copy. Option B: Claude generates the CSV from a sheet copy you paste into the session (not recommended: real names in a session log).

## Tasks

All tasks: agent Code, in this order, one commit each starting with `FS-32`, on branch `claude/fs-32` (PR 2 on a new branch from updated `main`).

1. **T1 Schema, kinds and rules (items 1, 2).** Migration `0022_import_master_kinds` (up and down); `packages/shared` `import-rules.ts` adds the five kinds; a pure row checksum and a per-kind column contract constant; shared tests. Check: shared tests; migration up and down in `npm run test:db`; `tools/migrate.int.test.mjs` and `schema-lint.int.spec.ts` lists updated.
2. **T2 Service `createIn` (item 1).** `createIn(tx, body, actor)` on the brands, regions, locations, positions and stations services. Check: existing service and HTTP tests unchanged and green; one test per service that `createIn` rolls back with the caller's transaction.
3. **T3 Five importers and registration (items 1 to 4).** `apps/api/src/imports/importers/` (one file per kind), registered in `imports.module.ts` at start; validation by the shared master data rules; dependency checks (store: brand code must exist and be active, region name if given; error code `VALUE` on the `brand_code` path, never the cell value); `findExisting` per S2; the dry run and commit results carry counts per kind (new, unchanged, rejected) and the S4 checksum. Check: `imports.master.int.spec.ts` on synthetic fixtures: happy path per kind, a rejected row, a re-run (zero new records, rows reported unchanged), a store file before its brands (dependency error), counts and checksum equal between dry run and commit, audit rows carry no cell values.
4. **T4 Upload limit and contract docs (items 1, 6).** Per-route 2 MB parser for `/api/v1/imports/:id/upload` (L(a) A) with a test that a 1 MB body passes there and a 200 kb body is still refused on another route; the CSV column contract tables per kind in `docs/API-CONTRACT.md`; DATA-MODEL note; PLAN section 15 item 16a closed. Ends PR 1: status rows "PR 1 of 2".
5. **T5 FS-31 web follow-ups (item 5).** `apps/web/src/imports/`: `mayDecide` from `/me` (kind, role_code, `flags.execom_officer`); `errorText` for the `csv` and `kind` paths; Cancel clears `stale` in RowTable; component tests; e2e at 360, 768 and 1280 px for the new text; screenshots committed in `docs/screens/fs-32/`. Check: web unit tests and `npm run e2e`.
6. **T6 Status documents (items 5, 6).** FS-32 row, PROJECT-STATE paragraph, Recently merged and Next slices, `docs/CHANGELOG.md`, PLAN section 15, `docs/plan-fs-31.md` counts (380 web, 181 Playwright, screenshots committed). Check: the full acceptance list.

Model plan: build sonnet; review opus (risk paths: migration, upload limit); fix sonnet, opus on a second attempt

## Tests

- Shared (vitest): the five kinds, checksum (order and whitespace stable), column contracts. API integration (`npm run test:db`): migration up and down, one test file for the five importers as listed in T3, `createIn` rollback, the upload limit (1 MB passes on the import route, other routes keep 100 kb). Web (vitest) and e2e (Playwright) for T5. Synthetic data only; no real list in the repository.
- "Tests pass" means the acceptance commands exit 0, no 100755 file added, CI `test` and `e2e` green on the exact head. Nothing needs an external account, secret or paid service.

## Merge plan

- Branch `claude/fs-32`; merge method: merge commit (not squash). Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI, the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B, 2026-12-21) because the plan touches the upload limit and a migration (Risk: high). Code does not merge. One PR at a time; PR 2 branches from `main` after PR 1.
- Release policy: no deploy.
- Commits: `FS-32 T1: import master kinds, checksum and rules`, and so on.

Risk: high
CI required: yes
Files in scope: apps/api/src/imports/, apps/api/src/master-data/, apps/api/src/startup/upload-body-limit.ts, apps/api/src/database/schema-lint.int.spec.ts, db/migrations/, tools/migrate.int.test.mjs, packages/shared/src/, apps/web/src/imports/, apps/web/e2e/, docs/plan-fs-32.md, docs/plan-fs-31.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/API-CONTRACT.md, docs/DATA-MODEL.md, docs/screens/fs-32/

## Request coverage

| Request item | Task(s) |
| --- | --- |
| 1. One importer per kind, CSV contract documented | T1, T3, T4 |
| 2. Dry run counts (new, unchanged, rejected) and checksum; commit repeats them | T1, T3 |
| 3. Idempotent by `legacy_ref`, re-run creates nothing | T3 |
| 4. Tests on synthetic fixtures (happy path, rejected row, re-run, dependency error, counts and checksum) | T3, T4 |
| 5. FS-31 follow-ups (counts, `mayDecide`, `errorText`, Cancel and `stale`) | T5, T6 |
| 6. Status documents in the same PR | T4, T6 |
| Leo decides (a) upload limit, (b) source of the lists | L(a), L(b) |
| BLOCKED triggers (new PERM id, schema change, dependency, secret, global error mapping, real data) | S1 (schema change, asked), none of the others needed |
| Split into at most two PRs, no stacked PRs | Goal (Effort) |

## Readiness

| Item | Status | Evidence | Note |
| --- | --- | --- | --- |
| Repository, labels, CI, merge commits | READY | github-loop readiness check | |
| FS-31 framework, FS-28 and FS-29 services | READY | merged (PR #204, #205, FS-28, FS-29) | |
| Postgres 16 and Playwright in CI | READY | `ci.yml` | |
| Schema change (S1), `createIn` (S3), upload limit | NEEDS SETUP | S1, S3, L(a) | Leo's OK before the build |
| New dependency, secret, account, cost, PERM id | NOT REQUIRED | none planned | BLOCKED if one turns out to be needed |
| Leo's real lists | NOT REQUIRED for the build | L(b) | needed only at sign-off, outside the repository |

Owner checklist: reply `APPROVED` to take every recommended option (S1 A, S2 A, S3 A, S4 A, L(a) A, L(b) A), or `REVISE:` with the letters you change.

APPROVED by lheiiyy on 2026-12-24 (Proxy decision on issue #206: S1 A, S2 A, S3 A, S4 A, L(a) A, L(b) A).

## Status

- PR 1 of 2 (T1 to T4): built on `claude/fs-32`. T1 shared rules, checksum text and migration 0022; T2 `createIn`; T3 five importers, `summary`, natural-key duplicate check; T4 2 MB upload limit and the contract docs.
- Decisions made while building: (1) the SHA-256 is computed in the API from the canonical text built in `packages/shared`, because ESLint forbids `crypto` in `packages/shared` (S4 otherwise as planned; Leo reproduces the figure with the one-line `node --input-type=module -e` command in API-CONTRACT section 8 (FS-32 PR 1), which hashes his copy with the same shared rules, so no file outside the scope is needed); (2) `ImporterPort` gained two optional members, `optionalColumns` and `naturalKeys`, so the framework can flag two rows of one file that take the same code or name (`DUPLICATE`); (3) the checksum covers the rows as they stand in the batch, so a fixed row changes it; (4) a row whose `legacy_ref` already made a record is `unchanged` even if its name is now taken by that record.
- Review round 1 fixes: the checksum command and the note that a row fix changes the checksum (API-CONTRACT); `already_imported` rows no longer reserve natural keys (`imports.service.ts`); the missing `legacy_ref` index is PLAN section 15 item 17; the 0022 down test is in `tools/migrate.int.test.mjs`.
- Tests: shared 360 pass; `imports.master.int.spec.ts` 16, `create-in.int.spec.ts` 6, `upload-body-limit.spec.ts` 3, `imports.int.spec.ts` 22, `migrate.int.test.mjs` 8, all pass. Full acceptance list in the PR.
- PR 2 of 2 (T5, T6) built on `claude/fs-32-pr2` from `main` (805cf76): `mayDecideKind` from `/auth/me` (fetched inside the imports module, because the session state keeps no flags and `apps/web/src/auth/` is outside the scope), error text for `csv` and `kind`, Cancel clears `stale`; web unit 383 pass, Playwright 187 per browser project (chromium run here; WebKit is not installed in the build session, CI runs it); screenshots in `docs/screens/fs-32/`; status documents updated.
