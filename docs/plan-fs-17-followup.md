# Plan: fs-17-followup

Issue #168. Task ID for commits: `FS-17-FOLLOWUP` (every commit, the plan commit included). A follow-up to FS-17 (PRs #165 and #166), its own slice (not a ROADMAP row), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Status documents: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; Code updates them, no new status file.

## Goal

- Problem: an outside review of the merged FS-17 work (against main at 777bb7a) found two small defects and four points that only need a written decision.
- Users: Leo (owner); operators who read the API logs.
- Value: a lost `Sent` log row becomes visible in the logs without a second mail; the SMTP host message no longer promises IPv6.
- Scope (one PR): (1) `mail-send.handler.ts`: when the `Sent` email_log write fails after a send, the job still ends without a throw (no second send) and one `Logger.warn` is written, in the style of `job-worker.service.ts`, with the job id, the reset record id and the error class only (never the address, the token or the provider text), plus a unit test; (2) `config-rules.ts`: the `MAIL_SMTP_HOST` FORMAT message says "a host name or an IPv4 address", the pattern is not widened, and the matching test asserts the message; (3) `docs/PROJECT-STATE.md` (open items) and `docs/CHANGELOG.md`, one entry each, recording four decisions with no code change (listed in task 4).
- Out of scope: any file under `apps/api/src/auth/`, the rate limiter, the reset repository, real sends, Render settings, a new dependency, a schema change.
- Success: the three request items have a named file and test; the acceptance commands exit 0; CI green on the exact head.
- Risks: the warning could leak the address or provider text (mitigation: only ids and `errorClassOf(e)`, and the test asserts the logged text holds neither the address nor the token); the handler spec file may not exist yet (it is created in `apps/api/src/mail/`, inside scope).
- Effort: S, one PR, four tasks.

## Tasks

1. Plan file (Lead). Check: `check_plan.py` passes; no secret or real ID. Files: `docs/plan-fs-17-followup.md`.
2. Handler warning (Code, /tdd): in `apps/api/src/mail/mail-send.handler.ts` add `private readonly logger = new Logger('MailSend')`; replace `.catch(() => undefined)` after the `Sent` log with a catch that calls `this.logger.warn` once with the job id, the record id and `errorClassOf(e)` (imported as `job-worker.service.ts` does) and does not rethrow. New unit test file `apps/api/src/mail/mail-send.handler.spec.ts`, with fakes for the repositories and a `FakeMail`: the `Sent` log write throws, then `handle` resolves, `FakeMail` holds exactly one message, and one warning was logged that holds neither the address, nor the token, nor the thrown error's message. Check: the new spec and the existing mail specs pass.
3. Host message (Code, /tdd): in `packages/shared/src/config-rules.ts` change the `MAIL_SMTP_HOST` FORMAT text to `must be a host name or an IPv4 address only (no scheme or port).`; leave the pattern as is. In `packages/shared/src/config-rules.test.ts` update the matching case (the `smtp://x:25` case) to assert the new message and add one case that an IPv6 literal such as `[::1]` is still refused. Check: `config-rules.test.ts` passes.
4. Docs (Code): `docs/PROJECT-STATE.md` open items and `docs/CHANGELOG.md`, one entry each, citing this slice, recording as FS-17 open items, with no code change: (a) X-Forwarded-For can be forged only when `TRUSTED_PROXY_HOPS` is set higher than the real proxy count, or the API is reachable without the Render proxy; the default `0` is safe; it stays the host step already in `docs/STAGING.md` (set `1` once the single Render hop is confirmed); (b) a reset can be used or replaced after the handler's liveness check and before the send, so the mailed link is already dead (single-use token checked at completion); accepted, no row lock held across an SMTP send; (c) `PasswordResetsRepository.endEarlierUnused` is used only by its int spec; it is removed, and that spec moved to `endEarlierUnusedIds`, in the next slice that already touches `apps/api/src/auth/`; (d) checked and not a problem: a user name without a password is refused at start (`MAIL_SMTP_USER` and `MAIL_SMTP_PASSWORD` must be set together). Check: only these two docs change under `docs/` besides this plan.

Model plan: build sonnet; review sonnet (score 1: small change in two areas, sonnet is the review floor); fix sonnet, opus on a second attempt

Per D083, Code checks this plan against the request first; the phase 2 result carries `Plan check: N of N request items covered`. Request items (N = 3): 1 handler warning plus unit test (task 2); 2 `MAIL_SMTP_HOST` message plus test, pattern unchanged (task 3); 3 PROJECT-STATE open items and CHANGELOG entry with the four recorded decisions (task 4). The Lead's verdict carries `Request check: N of N items done`.

## Tests

- Node test runner via `npm test` (workspaces `apps/api` and `packages/shared`): the new handler spec and the updated config-rules test; no network, no real send.
- "Tests pass" means: `npm ci`, `npm test`, `npm run test:db`, `npm run lint`, `npm run lint:layers`, `npm run check:deps` and `npm run build` exit 0, CI is green on the exact head, and `git diff origin/main` stays inside Files in scope.
- Cannot run in a cloud session: `npm run test:db` needs `TEST_DATABASE_URL`; CI runs it with its Postgres 16 service.

## Merge plan

- Branches: `claude/fs-17-followup` for this plan; build branch `claude/fs-17-followup-build` from updated `main`. One PR, no stacked PRs.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, CI green on that head, every `loop_gh.py merge` gate (D073, D084; Risk: normal, so Code merges; no owner phrase).
- Release policy: no deploy.
- Commits: FS-17-FOLLOWUP: <what changed>

Risk: normal
CI required: yes
Files in scope: apps/api/src/mail/, packages/shared/src/config-rules.ts, packages/shared/src/config-rules.test.ts, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-fs-17-followup.md

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repo access, labels, skill, issue form | READY | readiness.py: all present |
| CI (GitHub Actions, 3 workflows) | READY | found by readiness.py |
| Merge method | READY | merge commits allowed |
| Open PRs touching the same files | READY | 0 open |
| New dependency or external service | NOT REQUIRED | none |
| Database for `test:db` | READY | CI Postgres 16 service; not runnable locally (UNVERIFIED there) |
| Rulesets | UNVERIFIED | not readable on a private free plan |
| Branch protection | NOT REQUIRED | the loop merge gate is the check |

Leo's steps: reply `APPROVED`. No hand step after the merge; the host steps for `TRUSTED_PROXY_HOPS` stay in `docs/STAGING.md`.

APPROVED by Leo (delegate) on 2026-12-16

## Status

Built on `claude/fs-17-followup` (PR #170). Tasks 2 to 4 done. Decisions: the spec swaps `Logger.prototype.warn` by hand (no `@jest/globals` import, which is not an approved dependency). Tests: `npm test` exit 0 (shared 193 pass, api 294 pass); lint, lint:layers, check:deps and build exit 0; `test:db` runs in CI only.
