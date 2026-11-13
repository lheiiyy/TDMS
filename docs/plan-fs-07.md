# Plan: fs-07

Issue #55. Task ID for commits: `FS-07` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-07), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /tdd (tests first).

## Goal

- Problem: every record needs a readable, stable ID (DATA-MODEL §2). Without one kernel, each service would format and parse IDs its own way and the year could be hard-coded.
- Users: later services and repositories (FS-10 onward); no screen changes.
- Value: one pure, tested place for the prefix registry, formatting, parsing and overflow errors.
- Scope: pure TypeScript ID kernel in `packages/shared/src/ids.ts` with tests; registry from DATA-MODEL §2 (table plus every per-entity prefix marked †); year from a date; counter width per format; typed overflow error; parse.
- Out of scope: `id_counters` storage, counters and locking (repository layer later), `apps/`, `db/`, schema, config, any new dependency, the archived code.
- Success metrics: the four PLAN FS-07 acceptance items pass; `npm test` exits 0.
- Risks: DATA-MODEL §2 gives no width or year rule for many "prefix-only" entries (for example `BRD-`, `UNF-`, `HIS-`, and the † prefixes). Widths for prefix-only entries are decided on #55 (see the table below).
- Effort: S.

## Architecture

- Component: `packages/shared/src/ids.ts` (pure), re-exported from `index.ts` as `ids`. Uses `dates.ts` (year from a `yyyy-mm-dd` string, via `isValidDate`) and `errors.ts` (`make`). No `Date`, no clock, no I/O.
- Data flow: `format(entity, number, date?)` returns the ID; `parse(id)` returns `{ entity, year, number }`; `registry` is a frozen list of `{ entity, prefix, yearMode, width }`.
- Formats stated in §2: no year with width 6 (`PER`, `EMP`, `FIL`, `RST`, `AUD`) or 4 (`USR`, `LOC`, `DLG`); year with 4 (`BAT`, `TRN`, `TLE`, `CAP`, `SES`) or 6 (`ASM`, `TST`, `CRT`, `VAL`, `VIS`); `TEMP-yy-nnnn` (two-digit year, 4 digits).
- Overflow: a number that does not fit the width raises `make('VALIDATION', ...)` from the FS-06 errors module (no new error code, so API-CONTRACT is unchanged).
- Schema changes: none. Integration points: none. Migration path: none.
- Key decisions: year argument is a date string, never a clock (DATA-MODEL §8, rules do not read the clock); `parse` is strict (exact prefix, exact width, digits only) so format and parse round-trip.

### Widths decided on #55 (Leo's proxy, delegated 2026-11-12)

DATA-MODEL §2 states a width only for the formats listed above. The Handover (higher authority, CLAUDE.md Authority) and expected volume settle the rest. All widths live in the one table `registry` in `ids.ts`; each row has a source, either "stated" or "decided on #55".

| Prefixes | Year | Digits | Source |
| --- | --- | --- | --- |
| `PER`, `EMP`, `FIL`, `RST` | no | 6 | stated (§2) |
| `AUD` | no | 6 | stated (§2, `AUD-000000`) |
| `USR`, `LOC` | no | 4 | stated (§2) |
| `DLG` | no | 4 | stated (§2, `DLG-0000`) |
| `BAT`, `TRN`, `TLE`, `CAP`, `SES` | yes | 4 | stated (§2) |
| `ASM`, `TST`, `CRT`, `VAL`, `VIS` | yes | 6 | stated (§2) |
| `TEMP` | yy (2 digits) | 4 | stated (§2, `TEMP-yy-nnnn`) |
| `UNF`, `MEM` | yes | 4 | stated in Handover §7.10 (`UNF-2026-0001`, `MEM-2026-0001`); decided on #55 for the registry row |
| `HIS` | no | 8 | decided on #55 (one row per changed field across every table; `HIS-00000001`) |
| `BRD`, `REG`, `POS`, `STN`, `PRG`, `LKP`, `CMP` (master and config, prefix named in §2 without a width) | no | 4 | decided on #55 |
| Every other † prefix (logs, joins, transactions: `NTF`, `EML`, `AIL`, `IMP`, `IMR`, `SAT`, `SFA`, `ASG`, `PAL`, `TLX`, `TLO`, `SET`, `HOL`, `RPM`, `ULC`, `SPL`, `SPB`, `SCM`, `TDU`, `MTP` and the rest) | no | 6 | decided on #55 (a wider counter costs nothing; an overflow would stop saves) |

A test lists every entry whose source is "decided on #55", so the decided set is visible and checked. Widths are copied into DATA-MODEL §2 at FS-08 (schema OK); AUD and DLG volume is checked there.

## Tasks

1. Tests first (Code): `packages/shared/src/ids.test.ts` with a round-trip for every registry entry, a test that lists the entries decided on #55, the TEMP format, overflow, bad input to parse, and the prefix-clash test that reads the registry. Run: red because the module is missing. Check: fails for the right reason.
2. Registry and format (Code): `packages/shared/src/ids.ts` with `registry`, `format`, year from date. Check: round-trip and clash tests green.
3. Parse and overflow (Code): `parse`, `IdError` via `make('VALIDATION')`. Check: all of `ids.test.ts` green.
4. Export and docs (Code): `export * as ids` in `packages/shared/src/index.ts`; one FS-07 line in `docs/PROJECT-STATE.md` plus one line under Open: copy the decided widths into DATA-MODEL §2 at FS-08 (schema OK), and check AUD and DLG volume there; next free entry in `docs/CHANGELOG.md`. Check: `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers` pass.

Commits: one per task, each starting `FS-07:`. Per D083, Code checks this plan against the request first and the result carries `Plan check: N of N request items covered` (request items: 1 round-trip for every format; 2 typed overflow error from FS-06 errors; 3 prefix clash test reads the registry; 4 pure, no counters or locking; 5 diff limited to files in scope).

Model plan: build sonnet (pure logic, tests first); review sonnet (Risk: normal); fix sonnet, opus on a second attempt

## Tests

- `node:test` suites run by `npm test -w packages/shared` (`tsc` then `node --test`); no new dependency.
- "Tests pass" means: every registry entry round-trips (year and no year, widths 4 and 6, TEMP-yy-nnnn); overflow raises the typed error; two entries with one prefix fail the clash test; `npm test` exits 0; lint, typecheck and lint:layers pass. `test:db` is not touched.
- Reviewer runs the suite fresh on the head; `git diff origin/main...HEAD --stat` lists only files in scope; CI green on the exact head.
- Cannot run in a cloud session: none.

## Merge plan

- Branch: `claude/fs-07`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge. Merge only after the Lead's approved verdict on the exact head with `Request check: N of N items done`, green checks, and Leo's `OK i-merge #N` naming the PR.
- Release policy: no deploy
- Risk: normal
- CI required: yes
- Files in scope: packages/shared/, docs/plan-fs-07.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md
- Commits: `FS-07: <task> ...`

## Readiness

| Item | Status |
| --- | --- |
| Repository, labels, CI workflows, merge commits, loop skill | READY |
| FS-06 kernel (dates, errors) | READY (merged, on main) |
| Rulesets | UNVERIFIED (private repo on a free plan; no branch protection, `loop_gh.py merge` is the gate) |
| Database, hosting, connectors, external APIs, costs | NOT REQUIRED (pure TypeScript) |
| Widths for prefix-only entries in DATA-MODEL §2 | READY (decided on #55, table above) |

Owner checklist: read the width table, then reply `APPROVED` on issue #55 (or `REVISE: <notes>`).

APPROVED by lheiiyy on 2026-11-13

## Status

Built on branch `claude/fs-07`; T1 to T4 done. `npm test -w packages/shared`: 75 pass, 0 fail. Decisions: widths as in the table above; short year (TEMP) reads back as 20yy; counter starts at 1.
