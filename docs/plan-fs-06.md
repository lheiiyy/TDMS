# Plan: fs-06

Issue #51. Task ID for commits: `FS-06` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-06), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /tdd (tests first).

## Goal

Port the pure kernel to TypeScript in `packages/shared/src/`, with results identical to the archived JS version in `archive/apps-script/` (read only; slices 1-001 and 1-002; PLAN migration table rows 103-104): dates (`src/rules/dates.js`), errors (`src/core/errors.js`), validate (`src/core/validate.js`) and envelope (`src/core/envelope.js`). Same codes, messages and shapes as API-CONTRACT §4 and the archived version. The kernel does no I/O and does not read the clock; the existing ESLint rule block for `packages/shared/src/**/*.ts` and `npm run lint:layers` enforce this, so no lint config change is planned (if one turns out to be missing, Code stops and asks: scope change).

Out of scope (request): ports and fakes (FS-07 and later), the ID kernel (FS-07), `apps/`, `db/`, schema, `config/`, any new dependency, the archived code (read only). Assumption: `packages/shared/src/index.ts` keeps the FS-02 `HealthResponse` export and gains re-exports of the four kernel modules.

## Tasks

1. **Tests first for dates** (Code). Port `archive/apps-script/tests/rules/dates.test.js` to `packages/shared/src/dates.test.ts` with the same inputs and outputs: the Juan Luna Handover vectors (RULE-082) and the 1900 to 2100 day-by-day oracle (platform `Date` is used in the test only). Run it: it fails (no module). Files: `packages/shared/src/dates.test.ts`. Check: red for the right reason.
2. **Port dates** (Code): `packages/shared/src/dates.ts`, same 14 functions (`isValidDate`, `weekday`, `addDays`, `daysBetween`, `startOfMonth`, `endOfMonth`, `firstWeekdayOnOrAfter`, `firstThursdayOnOrAfter`, `isWorkingDay`, `addWorkingDays`, `businessDate`, `isValidTimestamp`, `timestampToMs`, `msToTimestamp`). Pure: no `Date`, no clock; working weekdays and the holiday check stay inputs (CFG-108, CFG-020). Check: task 1 tests green.
3. **Tests, then port, for errors** (Code): `errors.test.ts` ported from `tests/core/errors.test.js`, then `errors.ts` (`AppError`, `make`, `fromThrown`, one factory per API-CONTRACT §4 code). Files: `packages/shared/src/errors.ts`, `errors.test.ts`. Check: green.
4. **Tests, then port, for validate** (Code): `validate.test.ts` from `tests/core/validate.test.js`, then `validate.ts` (`run`, `toError`, `MAX_TEXT`). Files: `packages/shared/src/validate.ts`, `validate.test.ts`. Check: green.
5. **Tests, then port, for envelope** (Code): `envelope.test.ts` from `tests/core/envelope.test.js`, then `envelope.ts` (`API_VERSION`, `ERROR_CODES`, `FIELD_CODES`, `DEFAULT_MESSAGES`, `validateRequest`, `success`, `failure`, `fromError`), message guard and details filtering unchanged. Files: `packages/shared/src/envelope.ts`, `envelope.test.ts`. Check: green.
6. **Export and docs** (Code): re-export the four modules from `packages/shared/src/index.ts`; update `docs/PROJECT-STATE.md` (one FS-06 line) and `docs/CHANGELOG.md` (next free entry, v0.51 if v0.50 is still the last). Files: `packages/shared/src/index.ts`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: `npm test` exits 0; `npm run lint`, `npm run typecheck` and `npm run lint:layers` pass.

One commit per task, each starting `FS-06:` and citing the RULE ids it covers (RULE-082 for task 2; API-CONTRACT §4 for tasks 3 to 5). Per D083, Code checks this plan against the request before building, and the result carries `Plan check: N of N request items covered` (request items: 1 vectors and oracle identical; 2 errors, validate and envelope keep codes, messages and shapes; 3 no I/O and no clock, enforced by the existing lint; 4 out-of-scope list; 5 diff limited to the files in scope).

Model plan: build sonnet (pure logic, tests first); review sonnet (Risk: normal; the Lead runs the oracle fresh); fix sonnet, opus on a second attempt

## Tests

- Ported `node:test` suites in `packages/shared/src/*.test.ts` (the existing `npm test -w packages/shared` runs `tsc` then `node --test`); no new dependency.
- "Tests pass" means: Juan Luna vectors and the full 1900 to 2100 oracle equal the archived outputs; every API-CONTRACT §4 code, message and field shape matches; `npm test` exits 0 (legacy suite, dependency check, workspaces), plus `npm run lint`, `npm run typecheck` and `npm run lint:layers`. `test:db` is not touched (no database).
- Reviewer: run the TS suite and the archived suite fresh on the head; `git diff origin/main...HEAD --stat` lists only files in scope; CI green on the exact head.
- Cannot run in a cloud session: none.

## Merge plan

- Branch: `claude/fs-06`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge. Merge only after the Lead's approved verdict on the exact head with `Request check: N of N items done`, green checks, and Leo's `OK i-merge #N` naming the PR.
- Release policy: no deploy
- Risk: normal
- CI required: yes
- Files in scope: packages/shared/, docs/plan-fs-06.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md
- Commits: `FS-06: <task> ...`

Readiness: repository, labels, CI, Node 22 and merge commits READY; database, hosting, connectors, external APIs and costs NOT REQUIRED (pure TypeScript, no new dependency). Owner checklist: reply `APPROVED` on issue #51.

## Status

Plan written 2026-11-13 by the Lead. Built 2026-11-13: tasks 3 and 5 share one commit (errors and envelope used to import each other; the shared constants now live in `codes.ts`); tests 64 pass in `packages/shared`.

APPROVED by lheiiyy on 2026-11-13
