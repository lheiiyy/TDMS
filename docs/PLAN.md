# TDMS Platform and Migration Plan v0.2 (full stack)

Status: v0.2, gap pass (slice FS-00b, docs only). Replaces v0.1 (PR #32). Decisions: [ADR-0001](adr/0001-drop-apps-script.md) (D079), [ADR-0002](adr/0002-stack-choice.md) (D080), both accepted when PR #32 was merged.
Scope: platform and migration, phases FS-01 to FS-41. [ROADMAP](ROADMAP.md) stays the backlog of business modules (PH-9 to PH-17); it is re-based on the new stack in FS-41. Nothing is deleted.

Stack: NestJS + PostgreSQL + React (Vite), responsive on desktop, tablet and phone.

What v0.2 fixes: v0.1 left out the settings, job queue, file, backup, audit-admin and approval slices of ROADMAP PH-1 to PH-8, the choices for PDF, mail, storage and offline drafts, a personal-data gate, and a risk list. It also deployed to staging too late and showed nothing usable for about twenty phases. Staging now comes at FS-04 and the first usable demo (sign in on a phone) at FS-16.

## 1. Layers

React UI -> web API client -> HTTP `/api/v1` -> Nest controller (authentication and permission guards, validation, envelope) -> services -> pure rules (`packages/shared`) / repositories / adapters (Mail, FileStore, Clock, Ids).

- A layer calls only the layers below it; nothing calls upward.
- Only repositories touch the database driver. Rules do no I/O and do not read the clock.
- Enforced in CI by dependency-cruiser or eslint-boundaries (replaces `tests/arch`).

## 2. Repository layout

npm workspaces: `apps/api` (NestJS), `apps/web` (React, Vite, Tailwind), `packages/shared` (pure rules, DTO types, error codes, envelope), `db/` (SQL migrations), `archive/apps-script/` (old code), `docs/`.

## 3. Sheet-to-table mapping

Source of truth: [DATA-MODEL](DATA-MODEL.md) v1.0 (approved, G-05). The repository holds no physical sheet-header schema (`config/schema/` is a README), so the DDL is derived from the ENT entries, not from the dev spreadsheet.

**Schema source.** The SQL migrations in `db/` are the single schema source. There is no separate schema registry (this replaces ARCHITECTURE §18.2 item 10 and ROADMAP 2-001, 2-002). A schema lint test ports the checks of 2-001: prefixes unique, foreign-key targets exist, every MUT table has `row_version`, deferred tables flagged.

Rules:

- One entity (sheet) becomes one table with the same snake_case name. The prefixed text ID is the primary key (D049).
- `row_version integer` is kept on MUT entities and is checked on update.
- ISO date -> `date`; ISO timestamp -> `timestamptz` (stored in UTC, shown in Asia/Manila); number -> `numeric`; text-guard -> `text`; flag -> `boolean`.
- Cells that held lists become child tables (P10). Foreign keys and CHECK constraints are added; Sheets had none.
- History and audit tables (APP) get no UPDATE or DELETE privilege.
- Imported rows keep `legacy_ref text`. `id_counters` becomes one sequence per ID prefix. `_meta` becomes the migration table. `sessions` and `password_resets` stay tables with hashed tokens.

| Family | Entities | Tables (examples) |
| --- | --- | --- |
| People and access | ENT-020..031 | persons, person_aliases, employees, employee_assignments, users, roles, role_permissions, user_brands, user_locations, delegations, sessions, password_resets |
| Platform and configuration | ENT-001..008 | settings, lookups, holidays, files, notifications, email_log, ai_call_log (counters become sequences) |
| Master data | ENT-010..019 | brands, regions, locations, positions, stations, station_plans (+ blocks), assessment_components, station_components, training_durations, training_programs |
| Training | ENT-040..048 | batches, trainee_enrollments, trainee_station_results, assessments, training_sessions, session_facilitators, session_attendance, import_batches, import_rows |
| Team Leader and proficiency | ENT-060..072 | tl_enrollments, tl_extensions, tl_certifying_officers, uniform_transactions, station_certifications, validations, expiry_tasks (+ items) |
| Field operations and CAPAR | ENT-080..094 | visit_plans, store_visits, visit_officers, visit_failure_types, capar_cases, capar_officers, capar_findings, capar_corrective_actions, capar_finding_photos |
| KPI and close | ENT-100..106 | kra_definitions, kpi_targets, coaching_survey_results, team_attendance_log, month_closes, month_snapshots (+ rows) |
| Library and administration | ENT-110..118 | resource_categories, resources, faqs, lms_questions, approval_requests, reassignment_queue, recycle_bin, audit_log, status_history, record_history |
| Platform additions (new) | ARCHITECTURE §10 | jobs, job_schedule, error_log |

Column-level DDL is written slice by slice (FS-08, then per module), each with Leo's schema OK. The open model items (M2, M3, M5 to M8, `ai_call_log`, the coaching survey source and the "Closing" state) stay blocked as they are today.

## 4. Authentication and roles

Kept: Employee ID and password (D024); roles O, S, M, Sr and A, with SH and AM present but denied; the [PERMISSIONS](PERMISSIONS.md) v1.0 matrix, record scope and delegations; forced change of a temporary password; failed-attempt throttle (CFG-002, CFG-003); a 30-minute single-use reset link.

Changed (security impact; needs Leo's explicit OK in FS-14):

- Password hash: argon2id (replaces the iterated HMAC; closes ISS-P2-10, the Crypto port; spike S-02 is no longer needed).
- Session: an opaque 256-bit token; only its SHA-256 hash is stored in `sessions`; sent as an `HttpOnly; Secure; SameSite=Lax` cookie with a CSRF header check (replaces the token in the envelope).
- HTTPS only. Secrets come from environment variables, never from git.

Authorization: every endpoint carries a PERM id through a decorator; a test fails if one is missing (the ARC-06 equivalent); deny by default; cells marked `?` in PERMISSIONS stay denied.

## 5. API layer

REST under `/api/v1`, JSON, with the envelope `{ ok, data | error { code, message, fields } }` and the error codes of [API-CONTRACT](API-CONTRACT.md). DTO validation uses the shared validation kernel. OpenAPI is generated from Nest. Pagination and the `row_version` conflict (HTTP 409) follow ARCHITECTURE §13 and §14. The audit event is written in the same database transaction as the change. Every endpoint carries a PERM id. The only exception (Leo, 2026-11-07, FS-02) is `GET /health` at the server root: public, it returns `{"status":"ok"}` and nothing else (no version, commit or database information), and the FS-18 PERM registry test must list it as the one public endpoint. API-CONTRACT gets a transport appendix, not a rewrite; the appendix lists what changes: no `api.batch` (HTTP handles parallel reads), `CLIENT_OUTDATED` becomes a build-version header check, `TRANSPORT` errors become network errors in the web client.

## 6. Data migration from Sheets

1. **TDMS dev, test and live sheets:** nothing to move (Leo confirmed on 2026-12-14 that TDMS is built full stack and nothing moves from these sheets). The database is rebuilt from DATA-MODEL, and roles, permissions and lookups are seeded from `config/`.
2. **Legacy one-time imports** (MIGRATION-PLAN, D025, D047): HR masterlist, TDD team, stores, brands, positions, stations, SVMI history, TL monitoring (needs the samples of ISS-P2-06). Imports run from exported copies (CSV or XLSX), never from a live legacy sheet. One import framework with a review step (D023): dry run, row-level report, idempotent through `legacy_ref`, count and checksum verification, then commit. A legacy sheet becomes read-only per phase (ROADMAP R-13).
3. **Real employee data** enters only after the personal-data gate (§13), the import framework, authentication, authorization and the restore drill have passed. This replaces the old condition "slice 2-006 and gate G-09".

## 7. Hosting options

| # | Option | Notes |
| --- | --- | --- |
| **1 (recommended)** | Render, Singapore region: web service, static site, managed PostgreSQL | Deploys from GitHub; managed backups and TLS; least operations work; Asian region for latency |
| 2 | Railway or Fly.io, Singapore, managed PostgreSQL | Similar effort; usage-based cost; fewer built-in backup guarantees |
| 3 | Own VPS (DigitalOcean or Hetzner) with Docker Compose, Caddy and `pg_dump` to object storage | Cheapest and full control; Leo or IT owns patching, backups and uptime |

**Decided (D082, Leo, 2026-11-10/11):** staging and pilot run on free tiers (web on Cloudflare Pages, API on a Render free web service in Singapore, PostgreSQL on Neon free in Singapore, files and backups later in Cloudflare R2), with standard PostgreSQL only via `DATABASE_URL` (`sslmode=require`). The options above are kept as the comparison that led to it. The code stays host-neutral (Dockerfile, environment variables, `/health`). Environments: development (local Docker Postgres), staging (same host, separate database, synthetic data only), production (created in FS-40). Account owner, budget, region and backups are answered in D082; production hosting (FS-40) is decided later.

## 8. What happens to the Apps Script code

Archive, do not delete.

1. Annotated tag `apps-script-final` on the current `main`.
2. `git mv` (history kept) of `src/`, `tools/deploy.js`, `.clasp.json.template`, the Apps Script tests and the Apps Script runbooks to `archive/apps-script/`, with a README.
3. No history rewrite.
4. The legacy tests stay runnable with `npm run test:legacy`. The default CI covers the new stack; the legacy tests may run as a separate job.
5. Documents are marked superseded, not deleted. ARCHITECTURE v1.0 has a banner. The dev-environment and account-transfer runbooks move to `archive/apps-script/runbooks/` (item 2); the spike reports stay in `docs/spikes/`.
6. The Apps Script projects (dev, test, live) are not touched by us. Leo decides when to switch them off. clasp is no longer used.

## 9. Coverage map: where each ROADMAP slice goes

Every slice of PH-0 to PH-8 has a disposition. "Kept" means the behaviour and tests carry over to the phase named. "Dropped" means it only existed because of Apps Script.

| ROADMAP slices | Disposition | New home |
| --- | --- | --- |
| 0-001 repository and checks | Done; ARC checks are replaced by the lint rules of FS-03 and FS-06 | FS-03 |
| 0-002..0-004 dev, test, live Apps Script environments | Dropped; replaced by dev, staging and production | FS-03, FS-04, FS-40 |
| 0-005..0-011 spikes S-01..S-09 | Dropped. Open question kept: iOS Safari behaviour is re-checked on the Vite app (storage in FS-16, offline drafts in 9-011) | FS-16, 9-011 |
| 1-001 date kernel, 1-002 errors and validation | Kept, ported to TypeScript | FS-06 |
| 1-003 ports and fakes | Kept for Clock, Ids, Mail, FileStore, Pdf as TypeScript interfaces with fakes. Lock, Cache and Props are dropped (database transactions, environment variables) | FS-06, FS-17, FS-25 |
| 1-004 Apps Script adapters | Dropped | none |
| 1-005 ID kernel | Kept | FS-07 |
| 1-006 method registry and dispatcher | Replaced by Nest controllers with a PERM decorator and the registry test | FS-18 |
| 2-001, 2-002 schema registry, provisioner | Replaced by SQL migrations and the schema lint test | FS-03, FS-08 |
| 2-003, 2-004 repository reads and writes | Kept, on PostgreSQL | FS-09 |
| 2-005 audit and history writers | Kept | FS-08 |
| 2-006 environment guard, maintenance flag | Replaced by startup configuration validation; the read-only maintenance flag is kept | FS-04, FS-26 |
| 2-007 cached reference reader | Dropped; no cache until a measured need | none |
| 2-008 job queue and worker | Kept, database-backed worker | FS-13 |
| 2-009, 2-010 seed framework, schema freeze SG-1 | Kept (seeds refuse to run in production) | FS-09 |
| 3-001..3-006 settings, bundles, lookups, holidays | Kept | FS-10, FS-11, FS-12 |
| 4-001..4-005 password, session, sign-in, change, reset | Kept; hash and session carrier changed (§4) | FS-14, FS-17 |
| 4-006 lazy load, 4-007+ shell and sign-in UI | Lazy load replaced by Vite code splitting; screens kept | FS-15, FS-16 |
| 5-001..5-003 permission seed, scope, pipeline step 6 | Kept | FS-18 |
| 5-009 approval core, 5-004 delegation | Kept | FS-19, FS-20 |
| 5-005 EXECom flag, 5-006 users admin, 5-007 matrix editor | Kept | FS-21, FS-22 |
| 5-008 navigation and admin screens | Kept | FS-27 |
| 6-001, 6-002 audit viewer, admin edit | Kept | FS-23 |
| 6-003, 6-004 Recycle bin, reassignment queue | Kept | FS-24 |
| 6-005 FileService | Kept, object storage instead of Drive | FS-25 |
| 6-006..6-008 backup, integrity job, restore tool | Kept, extended with managed database backups | FS-26 |
| 6-009, 6-010 admin and settings screens | Kept | FS-27 |
| 7-001..7-004 master data services, WF-011 skeleton | Kept | FS-28, FS-29 |
| 7-005 import service, 7-006 master data and import screens | Kept | FS-31, FS-30 |
| 8-001..8-006 persons, employees, deactivation, HR import, screens | Kept | FS-33 to FS-39 |
| 8-007 foundation exit, 9-013 REL-1 readiness | Merged | FS-40 |
| PH-9..PH-17 business modules, PH-16 reports, PH-17 hardening | Kept as the module backlog, re-based | FS-41 |

## 10. Platform choices that were missing (decided in the named slice, not before)

| Topic | Proposal | Decided in |
| --- | --- | --- |
| Background jobs (J-01..J-12 of ARCHITECTURE §10) | Database-backed queue and schedule table, a worker process on the same host, no Redis. Same dedupe, retry and `Failed` rules | FS-13 |
| Cache (epochs, TTL) | None in v1; PostgreSQL indexes first. Add only when a measured need appears | none |
| File storage | Private object storage behind the FileStore interface; downloads only through the API after the PERM-130 check; no public links | FS-25 (with CD-17) |
| PDF and exports | HTML templates rendered to PDF in the worker (headless Chromium via Playwright, or a PDF library); heavy exports run as jobs | before the first PDF slice (9-008) |
| Email | A transactional email provider by API or SMTP; sender address from CD-01; rate limit by provider plan; replaces the 100 mails a day limit | FS-17 |
| Offline drafts (9-011) | Browser storage or a service worker; drafts only, author-only, deduped by `client_ref` (ARCHITECTURE §1.5). Measured on iOS Safari in 9-011; no other feature depends on it | 9-011 |
| Observability | Structured JSON logs with a request id and no personal data, `/health` and `/ready`, an `error_log` table, uptime check on staging | FS-05 |
| AI checklist (D065) | Unchanged: on hold until ISS-P0-18 and IT approval | later |

## 11. Phases

One feature per session. AC = acceptance criteria. Each phase also follows CLAUDE.md: one plan and one OK per slice, one PR, Leo reviews, a merge only on his word naming the PR. Size: S = one rule or small entity, M = entity with service and API, L = multi-part (reconsider splitting when planned).

**One-shot OK** is allowed only when all of these hold: no schema change; no authentication, permission or personal-data logic; no dependency outside the list Leo approved in the slice plan; the UI uses mock data or an API pattern that already has server-side authorization tests. Leo still approves the plan and reviews the PR. Everything else uses /plan then /execute-plan; pure rules use /tdd.

### 11.1 Foundation and tooling

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-01 | Archive Apps Script: tag and move | Tag exists; diff shows renames only, no deletions; `npm run test:legacy` gives 320 pass, 5 skipped; no IDs or secrets added | none | M | /plan + /execute-plan |
| FS-02 | Monorepo scaffold: api (`GET /health`), web (hello page), shared | `build`, `lint`, `test` pass in every workspace; `/health` returns 200; web builds; only `.env.example` committed; every dependency is on the list Leo approved in the plan | dependency list OK | M | One-shot OK (after Leo approves the dependency list) |
| FS-03 | CI, local Postgres (Docker Compose), migration tool, DB test harness, layer-boundary lint | CI runs lint, typecheck, unit and integration tests against a Postgres service; migrations go up and down on an empty database; a planted layer violation fails lint; ORM confirmed or replaced | ORM choice | M | /plan + /execute-plan |
| FS-04 | Staging deploy skeleton on the chosen host: api, web, database, HTTPS, config validation at start | Staging reachable over HTTPS; `/health` ok; the app refuses to start with a missing or mismatched setting; secrets only in host settings; deploy is from GitHub, not by hand | none (hosting and account owner decided, D082) | M | /plan + /execute-plan (Leo's account OK) |
| FS-05 | Observability baseline | Every request has a request id in the logs; a test proves no password, token or personal field is logged; `/ready` checks the database; a failed request is logged as a structured error with its request id | none | S | /plan + /execute-plan |

### 11.2 Kernel, data and configuration

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-06 | Port the pure kernel to TypeScript: dates, errors, validate, envelope | Juan Luna vectors and the 1900 to 2100 oracle give results identical to the JS version; rules import no I/O and do not read the clock (lint rule) | none | M | /plan + /tdd |
| FS-07 | ID kernel (prefix registry from DATA-MODEL §2, year from date, width overflow, parse) | Every prefix round-trips; overflow raises an error; a prefix clash fails the test | FS-06 | S | /plan + /tdd |
| FS-08 | Platform schema and writers: settings, lookups, holidays, files metadata, jobs, error_log, audit_log, status and record history, plus the schema lint test | DDL matches DATA-MODEL; history tables reject UPDATE and DELETE; the audit row is written in the same transaction (test); lint checks prefixes, foreign keys and `row_version`; the `error_log` table exists and a row check proves a failed request is recorded there with its request id | schema OK | L (split when planned) | /plan + /execute-plan |
| FS-09 | Repository base: unit of work, `row_version` conflict, ID sequences, mandatory scope argument on list reads, seed framework (refuses production) | Contract tests pass on Postgres; a stale write returns 409 with the current record; IDs never repeat under concurrent allocation; a list without a scope cannot be written; tag `schema-core` | FS-08 | L | /plan + /execute-plan |
| FS-10 | Settings service: effective-dated versions, no backdating, group validation, `CONFIG_MISSING` | A new version never alters an old one; weights not totalling 100 are refused as one group; two simultaneous savers give one 409; pending settings are absent and return `CONFIG_MISSING` | FS-09 | L | /plan + /execute-plan |
| FS-11 | Lookups, holidays and the working-day service (CFG-108, CFG-020) | System lookup items are locked; referenced items cannot be deleted; stage-target vectors pass | FS-10, FS-06 | M | /plan + /execute-plan |
| FS-12 | Bundle versions and result stamps | A result saved with bundle version N still reads N after a change | CD-38 | M | /plan + /execute-plan |
| FS-13 | Job queue and scheduler (database-backed worker) | Jobs are deduplicated by type and key; a failed job retries with back-off then becomes `Failed` and writes `error_log`; a crash mid-job resumes from its cursor; the worker never holds a database lock across email or file calls | worker design | L | /plan + /execute-plan |

### 11.3 Authentication, first demo, authorization

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-14 | Authentication core: sign in, sign out, me, argon2id, cookie session, throttle, forced password change, owner-run first-Admin bootstrap | A wrong ID and a wrong password give the same response; lock after CFG-002 failures; cookie flags verified; idle timeout enforced; a deactivated user's session is refused at once; no password in any log; the bootstrap refuses to run on a populated production database | Leo's security OK | L | /plan + /execute-plan |
| FS-15 | Responsive web shell with mock data: navigation (sidebar, rail, bottom bar), layout, theme | Usable at 360, 768 and 1280 px (Playwright screenshots in Chromium and WebKit); focus visible; no horizontal scroll | dependency list OK | M | One-shot OK |
| FS-16 | Web sign-in, forced password change, session wiring, error envelope handling | Sign in, forced change and sign out work against staging; 401, 403 and 409 are shown correctly; works on Android Chrome and iOS Safari; **Milestone M1** | FS-14, FS-15, FS-04 | M | /plan + /execute-plan |
| FS-17 | Password reset and the Mail port | Token hashed, single use, 30 minutes; mail goes through the job queue and `email_log`; fake provider in tests; no real send without Leo. FS-17 is not blocked by CD-01 for the build (D093): it delivers the Mail port, a fake provider for tests, the reset flow with `email_log`, and an SMTP adapter selected by environment settings; whether the SMTP adapter needs a new dependency is decided in the FS-17 plan (a new dependency is a scope change and needs Leo's OK) | FS-13 (CD-01 is not a build blocker, D093) | M | /plan + /execute-plan |
| FS-18 | Authorization core: permission seed, guards, scope engine, PERM decorator registry | Every endpoint has a PERM id (test), except `GET /health`, which the test lists as the only public endpoint (§5); `?` cells deny; generated matrix tests pass for O, S, M, Sr and A; out-of-scope records return NOT_FOUND or NOT_IN_SCOPE as API-CONTRACT says | FS-14 | L | /plan + /execute-plan |
| FS-19 | Approval requests core (ENT-114) | Kinds DELEGATION, EMPLOYEE_DEACTIVATION, CAPAR_CLOSURE; self-approval refused except the CAPAR closure exception; decision writes `status_history` | FS-18, ISS-P2-09 | M | /plan + /execute-plan |
| FS-20 | Delegations (ENT-029) | Matches PERMISSIONS §5; no self-approval, no re-delegation; effective roles come from dates | FS-19, AMB-14, CD-24 | L | /plan + /execute-plan |
| FS-21 | Users administration | Temporary password shown once; no self-role-change; last-Admin guard; deactivation ends sessions (WF-012). **G-08 and G-09 answered 2026-12-25 (D095), re-confirmed at FS-33** (first slice that can store personal data) | FS-18, AMB-15, G-08 (answered, D095), G-09 (answered, D095) | L | /plan + /execute-plan |
| FS-22 | EXECom flag and permission-matrix backend | FLAG-001 not delegable, at least one holder; matrix edit needs a reason and cannot lock out the last Admin | FS-18, G-06 | M | /plan + /execute-plan |

### 11.4 Administration, files, backup

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-23 | Audit viewer and `admin.edit` | Cursor paging and filters; edit needs a reason and stores old and new values; viewing audit is itself audited | FS-18, AMB-16 | M | /plan + /execute-plan |
| FS-24 | Recycle bin and reassignment queue | Delete only when unreferenced; restore works; deactivation hook registry exists | FS-23, ISS-P1-16, CD-25 (purge only) | L | /plan + /execute-plan |
| FS-25 | File service and object storage | Type, size and magic-byte checks; `sha256`; download only after PERM-130; no public URL in any response; orphan detection | FS-18, CD-17 | L | /plan + /execute-plan |
| FS-26 | Backups, integrity job, restore drill, maintenance flag (the flag is deferred, §15 item 13) | Nightly backup and extra backups before imports; a backup restores to a clean database and counts match; planted defects are caught by the integrity job; retention follows G-02 | FS-13, FS-25, G-02 | L | /plan + /execute-plan |
| FS-27 | Admin web screens: navigation from capabilities, acting-as banner, users, audit viewer, settings, lookups, holidays | Works at three widths; actions hidden for a role are also denied by the API | FS-16, FS-20..FS-24, AMB-07 | L | /plan + /execute-plan |

### 11.5 Master data and imports

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-28 | Master data API, first entity (brands) as the reference pattern | CRUD, audit, permission, validation and tests; the pattern is written down | FS-18, FS-09 | M | /plan + /execute-plan |
| FS-29 | Master data API: regions, locations, positions, stations, programs, WF-011 skeleton | Same checks as FS-28 per entity; conformance test passes; adds tables, so Leo's schema OK is needed | FS-28 | L | /plan + /execute-plan (schema OK) |
| FS-30 | Master data UI (list and form pattern, responsive) | Works at three widths; role-hidden actions also denied by the API; **Milestone M2** | FS-27, FS-29 | L | One-shot OK (after FS-28, FS-29 are merged) |
| FS-31 | Import framework: batches, rows, review, dry run, idempotent `legacy_ref`, backup before commit, and the import review screen (responsive) | Re-running an import creates no duplicates; the review report lists rejected rows; the import review screen works at three widths and its actions are role-checked by the API | FS-26, FS-29 | L | /plan + /execute-plan |
| FS-32 | First importer: brands, regions, stores, positions, stations from a copy | Counts and checksums match the source copy; Leo signs the report | FS-31, Leo's lists | M | /plan + /execute-plan |

### 11.6 People (personal data)

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-33 | Personal-data readiness gate (§13). **Signed by Leo 2026-12-26 with follow-ups** ([PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md), D096, D097; FS-34 to FS-39 unblocked for synthetic data only; real personal data refused until FS-40 and the follow-ups) | Every checklist item is answered in writing and signed by Leo; nothing is built | FS-04, FS-26 | S | /plan (docs) |
| FS-34 | Persons and aliases | Duplicate check D006; merge only by confirmation; no personal data in logs | FS-33 | L | /plan + /execute-plan |
| FS-35 | Employees and assignments (HR number as text) | Admin-only per matrix; field history on F tables; "9E-26" and a 12-digit HR number round-trip as text | FS-34, AMB-04 | L | /plan + /execute-plan |
| FS-36 | Deactivation workflows WF-008 and WF-012 | Request through an approval; Admin decides; queue hook runs; sessions and delegations end | FS-35, FS-24, FS-19, AMB-15 | L | /plan + /execute-plan |
| FS-37 | TDD team import (persons, employees, users) | Dry-run on synthetic data passes; one-time temporary passwords; backup before commit | FS-35, FS-31, G-07 | M | /plan + /execute-plan |
| FS-38 | HR masterlist import | Match by number then name and store, with review; counts and checksums reconcile; Leo signs | FS-37, G-07 | L | /plan + /execute-plan |
| FS-39 | **PR 1 and PR 2 of 3 merged, PR 3 of 3 built (2026-12-27):** People web screens: employee list and profile, match prompts, deactivation request and approval, HR import review | Works at three widths; personal fields visible only per role | FS-35..FS-38 | L | /plan + /execute-plan |

### 11.7 Ready for the first release

| ID | Feature | Acceptance criteria | Blocked by | Size | Workflow |
| --- | --- | --- | --- | --- | --- |
| FS-40 | Foundation exit and pre-live check: create the production environment, scoped security review (authentication, authorization, files, XSS), restore drill, secret scan of git history, `/ship-check`, UAT script for the platform parts | Checklist in docs passes; `npm audit` has no unaddressed high finding; tag `schema-foundation`; **Milestone M3** | FS-39 | L | /plan + /execute-plan |
| FS-41 | Re-base ROADMAP PH-9 to PH-17 on the new stack, then module slices D -> R -> S -> J -> U | ROADMAP R-02 and R-03 apply. Pure-rule slices use /tdd. Scoring and calculation rules always need Leo's OK. A U slice after schema freeze may be One-shot OK if the rule in §11 holds | FS-40 | per module | per slice |

## 12. Milestones (what Leo can see and try)

| M | After | What works |
| --- | --- | --- |
| M1 | FS-16 | Sign in, change the temporary password and sign out on a phone, a tablet and a desktop, on staging with synthetic data |
| M2 | FS-30 | An Admin manages brands, regions, stores, positions and stations, with role checks. **Reached with FS-30 PR 2 of 2 (PR #202).** Deferred: Store Head and Area Manager location scope (waits for `user_locations`); read-only master data screens for roles without PERM-061 (needs a read capability); a text search (the API has none); the audit `to` bound (§15 item 15) |
| M3 | FS-40 | Foundation complete: people, imports, audit, backup and restore proven; ready for REL-1 module work |
| REL-1 | PH-9 | Store visits, Calendar and Store Health replace the SVMI sheet (ROADMAP) |

## 13. Personal-data readiness gate (checklist, input to FS-33)

This is a working checklist for Leo, HR and whoever advises on the Philippine Data Privacy Act. It is not legal advice, and the answers are not assumed.

1. Data inventory: which personal fields (names, HR numbers, employment status, assessments, CAPAR findings, photos) and whose.
2. Purpose and who may see each field (role and scope), matching PERMISSIONS.
3. Where data is hosted (region), encryption in transit and at rest, who holds the host account, and how ownership is transferred.
4. Retention and deletion: how long records are kept, and what "delete" means with append-only history.
5. Backups: where they live, how long, who can restore.
6. No real personal data in development or staging; production only after FS-40.
7. Breach response: who is told, in what time, who decides.
8. Whether a data protection officer or a registration step applies.
9. G-08 and G-09 outcome, restated for the new stack (DECISION-GATE): a second admin or a written recovery path, with 2-step verification for GitHub, Render, Neon and Cloudflare (G-08); and no Claude connector, Claude Code session or Autopilot run can reach a database or file store that holds real personal data, with production values kept only in the host settings (G-09). Both answered 2026-12-25 (Leo, D095); re-confirm at FS-33. The old Google wording is kept as history in DECISION-GATE.

## 14. Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Long foundation before business value | Leo loses visibility; legacy sheets stay in use | Milestones M1 and M2 give visible results early; FS-41 starts only after M3 |
| One owner learning Git, one reviewer | Review is the bottleneck | Small PRs; one feature per session; plain-language summaries |
| Hosting lock-in or cost | Surprise bills or a move later | Host-neutral code (Dockerfile, environment variables); budget set before FS-04 |
| Personal-data exposure | Harm to employees, legal exposure | §13 gate; no real data before FS-33; least privilege; no personal data in logs (FS-05 test) |
| Authentication mistakes | Account takeover | Leo's security OK in FS-14; argon2id; throttle; tests; scoped review in FS-40 |
| Schema drift from DATA-MODEL | Rework after data exists | Migrations are the only schema source; lint test; Leo's schema OK per slice |
| Dependency supply chain | Compromised package | Lockfile, pinned versions, `npm audit` in CI, a dependency list approved per slice |
| Restore never tested | Backup is useless when needed | Restore drill in FS-26 and again in FS-40 |
| Legacy and new system run in parallel | Two sources of truth | ROADMAP R-13: a legacy sheet becomes read-only when its module goes live |
| Plan drift | Stale docs | PROJECT-STATE and CHANGELOG updated in every slice (CLAUDE.md) |

## 15. Open items for Leo

1. ~~Hosting choice, account owner, budget and region (§7), before FS-04.~~ Decided in D082 (2026-11-10/11).
2. ~~ORM choice, before FS-03.~~ Decided in D081: Prisma 7.10.1 as the query client only, confirmed by Leo in FS-03. Migrations are plain SQL (`db/migrations`) run by `tools/migrate.mjs`.
3. ~~Confirm the TDMS sheets hold test data only (§6).~~ Closed by Leo 2026-12-14: TDMS is built full stack, nothing moves from the TDMS sheets.
4. Email provider and sender address for reset mail (FS-17, CD-01). **Status 2026-12-12 (D093):** CD-01 stays on the D069 interim sender until FS-33, so FS-17 is not blocked by it for the build. The final sender and provider (candidate: a transactional email provider by API with a role address on figaro.ph, needing SPF and DKIM from company IT) are chosen by Leo before go-live. **Decided by Leo on 2026-12-28 (D100):** Option A, no email provider yet; `MAIL_PROVIDER` stays unset and the System Admin issues temporary passwords; a provider is a later slice.
5. G-08 and G-09, restated for the new stack (2026-11-11, DECISION-GATE), answered 2026-12-25 (Leo, D095), re-confirm at FS-33. They are no longer open before FS-21 (the first slice that can store personal data).
6. Answers to the §13 checklist (FS-33): signed by Leo 2026-12-26 ("Pirmado") in [PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md) (D096, D097), with follow-ups. FS-34 to FS-39 are unblocked for SYNTHETIC DATA ONLY; real personal data is still refused until FS-40 and the follow-ups are closed: field-level visibility slice (a PERMISSIONS change, Risk: high), the personal Gmail ownership revisit (deviation from D082 (3)), the production backup target, retention periods and an erasure path, breach and DPO names, host encryption at rest and region.
7. Gates carried over from ROADMAP, each blocking the slice named: AMB-14 and CD-24 (FS-20; both decided by Leo, AMB-14 earlier and CD-24 on 2026-12-21: 30 days), AMB-15 (FS-21, FS-36), G-06 (FS-22; closed by D094, FS-22 built in PR #192; open: the three FS-22 audit actions are not yet in `SENSITIVE_ACTIONS`, and the web screens are later slices), AMB-16 (FS-23, decided by Leo 2026-12-17/18), ISS-P1-16 (FS-24, decided by Leo 2026-12-18: a table) and CD-25 (FS-24, purge deferred 2026-12-18), CD-17 (FS-25, decided by Leo 2026-12-18: 5 photos, 10 MB), G-02 (FS-26), AMB-07 (FS-27), G-07 (FS-37, FS-38), ISS-P2-09 (FS-19).
8. FS-23 open items (2026-12-18): the audit viewer reads the live `audit_log` only, the yearly archive read (API-CONTRACT §8.15 "current + archive") waits for the archive; no production entity is registered with `admin.edit` yet, each owning slice registers its entity (DATA-MODEL §13), and the month-close slice supplies the real closed-month answer to `ClosedMonthPort`; owner Leo.
9. FS-24 open items (2026-12-18): `admin.purge` is not built and CD-25 (purge policy) stays open; a Recycle bin snapshot over 50,000 characters is refused (no file spill yet); no production entity is registered with `admin.delete` and no production deactivation hook exists, each owning slice registers its own and FS-36 calls `enqueueForDeactivation`; owner Leo.
10. FS-25 open items (2026-12-18): the storage account, bucket and credentials and the first run on a real bucket (Leo; the adapter part is done in FS-40-FILESTORE, issue #243: `FILE_STORE_PROVIDER=r2` for Cloudflare R2, tested on a local test server only and UNVERIFIED on real R2; steps in [STAGING](STAGING.md); production stays refused, item 25(a)); the CSV import upload (`imports.service.ts`) also writes to the store inside a transaction, but keeps the default limit of 5 seconds, so a slow store ends it with an error and may leave a stored object without a row (the orphan report lists it; found in FS-40-FILESTORE, outside its scope); a malware scan is not built; file backup scope (AO-05, with FS-26); the allowed types are a fixed list (pdf, jpeg, png, docx), the per-category, role-editable list of CFG-016 comes with the library slice; the PERM-130 role cells are blank in the matrix, so no role can open a file until Admin saves them (PERM-118) and each owning slice registers its record type with the file service; `files` has no name column (the client name is kept only in the audit row); EXTERNAL has no failure-envelope mapping, so a storage failure answers the default 500; the orphan report lists at most 200 entries per list; owner Leo. **2026-12-28 (D101):** Leo picked Cloudflare R2 as the production file store; still no account, bucket or key, and still UNVERIFIED on real R2.
11. FS-19 open items (2026-12-20): the PERM-102 matrix cells for M, Sr and A stay denied (qualified cells) until FS-20 refines them, so DELEGATION decisions use the DL-02 rule; the CAPAR module must register a `CaseEndorsementPort` (until then a CAPAR closure decision answers CONFLICT); FS-20 registered its hook and passes the effective roles to the rule (done); FS-36 still registers its `ApprovalSubjectHook` and calls `ApprovalsService.create` and `withdraw`; no screen (PH-16). The PERM-102 matrix cells are unchanged (FS-20 plan L1: approve and reject stay on the FS-19 route). ISS-P2-09 is decided.
12. FS-20 open items (2026-12-21): (a) the DL-06 audit columns `acting_as_role` and `delegation_id` on `audit_log` are not added (a schema change beyond ENT-029; the actor on every row is already the delegate's own user id and Employee ID): they need their own schema OK in a later slice; (b) "M ends a Supervisor's delegation" (WF-007 row 5, PERM-103 cell "requester, M") stays denied: the PERM-103 cells for S, M and Sr are qualified and the matrix is not changed, so only the requester (cancel, PERM-101) and an Admin (end, PERM-103) end a delegation; (c) a delegated role never decides a CAPAR closure (the FS-19 rule is unchanged, L5): the CAPAR slice decides whether DL-04 should let it; (d) `auth.me` carries `acting_as` since FS-27a (done); the "Acting as" banner is built by FS-27b; (e) the deactivation flow that ends a delegation (DL-08) is FS-36, only the read-time check is built (a deactivated delegator or delegate gives no access); (f) no notification or digest for a delegation; (g) the delegation list route uses PERM-100, so an Officer who is only a delegate cannot list their own delegation until it is active; owner Leo.
13. FS-26 open items (2026-12-21; the Admin Backups screen is built by FS-40-BACKUPUI, issue #247, so Leo can run the staging trial from a tablet): (a) **Production backup target and credentials** (Leo): the backup is written through the FileStore port, so a production run needs the object store of the FS-25 open item (item 10). The adapter part is done (FS-40-FILESTORE, `r2`, accepted on staging); the account, bucket, key and a real run stay open, and production stays refused (item 25(a)). (b) **Host schedule** (Leo): nothing is scheduled on Render or Neon. To run it, create a Render cron job (or any scheduler) that runs `npm run backup:nightly -w apps/api` once a day with `DATABASE_URL` and the FileStore variables; or queue a `backup.nightly` job at 02:00 Asia/Manila and enable the job worker. The same for `integrity.daily`. (c) **File backups, AO-05**: uploaded files are not part of the backup (database only, Leo's G-02 decision); a copy of the file store is a later decision. (d) **Restore into production**: only the CI restore drill exists (a separate migrated database, a superuser role); a reviewed manual procedure for a real restore, with the Admin, is written before FS-40. (e) **Maintenance flag deferred from FS-26**: a setting allows only one change per day (lock-out); option A (new `system_flags` table, migration, DATA-MODEL entry) needs Leo's schema OK; the LOCKED 503 mapping goes with it (Leo's CONTINUE: C on issue #189; option A or B can come back in a later slice by REVISE). (g) The backup is gzipped in memory, not streamed (the FileStore port takes bytes); a very large database needs a streaming port later. (f) The integrity job's audit-gap check compares by `record_id` only and the polymorphic check matches a type to a table by name (or name plus `s`); types that match no table are listed as `unchecked_types`; each owning slice can tighten these. Owner Leo. **2026-12-28 (D101):** the production backup target is Cloudflare R2 by Leo's pick; nothing is created or verified yet.
14. FS-27a open items (2026-12-21): (a) **Supervisor and Settings (AMB-07):** Supervisor stays without access to Settings until Leo decides; Settings reads are on PERM-112, which only Admin holds. (b) **Manager and Senior viewing Settings (plan L2, option A):** deferred. It needs a read-only PERM id (a matrix seed change and a PERMISSIONS row) and Leo's OK; until then FS-27b hides Settings for them. (c) **Lookups and holidays reads** use PERM-061; its Officer and Supervisor view cells are qualified and denied until the owning module slice, so only Manager, Senior and Admin can read them now (API-CONTRACT 8.3 says all roles; that needs the same read-only id). (d) Users create, role change and deactivate stay with FS-21 (G-08 and G-09 answered, D095); settings, lookup and holiday write routes are not built. (e) FS-27b (the web screens) is built: PR 1 merged (PR #198), PR 2 in review (issue #197). (f) **FS-27b decisions (L3, approved):** Settings is view only because no settings write route exists, so "edit per capability" is shown as not available; it needs its own slice with a write route and Leo's OK. Manager, Senior and Supervisor do not see Settings (PERM-112 is Admin only). Users create, role change and deactivate are deferred to FS-21. The Audit log, Users, Settings and Permission matrix screens need the `all` scope; a narrower scope shows permission-denied. The Permission matrix editor is a later slice.
15. FS-30 open items (2026-12-24, PR #201 and PR #202): (a) the audit `to` bound stays `.999Z`: audit timestamps have microseconds, but the shared timestamp rule (`TS_RE` in `packages/shared/src/dates.ts`) accepts exactly three fraction digits, so `.999999Z` would be refused by the API; fixing it needs a shared or API change (owner Leo, own slice). (b) Only PERM-061 holders see master data screens; a read-only view for other roles needs a read capability (PERM or API change). (c) Location deactivation asks for a reason because WF-011 requires one (plan L3 assumed none; reported in PR #202). (d) Store Head and Area Manager scope of location reads waits for `user_locations` (FS-29 note). (e) Focus is not restored after save, create-cancel or Reload (PR #201 review nit).
16. FS-31 open items (2026-12-24, PR 1): (a) **Upload size (closed in FS-32 PR 1, L(a) A):** `POST /api/v1/imports/:id/upload` alone now takes a 2 MB JSON body in `apps/api/src/startup/upload-body-limit.ts`; every other route keeps the 100 kb default. (b) **Backup trigger:** the commit uses `on_demand` (Leo, L7 B); a `pre_import` trigger needs two file-store pattern lines in `apps/api/src/files/` and `backup-rules.ts`. A second backup in the same second is refused with CONFLICT (the backup id has second resolution); the commit can be retried. (c) **File storage:** the uploaded CSV is kept in the FileStore and linked by a `files` row (`owner_record_type` `import_batch`, `kind` `import_csv`); `import_batches.file_id` stays reserved and unused. Upload therefore needs `FILE_STORE_PROVIDER` other than `off`; with `off` every upload fails with `EXTERNAL`. (d) **PERM-045:** the matrix cell stays a qualified deny, so verify, commit and reject are gated by PERM-044 and the service applies the FLAG-001 and Admin rules; a later FS-22 refinement could move this into the matrix. (e) Status `previewed` is unused (the dry run answer is the preview). (f) The PERM-044 cells for Officer to Senior were already Y; only the Admin cell changed.
17. FS-32 open items (2026-12-24, PR 1): (a) **Index on `import_rows.legacy_ref`:** the master data importers look up each row's `legacy_ref` in `import_rows`, and that column has no index, so each row scans the table. A 5,000-store file passed locally (dry run 28 s, dry run to commit 87 s), but a remote database or a longer import history can pass the 120 s transaction timeout. An index is a schema change and needs Leo's OK, so it is not built (own slice). (b) Leo exports and uploads the real lists on staging after the build (L(b) A); nothing real is in the repository. (c) FS-31 web follow-ups closed in PR 2: `mayDecide` from `/me`, error text for the `csv` and `kind` paths, Cancel clears `stale`.
18. FS-21 open items (2026-12-25, PR 1 of 2): (a) the approval request before a deactivation (AMB-15), the queue items, the delegation end and the notification stay with FS-36 and FS-24; the read-time check that a deactivated user has no access exists. (b) The temporary password is shown once on screen; no email until CD-01 (Leo). (c) Reset of a temporary password and clear cooldown (PERM-111) and assigned brands are later slices. (d) Item 14(d) (the Users screen write actions) is built in PR 2 of 2 (in review; done when it merges). (e) The two Lead MINOR findings of PR 1 (duplicate on create answers `VALIDATION`; one lock order with the EXECom flag) are fixed in PR 2.
19. FS-34 open items (2026-12-26, PR 1 of 2): (a) **Officer and Supervisor cannot read persons:** reads use PERM-061, which the matrix denies to Officer and Supervisor (Leo, issue #218 answer 2); a later PERMISSIONS slice decides a Person view id for them. (b) **Duplicate matches in the failure envelope:** the envelope keeps only `row_version`, `updated_by_name` and `updated_at` of `current`, so a duplicate hit on create answers CONFLICT with a fixed message and the caller reads the matches with `POST /api/v1/persons/duplicate-check`; widening the envelope is a global error mapping change and needs Leo's OK. (c) AMB-04 stays open: only System Admin creates and edits persons. (d) `legacy_ref` has no index (item 17 stays open for FS-37). (e) Merge by confirmation and the log-safety test are PR 2 (built, in review). (f) **Edit can create an exact duplicate:** the plan checks duplicates on create only, so a PATCH of name or mobile is not checked; Leo decides whether edits get the same check (found in the review of PR #219); the same gap applies to reactivating a person (reactivate runs no duplicate check), recorded here for the same decision. (g) **CLOSED by FS-35 PR 2 (L4 A):** a person merge now moves the employee and the user link to the survivor, or refuses when both persons have one. Earlier text: **a person merge did not re-point `users.person_id`:** migration `0023_persons` adds the key from `users.person_id` to `persons`, and `POST /api/v1/persons/:id/merge` leaves a user of the merged-away person linked to that person (now inactive, with `merged_into_id` set to the survivor). The column is empty today and no route writes it, so no row is affected yet. FS-35 decides and builds the rule (re-point the user in the merge transaction, or have readers follow `merged_into_id`), together with the same rule for employees.
20. FS-35 open items (2026-12-26, PR 1 of 2): (a) AMB-04 stays open: only System Admin creates and edits employees (PERM-110, PERM-114; reads PERM-061, so Officer and Supervisor cannot read employees, as for persons, item 19(a)). Leo decides later whether Manager and Senior may add or edit. (b) The HR number is TEXT up to 20 characters ("9E-26" round-trips; DATA-MODEL ENT-022 changed from digits only); the sign-in handle `users.hr_employee_no` stays digits only, so an employee with a non-digit HR number cannot become a user until that is decided. (c) The duplicate check D006 is not run on employee edit (an employee edit never changes the person name or mobile); the person PATCH and reactivate gap stays open as item 19(f) (L6 A, deferred). (d) `employment_type` is free text up to 40 characters until its values are decided. (e) A deactivated employee can be reactivated only while no other active employee holds the same HR number. (f) The person merge rule for employees and users (item 19(g)) is built in PR 2 and closed: a merge moves the employee and the user link, or refuses when both persons have one. (g) The merge does not move assignments or aliases (they follow the employee and stay on the person that holds them); a person with two employees must be resolved by a person before the merge. Owner Leo.
21. FS-36 open items (2026-12-26, PR 1 of 2): (a) item 11 (FS-19) is closed for `EMPLOYEE_DEACTIVATION`: the hook is registered and `ApprovalsService.create` and `withdraw` are called; the user path (subject type `users`) follows in PR 2. (b) Item 9 (FS-24): FS-36 calls `enqueueForDeactivation` on every employee approval, but no production source hook exists yet (no table of open plans, enrollments or CAPAR cases), so each owning slice still registers its own. (c) Item 12(e) (a deactivation ends a delegation, DL-08) and the linked-user step (L6) are PR 2. (d) L5 B: the direct routes `POST /employees/:id/deactivate` and the `deactivated` branch of `PUT /admin/users/:id/status` stay as the Admin emergency path; Leo may close them later once two Admins exist. (e) With one Admin only nobody can decide a request (rule 9); the direct route is the path until a second Admin exists. (f) AMB-15 stays open for S, M and Sr requesters (L1 A: Admin requests only). (g) WORKFLOWS WF-008 names `EMPLOYEE.DEACTIVATION_REQUESTED`; the build writes `APPROVAL.CREATED` for the request and no employee-level request event; Leo may ask for the extra row later. (h) An Admin cannot approve the deactivation of their own employee record (checked by HR number in the hook); the linked-person check lands with L6 in PR 2. PR 2 (2026-12-26): (i) the user path, the linked-user step (L6), sessions end and delegations end (item 12(e), DL-08) are built, so item 11 (FS-19) is closed for the kind and item 12(e) is closed; item 9 (FS-24) stays open only for the owning slices that register production hooks. (j) The approver check (own record by user id, HR number or person) applies to approval only; a reject by the subject is allowed (a harmless refusal of one's own deactivation), noted for Leo. (k) No notification is sent for a deactivation (no notification slice yet). (l) The direct routes stay open (d); Leo may close them once two Admins exist.
22. FS-37 open items (2026-12-26, issue #227): (a) **Imported accounts need a digits-only HR number:** the sign-in handle `users.hr_employee_no` is digits only (item 20(b)), so a row with a non-digit HR number can become a person and an employee but not an account; the importer rejects that row on `user_role` with `HR_NUMBER_NOT_DIGITS`. Leo decides, before the real run, whether the handle rule widens or those people get no account. (b) **Possible duplicates show no person ids in the review report:** the framework's row problem is a column and a code only (FS-31), so the report says `POSSIBLE_DUPLICATE` on `mobile` and the matching person ids are read with `POST /persons/duplicate-check`; showing ids in the report needs a framework change and is not built. (c) **Deferred `import_rows.legacy_ref` index** (items 17(a), 19(d)) stays deferred: a 5,000-row batch makes about 15,000 lookups, which is fine for synthetic volumes; revisit before the real run. (d) **A repeated commit is a `CONFLICT`:** the batch is already `recorded`, so the answer carries no passwords (the plan said it would answer the existing result); a new file with the same `legacy_ref` values creates nothing. (e) **Hashing inside the commit transaction:** each new account is hashed (argon2id) inside the single commit transaction, so a batch with many accounts takes longer; the commit uses the bulk timeout. Measure it before the real run. (f) AMB-04 stays open as in item 20(a): only System Admin runs this import, and the service enforces it: PERM-044 is open to every role, so any other role is refused with `FORBIDDEN` on start and on every later call on a `tdd_team` batch (no new PERM id, no PERMISSIONS change). (g) The real TDD team list (G-07) is not needed for the build; Leo's real run waits for FS-40. (h) **Known limit, file size:** a commit takes three transaction advisory locks per row (person key, employee HR number and person), all held until the one commit transaction ends. With the PostgreSQL 16 default lock settings 8,000 locks passed and 15,000 failed with "out of shared memory", so a file near the 5,000-row cap of the framework cannot be committed; the whole batch rolls back and nothing is half written. Keep a TDD file at 2,000 rows or fewer (about 6,000 locks) and split a larger list. Before a real run with a larger file, Leo decides between a lower cap for this kind and a higher `max_locks_per_transaction` on the server.
23. FS-38 open items (2026-12-27, issue #229): (a) **Existing records are never updated:** a `matched` row (same HR number and name) is recorded with no write; changing an employee from the masterlist is a review action by a person (FS-34 merge, FS-35 edit). (b) **File size:** the importer takes two transaction advisory locks per row (person key, employee HR number), so the limit of item 22(h) applies: keep a masterlist file at 2,000 rows or fewer and split a larger list; Leo decides a lower cap or a higher `max_locks_per_transaction` before a larger real run. (c) **`import_rows.legacy_ref` stays unindexed** (items 17(a), 19(d), 22(c)); the report reads every row of the batch. (d) **An `accept` decision on a review row does not override it:** the commit re-checks the match and the batch rolls back with VALIDATION; resolve the row by a fix or a skip. (e) **The reconciliation is not signed in the system:** Leo signs the report text outside the system (no signature field, plan L(e) A). (f) The real HR masterlist (G-07) is not needed for the build; the real run and Leo's signature wait for FS-40. (g) **Deactivated holders:** only active HR-number holders are checked; a row with a deactivated employee's HR number, the same name and a new mobile is created as a second person with no review flag (plan L(d)); Leo decides whether to add a check before the real run. (h) The name-at-location check filters `persons` by name first (materialized), so a 2,000-row commit is proven by an integration test.
24. FS-39 open items (2026-12-27, issue #232, PR 3 of 3; slice closed once PR 3 merges): (0) the profile lists the deactivation requests of every status the viewer's inbox shows; the approvals inbox never lists a person's own requests (AR-15), so the withdraw button exists only in the visit where the request was sent, and a later withdraw needs a route that lists the requester's own requests (a later slice, API change); (a) the employee list search and filters work only on the pages already loaded (the list routes take no query; a server-side search is a later slice); (b) there is no route that lists an employee's status history, so the profile shows the current status, dates and assignments only; (c) the person edit route runs no duplicate check (item 19(f)); (d) field-level visibility of mobile, birth date and HR number is still the API's: every PERM-061 role gets them (item 19), and the Show button is only a convenience; (e) the temporary passwords of a TDD team commit exist only in the commit answer: a person who closes the screen before noting them needs an Admin password reset (`users.resetPassword`), no re-display is possible by design.
25. FS-40-PREP open items (2026-12-27, issue #236, documents only; found while writing [FS-40-CHECKLIST](FS-40-CHECKLIST.md) and [UAT-PLATFORM](UAT-PLATFORM.md); only (c), (d) and (e) are fixed and the code part of (b) is built, pending the host check): (a) the API refuses `APP_ENV=production` (`PRODUCTION_REFUSED`, `packages/shared/src/config-rules.ts`), so a production API cannot start until a slice lifts it with tests (Risk: high; owner Leo); the same slice must lift the file store rule that refuses `r2` on production; (b) no production file store: the adapter part is done in FS-40-FILESTORE (`FILE_STORE_PROVIDER=r2`, Cloudflare R2; tested on a local test server only); the account, private bucket, limited key and the staging trial stay open, not verified on a real bucket (item 10; owner Leo); (c) the restore drill had no operator route or script and no written manual restore procedure (item 13(d)): fixed in FS-40-GAPS PR 2 (`npm run restore:drill -w apps/api`, `apps/api/src/scripts/restore-drill.ts`, [RESTORE-PROCEDURE](RESTORE-PROCEDURE.md)); a real restore needs the production file store (b) and a run by Leo, not verified (owner Leo); (d) `/ship-check` was named in CLAUDE.md and §11 FS-40 but no such command existed: fixed in FS-40-GAPS PR 3 (`npm run ship-check`, `tools/ship-check.mjs`); run by Leo, not verified; (e) B5, security response headers: fixed in FS-40-GAPS PR 1 (API middleware `apps/api/src/startup/security-headers.ts` and `headers` entries on the static site in `render.yaml`); verify the real headers on the host, not verified on production; (f) no test renders a hostile string (for example `<script>`) as a name, import cell or error message in the web app (a test-only slice); (g) API-CONTRACT `auth.signIn` names the field `employee_id` but the API and web client use `hr_employee_no` (a docs fix, Leo's OK as API-CONTRACT is an authority document); (h) GitHub secret scanning and push protection are `disabled` on the repository and no scanner for git history is installed; a pattern search of 845 commits found nothing (stop-gap, not a scan; Leo decides, see the checklist A-14); (i) the checklist and the UAT script have not been run by anyone; Leo runs them. Owner of each: Leo. **2026-12-28 (D098 to D102, FS-40-DECISIONS):** Leo decided hosting (Render plus Neon, paid, Singapore), two-step verification on every host account, CD-01 Option A, R2 as the production file store, and that the B1 lift (both `config-rules.ts` and `R2_ENVS`) is its own slice at the very end, before the production deploy. Decisions only: B1 is not lifted and nothing is live or verified.
26. FS-40-PERMSEED open items (2026-12-30, issue #249, PR #250): (a) migration 0026 is also the production path for the matrix; production stays refused until FS-40-B1 (D102), owner Leo. (b) The staging check (the Admin's `auth/me` lists PERM-110, 112, 113, 114 and 118) is UNVERIFIED until the deploy, owner Leo.
27. FS-40-SETTINGSEED open items (2026-12-30, issue #251, PR #252): (a) migration 0027 is also the production path for the default settings; production stays refused until FS-40-B1 (D102), owner Leo. (b) The staging check (Settings shows no "Not set" and Admin Take backup succeeds) is UNVERIFIED until the deploy, owner Leo.
