# Plan: auth-hardening

Issue #171. Task ID for commits: `FS-AUTH-HARDENING` (every commit, the plan commit included). A follow-up to FS-17 (PRs #165 and #166, outside review), its own slice (not a ROADMAP row), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Leo's decision of 2026-12-14 (AUTH-HARDENING, no schema change) is recorded in the issue. Status documents: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; Code updates them, no new status file. Sources read: the issue, `apps/api/src/auth/password-reset.service.ts`, `password-resets.repository.ts`, `users.repository.ts`, `auth-http.ts`, `password-reset.controller.ts`, API-CONTRACT sections 5 and 12, PROJECT-STATE (FS-17-FOLLOWUP entry).

## Goal

- Problem: the outside review of FS-17 found four real defects in the password reset code: (1) the consume step compares expiry and used-at against `now()`, which is the transaction start, so time spent waiting on a lock is not counted; (2) `requestReset` locks the user row and then the reset rows, while `completeReset` locks the reset row and then the user row, so two parallel calls can deadlock; (3) the unknown-field error names no key (`path: 'unknown'`), and a body that is not an object gives two errors (`$` and one `REQUIRED` per field); (4) `completeReset` checks password strength before the token, so a caller with no valid token can probe the password rule.
- Users: every TDMS user who resets a password (desktop, tablet, phone; no screen changes); Leo as owner.
- Value: a token that expired while a request waited is refused; no deadlock between request and complete; clear errors; the token is judged before the password.
- Scope (one PR, no schema change, no migration, no new dependency, no change to the public route list or PERM ids): the four fixes, tests for each, docs. Decision for item 4 (stated as the request asks): the code changes, not the docs. `completeReset` checks the token first (shape, then known, unused and unexpired, then the user), and only then the password strength rule (FX-002); an invalid token with a weak password therefore answers `INVALID_OR_EXPIRED` on `token`, and a valid token with a weak password still answers the FX-002 codes on `new_password` with the token left usable. `docs/API-CONTRACT.md` already describes this outcome (section 5, routes table), so neither it nor `docs/PERMISSIONS.md` changes; the order is stated in `docs/PROJECT-STATE.md` and in the code comment.
- Out of scope: the public route list, PERM ids, the mail provider, real sends, Render settings, `.github/**`, the loop scripts, dependencies, schema and migrations. Recorded as open items only (task 6): (a) a timing difference that can reveal whether an account exists (mitigated by the rate limit and the CSRF header; fix before FS-33); (b) the rate limiter evicts at 10,000 addresses; (c) `email_log` has no constraint tying `result` to `error_code` (needs a migration, a separate OK from Leo).
- Success: each of the six request items has a named file and test; the acceptance commands exit 0; CI green on the exact head; no file mode 100755 added.
- Risks: authentication code (Risk: high). Changing the lock order must not break single use (two parallel completions still cannot both win) or the 30-minute expiry. Mitigation: the existing `consume` guard (`used_at is null and expires_at > ...`) stays, and an integration test runs two parallel completes and a request against a complete.
- Effort: S to M, one PR, six tasks.

## Tasks

1. Plan file (Lead). Check: `check_plan.py` passes; no secret or real ID. Files: `docs/plan-auth-hardening.md`.
2. Expiry clock (Code, /tdd, request item 1): in `apps/api/src/auth/password-resets.repository.ts`, `consume` uses `clock_timestamp()` for `expires_at > clock_timestamp()` and sets `used_at = clock_timestamp()`; `lockByTokenHash` returns `clock_timestamp() as db_now` (read after the lock is granted), so `resetTokenState` in `completeReset` also sees the real time after a lock wait. `create`, `countRecent` and `isLive` keep `now()` (they take no lock wait that matters; unchanged). Integration test in `password-resets.repository.int.spec.ts`: a reset that expires while a second transaction waits on its row lock is refused by `consume`.
3. Lock order (Code, /tdd, request item 2): one order for both calls, user row first, then reset rows. In `password-reset.service.ts` `completeReset` first reads the reset row without a lock (new repository method `findByTokenHash`, no `for update`) to learn the user id, then `users.lockById`, then `resets.lockByTokenHash` and re-validates (unused, unexpired, same user); an unknown, used or expired token ends as the same `invalid` outcome. `requestReset` already locks the user first; no change there beyond a comment stating the order. Integration test in `password-reset.service.int.spec.ts`: one `requestReset` and one `completeReset` for the same user started together, repeated several times, both finish with no deadlock error; two parallel completes still give exactly one success.
4. Request body errors (Code, /tdd, request item 3): in `apps/api/src/auth/auth-http.ts` `textFields`, an unknown key gives `path: <the key>`, `code: 'UNKNOWN_FIELD'`, message `Unknown field.` (the key name is the caller's own text and is capped at 100 characters in the error; no value is ever echoed); a body that is not an object gives one error (`path: '$'`, `TYPE`, `Must be an object.`) and returns before the per-field checks. Unit tests in `auth-http.spec.ts`: array, null, string and number bodies give exactly one error; an unknown key is named; a long key is capped; missing fields still give `REQUIRED`. This function also serves sign-in and change-password, so their HTTP specs are rerun and updated only where they assert the old `unknown` path.
5. Token before password (Code, /tdd, request item 4): in `completeReset` remove the early `checkPassword(newPassword, false)` call. After the token and the user are validated inside the transaction, `authRules.checkPassword(replacement, same)` runs as it does today (it already covers the weak case with the token left usable, because the outcome `weak` rolls nothing forward). Only the order changes; the new password is still never logged. Integration tests in `password-reset.service.int.spec.ts` and `password-reset.http.int.spec.ts`: invalid token with a weak password gives `INVALID_OR_EXPIRED` on `token`; valid token with a weak password gives the FX-002 codes on `new_password` and the token still completes afterwards with a good password.
6. Docs (Code, request item 6): `docs/PROJECT-STATE.md` (an AUTH-HARDENING entry with the three open items (a) to (c) above), `docs/CHANGELOG.md`, and the Status section of this plan. Check: only the files in scope change.

Model plan: build sonnet; review opus (hard stop: risk path apps/api/src/auth/password-reset.service.ts); fix opus (sensitive auth files)

Per D083, Code checks this plan against the request first; the phase 2 result carries `Plan check: N of N request items covered`. Request items (N = 6): 1 `clock_timestamp()` in consume and the lock read (task 2); 2 one lock order for request and complete (task 3); 3 unknown-field key named and one error for a non-object body (task 4); 4 token checked before the password rule, choice stated above (task 5); 5 tests for each fix (tasks 2 to 5); 6 docs: PROJECT-STATE open items, CHANGELOG, this plan (task 6). The Lead's verdict carries `Request check: N of N items done`.

## Tests

- Node test runner via `npm test` (workspaces `apps/api` and `packages/shared`): new unit tests for `textFields`; integration tests (`npm run test:db`, Postgres 16) for the clock, the lock order and the token-before-password order. No network, no real send.
- "Tests pass" means: `npm ci`, `npm test`, `npm run test:db`, `npm run lint`, `npm run lint:layers`, `npm run check:deps` and `npm run build` exit 0, CI is green on the exact head, and `git diff origin/main` stays inside Files in scope.
- Cannot run in a cloud session: `npm run test:db` needs `TEST_DATABASE_URL`; CI runs it with its Postgres 16 service (Code runs it locally when a database is reachable and says so).

## Merge plan

- Branches: `claude/auth-hardening` for this plan; build branch `claude/auth-hardening-build` from updated `main`. One PR, no stacked PRs.
- Method: merge commit. Conditions: the Lead's APPROVED verdict (opus review) on the exact head with `Request check: N of N`, CI green on that head, then Leo's own Merge tap after the owner proxy audit (`PASS`) (D084; Risk: high, Code never merges).
- Release policy: no deploy.
- Commits: FS-AUTH-HARDENING: <what changed>

Risk: high
CI required: yes
Files in scope: apps/api/src/auth/, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-auth-hardening.md

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repo access, labels, skill, issue form | READY | readiness.py: all present |
| CI (GitHub Actions, 3 workflows) | READY | found by readiness.py |
| Merge method | READY | merge commits allowed |
| Open PRs touching the same files | READY | 0 open |
| New dependency or external service | NOT REQUIRED | none |
| Schema or migration | NOT REQUIRED | none (Leo's decision of 2026-12-14) |
| Database for `test:db` | READY | CI Postgres 16 service; not runnable in a cloud session (UNVERIFIED there) |
| Rulesets | UNVERIFIED | not readable on a private free plan |
| Branch protection | NOT REQUIRED | the loop merge gate is the check |

Leo's steps: reply `APPROVED`; after the opus review and the proxy audit, tap Merge yourself. No hand step after the merge.

APPROVED by Leo (delegate) on 2026-12-16

## Status

Built on `claude/auth-hardening` (one PR, #172). Tasks 2 to 6 done. Decisions: item 4 changed in code (token before password). Deviation: `lockByTokenHash` reads `clock_timestamp()` in an outer select over the `for update` subquery, because a plain `clock_timestamp()` beside `for update` is evaluated before the lock wait (found by the integration test). Tests: see the PR body.
