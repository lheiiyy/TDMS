# Plan: fs-25

Issue #183. Task ID for commits: `FS-25` (every commit, the plan commit included). One PLAN row (docs/PLAN.md FS-25, ROADMAP row 6-005), so Leo's `APPROVED` on this plan is the slice approval. Items marked **Leo decides** need Leo's separate OK at approval time (CLAUDE.md, Batch approval); where Leo replies only `APPROVED`, the recommended option applies. Status documents Code updates: `docs/PROJECT-STATE.md` (Slice status row FS-25, its paragraph, "Recently merged" and "Next slices"), `docs/CHANGELOG.md`, `docs/PLAN.md` section 15.

Recorded decision (Leo, 2026-12-18, CD-17): photos per finding = 5; maximum file size = 10 MB per file. They are the CFG-062 values, read from settings and enforced server side, never hard-coded in the rules.

## Goal

- Problem: records (CAPAR photos, library files, proofs) need stored files, and nothing yet checks, stores or serves them. FS-26 (backups) and the CAPAR and library slices depend on this.
- Users: any role holding the file PERM ids of docs/PERMISSIONS.md; Admin for the orphan report.
- Scope (request items 1 to 7):
  1. `FileStore` port in `apps/api/src/files/` (put, get, exists, list keys, remove) with a local-disk adapter (tests and development; root folder from an environment variable, never committed) and an in-memory fake. The object-storage adapter is documented in `docs/ARCHITECTURE.md` as an unconfigured shape only (interface, key format `files/<FIL-id>`, no SDK, no account, no bucket, no key).
  2. Upload checks, pure rules in `packages/shared/src/file-rules.ts`: allowed type list (pdf, jpeg, png, docx), size limit, magic-byte check against the declared type, photo count per owner record, filename sanitising. `sha256` is computed by the server and stored in `files.sha256`.
  3. Download after the PERM-130 check and the owning record's scope check; the response carries bytes (`content_base64` as API-CONTRACT 6.9, or a stream with `Content-Disposition`); never a path, `drive_file_id`, public or signed URL. Ids are the stable `FIL-nnnnnn`.
  4. Orphan detection: a read-only Admin report listing files whose owning record no longer exists, and storage objects with no `files` row. No automatic delete.
  5. Every route carries an existing PERM id; audit rows in the same transaction as the `files` row; no new public route.
  6. Tests: unit for the pure rules, integration for endpoints and the adapter (CI Postgres).
  7. Status documents in the same PR; CD-17 marked decided in the documents that list it (CONFIGURATION CD-17 and CFG-062, ISSUE-REGISTER ISS-P1-15, PLAN section 15 and gates line, ROADMAP rows 6-005 and 10-003).
- Out of scope: choosing a storage provider, any account, bucket, key or paid service; a malware scan (open item); file backup (FS-26, AO-05); web screens (FS-27 and owning modules); any owning-record module's own attach endpoint (CAPAR, library); image resizing (browser side); any new dependency, deploy, PERM id, public route or global error mapping.
- Success: every request item has a named passing test (section Tests); every acceptance command exits 0; CI green on the exact head.
- Risks: file handling is security-sensitive (path traversal, a spoofed type, a download that skips the scope check). Mitigations: the storage key is generated from the `FIL-` id, never from the client name; magic bytes are checked against the declared mime; every download re-checks PERM-130 and scope; a test proves no response field contains the key or a URL. Body size: a 10 MB file is about 13.4 MB as base64, so the upload route needs a JSON body limit above Nest's default (see L4).
- Effort: L, one PR. If the diff is too large to review, Code stops after T4 and proposes a split into two PRs (rules, port and adapter first; endpoints and orphan report second); no stacked PRs.

### Points that need Leo's separate OK (Leo decides)

- **L1. PERM-130 has no role columns.** PERMISSIONS Appendix A gives PERM-130 as "by category/role rule, checked per request" with every role cell blank, and the files row says upload follows "the owning record's create right" (no PERM id). Applying a rule needs a permission decision (CLAUDE.md stop rule). Options: (A, recommended) FS-25 ships the engine with a pluggable per-owner-type rule registry, like FS-24's `AdminDeletable`: an owner type registers its own view and attach rule; an unregistered owner type is refused (`FORBIDDEN` on download, `VALIDATION` on upload); Admin is the only role allowed to open files of an unregistered type (so nothing is open by default). No matrix row changes. (B) Leo fills the PERM-130 role cells now and Code reads them from the matrix; this is a permission change and needs a matrix migration.
- **L2. Which PERM id guards upload.** No file upload PERM id exists: PERM-070 is library upload only, PERM-025 is CAPAR photos (not built). Recommended (A): `POST /api/v1/files` is guarded by PERM-130 plus the owner type's registered attach rule from L1 (so a role can upload only where its owning record's right allows). Alternative (B): no generic upload route in FS-25; the engine is a service that owning modules call, and only download, info and the orphan report are routes. B adds no route risk but nothing is testable over HTTP for upload.
- **L3. CFG-062 storage and orphan-report permission.** CFG-062 is "int x 2" and not yet in the settings seed. Recommended: two setting keys (`CFG-062.photos_per_finding`, `CFG-062.max_file_size_mb`) seeded with 5 and 10 through the existing settings versioning (no schema change); a missing value fails closed with `CONFIG_MISSING`, as CFG-001. The orphan report is guarded by an existing Admin-only PERM id (PERM-114 family, Admin only) or, if Code finds none fits, Code stops BLOCKED rather than add one. Allowed types (CFG-016) come from a constant allow-list in FS-25 (pdf, jpeg, png, docx); the per-category, role-editable list is the library slice's.
- **L4. Upload body and routes.** Recommended, following API-CONTRACT 6.9: `POST /api/v1/files {kind, owner_ref, name, mime, size, content_base64, client_ref}`, `GET /api/v1/files/:id` (info), `GET /api/v1/files/:id/content` (download), `GET /api/v1/admin/files/orphans` (report). The JSON body limit is raised for the upload route only (about 14 MB, derived from CFG-062 plus base64 overhead), not globally. Multipart upload and any upload library are not used (no new dependency).
- **L5. Schema.** `files` (ENT-005, migration 0004) already has `drive_file_id` (the private storage key), `owner_record_type/id`, `kind`, `mime`, `size`, `sha256`, `uploaded_by`. Recommended: no migration. Photo count is a count of active `files` rows per owner record and kind. If Code finds a column is missing (for example the original name), it stops BLOCKED for a schema OK; it does not add one.

### Architecture (short)

Controller (PERM guard, validation, envelope) -> `FilesService` (rules, scope registry, audit, one transaction) -> pure rules (`packages/shared`) / `FilesRepository` (only the database driver) / `FileStore` port (local-disk, fake, documented object-storage shape) with `Clock` and `Ids` adapters. The service writes the object first with key `FIL-id`, then the `files` row and audit row in one transaction; a failed transaction removes the just-written object, and the orphan report catches any leftover. No endpoint calls a repository directly. Error codes reuse the existing set: `VALIDATION` (type, size, magic bytes, count), `FORBIDDEN`, `NOT_FOUND`, `CONFIG_MISSING`.

## Tasks

All tasks: agent Code, in this order, one commit each, on branch `claude/fs-25`.

1. **T1 Pure rules (item 2, 6).** `packages/shared/src/file-rules.ts` and its tests; export from `index.ts`. Check: unit tests pass for type allow-list, size limit boundary (10 MB and 10 MB + 1), magic bytes (matching, mismatching and truncated), count (5 allowed, 6th refused) and name sanitising; `npm run lint:layers` exits 0.
2. **T2 FileStore port and adapters (item 1).** Port, local-disk adapter, fake, documented object-storage shape in ARCHITECTURE. Check: adapter integration test (put, get, exists, remove, list; a traversal key such as `../x` is refused); `npm run lint:layers` proves only the adapter touches the file system.
3. **T3 Settings and repository (items 2, 3).** Seed CFG-062 values through the existing settings path; `FilesRepository` (insert, get, count by owner and kind, list for orphan scan). Check: `npm run test:db` passes the repository tests.
4. **T4 Upload service and route (items 2, 5).** Validate, hash, store, insert `files` row and `FILE.UPLOADED` audit row in one transaction. Check: tests for each rule failure with no object left behind and no row; the 6th photo refused; `sha256` equals the independent digest; audit row in the same transaction.
5. **T5 Info and download (item 3).** PERM-130 plus owner-scope rule registry (L1). Check: allowed role gets bytes; a role without the right or out of scope gets the not-in-scope envelope; no response contains the key, a path or a URL; a deactivated file answers `NOT_FOUND`.
6. **T6 Orphan report (item 4).** Read-only Admin report. Check: a planted orphan row and a planted stray object are listed; nothing is deleted; a non-Admin is refused.
7. **T7 Docs and status (item 7).** Slice row, PROJECT-STATE paragraph, "Recently merged" and "Next slices", CHANGELOG, PLAN section 15 (open items: storage provider and production credentials, malware scan, file-backup scope AO-05, per-category allowed types CFG-016, PERM-130 role cells if L1 is A), CD-17 marked decided. Check: `npm test` passes; docs lint passes.

Model plan: build sonnet; review opus (Risk: high, file handling and permission code is a hard stop for opus review); fix sonnet, opus on a second attempt

## Tests

- Unit (`packages/shared`): `file-rules.test.ts` for type, size, magic bytes, count, name.
- Integration (`apps/api`, CI Postgres, `npm run test:db`): adapter, repository, upload, download, orphan report, PERM registry test lists the new routes with their PERM ids, a test that no response exposes a storage path or URL.
- "Tests pass" means `npm ci`, lint, typecheck, `npm test`, `npm run test:db`, `npm run check:deps`, `npm run lint:layers` and `npm ls --all` exit 0; no file mode 100755 added; CI `test` and `e2e` green on the exact head. Nothing here needs a real storage account; the object-storage adapter is not run in any test.

## Merge plan

- Branch `claude/fs-25`; merge method: merge commit (not squash); merge conditions: the Lead's APPROVED verdict on the exact head, green CI, the owner proxy audit PASS, then Leo taps Merge himself (D084).
- Release policy: no deploy.
- Commits: every message starts with `FS-25`.

Risk: high
CI required: yes
Files in scope: apps/api/src/files/, apps/api/src/app.module.ts, apps/api/src/authz/, apps/api/src/startup/, packages/shared/src/, db/migrations/, tools/approved-dependencies.json, docs/plan-fs-25.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/ARCHITECTURE.md, docs/CONFIGURATION.md, docs/ISSUE-REGISTER.md, docs/ROADMAP.md, docs/API-CONTRACT.md, .env.example

## Readiness

| Row | Status | Note |
| --- | --- | --- |
| Repo identity (lheiiyy/tdms) | READY | The clone and the issue match |
| Photos per finding and size (CD-17) | READY | Decided by Leo, 2026-12-18 (5 and 10 MB) |
| PERM-130 role rule | NEEDS SETUP | Role cells blank; Leo decides L1 |
| Upload PERM id | NEEDS SETUP | None exists; Leo decides L2 |
| Storage provider, account, bucket, key | NOT REQUIRED | Out of scope; port and local adapter only |
| New dependency | NOT REQUIRED | Node built-ins (`crypto`, `fs`) only |
| Schema change | NOT REQUIRED | `files` exists (0004); Leo decides L5 only if a column is missing |
| CI and Postgres service | READY | `ci.yml` has the Postgres 16 service and the `e2e` job |
| Browser tests | NOT REQUIRED | No screen changes |

Owner checklist: reply `APPROVED` to take the recommended option on L1 to L5, or `REVISE:` with your choice.

APPROVED by Leo on 2026-12-18 (options L1 to L5 as recommended)

## Status

Built on `claude/fs-25`, tasks T1 to T7; see the FS-25 paragraph of `docs/PROJECT-STATE.md` for the findings. Test results: see the PR.
