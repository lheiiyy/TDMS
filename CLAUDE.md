# TDMS - rules for Claude Code

Training and Development Management System, Figaro Culinary Group (T&D, HRAD). Full stack from 2026-11-06 (accepted, D079/D080, PR #32): NestJS + PostgreSQL + React (Vite). Apps Script and Sheets are dropped; the old code is archived, never deleted.

Map: STATUS = `docs/PROJECT-STATE.md` · PLAN = `docs/PLAN.md` (platform phases FS-xx) and `docs/ROADMAP.md` (business modules PH-9..PH-17) · adr = `docs/DECISIONS.md` and `docs/adr/` · index = `docs/README.md`

## Stack (ADR-0002)

TypeScript. `apps/api` NestJS (REST `/api/v1`, same envelope and error codes as API-CONTRACT), PostgreSQL 16 with plain SQL migrations in `db/migrations` (in-repo runner `tools/migrate.mjs`; Prisma 7.10.1 is the query client only, D081), `apps/web` React + Vite + Tailwind (mobile first, responsive on desktop, tablet and phone), `packages/shared` for pure rules and types. FS-02 scaffolded the npm workspaces `packages/shared`, `apps/api` (NestJS 12, ESM; `GET /health`) and `apps/web` (React, Vite, Tailwind hello page); nothing else of the stack is built yet. `npm test` runs the archived Apps Script suite (`npm run test:legacy`), the dependency check and every workspace test; CI (with a Postgres 16 service) runs `npm ci`, lint, typecheck, build, `npm test`, `npm run test:db` (integration tests; needs `TEST_DATABASE_URL`, see `.env.example` and `docker-compose.yml`), `npm audit` and a check of the compose file. The Apps Script code is archived in `archive/apps-script/` (FS-01; recovery point: branch `archive/apps-script-final`). No secrets, tokens, `.env` files or real IDs in git; only the root `.env.example`. A new dependency is a scope change and needs Leo's OK: the approved list, with exact pins, is `tools/approved-dependencies.json`, enforced by `npm run check:deps`.

## Working with Leo

- Leo owns the project and approves every structural change, scoring rule and deploy. Plan -> Leo's OK (one per slice, see Batch approval) -> build -> Leo reviews every PR -> deploy.
- Reply in Taglish. Write docs, specs and UI text in plain formal English.
- Leo is learning Git: create the branch, commit and open the PR for him, and explain in one line what changed. Never push to `main`. Merge a PR only as D073 and D084 allow: a Risk: normal PR by the loop after its gates (see Batch approval per slice); a Risk: high PR only when Leo taps Merge himself.
- Never write to a live legacy sheet (SVMI, TL Monitoring, CAPAR, PMS). Import from copies.
- Never commit credentials, tokens, `.clasp.json`, or spreadsheet/Drive/script IDs.
- Deploy to live only when Leo says so, after a dated live backup (`node tools/deploy.js live --live --backup-date yyyy-mm-dd`; the date is a reminder, not proof of a backup).
- RETIRED by D079: do not use clasp or push to any Apps Script project. The rule below is kept for history. clasp (Apps Script API) is allowed on DEV and TEST only (D078), never on LIVE. Conditions: a clean working tree; Leo approves each push; a new version before a deployment is updated; report only whether a script ID is present, the version and the commit hash. Never: access LIVE; put a LIVE script ID in the repository; create new deployments; put credentials in chat, a commit or a log; push to `main` or merge by clasp.
- No real employee data in any environment before the personal-data gate (FS-33, `docs/PLAN.md` §13); G-08 and G-09 (DECISION-GATE) are resolved before FS-21. Development and staging never hold real personal data. (Replaces the old "slice 2-006 and G-09" rule.)

## Batch approval per slice

One approved plan covers one whole slice: a single ROADMAP row (`<phase>-<nnn>`, one task packet, ROADMAP R-05) with every part named in its task text. Slices are never grouped unless Leo asks. A task that is not a ROADMAP row (a fix, a docs task, a spike follow-up) is its own slice and needs its own plan and OK.

- At the start of a slice, write the plan with the template in `docs/HANDOFF-MODEL.md` §3A and wait for Leo's OK. After the OK, do the slice's tasks in order, with the planned commits and PRs, and do not ask again. A slice whose "Blocked by" item is open is not planned: report `BLOCKED — REASON — DECISION REQUIRED`.
- Inside a slice nothing else changes: Leo reviews every PR; never merge outside D073 and D084 (Risk: high only by Leo's own Merge tap); never push to `main`; the stop rule applies, and any BLOCKED item stops the slice.
- Needs a separate OK from Leo, at the time, even inside an approved slice: a schema change beyond the packet; a scoring or calculation rule; a permission or scope change; security impact; a cross-module change; anything touching LIVE; any decision listed in `docs/DECISION-GATE.md`; any push or deploy to an Apps Script project.
- Scope change (a task added or dropped; a file in another module or layer, or config, schema, permissions or manifest; a new dependency; a change to API, schema, permission or calculation): stop, say what changed and why, re-plan, and continue only after Leo's OK. Commits already made stay on the branch.
- Builder merges (D073, amended by D084; `merge_phrase` is null, so no per-PR phrase is needed): a Risk: normal PR is merged by Code after the Lead's APPROVED verdict on the exact head, CI green, PR mergeable and every `loop_gh.py merge` gate, then merge commit (not squash); delete the branch; pull `main`; report the merge commit hash. Before that merge Code also confirms the D083 lines: its own phase 2 result carries `Plan check: N of N` and the Lead's verdict on the exact head carries `Request check: N of N`; if either is missing or short, Code posts a CONTINUE question and does not merge (this check is by instruction only; `merge` does not enforce it). A Risk: high PR is never merged by the builder: Leo taps Merge himself. Leo's Claude proxy session audits and may post APPROVED, REVISE or CONTINUE; it never merges. Never merge a PR touching the LIVE deploy or the live manifest without a dated backup. Never push to `main` directly. Leo restores the phrase by setting `merge_phrase` back to `"OK i-merge #{n}"`.
- Where the plan splits a slice into several PRs, stop after each PR until Leo merges it, then branch the next from updated `main`. No stacked PRs.
- End of slice: report in at most 10 lines (slice ID, PR link(s), files changed, commits, `npm test` result, deviations from the plan, open issues, next slice). `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` are updated inside the slice. Status documents (same PR as the change): the slice's row in the Slice status table of `docs/PROJECT-STATE.md`, its PROJECT-STATE paragraph, the "Recently merged" and "Next slices" paragraphs at the top of `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, and `docs/PLAN.md` §15 when the slice closes or opens an open item. A slice split into several PRs updates its row in each PR (for example "PR 1 of 2 merged").

## Read order

`CLAUDE.md` -> `docs/PROJECT-STATE.md` -> the docs the task names -> affected source -> relevant tests. Nothing else. Task packets use the template in `docs/HANDOFF-MODEL.md`.

## Token saving (Leo, 2026-12-05)

- Code graph. At the start of a slice, if the shell can reach pip, run `pip install --break-system-packages graphifyy`, then `graphify update .` (AST only: never semantic extraction, never an API key, never commit the output; `graphify-out/` is git-ignored). Then use `graphify query "<question>"`, `graphify explain "<node>"` or `graphify path "<A>" "<B>"` to find files before opening them. A graph answer is a lead, not evidence: read the real file before editing it or citing it in a result. About 8 percent of the edges are inferred and the graph can be stale: compare `Built from commit` with `git rev-parse HEAD` and re-run `graphify update .`. If pip or the install is refused, skip it and say so in one line of the result; the slice is never blocked by it.
- Compact style. Short status lines, no recap and no filler are for working messages only. Plan text, PR text, docs, UI text and every line the loop scripts parse (`Plan check`, `Request check`, `Model`, `Why`, `Reviewed head`, `VERDICT`, `Unchecked`) stay in full plain formal English, as the rules above already require.
- Superpowers. The superpowers skills are used in the loop, as Leo decided on 2026-12-05. They are the repository copies in `.claude/skills/` (source and licence in `SUPERPOWERS-SOURCE.md`): `test-driven-development`, `systematic-debugging`, `verification-before-completion`, `requesting-code-review`, `receiving-code-review`, `dispatching-parallel-agents`, `subagent-driven-development`, `brainstorming`, `writing-plans`, `executing-plans`, `writing-skills`. Not copied: `diagnosing-superpowers` (it files an issue in a third-party repository and can bundle session transcripts), `finishing-a-development-branch` (its merge and PR options conflict with D073 and D084), `using-git-worktrees` (a cloud run already has its branch), `using-superpowers` (it forces a skill call before every reply and costs the most tokens), so `using-superpowers` is not used. They bind only where they do not conflict with this file: on any conflict, CLAUDE.md and the loop rules win. One approved plan and one OK per slice; the plan template of `docs/HANDOFF-MODEL.md` §3A is the planning step (a separate brainstorming round with questions to Leo does not replace it and never adds a question); no stacked PRs; the stop rule and the BLOCKED rule stay; every line the loop scripts parse keeps its required form. Use them where they help the build and the review: `test-driven-development` and `systematic-debugging` while building, `verification-before-completion` before posting READY, `requesting-code-review` for the Lead's review. Planning and brainstorming skills are not used to widen scope. Leo may change this again.
- Report. The phase 2 result states whether the graph install worked, how many times a graph answer replaced opening files, any graph answer that turned out wrong, and in one line which superpowers skills were used.

## Authority

Handover > Plan Audit > baseline docs (`docs/`) > prototype. `DATA-MODEL.md` is the schema authority; `lheiiyy/TddProjectai` is reference only. Do not invent requirements. `docs/archive/` is superseded.

## Layers (new stack; PLAN §1, enforced by `npm run lint:layers` and the ESLint rules for `packages/shared`)

React UI -> web API client -> HTTP `/api/v1` -> Nest controller (authentication and permission guards, validation, envelope) -> services -> pure rules (`packages/shared`) / repositories / adapters (Mail, FileStore, Clock, Ids). A layer calls only the layers below it; nothing calls upward. Only repositories touch the database driver. Rules do no I/O and do not read the clock. Every endpoint carries a PERM id, with these exceptions: `GET /health` is public, returns `{"status":"ok"}` only (no version, commit or database information); `GET /ready` is public (readiness only); `POST /api/v1/auth/sign-in` is public by nature (a person cannot hold a session before signing in; Leo approved it on issue #103, FS-14 decision 3). The FS-18 PERM test must list all three. Any other public endpoint needs Leo's OK. Audit rows are written in the same transaction as the change.

## Legacy layers (Apps Script; archived in `archive/apps-script/` by FS-01, read-only history; ARCHITECTURE §0.2, enforced by `archive/apps-script/tests/arch`, run with `npm run test:legacy`)

UI -> `api.js` -> `tdmsApi` pipeline -> services -> rules (pure) / repository / platform adapters. A layer calls only the layers below it; nothing calls upward.

| Layer | May call | Must not call |
| --- | --- | --- |
| UI | `api.js` only | any server function except via `api.js`; any rule |
| `api.js` | `google.script.run` -> `tdmsApi` only | business logic |
| Pipeline (`api/`) | session, permission, settings, services, audit | repository directly |
| Services | rules, repository, other services' public API, platform adapters | another service's repository; `SpreadsheetApp`; `DriveApp` |
| Core (`core/`) | rules (one way), other core files | services, repository, UI, platform adapters (a core helper takes the port as an argument, ARC-15); only `core/env` may use `PropertiesService` |
| Rules | other rules, plain data | any I/O, `Date.now`, global state, anything in `core/` (ARC-14) |
| Repository | platform adapters (lock, cache), props via `core/env`, `SpreadsheetApp` | services, rules |
| Platform adapters | the Google service they wrap | everything else |

`SpreadsheetApp` only in `repository/`; `DriveApp` only in FileStore/Backup adapters; `MailApp`/`GmailApp` only in Mail; `UrlFetchApp` only in Http; `PropertiesService` only in `core/env`; `Date`/`Utilities.getUuid` only in Clock/Ids. No I/O at file load.

## Skills

`/plan` before any slice -> wait for Leo's OK -> `/execute-plan` -> `/verify-before-complete`. `/tdd` for pure logic (rules, core). `/review` before a PR, `/ship-check` before a release (`npm run ship-check` runs the repository checks of the FS-40 checklist group A), `/handoff` at the end of a session. `/one-shot` only for the slices marked "One-shot OK" in `docs/PLAN.md` §9 (never for schema, authentication, permissions, personal data, deploy, imports or calculation rules); everything else uses `/plan` then `/execute-plan`. Use `tdms-module-planning` before any new module.

## Stop rule

On a missing or conflicting rule, unclear data owner, undefined permission or scope, schema change beyond the packet, possible history corruption, security impact, cross-module change, or unclear calculation: stop and report `BLOCKED — REASON — DECISION REQUIRED`. Do not guess or widen scope.

## Autopilot loop (github-loop)

Issues made with the Autopilot form run through the github-loop skill (`.claude/skills/github-loop/`, settings `.github/github-loop.json`): Lead plans, Leo replies `APPROVED`, Code builds on a `claude/` branch, Lead reviews. Every rule above still holds: Leo's OK per slice, no push to `main`, merge commit only, and a merge by Code only for Risk: normal after the Lead's APPROVED verdict on the exact head, green CI, every `merge` gate and the D083 lines (`Plan check` and `Request check`, N of N; otherwise a CONTINUE question and no merge), with no owner phrase (D073 amended by D084). Risk: high waits for Leo's own Merge tap. A change to authentication, permissions, migrations, scoring, `config/` or an authority document is Risk: high and Opus-reviewed. Commits cite the task ID (`TDMS-`, `FS-` or `LOOP-`).

Cross-audit (D083): the Lead and Code check each other on every slice.
1. Code checks the Lead's plan before building: compare the approved plan with the issue request item by item. If the plan misses, adds or contradicts an item, do not build; post a CONTINUE question naming the item. Every phase 2 result carries one line `Plan check: N of N request items covered`.
2. The Lead checks Code's result in every verdict: run the PR's tests fresh; confirm CI is green on the exact head (no `VERDICT: APPROVED` while a check is pending or failing: wait or request changes); list each request item and the file where it is done. The verdict carries one line `Request check: N of N items done`.
3. Code checks the Lead's verdict before merging: the verdict must name the exact head and carry the `Request check` line with N of N. If not, post a CONTINUE question to the Lead instead of merging.
4. Risk: high: before Leo's own Merge tap, Leo's Claude proxy session (Opus) does an independent audit of the PR and posts `PASS` or `FIX` on the issue.

## Definition of done and commits

Implementation complete · relevant tests pass (`npm test`, and `npm run test:db` when the database is touched) · server-side authorization verified · validation and errors handled · docs updated · no unrelated files changed · `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` updated · every status document kept in step in the same PR as the change: the slice's row in the Slice status table, its PROJECT-STATE paragraph, the "Recently merged" and "Next slices" paragraphs at the top of `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, and `docs/PLAN.md` §15 when it closes or opens an open item (a multi-PR slice updates its row in each PR; the Lead's review checks this). One commit per slice milestone listed in the approved plan, citing the task ID and RULE/PERM ids; feature branches only.
