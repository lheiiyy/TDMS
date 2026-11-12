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
| FS-08 | Platform schema and writers: settings, lookups, holidays, files metadata, jobs, error_log, audit_log, status and record history, plus the schema lint test | DDL matches DATA-MODEL; history tables reject UPDATE and DELETE; the audit row is written in the same transaction (test); lint checks prefixes, foreign keys and `row_version`; the `error_log` table exists and a row check proves a failed request is recorded there with its request id | schema OK | L (split when planned) | /plan + /execute-plan |
