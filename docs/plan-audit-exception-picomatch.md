# Plan: audit-exception-picomatch

Issue #95. Task ID for commits: `FS-04` with advisory `GHSA-fc5q-39xc-vjpf`. A fix slice, not a ROADMAP row: Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

End the merge hold caused by the red CI step "Audit all dependencies (high or critical fails)". Leo decided on 2026-11-18 to allow one narrow, dated exception: GHSA-fc5q-39xc-vjpf (picomatch <= 4.0.7, high, ReDoS, no patched release). picomatch reaches the repo only through dev tools (jest, vitest, vite, @nestjs/cli, dependency-cruiser); `npm audit --omit=dev` finds 0 on main (checked 2026-11-18 with `--package-lock-only`: 0 total). The full audit shows 47 high package rows, all traced through `via` chains to that one advisory, plus moderate advisories (minimatch GHSA-g3hv-75wg-m249, glob GHSA-3g3m-2fjr-6pw4) that do not fail a high-level gate today and stay that way.

- Users: Leo (owner); Lead and Code tasks reading CI.
- Scope: one plain-Node script, one allowlist file with one entry, its tests and fixtures, one CI step line, `test:tools` in `package.json`, D086, PROJECT-STATE open item, CHANGELOG line.
- Out of scope: any dependency or lockfile change, any other advisory, any other CI step (the production audit step stays exactly as it is), application code, the parked PRs #90, #92, #94.
- Success: CI green on this PR's exact head, with the new step printing the one ignored advisory; every test case in Tests passes.
- Risks: an exception that silently grows or outlives its reason (mitigated: expiry, stale-entry and production-tree checks, D086 rule); the script misjudging npm's package rows (mitigated: it judges advisories, not package rows, see Task 1).

## Tasks

1. **Script** `tools/audit-exceptions.mjs` (plain Node 22, built-ins only, no new dependency). An exported pure function `evaluate({ full, prod, allowlist, today })` does all the judging; a small CLI wrapper runs `npm audit --json` and `npm audit --omit=dev --json` (npm exits non-zero when it finds advisories, so the wrapper reads stdout and does not treat that exit code as the result; an unreadable or non-JSON report fails), reads `tools/audit-exceptions.json`, takes today as the UTC date, prints, and exits. Rules:
   - Collect every advisory object (the `via` entries that are objects) from the full report; the GHSA id comes from its `url`. Judge advisories, not package rows: a package row that is high only through other packages passes when every advisory under it is ignored.
   - Fail (exit 1) on any high or critical advisory not covered by a valid entry. Moderate and lower do not fail (same level as today).
   - An entry is valid through its `expires` date (inclusive, UTC); from the next day it no longer applies and the step fails, naming the entry.
   - Fail if an allowlisted id appears in the production report.
   - Fail if an entry's id is not in the full report any more (stale: remove it).
   - Fail if the allowlist is malformed: not valid JSON, not an array, a missing or empty field (`id`, `package`, `reason`, `decision`, `added`, `expires`), an id not of the `GHSA-xxxx-xxxx-xxxx` form, a date not `yyyy-mm-dd`, an expiry more than 30 days after `added`, or a duplicate id.
   - Print each ignored advisory with its package, reason, decision id and expiry; print each failure on its own line. Print no environment values.
   Check: `node tools/audit-exceptions.mjs` exits 0 on this branch; `eslint tools` and `prettier --check tools` pass.
2. **Allowlist** `tools/audit-exceptions.json`, exactly one entry: `id` GHSA-fc5q-39xc-vjpf, `package` picomatch, `reason` (dev tools only, no patched release, ReDoS), `decision` D086, `added` 2026-11-18, `expires` 2026-12-18. Check: the file has one array element; Task 1's malformed checks accept it.
3. **Tests** `tools/audit-exceptions.test.mjs` with fixture audit JSON in `tools/fixtures/audit/` (no network, `node --test`), calling `evaluate` with a fixed `today`. Cases: ignored advisory passes; another high advisory fails; a critical fails; expired entry fails (day after expiry) while the expiry day itself passes; the same id in the production report fails; stale entry fails; malformed allowlist fails (bad JSON, missing field, bad id, expiry over 30 days, duplicate). Add the file to `test:tools` in `package.json` so `npm test` runs it. Check: `npm run test:tools` shows every case passing.
4. **CI** `.github/workflows/ci.yml`: the step "Audit all dependencies (high or critical fails)" runs `node tools/audit-exceptions.mjs` instead of `npm audit --audit-level=high` (the step name may add "allowlist in tools/audit-exceptions.json"). The step "Audit production dependencies (any advisory fails)" is not touched. Check: `git diff origin/main -- .github/workflows/ci.yml` shows only that step's lines; CI green on the exact head. If the push of this file is refused from the cloud session, stop and report (Leo uploads it); no workaround.
5. **Docs**: `docs/DECISIONS.md` D086 (index row and section): Leo's decision of 2026-11-18; the rule for future exceptions (dev-only, no patched release, one advisory per entry, expiry at most 30 days, Leo's OK each time and for each renewal); the removal step when picomatch ships a fix (update the lockfile in its own approved slice, delete the entry; the stale check then forces this); the "continue from" line moves to D087. `docs/PROJECT-STATE.md` open item: "remove the picomatch exception when a fix ships; expiry 2026-12-18", plus the merge order below. `docs/CHANGELOG.md` one line. Check: `git diff` shows additions only in these three files, apart from the D086 "continue from" line.

Commits: one per task, `FS-04: <what> (GHSA-fc5q-39xc-vjpf)`.

Model plan: build opus; review opus (hard stop: risk path .github/workflows/ci.yml, Risk: high, authority document DECISIONS); fix opus, opus on a second attempt.

## Tests

- `npm test` (now including `tools/audit-exceptions.test.mjs`), `npm run lint`, `npm run typecheck`, `npm run lint:layers` and `npm run check:deps` exit 0.
- `node tools/audit-exceptions.mjs` exits 0 locally after `npm ci` and prints the one ignored advisory.
- CI on the exact head is fully green, including the changed audit step and the unchanged production audit step: this is the proof the exception works. This PR is the only one allowed to merge while the step is red on main, because it is the fix.
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- Cloud limit: `npm audit` needs registry access; if it is blocked in the session, CI is the evidence and the PR says so.

## Merge plan

- Branch: `claude/audit-exception-picomatch`, from `main`.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Commits: `FS-04: add audit exception script (GHSA-fc5q-39xc-vjpf)`; every commit message cites FS-04 and GHSA-fc5q-39xc-vjpf.
- Merge conditions: the Lead's APPROVED verdict on the exact head (Opus) with `Request check: N of N`; Code's phase 2 result with `Plan check: N of N`; CI green on that head; the proxy audit posts `PASS`; Leo taps Merge himself (Risk: high, D084).
- Order with parked PRs: this PR first. Then #90, #92 and #94 one at a time: each merges updated `main` into its branch (merge commit, no rebase) and is re-reviewed on its new head. #90 also changes `ci.yml` (image step): only that file's conflict is resolved, keeping both changes.
- Release policy: no deploy.
- Risk: high
- CI required: yes
- Files in scope: tools/audit-exceptions.mjs, tools/audit-exceptions.json, tools/audit-exceptions.test.mjs, tools/fixtures/audit/, .github/workflows/ci.yml, package.json, docs/DECISIONS.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/plan-audit-exception-picomatch.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repo access, `claude/` branch, PR via REST | READY | readiness.py |
| CI workflows | READY | 2 workflows; Code needs push rights to `.github/workflows/` |
| Push of `ci.yml` from the cloud session | UNVERIFIED | if refused: stop, Leo uploads the file |
| `npm audit` registry access in the session | UNVERIFIED | CI is the evidence if blocked |
| Rulesets | UNVERIFIED | private free plan; `loop_gh.py merge` is the gate |
| New dependency, credentials, hosting, database, migrations, browser tests | NOT REQUIRED | none used |

Owner checklist: reply `APPROVED`; after the Lead's APPROVED verdict and the proxy `PASS`, tap Merge yourself; renew or remove the entry by 2026-12-18.

APPROVED by lheiiyy on 2026-11-18

## Status

Status: built, awaiting review (Risk: high; Leo taps Merge after the Lead's APPROVED verdict and the proxy `PASS`).

Decisions:

- D086 recorded in `docs/DECISIONS.md` (index row and section); new decisions continue from D087.
- The allowlist accepts raw JSON text, so a malformed file is a failure, never a crash; a malformed allowlist is not applied at all, so the picomatch advisory then also fails as uncovered.
- An advisory is keyed by the GHSA id parsed from its `url`; an advisory without a GHSA url is keyed by its url and can never be allowlisted.

Test results observed in the session (Node 22.23.5, npm 10.9.9, after `npm ci`; registry access worked):

- `npm run test:tools`: 55 tests, 55 pass, 0 fail (24 of them in `tools/audit-exceptions.test.mjs`).
- `npm test`: exit 0 (legacy 325 run, 320 pass, 5 skipped, 0 fail; tools 55 pass; loop 20 OK; status 18 pass; workspaces: shared 109 pass, api 142 pass in 15 suites, web 1 pass).
- `npm run lint`, `npm run typecheck`, `npm run lint:layers` and `npm run check:deps`: exit 0.
- `npx prettier --check` on the changed code, JSON, fixture and workflow files: clean. `docs/DECISIONS.md` and this plan were not Prettier-formatted before this change either (docs are outside the `lint` Prettier scope); they are left as they were.
- `node tools/audit-exceptions.mjs`: exit 0, printing `Ignored GHSA-fc5q-39xc-vjpf (picomatch, high): ... Decision D086; expires 2026-12-18.` and `Audit check passed: no high or critical advisory outside the allowlist (1 ignored).`
- CI on the exact head is still the proof for the PR.
