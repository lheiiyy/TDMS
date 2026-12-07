# Plan: loop-skills-01

Issue #134. Task ID for commits: `LOOP-SKILLS-01` (every commit, the plan commit included, starts with it). A loop-process slice, not a ROADMAP row; Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Repo identity checked: lheiiyy/tdms.

## Goal

Vendor 11 superpowers skills (12 were planned; `diagnosing-superpowers` was left out after review round 1) (MIT, https://github.com/obra/superpowers) into `.claude/skills/` so they load in every cloud run. Left out by Leo's decision (three skills): `finishing-a-development-branch` (merge and PR options conflict with D073 and D084), `using-git-worktrees` (a cloud run already has its branch), `using-superpowers` (forces a skill call before every reply; costs the most tokens). Out of scope: any code, `apps/`, `db/`, `.github/`, loop scripts, package files, `tools/approved-dependencies.json`, plugin settings, hooks, MCP, the four excluded skills, and any change to an existing skill. No dependency and no plugin entry is added.

## Tasks

Request items (9): 1 copy 11 skills (12 planned, see Status); 2 not copied (three by Leo's decision, plus `diagnosing-superpowers` after review round 1); 3 namespace rewrite; 4 SOURCE and LICENSE files; 5 grep review; 6 CLAUDE.md bullet; 7 lint and `.prettierignore`; 8 PROJECT-STATE and CHANGELOG; 9 load check and skills-used line.

1. Clone the source into a temp folder outside the repo; record the exact commit hash and date. Copy `SKILL.md` and the plain Markdown files each SKILL.md links to, for the 12 skills as planned (history: `diagnosing-superpowers` was removed after review round 1, so 11 remain) (test-driven-development, systematic-debugging, verification-before-completion, requesting-code-review, receiving-code-review, dispatching-parallel-agents, subagent-driven-development, brainstorming, writing-plans, executing-plans, writing-skills, diagnosing-superpowers) into `.claude/skills/<name>/`. No scripts, shell files, hooks, binaries or executables; if a skill needs a script, copy only the Markdown and say so. Files: `.claude/skills/<12 names>/`. Check: each folder has a `SKILL.md` whose `name` equals the directory and has a `description`; `git diff --summary` shows no mode 100755. (items 1, 2)
2. Namespace edit: `superpowers:<name>` becomes `<name>` when the target is copied, and "(not used in this repository; CLAUDE.md applies)" when the target is one of the not-copied skills. No other text edit. Check: `grep -r "superpowers:" .claude/skills/<11 copied names>` returns nothing except what the source note lists. (item 3)
3. Add `.claude/skills/SUPERPOWERS-SOURCE.md` (URL, pinned hash and date, copied and not-copied lists with reasons, every edit from task 2, the sentence "CLAUDE.md and the loop rules win on any conflict.") and `.claude/skills/SUPERPOWERS-LICENSE.md` (full MIT text and copyright line from the source). Check: both files exist and the licence matches the source `LICENSE`. (item 4)
4. Security read of the copied text: grep the copied files for `git push`, `git merge`, `gh pr merge`, `gh pr create`, `curl`, `wget`, `rm -rf`, `sudo`, `--force`, `ask the user`, `ask your human`, `commit` and any URL. Put the output in the result; each hit is marked harmless or tied to the CLAUDE.md rule that overrides it. A skill with an instruction the precedence clause cannot cover is left out and reported (the count then changes and Leo is told). Check: every hit has a verdict. (item 5)
5. `CLAUDE.md`: edit only the "Superpowers" bullet of Token saving: repository copies in `.claude/skills/`, the 11 names, the four not copied with a one-line reason, remove "starting with `using-superpowers`"; the precedence rule stays word for word. Add the 11 folders to `.prettierignore` (that file only for this). Check: `git diff CLAUDE.md` touches only that bullet; `npm run lint` exit 0. (items 6, 7)
6. Docs: one line in `docs/PROJECT-STATE.md`, one entry in `docs/CHANGELOG.md` (read the last entry first), and this plan's Status section. Then `npm test`, `npm run check:deps` and `npm run lint` exit 0. The result states the load check and the superpowers skills the run itself used in one line, and carries `Plan check: 9 of 9`. (items 8, 9)

Model plan: build sonnet (as the request says; `pick_model.py` rates the `.claude/skills/` path as a hard stop for opus, so Leo may prefer opus); review opus (high risk: `CLAUDE.md` and instruction files that steer the loop); fix sonnet, opus on a second attempt.

## Tests

- Per-skill load check by script: frontmatter parses, `name` equals directory, `description` present. `git diff --summary` shows no mode 100755 and no `.sh`, `.js`, `.py` or binary file.
- `npm run lint` (Prettier), `npm run check:deps`, `npm test` exit 0; CI green on the exact head.
- Cannot run in a cloud session: loading the skills in a separate scheduled run; Leo sees it in the next Code result.

## Merge plan

- Branch: `claude/loop-skills-01`. One PR. Merge method: merge commit, never squash; delete the branch after.
- Merge conditions: an approved Lead verdict on the exact head with `Request check: 9 of 9`, green checks, Leo's proxy audit `PASS` on the issue, and Leo taps Merge himself (Risk: high).
- Release policy: no deploy
- Risk: high
- CI required: yes
- Files in scope: .claude/skills/, .prettierignore, CLAUDE.md, docs/plan-loop-skills-01.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

## Readiness

| Item | Status | Note |
| --- | --- | --- |
| Repository, loop labels, skill, issue form, CI, merge method | READY | checked by `readiness.py` |
| Open PRs on the same files | READY | 0 open |
| Source access (github.com/obra/superpowers from the Code session) | UNVERIFIED | if unreachable, Code posts BLOCKED and Leo supplies the files |
| Rulesets | UNVERIFIED | cannot be read on a free private repo; Leo's own Merge tap covers it |
| New dependency, secrets, database, hosting | NOT REQUIRED | Markdown files only |

Owner checklist: reply `APPROVED`; later get the proxy audit `PASS`, then tap Merge on GitHub yourself.

## Status

Plan written 2026-12-05 by the Lead. APPROVED by Leo's delegate on 2026-12-05.

Built 2026-12-05: 11 skills copied (Markdown only, 35 files, none executable; 37 with SOURCE and LICENSE), 42 namespace edits, source and licence notes, CLAUDE.md bullet, `.prettierignore`. Review round 1 (Lead verdict, [MAJOR]) removed `diagnosing-superpowers`, so 12 became 11: it runs `gh issue create` on a third-party repository, which CLAUDE.md precedence does not cover, and the owner's approval comment (amendment 2) says to leave out a skill that asks Leo extra questions. It is not kept. Load check: 11 of 11 frontmatter valid, name equals directory.
