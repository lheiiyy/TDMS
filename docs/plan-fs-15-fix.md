# Plan: fs-15-fix

Issue #120. Task ID for commits: `FS-15-FIX` (every commit, including this plan commit, starts with it). A fix after FS-15, its own slice (not a ROADMAP row); Leo's `APPROVED` on this plan is the slice approval. Repo identity checked: lheiiyy/tdms. Blocked-by check: #118 (FS-16-FIX) is merged (PR #119, merge 92dcbf0), so this slice may start. Status documents Code updates: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; no new status file.

## Goal

Make the web theme match the approved Claude Design prototype (Handover §1): lime and olive tokens, Figtree and JetBrains Mono, Material Symbols Rounded icons, in the shell and the sign-in, change-password, loading and retry screens. Light and dark follow the system setting; no manual switch. Out of scope: new screens or modules, the prototype's top tabs and density switch, any `apps/api` or schema change, permissions.

Request items (N = 16, for the D083 `Plan check`):

1. Colour tokens (light/dark) from the issue, in `apps/web/src/index.css`.
2. Shapes: nav items 42 px high, radius 11 px, 14 px weight 600, 21 px icons; button radius 8 to 12 px; secondary button white, 1.5 px `#d6d8cd` border, text `#4a5043`; input radius 12 px.
3. Figtree for text, JetBrains Mono for IDs and numbers.
4. Icons: inline SVG kept, paths replaced by Material Symbols Rounded glyphs; Apache 2.0 notice added.
5. No outside request at run time (fonts and icons served by the app).
6. Every colour a token in `index.css` only; `theme.test.ts` still proves text 4.5:1 and focus ring 3:1 in both modes; lime never text on a light background.
7. Light and dark follow the system; no manual switch.
8. `docs/design/tokens.md` (token table, font and icon sources, licences).
9. Shell restyled: sidebar, rail, bottom bar, More sheet, account block.
10. Sign-in, change-password, loading and retry screens restyled.
11. Playwright screenshots at 360, 768 and 1280 px, light and dark, in `docs/screens/fs-15-fix/`.
12. `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` updated.
13. Existing auth and shell behaviour tests pass unchanged (only visual tests may change).
14. Diff limited to the files in scope; dependency files only if the packages below are approved.
15. Acceptance commands: `npm ci`, `npm test`, lint, typecheck, `lint:layers`, `check:deps`, `npm run build`, `npm run e2e -w apps/web` exit 0; CI green on the exact head.
16. Risk high, one PR, `FS-15-FIX` on every commit; `Plan check` in Code's result, `Request check` in the verdict.

**Dark values (derived, for Leo to confirm).** Not in the prototype; chosen from the dark olive family and checked for contrast:

| Token                          | Light     | Dark      | Contrast (dark)              |
| ------------------------------ | --------- | --------- | ---------------------------- |
| main background                | `#f4f5ef` | `#1a1a12` | n/a                          |
| card                           | `#ffffff` | `#26261b` | n/a                          |
| line (card border, separators) | `#eceee6` | `#3a3a2a` | n/a                          |
| input border                   | `#d6d8cd` | `#4a4a38` | 3:1 or better on card        |
| muted text                     | `#6b7163` | `#a3a68f` | 6.1:1 on card, 7.0:1 on main |
| title text                     | `#1b1d16` | `#ffffff` | 17.5:1                       |
| secondary text                 | `#5c6254` | `#b9bca6` | 7.9:1 on card                |
| eyebrow text                   | `#5d7210` | `#c8dc2e` | 10.0:1 on card               |
| danger                         | `#b3261e` | `#ff8a80` | 7.7:1                        |

**One deviation to approve.** The prototype's group label `#7d806b` on the sidebar `#1d1d14` is 4.18:1, under the 4.5:1 rule (it is small text). Plan: use `#8d907a` (5.2:1) for the group label; every other prototype value is used as given. Light-mode muted text `#6b7163` on `#f4f5ef` is 4.6:1 (passes); the `#ffb020` warning is a fill or icon colour only, never text on light.

## Tasks

1. Tokens and fonts (Code). `apps/web/src/index.css` (tokens renamed for the new palette, a dark sidebar token set, font imports, base font families), `apps/web/src/main.tsx` (font imports), `apps/web/index.html` only if needed, `theme.test.ts` (new pairs: nav text on sidebar, group label on sidebar, on-lime text on lime, secondary button, eyebrow, danger, focus ring on sidebar, each in both modes). Fonts: `@fontsource-variable/figtree` 5.3.0 and `@fontsource-variable/jetbrains-mono` 5.3.0 (both OFL-1.1, published 2026-07-19), Latin subset only, bundled by Vite so no outside request is made; added to `apps/web/package.json` dependencies, the lockfile and `tools/approved-dependencies.json` **only after Leo's OK in the APPROVED reply**. If Leo does not approve a package, Code commits the Latin woff2 files and the OFL texts under `apps/web/src/assets/fonts/` instead (no dependency). Check: `npm run test -w apps/web` (contrast tests pass in light and dark); `npm run check:deps` exit 0; the built CSS has no `http` font or icon URL.
2. Icons (Code). `apps/web/src/shell/icons.tsx`: replace the paths with the Material Symbols Rounded glyphs (24 px, weight 400) for the 21 icons in use; add `apps/web/src/shell/ICONS-LICENSE.md` with the Apache 2.0 notice and the source. The glyph source is a one-off download of the SVG files (Google's `material-design-icons` repository or the `@material-symbols/svg-400` npm tarball), committed as path strings, not installed as a dependency. Check: a unit test that every nav id has a path and none is the fallback; no network call in the built output.
3. Shell (Code). `Sidebar.tsx`, `Rail.tsx`, `BottomBar.tsx`, `MoreSheet.tsx`, `NavLink.tsx`, `AccountControls.tsx`, `Shell.tsx`: dark navigation in both modes, 42 px items with radius 11 px, lime active item, group labels as specified; class changes only, no change to routes, labels, roles, aria attributes or behaviour. Check: the `Shell`, `Rail`, `BottomBar` and `nav` tests pass unchanged.
4. Auth screens (Code). `SignInPage.tsx`, `ChangePasswordPage.tsx`, `AuthGate.tsx` (loading and retry), `fields.tsx`: card, 12 px inputs, lime primary button, white secondary button, eyebrow text, danger text; no change to validation, copy, error mapping or flow. Check: `screens.test.tsx` and `core.test.ts` pass unchanged.
5. Screenshots (Code). Update the existing e2e specs so they capture `docs/screens/fs-15-fix/` at 360, 768 and 1280 px in light and dark (Playwright `colorScheme`), for the shell, sign-in, change-password, loading and retry. Check: `npm run e2e -w apps/web` exit 0 in Chromium; WebKit where the environment has it (see Readiness); the PNGs are committed.
6. Docs (Code). `docs/design/tokens.md` (the token table above, nav and button shapes, font and icon sources with licences and exact versions), `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`, this plan's Status section. Check: `npm run lint` (Prettier) passes; only these docs and `docs/screens/fs-15-fix/` change under `docs/`.

Model plan: build sonnet (UI classes and tokens, behaviour tests unchanged); review opus (Risk: high, sign-in screens and a possible dependency); fix sonnet, opus on a second attempt.

## Tests

- `npm ci`, `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps`, `npm run build`, `npm run e2e -w apps/web` all exit 0; `npm audit` clean after any added package.
- The existing behaviour tests (`screens.test.tsx`, `core.test.ts`, `Shell`, `Rail`, `BottomBar`, `nav`, e2e auth and shell) pass unchanged; only `theme.test.ts` and the screenshot specs may change.
- `git diff --name-only origin/main...HEAD` lists only the files in scope. CI green on the exact head.
- Not testable in a cloud session: how the screens look on Leo's tablet against the prototype. Leo compares staging after the merge; the Lead's review opens the committed screenshots (one per screen, light and dark).

## Merge plan

- Branch: `claude/fs-15-fix`. One PR. Merge method: merge commit, never squash (D073, D084). Risk: high, so the loop does not merge: Opus review, the owner proxy audit (`PASS` or `FIX`), then Leo taps Merge himself.
- Commits: one per task 1 to 6, each `FS-15-FIX: <what changed>`.
- Release policy: no deploy.

Risk: high
CI required: yes
Files in scope: apps/web/, docs/design/, docs/screens/fs-15-fix/, docs/plan-fs-15-fix.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, package.json, package-lock.json, tools/approved-dependencies.json

## Readiness

| Item                           | Status       | Evidence / note                                                                                                       |
| ------------------------------ | ------------ | --------------------------------------------------------------------------------------------------------------------- |
| Blocked-by #118                | READY        | PR #119 merged (92dcbf0)                                                                                              |
| Design values                  | READY        | written in issue #120; dark values and one label colour need Leo's OK (above)                                         |
| Font packages                  | NEEDS SETUP  | two packages, exact pins; approved only by Leo's APPROVED reply; fallback is committed woff2 files with no dependency |
| Material Symbols glyph source  | UNVERIFIED   | Code must reach a public copy of the glyph SVGs; if the session cannot, Code posts BLOCKED and Leo supplies the files |
| Playwright Chromium and WebKit | UNVERIFIED   | WebKit could not run in the Lead's sandbox on #118; CI is the evidence                                                |
| Branch protection / rulesets   | NOT REQUIRED | the owner merges high-risk PRs by hand                                                                                |
| Deploy, database, API          | NOT REQUIRED | no API, schema or deploy change                                                                                       |

Checklist for Leo:

1. Reply `APPROVED` to approve the plan, the two font packages (exact pins above) and the derived dark values. Use `REVISE: <notes>` to change any of them (for example "no packages, commit the font files").
2. Confirm the `#8d907a` group label deviation, or say to keep `#7d806b` and accept the contrast failure.
3. After the proxy audit says `PASS`, tap Merge on the PR, then compare staging with the prototype on the tablet.

APPROVED by lheiiyy on 2026-12-04

## Status

Built on `claude/fs-15-fix`, PR #125, awaiting the Lead's review. Decisions: both font packages approved (exact pins); the `#8d907a` group label; navigation items kept at 44 px (existing e2e target-size check). Glyphs from `@material-symbols/svg-400` 0.50.0 (one-off pack, not installed). Tests: see PROJECT-STATE.
