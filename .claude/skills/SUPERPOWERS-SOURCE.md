# Superpowers skills: source note

Source: https://github.com/obra/superpowers (MIT licence, full text in `SUPERPOWERS-LICENSE.md`).
Pinned commit: `22f0b463e7a5e579904dd6211a520321035526f7`, committed 2026-11-03 (as cloned on 2026-12-05).
Task: LOOP-SKILLS-01 (issue #134). Plain Markdown only; no script, shell file, hook or binary was copied.

CLAUDE.md and the loop rules win on any conflict.

## Copied (11)

- `test-driven-development`
- `systematic-debugging`
- `verification-before-completion`
- `requesting-code-review`
- `receiving-code-review`
- `dispatching-parallel-agents`
- `subagent-driven-development`
- `brainstorming`
- `writing-plans`
- `executing-plans`
- `writing-skills`

## Not copied (4)

- `diagnosing-superpowers`: runs `gh issue create` on obra/superpowers (posts outside this repository), can bundle session transcripts and asks the human extra questions; left out after the Lead's review of PR #135.
- `finishing-a-development-branch`: offers merge and PR options; conflicts with D073 and D084.
- `using-git-worktrees`: a cloud run already has its branch.
- `using-superpowers`: forces a skill call before every reply; costs the most tokens.

## Files not copied because they are not Markdown

- `systematic-debugging`: `find-polluter.sh`, `condition-based-waiting-example.ts`.
- `subagent-driven-development`: `scripts/task-brief`, `scripts/sdd-workspace`, `scripts/review-package`, `scripts/sdd-repo`.
- `executing-plans`: `scripts/task-done`, `scripts/task-start`.
- `brainstorming`: `scripts/` (visual companion server, helper, template, start and stop scripts). `visual-companion.md` is copied but cannot be used without them.
- `writing-skills`: `render-graphs.js`, `references/graphviz-conventions.dot`.

`subagent-driven-development` and `executing-plans` name their helper scripts in the text. The scripts are absent, so those steps cannot run as written; the skills still read as guidance.

## Edits (only the namespace rewrite, 42 places)

`superpowers:<name>` became `<name>` when the target is copied, and "(not used in this repository; CLAUDE.md applies)" when the target is one of the not-copied skills (`finishing-a-development-branch`, `using-git-worktrees`, `using-superpowers`). Locations, from the source text:

- `test-driven-development/writing-good-tests.md` line 51
- `systematic-debugging/SKILL.md` line 177
- `systematic-debugging/SKILL.md` line 189
- `subagent-driven-development/references/batching.md` line 3
- `subagent-driven-development/references/preflight.md` line 3
- `subagent-driven-development/references/fix-loop.md` line 3
- `subagent-driven-development/references/final-review.md` line 3
- `subagent-driven-development/references/final-review.md` line 13
- `subagent-driven-development/references/final-review.md` line 49
- `subagent-driven-development/references/handling-reports.md` line 3
- `subagent-driven-development/references/resuming.md` line 3
- `subagent-driven-development/references/cannot-verify.md` line 3
- `subagent-driven-development/SKILL.md` line 81
- `subagent-driven-development/SKILL.md` line 97
- `subagent-driven-development/SKILL.md` line 104
- `brainstorming/SKILL.md` line 32
- `brainstorming/SKILL.md` line 282
- `writing-plans/SKILL.md` line 14
- `writing-plans/SKILL.md` line 59
- `writing-plans/SKILL.md` line 201
- `writing-plans/SKILL.md` line 204
- `executing-plans/SKILL.md` line 47
- `executing-plans/SKILL.md` line 53
- `executing-plans/SKILL.md` line 60
- `executing-plans/SKILL.md` line 88
- `executing-plans/SKILL.md` line 104
- `executing-plans/SKILL.md` line 111
- `executing-plans/SKILL.md` line 121
- `executing-plans/SKILL.md` line 150
- `executing-plans/SKILL.md` line 188
- `executing-plans/SKILL.md` line 197
- `executing-plans/SKILL.md` line 221
- `executing-plans/SKILL.md` line 244
- `executing-plans/SKILL.md` line 306
- `writing-skills/references/testing-skills-with-subagents.md` line 13
- `writing-skills/references/bulletproofing.md` line 3
- `writing-skills/references/flowcharts.md` line 3
- `writing-skills/references/discovery.md` line 3
- `writing-skills/references/discovery.md` line 196
- `writing-skills/references/discovery.md` line 197
- `writing-skills/SKILL.md` line 18
- `writing-skills/SKILL.md` line 182

Mentions of the not-copied skills that do not use the `superpowers:` prefix were left as in the source (`subagent-driven-development/references/final-review.md` line 31, `executing-plans/SKILL.md` line 50, `writing-skills/SKILL.md` line 12). The two path links to `../using-superpowers/references/` point to a folder that is not in this repository.
