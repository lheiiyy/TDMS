# Plan: fs-15-exact

Issue #128. Task ID for commits: `FS-15-EXACT` (every commit, including this plan commit, starts with it). A fix after FS-15-FIX, its own slice (not a ROADMAP row); approved by Leo's delegate on 2026-12-04 on Leo's instruction "gusto ko ang eksaktong prototype". Leo's `APPROVED` on this plan is the slice approval. Repo identity checked: lheiiyy/tdms. Start from updated `main` (PR #125 merged as db6887d); no open PRs overlap. Status documents Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; no new status file.

## Goal

Restore the two exact prototype token values that FS-15-FIX changed for contrast, as Leo decided.

## Business plan

- Problem: FS-15-FIX changed two tokens from the approved prototype for contrast. Leo decided the prototype look wins for these two.
- Users: Leo (owner), all signed-in staff on phone, tablet and desktop.
- Value: the web theme matches the approved prototype exactly.
- Scope: two light-mode token values, one dark-mode token value, the contrast test, the tokens doc, new screenshots, status docs.
- Out of scope: any other token or component, `apps/api`, `db/`, `.github/`, dependencies, auth screen behaviour, `DECISIONS.md` and other authority documents.
- Success: `theme.test.ts` passes with a named exceptions list and still fails for any other pair below its limit; CI `test` and `e2e` green.
- Risks: the light input border (1.44:1 on `surface`) and the group label (4.18:1 on `nav`) are below WCAG limits. This is an owner-accepted exception, recorded in the docs; revisit if a real user reports trouble. The visible focus ring is unchanged, so the keyboard cue stays.
- Effort: small (one session, one PR).

Request items (N = 7, for the D083 `Plan check`):

1. Light `--tdms-input-line` `#8a8e7f` to `#d6d8cd` (radius 12 px unchanged).
2. Dark `--tdms-input-line` to the derived dark secondary line `#4a4a38` (prototype has no dark value), so input and secondary button borders match in dark.
3. `--tdms-nav-label` `#8d907a` to `#7d806b`.
4. `theme.test.ts`: remove the input-line 3:1 and nav-label 4.5:1 checks from the enforced lists; add a named `ACCEPTED_CONTRAST_EXCEPTIONS` (input-line, nav-label) with measured ratios and the decision date in a comment; every other pair keeps its limit.
5. Focus ring unchanged; nothing else in the theme changes.
6. `docs/design/tokens.md`: update the two rows, replace the "Input border" paragraph with an "Accepted exceptions" note (2026-12-04, 1.44:1 and 4.18:1, revisit on a user report); re-capture only sign-in, change-password and shell screenshots (Chromium; 360, 768, 1280; light and dark) into `docs/screens/fs-15-exact/`, removing nothing from `docs/screens/fs-15-fix/`.
7. `docs/PROJECT-STATE.md` one line; `docs/CHANGELOG.md` one entry.

## Architecture

- Components: CSS custom properties in `apps/web/src/index.css` (the only place tokens live); the contrast test `apps/web/src/theme.test.ts`; the token doc.
- Data flow, schema, integration points, migration: none.
- Decisions: the dark input border reuses `#4a4a38` (already the dark secondary line) so the two bordered controls match; the exception list is explicit and named so a new failing pair is not hidden. The dark nav label is unchanged because `nav-label` is shared by both modes.

## Tasks

1. Tokens (Code). `apps/web/src/index.css`: the three values above. Check: the file shows only those three lines changed.
2. Test (Code). `apps/web/src/theme.test.ts`: take `['nav-label','nav']` out of `TEXT_PAIRS` and `BORDER_PAIRS` out of the enforced check; add `ACCEPTED_CONTRAST_EXCEPTIONS` with a test that each listed pair is still below its limit (so the entry is removed when the colour is fixed) and that the list has exactly these two entries. Check: `npm run test -w apps/web` passes; temporarily lowering another token makes it fail.
3. Docs and screenshots (Code). `docs/design/tokens.md`, `docs/screens/fs-15-exact/` (sign-in, change-password, shell; 360/768/1280; light/dark; Chromium, via the existing e2e screenshot specs pointed at the new folder or a one-off run, with no change to spec behaviour). Check: PNGs committed; `docs/screens/fs-15-fix/` untouched.
4. Status (Code). `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, this plan's Status section. Check: `npm run lint` (Prettier) passes.

Model plan: build sonnet (three CSS values, one test, docs); review sonnet (Risk: normal); fix sonnet, opus on a second attempt.

## Tests

- `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm run check:deps` all exit 0.
- `theme.test.ts` passes with the exceptions list and still fails for any other pair below its limit (shown by a temporary change, then reverted).
- Existing behaviour tests pass unchanged. CI `test` and `e2e` green on the exact head.
- `git diff --name-only origin/main...HEAD` lists only the files in scope.
- Not testable in a cloud session: how the screens look on Leo's devices; the Lead opens one committed screenshot per screen.

## Merge plan

- Branch: `claude/fs-15-exact`. One PR. Merge method: merge commit, never squash (D073, D084). Merged by the loop after the Lead's APPROVED verdict on the exact head (with `Request check: 7 of 7`), green CI and every `merge` gate.
- Commits: one per task 1 to 4, each `FS-15-EXACT: <what changed>`.
- Release policy: no deploy.

Risk: normal
CI required: yes
Files in scope: apps/web/src/index.css, apps/web/src/theme.test.ts, docs/design/tokens.md, docs/screens/fs-15-exact/, docs/plan-fs-15-exact.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

## Readiness

| Item                       | Status       | Evidence / note                                                         |
| -------------------------- | ------------ | ----------------------------------------------------------------------- |
| Repository access          | READY        | lheiiyy/tdms, main, private                                             |
| Labels, skill, form, CI    | READY        | 3 workflows; labels present                                             |
| Open PRs on same files     | READY        | 0 open                                                                  |
| Dependencies               | NOT REQUIRED | none added                                                              |
| Secrets, database, hosting | NOT REQUIRED | CSS, test and docs only; deploy off                                     |
| Playwright Chromium        | UNVERIFIED   | needed for the screenshots; CI `e2e` is the evidence                    |
| Rulesets                   | UNVERIFIED   | free plan, cannot read; `loop_gh.py merge` is the gate                  |

Owner checklist: reply `APPROVED`; after the merge, look at the sign-in screen on your own device.

AWAITING APPROVAL
