# Plan: loop-token-01

Issue #132. Task ID for commits: `LOOP-TOKEN-01` (every commit, including the plan commit). A loop-process slice, not a ROADMAP row, so it is its own slice; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice).

## Goal

Save tokens in the loop. Add one section "Token saving (Leo, 2026-12-05)" to `CLAUDE.md`, after "Read order", covering four rules: (1) use a graphify code graph (AST only, no API key, never committed) to find files before opening them, treating a graph answer as a lead and not as evidence; (2) compact working style for working messages only, with the plan, PR text, docs, UI text and every script-parsed line (`Plan check`, `Request check`, `Model`, `Why`, `Reviewed head`, `VERDICT`, `Unchecked`) kept in full plain formal English; (3) the superpowers skill set is used in the loop, starting with `using-superpowers`, as Leo decided on 2026-12-05 (item 4 revised by Leo's REVISE comment): on any conflict CLAUDE.md and the loop rules win (one approved plan and one OK per slice; the `docs/HANDOFF-MODEL.md` §3A plan template is the planning step, and a separate brainstorming round never replaces it or adds a question to Leo; no stacked PRs; the stop rule and BLOCKED rule stay; every script-parsed line keeps its required form); the skills are used where they help (`test-driven-development` and `systematic-debugging` while building, `verification-before-completion` before posting READY, `requesting-code-review` for the Lead's review) and planning and brainstorming skills are not used to widen scope; Leo may change this again; (4) the phase 2 result reports whether the graph install worked, how many times a graph answer replaced opening files, any wrong graph answer, and in one line which superpowers skills were used. Add `graphify-out/` to `.gitignore`.

Out of scope: committing `graphify-out/` or any generated graph, semantic extraction of docs, git hooks, an MCP server, `package.json`, the lockfile, `tools/approved-dependencies.json` (graphifyy is an agent tool, not a repository dependency), `.github/`, `apps/`, `db/`, the loop scripts. Risk note: the rules bind Code and the Lead by instruction only; no script enforces them.

## Tasks

1. **Code adds the section to `CLAUDE.md`** after "Read order" (request items 1, 3, 4, 5). Graph rule: at the start of a slice, if the shell can reach pip, run `pip install --break-system-packages graphifyy` then `graphify update .`; then use `graphify query "<question>"`, `graphify explain "<node>"` or `graphify path "<A>" "<B>"` to find files before opening them. A graph answer is a lead, not evidence: read the real file before editing it or citing it in a result; about 8 percent of the edges are inferred and the graph can be stale, so compare `Built from commit` with `git rev-parse HEAD` and re-run `graphify update .`. If pip or the install is refused, skip it and say so in one line of the result; the slice is never blocked by it. Style rule, the revised superpowers rule (used in the loop, CLAUDE.md and loop rules win on conflict, Leo may change it) and the report rule (including the one line naming the superpowers skills used) as in Goal. Check also: the new section contains `using-superpowers`, `test-driven-development`, `verification-before-completion` and `requesting-code-review`. Files: `CLAUDE.md`. Check: one new section, no other hunk; `grep -c "graphify" CLAUDE.md` is at least 4; the seven script-parsed names appear in the style rule.
2. **Code adds `graphify-out/` to `.gitignore`** (request item 2). Files: `.gitignore`. Check: `git check-ignore graphify-out/x` exits 0.
3. **Code updates `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`** (request item 6): one LOOP-TOKEN-01 line in the style of the latest loop lines, merged status left for Leo's Merge; one CHANGELOG entry at the next free version. Files: `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`. Check: one added line in PROJECT-STATE; one new entry in CHANGELOG.

One commit per task, each starting `LOOP-TOKEN-01:`. Code compares this plan with the six request items of issue #132 before building (D083) and its result carries `Plan check: 6 of 6 request items covered`.

Model plan: build sonnet (docs only; text of an authority document); review opus (hard stop, Risk: high, `CLAUDE.md` is a risk path); fix sonnet, opus on a second attempt

## Tests

- `npm test`, `npm run check:deps` and lint exit 0 on the head. No new tests: text and an ignore entry only.
- `git diff origin/main...HEAD --stat` lists only `CLAUDE.md`, `.gitignore`, `docs/plan-loop-token-01.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`.
- CI is green on the exact head.
- Reviewer check: the verdict lists request items 1 to 6 with the file for each and carries `Request check: 6 of 6 items done`.
- Cannot run in a cloud session: Leo's Opus proxy audit (`PASS` or `FIX`); it happens before the Merge tap.

## Merge plan

- Branch: `claude/loop-token-01`. One PR.
- Merge method: merge commit (D073), never squash. Delete the branch after the merge.
- Merge conditions: an approved Opus verdict on the exact head with `Request check: 6 of 6 items done`, green checks on that head, and Leo's Opus proxy audit `PASS`. Risk is high, so Leo taps Merge himself and writes `CONTINUE: merged`; Code does not merge.
- Release policy: no deploy
- Commits: `LOOP-TOKEN-01: <task>`
- Risk: high
- CI required: yes
- Files in scope: CLAUDE.md, .gitignore, docs/plan-loop-token-01.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

Readiness: repository, labels, skill, CI (3 workflows), merge commits and no open PRs are READY; branch protection and deploy are NOT REQUIRED (`loop_gh.py merge` is the gate; docs only); rulesets are UNVERIFIED (free private repo, API refuses); pip access and the graphify install inside the Code session are UNVERIFIED and never block the slice; Leo's Opus proxy session is UNVERIFIED because it lives outside the repository.

Owner checklist:
- [ ] Reply `APPROVED` on issue #132.
- [ ] After Code's PR: run the Opus proxy audit and post `PASS` or `FIX`, then tap Merge and write `CONTINUE: merged`.

## Status

Plan written 2026-12-04 by the Lead; revised 2026-12-04 (round 1) for Leo's decision on item 4 (superpowers used in the loop). Items 1, 2, 3, 5, 6 unchanged; Plan check counts 6 items. Assumption: issue #132 says "approved by Leo's delegate on 2026-12-05"; this plan still waits for Leo's own `APPROVED` comment.

## Status (build)

Built 2026-12-04. `npm test`, `npm run check:deps` and lint exit 0. graphify install worked (pip, `graphify update .`, 3,647 nodes). Awaiting the Lead's review.

APPROVED by Leo (owner) on 2026-12-04
