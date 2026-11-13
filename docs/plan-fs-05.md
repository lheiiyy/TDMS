# Plan: fs-05

Issue #57. Task ID for commits: `FS-05` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-05, as amended by TDMS-DOCS-SYNC), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /tdd (tests first).

## Goal

- Problem: the API has no request id, no structured logs and no readiness check. Without them a failed request cannot be traced, and nothing stops a personal field from reaching a log.
- Users: Leo, the Lead and Code, and later the uptime check on staging. No screen changes.
- Value: one request id on every log line and response, JSON logs that redact by key name, `GET /ready` that proves the database answers, and failed requests logged with their request id.
- Scope (the four request items): (1) request id accepted from a safe incoming header or generated, returned in a response header and present in every log line of that request; (2) structured JSON logs with redaction by key name and a test that proves no password, token, secret, cookie, authorization header or personal field (names, mobile, birth date, HR employee number) is written; (3) `GET /ready` answers 200 `{"status":"ready"}` or 503 `{"status":"not_ready"}`, no version, commit, host or database detail, recorded as the second public endpoint in `docs/DECISIONS.md` (D085) and noted for the FS-18 PERM test list; (4) a failed request is logged as a structured error with its request id (no `error_log` row; that moved to FS-08).
- Out of scope: `error_log` table, any schema or migration, authentication, permissions, `apps/web`, `packages/shared` rules, deploy, `config/`, `.github/`, any new dependency (Node and NestJS built-ins only).
- Success metrics: the four PLAN FS-05 acceptance items pass; `npm test` and `npm run test:db` exit 0.
- Risks: the layer rule says only repositories touch the database driver, so `/ready` goes through a small repository (see Architecture). If a logging library looks needed, stop and ask (scope change). Redaction by key name cannot catch a personal value placed under a harmless key; the logging code therefore takes only structured fields and logs the request path without the query string.
- Effort: S.

## Architecture

- `apps/api/src/observability/` (new folder):
  - `request-context.ts`: `AsyncLocalStorage` (Node built-in) holding the request id, so any log line written during a request carries it.
  - `request-id.middleware.ts`: reads `x-request-id`; accepts it only if it matches `^[A-Za-z0-9._-]{8,64}$`, otherwise generates one with `crypto.randomUUID()`; sets the `x-request-id` response header; runs the rest of the request inside the context.
  - `redact.ts`: pure function. Replaces the value with `[REDACTED]` when the key (case-insensitive, any depth, arrays included) contains `password`, `passwd`, `token`, `secret`, `cookie`, `authorization`, `apikey`, `api_key`, `session`, `name`, `mobile`, `phone`, `birth`, `dob`, `employee_no`, `emp_no`, `email`, `address`. A deny-list by key name, as the request says.
  - `json-logger.ts`: a Nest `LoggerService` that writes one JSON line to stdout: `{ts, level, msg, requestId, ...redacted fields}`. Installed with `app.useLogger` in `main.ts`, so Nest's own logs are JSON too.
  - A request log line per request (method, path without query string, status, duration in ms, request id).
  - `all-exceptions.filter.ts`: logs a failed request (5xx as `error`, 4xx as `warn`) with request id, method, path, status and error class name only (no message body and no stack in 4xx lines); then sends the normal Nest response. The response body does not change, so API-CONTRACT is unchanged.
- `/ready`: `apps/api/src/database/readiness.repository.ts` runs `select 1` through `PrismaService`; `apps/api/src/ready.controller.ts` (`GET /ready`) returns 200 `{"status":"ready"}`, or 503 `{"status":"not_ready"}` when the query throws or takes longer than 2 seconds. The error is logged with the request id and never returned. Layers: controller, then repository (the controller does not touch the driver). `/ready` sits beside `/health`, outside the `/api/v1` prefix.
- `docs/DECISIONS.md`: D085, `/ready` is the second public endpoint, same rule as `/health` (no PERM id, fixed body, no detail); the FS-18 PERM test lists `/health` and `/ready`. Decider: Leo's proxy OK, 2026-11-13 (issue #57). The comment in `health.controller.ts` is updated to name both.
- Schema changes: none. New dependency: none. Migration path: none.
- Key decisions: `AsyncLocalStorage` over passing the id around (every layer can log without a new argument); deny-list by key name (matches the request); fixed `/ready` body (no information leak, same as `/health`).

## Tasks

1. Tests first (Code): `redact.spec.ts` (every listed key, nested objects, arrays, mixed case, non-sensitive keys kept), `request-id.spec.ts` (valid header kept, unsafe or too long header replaced, header returned, id inside a log line), `logging.spec.ts` (boots the Nest app on an ephemeral port, fires requests with `fetch`, captures stdout JSON lines, asserts every line has the request id and none contains the seeded password, token, secret, cookie, authorization, name, mobile, birth date or employee number; a failing route logs an `error` line with the request id), `ready.spec.ts` (repository stubbed: 200 `{"status":"ready"}`, 503 `{"status":"not_ready"}`, body has no other key). Run: red because the modules are missing. Check: fails for the right reason.
2. Request id and redaction (Code): `request-context.ts`, `request-id.middleware.ts`, `redact.ts`. Check: the request-id and redact tests are green.
3. JSON logger and failure logging (Code): `json-logger.ts`, the request log line, `all-exceptions.filter.ts`; wire into `main.ts` and `app.module.ts`. Check: `logging.spec.ts` is green.
4. `/ready` (Code): `readiness.repository.ts`, `ready.controller.ts`, register in `app.module.ts`; `ready.int.spec.ts` against the real Postgres (200 when up; 503 when pointed at a closed port). Check: `ready.spec.ts` green, `npm run test:db` green.
5. Docs (Code): D085 in `docs/DECISIONS.md`; one FS-05 line in `docs/PROJECT-STATE.md` plus the FS-18 note under Open (list `/health` and `/ready`); next free entry in `docs/CHANGELOG.md`; a Status section at the end of this file. Check: `npm test`, `npm run test:db`, `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass.

Commits: one per task, each starting `FS-05:` (the plan commit too). Per D083, Code checks this plan against the request first and the result carries `Plan check: N of N request items covered` (request items: 1 request id accepted or generated, returned, in every log line; 2 structured JSON logs with a redaction test; 3 `/ready` 200 or 503 with no detail, D085 recorded, FS-18 note; 4 failed request logged with its request id, no table; 5 no new dependency and diff limited to files in scope).

Model plan: build sonnet (small, tests first); review sonnet (Risk: normal); fix sonnet, opus on a second attempt

## Tests

- Jest through `npm test -w apps/api` (unit, no database; `/ready` repository stubbed) and `npm run test:db` for `ready.int.spec.ts` against the CI Postgres 16 service (`TEST_DATABASE_URL`). No new dependency; HTTP calls use Node's built-in `fetch` against an ephemeral port.
- "Tests pass" means: every seeded sensitive key is absent from every captured log line; every log line of a request carries its request id; an unsafe incoming id is replaced; a failed request produces an `error` line with its request id; `/ready` returns exactly `{"status":"ready"}` or `{"status":"not_ready"}`; `npm test` and `npm run test:db` exit 0; lint, typecheck and lint:layers pass.
- Reviewer runs the suite fresh on the head; `git diff origin/main...HEAD --stat` lists only files in scope; CI green on the exact head.
- Cannot run in a cloud session: `test:db` needs Postgres, so CI on the PR is the proof if no local database exists.

## Merge plan

- Branch: `claude/fs-05`.
- Merge method: merge commit (D073, D084), never squash. Delete the branch after the merge. Code merges only after the Lead's approved verdict on the exact head with `Request check: N of N items done`, green checks and every `loop_gh.py merge` gate.
- Release policy: no deploy
- Risk: normal
- CI required: yes
- Files in scope: apps/api/, docs/DECISIONS.md, docs/plan-fs-05.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md
- Commits: `FS-05: <task> ...`

## Readiness

| Item | Status |
| --- | --- |
| Repository, labels, CI workflows, merge commits, loop skill | READY |
| PostgreSQL 16 for `test:db` | READY (CI service; a local run needs `TEST_DATABASE_URL`) |
| Database module and Prisma client | READY (on main) |
| `/ready` as second public endpoint | READY (Leo's proxy OK, 2026-11-13, issue #57; recorded as D085 in task 5) |
| Rulesets | UNVERIFIED (private repo on a free plan; no branch protection, `loop_gh.py merge` is the gate) |
| Hosting, connectors, external APIs, costs, logging library | NOT REQUIRED (built-ins only; a library would be a scope change) |

Owner checklist: read the redaction key list in Architecture and name any key you want added, then reply `APPROVED` on issue #57 (or `REVISE: <notes>`).

APPROVED by Leo on 2026-11-13 (issue #57; proxy note applied: the error class is logged under `errorClass`, not under a key containing "name")

## Status

- Built on `claude/fs-05` (tasks T1 to T5, one commit each, plus a layer fix). Status: ready for review.
- Decision made while building: `/ready` goes controller, `ReadinessService` (timeout, logging), `ReadinessRepository` (`select 1`), because `lint:layers` forbids a controller reaching a repository. Both new files are inside `apps/api/`.
- Tests: `npm test` exit 0 (api 48 tests, shared 75); `npm run test:db` exit 0 against a local Postgres 16 (5 tests, including `readiness.int.spec.ts`: 200 when up, 503 on a closed port); `npm run lint` failed on Prettier in round 1 and passes after the round-1 fix; `typecheck` and `lint:layers` pass.
