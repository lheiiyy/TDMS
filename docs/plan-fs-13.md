# Plan: fs-13

Issue #91. Task ID for commits: `FS-13` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-13), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /execute-plan. Status document: `docs/PROJECT-STATE.md` (and `docs/CHANGELOG.md`); Code updates them, no new status file.

## Worker design (gate "worker design"; for the proxy's OK and Leo's OK before any build)

Sources: PLAN FS-13 row and "Background jobs" row ("a worker process on the same host, no Redis"); ARCHITECTURE §10 (AD-07, J-01..J-12); migration `0004_files_jobs` (`jobs`, `job_schedule`); `0001` (`error_log`); DATA-MODEL line 56 (bigint identity exceptions). No schema change is proposed: everything below uses the columns that exist.

### Where the worker runs (Leo decides; anything that costs money is not decided here)

| Option | How | For | Against |
| --- | --- | --- | --- |
| (a) In the API process | `JobsModule` starts a poller on application bootstrap when `JOBS_WORKER_ENABLED=on` (default `off`); one job at a time per process | No new service, free on Render; same image, same config check; matches "same host" | A long job shares the event loop with requests (handlers must be async and checkpoint); the worker sleeps when the free service sleeps |
| (b) Second process, same container | A second Node entry (`worker.js`) started next to the API by a small supervisor in the Dockerfile | Requests and jobs isolated | Changes the Dockerfile and start command (deploy change, out of scope for FS-13); two processes to watch on a 512 MB free instance |
| (c) Separate Render background worker | Same image, start command `node dist/worker.js` | Clean isolation; never sleeps | Paid service: Leo's decision, not decided here |

Recommended for FS-13: build (a), off by default, written so the same `JobWorker` class can later be started by a separate entry for (b) or (c) without code changes (the entry file itself is not built now).

### Claim (no lock held during the work)

- One statement in its own short transaction: `with c as (select id from jobs where status = 'Pending' and run_after <= now() order by run_after, id limit 1 for update skip locked) update jobs set status = 'Running', attempts = attempts + 1, updated_at = now(), row_version = row_version + 1 from c where jobs.id = c.id returning ...`. Two claimers never get the same job (SKIP LOCKED); the transaction ends before the handler runs.
- The handler runs outside any transaction. Each write it makes (checkpoint, finish) is its own short statement. No database lock is held across email, file or other I/O calls (PLAN acceptance).
- Database `now()` is the clock for queue times, so the Clock port is not changed.

### Lease, heartbeat and fencing (no new column)

- `updated_at` is the heartbeat. While a job runs, the worker touches `updated_at` every 30 seconds and on every checkpoint.
- A `Running` job whose `updated_at` is older than the lease (proposed 5 minutes, a code constant) is treated as crashed: the reclaim step sets it back to `Pending` (keeping `cursor`), or to `Failed` when `attempts = max_attempts`.
- `row_version` is the fencing token: every heartbeat, checkpoint and finish is `... where id = $1 and status = 'Running' and row_version = $claimed`. Zero rows means the lease was lost; the worker stops that job and writes nothing more.

### Retry, back-off and Failed

- Attempt cap: the existing column `max_attempts` (default 3, migration 0004). `attempts` counts claims, so a crash uses an attempt.
- On a thrown error: if `attempts < max_attempts`, the job goes back to `Pending` with `run_after = now() + backoff(attempts)` and `last_error` (500 characters, redacted); otherwise `Failed`, plus one `error_log` row (`error_class`, code `JOB_FAILED`, `entity_ref` `job:<id>`, `payload` with the job type and attempts, redacted with the FS-05 `redact()`; the job payload itself is not copied).
- Back-off formula: not stated in DATA-MODEL or ARCHITECTURE (only "back-off" and "attempt count"). Decision 1 below; nothing is invented.

### Cursor (resumable jobs)

- The handler receives the stored `cursor` (text, null on the first run) and calls `checkpoint(cursor)` after each idempotent step; the checkpoint writes `cursor` and `updated_at` (fenced). After a crash the next claim gets the last cursor, so the job resumes there (ARCHITECTURE §10.3: steps are idempotent).

### Dedupe

- `enqueue(type, key, payload, runAfter?)` inserts with `on conflict (type, dedupe_key) where status in ('Pending', 'Running') and dedupe_key is not null do nothing`, then returns the open job's id with `coalesced: true`. A null key is never deduplicated (index rule in 0004).
- Consequence of the existing index: an enqueue while the same key is `Running` is coalesced into the running job, so a change made after the running job read its data can be missed. Decision 4 below.

### Scheduler (`job_schedule` to `jobs`)

- Every 60 seconds (worker enabled only), one short transaction: `select ... from job_schedule where is_active and next_run_at <= now() for update skip locked`; for each row, enqueue `(job_type, 'schedule:' || next_run_at)` with the dedupe insert, then set `next_run_at` to the next time after `now()` by the cadence rule and `last_run_at = now()`, `row_version + 1`.
- Two instances: SKIP LOCKED lets only one take a schedule row, and the dedupe key makes a second insert for the same slot a no-op. No double enqueue.
- Missed slots (service asleep or down) enqueue one job, not one per missed slot.
- Cadence format: `cadence` is free text in 0004 and no document defines it. Decision 2 below.

### Shutdown

- `app.enableShutdownHooks()` in `main.ts`. On shutdown the worker stops claiming and the scheduler stops; the current job gets a grace period (proposed 20 seconds, under Render's 30-second stop window). If it does not finish, the worker releases it: `Pending`, `run_after = now()`, cursor kept, the attempt given back (`attempts - 1`), fenced. If the process is killed first, the lease reclaim handles it.

### Free-tier sleep (staging)

- A sleeping Render free web service runs no code: no jobs and no schedules run while it sleeps. On the next request it wakes, the scheduler enqueues each overdue schedule once, and the queue drains. For staging this is acceptable (no real data, no real email). It is not acceptable for production digests and backups (J-02, J-03): the production choice between (a) on an always-on plan and (c) is Leo's, before FS-17 and FS-26 go live.

## Decisions that need Leo's OK (listed, not decided)

1. Back-off formula (not in DATA-MODEL or ARCHITECTURE). Proposed: delay = 60 seconds x 2^(attempts - 1), capped at 1 hour (60 s, 120 s, then Failed at the default cap of 3). Confirm or give the numbers.
2. Cadence format for `job_schedule.cadence` (not defined anywhere). Proposed for FS-13: two forms only, `every:<minutes>` and `daily:<HH:MM>` (Asia/Manila, SY-011); any other value makes the schedule row inactive in effect (skipped, logged), never guessed. Confirm or change.
3. Where the worker runs: (a) in the API process, off by default (`JOBS_WORKER_ENABLED`), for staging now; (b) and (c) are later choices, and (c) costs money. Confirm (a) for FS-13.
4. Enqueue while the same key is `Running` is coalesced (index from 0004). Proposed: accept for FS-13 and record it; changing the index to `Pending` only is a schema change for its own OK later (before J-01). Confirm, or ask for the schema change now (separate OK).
5. Lease 5 minutes, heartbeat 30 seconds, grace 20 seconds, poll every 10 seconds, scheduler every 60 seconds: code constants, not CFG settings (no new setting key). Confirm.

## Goal

- Problem: saves must not run heavy work (AD-07); FS-17 (mail) and FS-26 (backups) need a queue. No queue or worker exists in the new stack; the tables exist (0004).
- Users: Leo (owner); later slices that enqueue jobs.
- Scope (one PR): the queue and scheduler core with a test job type: enqueue with dedupe, claim, heartbeat and fencing, checkpoint cursor, retry with back-off, `Failed` with `error_log`, stale-lease reclaim, scheduler, shutdown, the `JOBS_WORKER_ENABLED` switch.
- Out of scope: real job handlers (J-01..J-12 only as a test double), email (FS-17), file store, backup (FS-26), authentication and permissions (FS-14, FS-18; no controller, so no PERM id), `apps/web`, Dockerfile or deploy changes, a worker entry file for (b) or (c), any schema change, any new dependency, any real data, the weights groups.
- Success: each PLAN acceptance item has a named `test:db` case: dedupe by type and key; retry with back-off then `Failed` with an `error_log` row; crash mid-job resumes from its cursor; two concurrent claimers never run the same job; no transaction is open while the handler runs; the scheduler enqueues once with two instances.
- Risks: event-loop sharing in option (a); the coalesce gap (decision 4); free-tier sleep (staging only).

## Tasks

One PR, Risk: high: the Lead reviews on the Opus tier, the proxy session audits (`PASS` or `FIX`), and Leo taps Merge himself. Merge hold: CI is red on every PR because of the npm audit advisory GHSA-fc5q-39xc-vjpf (picomatch); no merge until a fix lands and CI is green on the exact head.

1. Pure rules (Code): `backoffSeconds(attempts)` per decision 1 and `nextRunAt(cadence, now)` per decision 2 (time passed in, no clock read), exported from the shared index. Files: `packages/shared/src/jobs.ts`, `packages/shared/src/jobs.test.ts`, `packages/shared/src/index.ts`. Check: table tests for each attempt and each cadence form, an unknown cadence gives a typed error; `npm test -w packages/shared` passes.
2. Repositories (Code): `JobsRepository` (enqueue with dedupe, claim with SKIP LOCKED, fenced heartbeat, checkpoint, complete, retry, fail, release, reclaim stale) and `JobScheduleRepository` (due rows with SKIP LOCKED, advance). The only SQL on `jobs` and `job_schedule`. Files: `apps/api/src/jobs/jobs.repository.ts`, `apps/api/src/jobs/job-schedule.repository.ts`, `apps/api/src/jobs/jobs.repository.int.spec.ts`. Check: dedupe returns the same id; a Done key accepts a new job; a null key never dedupes; a stale `row_version` write changes zero rows.
3. Worker and scheduler (Code): `JobWorkerService` (poll, handler registry, heartbeat, retry or `Failed` with `ErrorLogWriter`, reclaim, shutdown release), `JobSchedulerService`, `JobsModule` wired in `AppModule`, the test job type registered only in tests. Files: `apps/api/src/jobs/` (service, module, registry, specs), `apps/api/src/app.module.ts`. Check: the `test:db` cases listed under Success, including two workers on one queue and two schedulers on one schedule row.
4. Switch and shutdown (Code): `JOBS_WORKER_ENABLED` (`on` or `off`, default `off`, refused if any other value) in the startup config; `enableShutdownHooks()` in `main.ts`. Files: `apps/api/src/startup/load-config.ts`, `apps/api/src/startup/load-config.spec.ts`, `apps/api/src/main.ts`, `.env.example`, `packages/shared/src/config-rules.ts`, `packages/shared/src/config-rules.test.ts` (only if the startup rule lives there). Check: off means no poller starts (test); a bad value refuses start with the name, never the value; a shutdown during a job releases it with its cursor (test).
5. Docs (Code): ARCHITECTURE §10.1 note that the new stack uses this design (one paragraph, links this plan); PROJECT-STATE and CHANGELOG lines; this plan's Status. Files: `docs/ARCHITECTURE.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, `docs/plan-fs-13.md`. Check: the links resolve; no other doc changes.

Commits: one per task, each starting `FS-13:`; the plan commit is `FS-13: plan (awaiting approval)`. Per D083, Code checks this plan against the request first; each phase 2 result carries `Plan check: N of N request items covered` (request items: 1 worker design first with options (a), (b), (c) and their trade-offs, paid choices left to Leo; 2 claim in a short transaction, work outside it; 3 lease and heartbeat; 4 back-off and attempt cap from the documents or asked; 5 cursor resume; 6 scheduler with no double enqueue; 7 shutdown; 8 free-tier sleep; 9 dedupe by type and key; 10 retry then `Failed` with `error_log`; 11 no lock across email or file calls; 12 test job type only, scope and out of scope kept, no schema change or dependency; 13 checks per PR, `test:db` concurrency cases, red check named, report of at most 10 lines; so N = 13).

Model plan: build opus (sensitive file .env.example; queue and lock code); review opus (hard stop: risk path .env.example, Risk: high); fix opus, opus on a second attempt

## Tests

- Jest in `packages/shared` and `apps/api` (`npm test`); database integration specs (`npm run test:db`, needs `TEST_DATABASE_URL`; CI has the Postgres 16 service). Concurrency cases use two `PrismaService` clients (two connections) against the same test database: two claimers, two schedulers, crash (handler aborted mid-run, lease expired by setting `updated_at` back) then resume from the cursor, retry to `Failed` with one `error_log` row, and a check that `pg_stat_activity` shows the worker's connection idle (not in a transaction) while the handler runs. No new dependency.
- "Tests pass" means: `npm test` and `npm run test:db` exit 0; `npm run lint`, `npm run typecheck` and `npm run lint:layers` pass; the diff stays within Files in scope. The only expected red check is the npm audit step for GHSA-fc5q-39xc-vjpf (picomatch), reported as such.
- Cannot run in a cloud session without a Postgres service: `test:db` runs in CI. The reviewer runs the suite fresh on the exact head and confirms CI on it (`Request check: N of N`).

## Merge plan

- Branches: `claude/fs-13` for this plan; build branch `claude/fs-13-queue` from updated `main`.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, green CI on that head (merge hold until the picomatch fix), the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Release policy: no deploy.
- Commits: FS-13: <what changed>

Risk: high
CI required: yes
Files in scope: docs/plan-fs-13.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/ARCHITECTURE.md, packages/shared/src/jobs.ts, packages/shared/src/jobs.test.ts, packages/shared/src/index.ts, packages/shared/src/config-rules.ts, packages/shared/src/config-rules.test.ts, apps/api/src/jobs/, apps/api/src/app.module.ts, apps/api/src/main.ts, apps/api/src/startup/load-config.ts, apps/api/src/startup/load-config.spec.ts, .env.example

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repository, labels, skill, issue form, CI workflows | READY | `readiness.py` run on 2026-11-18 |
| Tables `jobs`, `job_schedule`, `error_log` | READY | migrations 0001 and 0004 merged |
| Base FS-09 (UnitOfWork, repositories), FS-04 PR 1 and 2 | READY | merged per PROJECT-STATE |
| Worker design gate | NEEDS SETUP | decisions 1 to 5 need Leo's OK and the proxy OK; blocks the build |
| CI green (npm audit) | BLOCKED | GHSA-fc5q-39xc-vjpf (picomatch), no patched release; blocks the merge only, not build or review |
| Open PR #90 (FS-04 PR 3) | NEEDS SETUP | it changes `apps/api/src/main.ts`, `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` (checked 2026-11-18); build from `main` after #90 merges, or Code merges updated `main` and stops on any conflict outside scope |
| PostgreSQL for `test:db` | READY in CI | Postgres 16 service in the workflow; not available in a cloud session |
| Paid Render background worker | NOT REQUIRED | option (c) is a later decision for Leo |
| Deploy, external APIs, email | NOT REQUIRED | release policy: no deploy; email is FS-17 |

Leo's checklist: (1) confirm or change decisions 1 to 5; (2) reply `APPROVED`; (3) after the verdict, the proxy `PASS` and a green CI (after the picomatch fix), tap Merge.

## Status

APPROVED by lheiiyy on 2026-11-18 (issue #91), with the proxy decisions 1 to 5 confirmed and conditions A to D.

- Status: built on `claude/fs-13` (PR #92), in review. Risk: high: the Lead reviews on Opus, the proxy audits (`PASS` or `FIX`), Leo taps Merge. Merge hold until the picomatch advisory GHSA-fc5q-39xc-vjpf is fixed and CI is green on the exact head.
- Decisions applied: back-off 60 s x 2^(attempts - 1), cap 1 hour (1); cadence `every:<minutes>` (1 to 1440) and `daily:<HH:MM>` Asia/Manila only, anything else skipped and logged once per process (2); option (a), `JOBS_WORKER_ENABLED` default off (3); coalesce while Running accepted, open item in PROJECT-STATE before J-01 (4); lease 5 min, heartbeat 30 s, grace 20 s, poll 10 s, scheduler 60 s as code constants in `apps/api/src/jobs/job-timings.ts` (5).
- Conditions: (A) heartbeat and checkpoint touch `updated_at` and `cursor` only, fenced by id, `Running` and the claimed `row_version`; every state change bumps it; tested at repository and worker level after a reclaim. (B) the stale reclaim that ends `Failed` writes the `error_log` row (`LeaseExpired`, `JOB_FAILED`); tested. (C) `main.ts` carries the same `enableShutdownHooks()` line and comment as PR #90, so merging `main` after #90 adds no second call. (D) built on the sonnet task inline; no escalation was needed.
- Deviation: the build is on the plan branch `claude/fs-13` (PR #92), not a new `claude/fs-13-queue`, so the plan and the code stay in one PR (the loop builds on the plan PR's branch; no stacked PRs).
- Review round 1 fixes (2026-11-18): the `Failed` update and its `error_log` row are now one statement (`JobsRepository.fail` and `reclaimStale`, a data-modifying CTE), so a job is never `Failed` without its row and a reclaim that fails several jobs writes one row each, all or nothing; the flaky heartbeat-fencing test now repeats the expiry until the reclaim really moved the job; a claim in flight when shutdown begins is released, not run; a `complete()` error is no longer a failed attempt (the job stays `Running` for the lease reclaim). `npm test` and `npm run test:db` (21 suites, 224 tests) pass on local PostgreSQL 16.
- Tests (2026-11-18, local PostgreSQL 16): `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass; `npm test` exit 0 (shared 119 pass, api 17 suites 150 tests); `npm run test:db` exit 0 (21 suites, 218 tests, including `jobs.repository.int.spec.ts` and `job-worker.int.spec.ts`).
