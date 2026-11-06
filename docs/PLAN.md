# TDMS Platform and Migration Plan v0.1 (full stack)

Status: PROPOSED for Leo's review (slice FS-00, docs only). Decisions: [ADR-0001](adr/0001-drop-apps-script.md) (D079), [ADR-0002](adr/0002-stack-choice.md) (D080).
Scope: this plan covers the platform and the migration (phases FS-01 to FS-21). [ROADMAP](ROADMAP.md) stays the backlog of business modules (PH-9 to PH-17) and is re-based on the new stack in FS-21. Nothing is deleted.

Stack: NestJS + PostgreSQL + React (Vite), responsive on desktop, tablet and phone.

## 1. Layers

React UI -> web API client -> HTTP `/api/v1` -> Nest controller (authentication and permission guards, validation, envelope) -> services -> pure rules (`packages/shared`) / repositories / adapters (Mail, FileStore, Clock, Ids).

- A layer calls only the layers below it; nothing calls upward (same rule as CLAUDE.md).
- Only repositories touch the database driver. Rules do no I/O.
- Enforced in CI by dependency-cruiser or eslint-boundaries (replaces `tests/arch`).

## 2. Repository layout

npm workspaces: `apps/api` (NestJS), `apps/web` (React, Vite, Tailwind), `packages/shared` (pure rules, DTO types, error codes, envelope), `db/` (SQL migrations), `archive/apps-script/` (old code), `docs/`.

## 3. Sheet-to-table mapping

Source of truth: [DATA-MODEL](DATA-MODEL.md) v1.0 (approved, G-05). The repository holds no physical sheet-header schema (`config/schema/` is a README), so the DDL is derived from the ENT entries, not from the dev spreadsheet.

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

Column-level DDL is produced slice by slice (FS-05, then per module), each with Leo's schema OK. The open model items (M2, M3, M5 to M8, `ai_call_log`, the coaching survey source and the "Closing" state) stay blocked as they are today.

## 4. Authentication and roles

Kept: Employee ID and password (D024); roles O, S, M, Sr and A, with SH and AM present but denied; the [PERMISSIONS](PERMISSIONS.md) v1.0 matrix, record scope and delegations; forced change of a temporary password; failed-attempt throttle (CFG-002, CFG-003); a 30-minute single-use reset link.

Changed (security impact; needs Leo's explicit OK in FS-07):

- Password hash: argon2id (replaces the iterated HMAC; closes ISS-P2-10, the Crypto port).
- Session: an opaque 256-bit token; only its SHA-256 hash is stored in `sessions`; sent as an `HttpOnly; Secure; SameSite=Lax` cookie with a CSRF header check (replaces the token in the envelope).
- HTTPS only. Secrets come from environment variables, never from git.

Authorization: every endpoint carries a PERM id through a decorator; a test fails if one is missing (the ARC-06 equivalent); deny by default; cells marked `?` in PERMISSIONS stay denied.

## 5. API layer

REST under `/api/v1`, JSON, with the envelope `{ ok, data | error { code, message, fields } }` and the error codes of [API-CONTRACT](API-CONTRACT.md). DTO validation uses the shared validation kernel. OpenAPI is generated from Nest. Pagination and the `row_version` conflict (HTTP 409) follow ARCHITECTURE §13 and §14. The audit event is written in the same database transaction as the change. API-CONTRACT gets a transport appendix, not a rewrite.

## 6. Data migration from Sheets

1. **TDMS dev, test and live sheets:** nothing to move (test data only; Leo to confirm). The database is rebuilt from DATA-MODEL, and roles, permissions and lookups are seeded from `config/`.
2. **Legacy one-time imports** (MIGRATION-PLAN, D025, D047): HR masterlist, TDD team, stores, brands, positions, stations, SVMI history, TL monitoring (needs the samples of ISS-P2-06). Imports run from exported copies (CSV or XLSX), never from a live legacy sheet. One import framework with a review step (D023): dry run, row-level report, idempotent through `legacy_ref`, count and checksum verification, then commit. A legacy sheet becomes read-only per phase (ROADMAP R-13).
3. **Real employee data** enters only after the import framework, authentication, authorization and the restore drill have passed. This replaces the old condition "slice 2-006 and gate G-09".

## 7. Hosting options

| # | Option | Notes |
| --- | --- | --- |
| **1 (recommended)** | Render, Singapore region: web service, static site, managed PostgreSQL | Deploys from GitHub; managed backups and TLS; least operations work; Asian region for latency |
| 2 | Railway or Fly.io, Singapore, managed PostgreSQL | Similar effort; usage-based cost; fewer built-in backup guarantees |
| 3 | Own VPS (DigitalOcean or Hetzner) with Docker Compose, Caddy and `pg_dump` to object storage | Cheapest and full control; Leo or IT owns patching, backups and uptime |

The final choice is Leo's. The code stays host-neutral (Dockerfile, environment variables, `/health`). Development uses a local Docker Postgres; staging uses the same host with a separate database. Needed from Leo: the account owner (ownership must stay transferable, as D069), the monthly budget, the region and the backup retention.

## 8. What happens to the Apps Script code

Archive, do not delete.

1. Annotated tag `apps-script-final` on the current `main`.
2. `git mv` (history kept) of `src/`, `tools/deploy.js`, `.clasp.json.template`, the Apps Script tests and the Apps Script runbooks to `archive/apps-script/`, with a README.
3. No history rewrite.
4. The legacy tests stay runnable with `npm run test:legacy`. The default CI covers the new stack; the legacy tests may run as a separate job.
5. Documents are marked superseded, not deleted. ARCHITECTURE v1.0 gets a banner. The dev-environment and account-transfer runbooks and the spike reports move to `docs/archive/`.
6. The Apps Script projects (dev, test, live) are not touched by us. Leo decides when to switch them off. clasp is no longer used.

## 9. Phases

One feature per session. AC = acceptance criteria. "One-shot OK" means the generator may produce the code; Leo still approves each slice plan and reviews every PR. Never one-shot: anything with schema, authentication, permissions, personal data, hosting or deployment, imports, migrations, or scoring and calculation rules.

| ID | Feature | Acceptance criteria | Workflow |
| --- | --- | --- | --- |
| FS-01 | Archive Apps Script: tag and move | Tag exists; the diff shows renames only, no deletions; `npm run test:legacy` gives 320 pass, 5 skipped; no IDs or secrets added | /plan + /execute-plan |
| FS-02 | Monorepo scaffold: api (`GET /health`), web (hello page), shared | `build`, `lint` and `test` pass in every workspace; `/health` returns 200; the web app builds; only `.env.example` is committed | **One-shot OK** |
| FS-03 | CI, local Postgres (Docker Compose), migration tool, DB test harness | CI runs lint, typecheck, unit and integration tests against a Postgres service; migrations go up and down on an empty database; no secrets in the repository | /plan + /execute-plan |
| FS-04 | Port the pure kernel to TypeScript: dates, errors, validate, envelope | Juan Luna vectors and the 1900 to 2100 oracle give results identical to the JS version; rules import no I/O (lint rule) | /plan + /tdd |
| FS-05 | Platform schema and audit writer: settings, lookups, holidays, files, audit_log, histories | DDL matches DATA-MODEL; history tables reject UPDATE and DELETE; the audit row is written in the same transaction (test) | /plan + /execute-plan (schema OK) |
| FS-06 | Repository base: unit of work, `row_version` conflict, ID sequences | Contract tests pass on Postgres; a concurrent write returns 409; IDs never repeat | /plan + /execute-plan |
| FS-07 | Authentication core: sign in, sign out, me, argon2id, cookie session, throttle, forced password change | A wrong ID and a wrong password give the same response; lock after CFG-002 failures; cookie flags verified; no password in any log | /plan + /execute-plan (security OK) |
| FS-08 | Password reset and the Mail port (SMTP provider open, CD-01) | Token hashed, single use, 30 minutes; mail goes through a fake in tests; no real send without Leo | /plan + /execute-plan |
| FS-09 | Authorization: roles, permission matrix seed, guards, scope | Every endpoint has a PERM id (test); `?` cells deny; matrix tests pass for O, S, M, Sr and A | /plan + /execute-plan |
| FS-10 | Delegations and approval requests (ENT-029, ENT-114) | Matches PERMISSIONS §5 and the CAPAR closure exception; ISS-P2-09 decided first | /plan + /execute-plan |
| FS-11 | Responsive web shell with mock data: navigation (sidebar, rail, bottom bar), layout, theme | Usable at 360, 768 and 1280 px (Playwright screenshots); focus visible; no horizontal scroll | **One-shot OK** |
| FS-12 | Web login, session wiring, error envelope handling | Sign in, forced change and sign out work against the API; 401, 403 and 409 are shown correctly | /plan + /execute-plan |
| FS-13 | Staging deploy, health check, automated database backup, restore drill | Staging reachable over HTTPS; a backup restores to a clean database and the counts match; secrets only in host settings | /plan + /execute-plan (Leo's account OK) |
| FS-14 | Master data API, first entity (brands) as the reference pattern | CRUD, audit, permission, validation and tests; the pattern is written down | /plan + /execute-plan |
| FS-15 | Master data API: regions, locations, positions, stations, lookups | Same checks as FS-14 per entity; the conformance test passes | /plan + /execute-plan (schema OK) |
| FS-16 | Master data UI (list and form pattern, responsive) | Works at three widths; actions hidden for a role are also denied by the API | **One-shot OK** (after FS-11 and FS-14) |
| FS-17 | Persons, employees and users administration (personal data) | Admin only per matrix; no personal data in logs; deactivation ends sessions (WF-012) | /plan + /execute-plan |
| FS-18 | Import framework: batches, rows, review, dry run, idempotent `legacy_ref` | Re-running an import creates no duplicates; the review report lists rejected rows | /plan + /execute-plan |
| FS-19 | First importer: brands, regions, stores, positions, stations from a copy | Counts and checksums match the source copy; Leo signs the report | /plan + /execute-plan |
| FS-20 | Pre-live security and restore check (old 9-013) | Checklist in docs passes; `/ship-check` run; secret scan of the git history is clean | /plan + /execute-plan |
| FS-21 | Re-base ROADMAP PH-9 to PH-17 on the new stack, then module slices D -> R -> S -> J -> U | ROADMAP R-02 and R-03 apply. Pure-rule slices use /tdd. Scoring and calculation rules always need Leo's OK | /plan for D, R, S, J; U slices after schema freeze may be one-shot |

Every slice also follows CLAUDE.md: one plan and one OK per slice, one PR, Leo reviews, a merge only on his word naming the PR.

## 10. Open items for Leo

1. Hosting choice, account owner and budget (§7).
2. ORM: Prisma (recommended) or Drizzle, confirmed in FS-03.
3. Confirm the TDMS sheets hold test data only (§6).
4. Email provider for reset mail (replaces the 100 mails a day limit).
5. Whether G-08 and G-09 stay for the legacy sheets or become obsolete. DECISION-GATE G-08 and G-09 must be resolved before FS-17 (first slice with personal data).
6. Personal data hosting: region, encryption and backup retention under the Philippine Data Privacy Act.
