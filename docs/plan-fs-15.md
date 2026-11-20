# Plan: fs-15

Issue #93. Task ID for commits: `FS-15` (every commit, including the plan commit). One PLAN row (docs/PLAN.md FS-15), so Leo's `APPROVED` on this plan is the slice approval (CLAUDE.md, Batch approval per slice). Workflow: /plan, then /execute-plan. Status documents: `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md`; Code updates them, no new status file.

## Goal

- Problem: `apps/web` is a hello page (FS-02). FS-16 (sign-in, M1) needs a shell to sit in: navigation, layout and theme that work on a phone, a tablet and a desktop.
- Users: Leo (owner; works on a tablet and a phone); later every TDMS user.
- Scope (one PR): a responsive shell with mock navigation only. Bottom bar on a phone (below 768 px), a collapsible rail on a tablet (768 to 1023 px), a sidebar on a desktop (1024 px and up); light and dark theme from the system setting, with every colour token in one place; visible focus ring; no horizontal scroll at any width; touch targets at least 44 by 44 px; each nav item opens a placeholder page ("This module is not built yet.").
- Navigation items (mock data, no permission logic), grouped from docs/MODULE-MAP.md and the prototype groups (PROTOTYPE-INVENTORY §2, structure only): Overview (Dashboard MOD-013, Calendar MOD-004); Field work (Store visits MOD-004, Store Health MOD-005, CAPAR MOD-006, Boards MOD-016); Programs (Trainees MOD-007, Team Leaders MOD-008, Proficiency MOD-009, Training sessions MOD-010, Library MOD-011); Insights (KPI and KRA MOD-012, Reports MOD-013, Approvals MOD-014); Administration (Master data MOD-001, People MOD-002, Users MOD-003, Admin MOD-015). The bottom bar shows four primary items (Dashboard, Calendar, Store visits, CAPAR) and a "More" button that opens a sheet with the full list.
- Out of scope: sign-in and session (FS-16); permissions and capability-driven navigation (FS-18, FS-27); any backend change, `apps/api`, `packages/shared` runtime code, `db/`, `config/`; any real data or API call (the shell does not import FS-04's `api-base.ts`); a manual theme switch; deploy.
- Success: the PLAN acceptance holds (usable at 360, 768 and 1280 px, Playwright screenshots in Chromium and WebKit, focus visible, no horizontal scroll), each request item has a named test or file, and the per-PR checks exit 0 (except the known npm audit red, see Merge plan).
- Risks: WebKit is not installed in the cloud session and CI has no browser step (decision 2); `tools/approved-dependencies.json` changes, so the PR is Risk: high; PR #90 (FS-04 PR 3) also adds files in `apps/web/src/` (no overlap with this plan's files) and edits the two status docs (whichever merges second merges `main` into its branch and fixes the doc lines).
- Effort: M (one PR, five tasks).

## Decisions that need Leo's OK (listed, not decided)

1. Dependency list (gate "dependency list OK"). Only one new package:
   - `@playwright/test` `1.63.0` (devDependency of `apps/web`; published 2026-09-04, more than two weeks old). Why: the screenshot and layout checks in Chromium and WebKit. 1.63.0 matches the Chromium build already installed in the cloud session (no browser download there). It brings `playwright` and `playwright-core` 1.63.0 as its own dependencies (lockfile only).
   - Done without a package: routing (a small hash-route hook, `#/<item>`; no router package), icons (inline SVG in one file), component tests (Vitest with `react-dom/server`, already used; no jsdom or Testing Library: keyboard and focus are checked in Playwright), theme (Tailwind v4 `@theme` tokens and `prefers-color-scheme` in `apps/web/src/index.css`).
   - Before installing, Code runs `npm view @playwright/test@1.63.0`, and after the install on the branch `npm audit --audit-level=high`; if any high advisory other than GHSA-fc5q-39xc-vjpf (picomatch) appears, Code stops and reports. The OK'd entry goes into `tools/approved-dependencies.json` (Risk: high path).
2. WebKit and CI. WebKit cannot run in CI without a workflow change (`npx playwright install --with-deps chromium webkit` and a run step in `.github/workflows/ci.yml`), and a workflow change needs Leo's OK. Options:
   - A (recommended): no `.github` change in this slice. `npm run e2e -w apps/web` is a separate script, not part of `npm test`. Code runs it in Chromium in the cloud session and tries `npx playwright install webkit`; if the download is blocked, the WebKit screenshots are marked UNVERIFIED in the PR and Leo runs `npm run e2e -w apps/web` once on his computer (or a follow-up slice adds the CI step after PR #90, which also edits `ci.yml`, merges).
   - B: add the browser install and e2e step to `ci.yml` in this PR (conflicts with PR #90's `ci.yml` change; needs the explicit OK).
3. Breakpoints: phone below 768 px (bottom bar), tablet 768 to 1023 px (rail, collapsed by default, expands to show labels; the toggle has `aria-expanded`), desktop 1024 px and up (sidebar with groups). Tailwind `md` and `lg`.

## Tasks

1. Dependency (Code, after decision 1): add `@playwright/test` `1.63.0` (exact pin) to `apps/web` devDependencies, update `package-lock.json` and `tools/approved-dependencies.json`; add the script `"e2e": "playwright test"` and an `apps/web/.gitignore` for `test-results/` and `playwright-report/`. Files: `apps/web/package.json`, `apps/web/.gitignore`, `package-lock.json`, `tools/approved-dependencies.json`. Check: `npm run check:deps` exits 0; `npm audit --audit-level=high` shows no advisory except the picomatch one.
2. Theme and navigation model (Code, /tdd): colour, spacing and focus-ring tokens for light and dark in `apps/web/src/index.css` only (text contrast 4.5:1 or better); pure module `apps/web/src/shell/nav.ts` (groups, items with id, label, MOD id and hash path, the four primary items, `findItem(path)` with the Dashboard as the default for an unknown path). Files: `apps/web/src/index.css`, `apps/web/src/shell/nav.ts`, `apps/web/src/shell/nav.test.ts`. Check: Vitest proves every MODULE-MAP module appears at least once, ids are unique, there are four primary items, an unknown path gives the Dashboard, and no item carries a role or permission field.
3. Shell components (Code): `Shell`, `Sidebar`, `Rail`, `BottomBar`, `MoreSheet` (closes on Escape and returns focus to "More"), `useHashRoute`, `icons.tsx`, `PlaceholderPage`; `App.tsx` renders the shell; one `<main>` landmark, `<nav aria-label>`, `aria-current="page"` on the active item, a skip link; every interactive element at least 44 by 44 px; no fixed width that overflows 360 px. Files: `apps/web/src/App.tsx`, `apps/web/src/App.test.tsx`, `apps/web/src/shell/` (the components and their `*.test.tsx`), `apps/web/src/pages/PlaceholderPage.tsx`. Check: Vitest (`renderToString`) shows the three navigation regions, the active item marked, the placeholder text and the skip link; `npm run lint:layers` exits 0 (no import of `apps/api` or of `api-base.ts`).
4. Playwright checks and screenshots (Code): `apps/web/playwright.config.ts` (projects Chromium and WebKit; widths 360, 768 and 1280; runs `vite preview` on the built app); `apps/web/e2e/shell.e2e.ts`: at each width the expected navigation is visible and the others hidden, `document.documentElement.scrollWidth <= innerWidth`, Tab reaches the skip link and the first nav item with a visible focus outline (computed style), the rail toggle and the More sheet work by keyboard, nav targets measure at least 44 px; saves `docs/screens/fs-15/shell-<browser>-<width>.png` (six files). Vitest excludes `e2e/`; `tsconfig.json` includes `e2e` and the config. Files: `apps/web/playwright.config.ts`, `apps/web/e2e/shell.e2e.ts`, `apps/web/vite.config.ts`, `apps/web/tsconfig.json`, `docs/screens/fs-15/`. Check: `npm run e2e -w apps/web` passes in Chromium; WebKit per decision 2.
5. Docs (Code): this plan's Status section, `docs/PROJECT-STATE.md` and `docs/CHANGELOG.md` lines for FS-15 (result, test counts, WebKit status). Check: only these three docs and `docs/screens/fs-15/` change under `docs/`.

Model plan: build opus; review opus (risk path tools/approved-dependencies.json); fix opus, opus on a second attempt

Per D083, Code checks this plan against the request first; the phase 2 result carries `Plan check: N of N request items covered`. Request items (N = 14): 1 sidebar, rail and bottom bar; 2 usable at 360, 768 and 1280; 3 light and dark theme from the system with tokens in one place; 4 focus visible; 5 no horizontal scroll; 6 touch targets at least 44 px; 7 navigation from MODULE-MAP as mock data, no permission logic; 8 dependency list with exact versions, the why, the age and the advisory check, into `approved-dependencies.json` after the OK; 9 Vitest for components and the navigation model; 10 Playwright screenshots and layout checks at three widths in Chromium and WebKit; 11 the WebKit-in-CI decision, no `.github` change without the OK; 12 `apps/web` only (plus tests and docs), out-of-scope list respected; 13 merge hold and one PR at a time; 14 per-PR checks, commits citing FS-15, a report of at most 10 lines.

## Tests

- Vitest (`npm test` runs `test:workspaces`): `nav.test.ts` and the component tests, node environment with `react-dom/server`.
- Playwright (`npm run e2e -w apps/web`, not part of `npm test`): layout, overflow, focus and target-size checks at 360, 768 and 1280 px in Chromium and WebKit, plus the six screenshots.
- "Tests pass" means: `npm test`, `npm run lint`, `npm run typecheck`, `npm run lint:layers` and `npm run check:deps` exit 0; `npm run e2e -w apps/web` passes in Chromium, and in WebKit where it can run (decision 2); the diff stays within Files in scope.
- Cannot run in a cloud session: WebKit, unless `npx playwright install webkit` can download through the proxy. Under option A, CI runs neither browser.

## Merge plan

- Branches: `claude/fs-15` for this plan; build branch `claude/fs-15-shell` from updated `main`. One PR, no stacked PRs.
- Method: merge commit. Conditions: the Lead's APPROVED verdict on the exact head with `Request check: N of N`, CI green on that head, the proxy audit `PASS`, and Leo's own Merge tap (high risk, the builder never merges).
- Merge hold (Leo, 2026-11-18): CI is red on every PR because of npm audit GHSA-fc5q-39xc-vjpf (picomatch, no patched release). Build and review go on; nothing merges until a fix lands and CI is green on the exact head. The verdict names that red check as the only expected one.
- Release policy: no deploy.
- Commits: FS-15: <what changed>

Risk: high
CI required: yes
Files in scope: docs/plan-fs-15.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/screens/fs-15/, apps/web/, package-lock.json, tools/approved-dependencies.json

## Readiness

| Item | Status | Evidence |
| --- | --- | --- |
| Repository, labels, skill, issue form, CI workflows, merge commits | READY | `readiness.py` run on 2026-11-18 |
| Rulesets | UNVERIFIED | cannot be read on this GitHub plan; no effect on the build |
| Tailwind, React, Vite, Vitest in `apps/web` | READY | FS-02 merged; `apps/web/package.json` |
| Dependency gate (`@playwright/test` 1.63.0) | NEEDS SETUP | decision 1 needs Leo's OK; blocks tasks 1 and 4 |
| Chromium for Playwright in the cloud session | READY | Playwright 1.63.0 and its Chromium are preinstalled |
| WebKit for Playwright | UNVERIFIED | not preinstalled; a download through the proxy was not tried; decision 2 |
| Playwright in CI | NOT REQUIRED (option A) / NEEDS SETUP (option B) | no browser step in `ci.yml`; a change needs Leo's OK |
| CI green for merge | BLOCKED | npm audit GHSA-fc5q-39xc-vjpf is red on `main`; blocks the merge only |
| Open PRs on the same files | READY | PR #90 adds new files in `apps/web/src/` and edits the status docs; only the two status docs overlap |
| Database, secrets, hosting, external APIs | NOT REQUIRED | no backend, no data, no deploy |

Leo's checklist: (1) OK or change the dependency list (decision 1); (2) pick option A or B for WebKit in CI (decision 2); (3) confirm the breakpoints (decision 3); (4) reply `APPROVED`; (5) under option A, if the PR says WebKit is UNVERIFIED, run `npm run e2e -w apps/web` once on your computer and post the result; (6) after the verdict, the proxy `PASS` and a green CI, tap Merge.

## Status

- Status: built on 2026-11-18, in review (one PR, Risk: high, Leo's own Merge tap). Merge on hold until npm audit GHSA-7589-6fvf-x4pw (effect via prisma, issue #101) is fixed (the picomatch advisory GHSA-fc5q-39xc-vjpf was closed by D088) and CI is green on the exact head.
- Decisions as approved by Leo (2026-11-18):
  1. Dependency: `@playwright/test` `1.63.0`, exact pin, devDependency of `apps/web` only, recorded in `tools/approved-dependencies.json`. No router, icon or test-library package. `npm view @playwright/test@1.63.0` checked before the install; after it, `npm audit --audit-level=high` shows only GHSA-fc5q-39xc-vjpf (picomatch, high) plus the existing moderate glob and minimatch advisories. The package adds `playwright` and `playwright-core` 1.63.0 to the lockfile.
  2. WebKit and CI: option A. No `.github` change; `npm run e2e -w apps/web` is not part of `npm test`. A follow-up slice adds the Playwright browser install and the e2e step (Chromium and WebKit) to CI after PR #90 merges.
  3. Breakpoints: phone below 768 px (bottom bar: Dashboard, Calendar, Store visits, CAPAR and "More"), tablet 768 to 1023 px (rail, collapsed by default, toggle with `aria-expanded`), desktop 1024 px and up (sidebar with groups); Tailwind `md` and `lg`.
- Tests: `npm test` exit 0 (web Vitest: 6 files, 44 tests: navigation model 8, theme contrast 24, shell 7, rail 2, bottom bar and More sheet 2, app 1; the other suites unchanged); `npm run lint`, `npm run typecheck`, `npm run lint:layers`, `npm run check:deps` and `npm run build -w apps/web` exit 0. `npm run e2e -w apps/web -- --project=chromium`: 26 passed (layout, overflow from 320 to 1920 px, skip link and focus ring, 44 px targets, rail toggle and More sheet by keyboard, light and dark theme), three Chromium screenshots in `docs/screens/fs-15/`.
- WebKit: UNVERIFIED. `npx playwright install webkit` was tried once in the cloud session and the download was blocked by the network proxy (HTTP 403). The `webkit` project stays defined in `apps/web/playwright.config.ts`; the three WebKit screenshots and the acceptance item "screenshots in WebKit" are a recorded deviation until the CI follow-up slice runs WebKit on every PR.
- Deviations from the plan: (1) built on the plan PR's branch `claude/fs-15` (PR #94) instead of a separate `claude/fs-15-shell`, so the slice stays one PR; (2) WebKit unverified (above); (3) `apps/web/src/theme.test.ts` added (contrast check of the tokens in `index.css`) and `vite.config.ts` lets Vitest read `index.css` as text, both in task 2; (4) a shared `apps/web/src/shell/NavLink.tsx` for the three navigations.
- Review fixes (2026-11-18, four MINORs): (1) the e2e screenshot test writes to `apps/web/test-results/` by default; it refreshes the committed files in `docs/screens/fs-15/` only when the opt-in variable `FS15_UPDATE_SCREENS=1` is set (`FS15_UPDATE_SCREENS=1 npm run e2e -w apps/web -- --project=chromium`); the three Chromium screenshots were regenerated once from that run (unchanged pixels); (2) the More sheet closes when the viewport grows to 768 px or wider (a `matchMedia('(min-width: 768px)')` listener in `BottomBar.tsx`, guarded for no `window`) and focus moves to the main content (`#main-content`), not to the now-hidden More button; (3) collapsed rail links carry `aria-label` and a `title` tooltip with the item label (the screen-reader-only span is dropped); (4) a Playwright check that every target in the More sheet (the close button and the 18 links) is at least 44 by 44 px at 360 px. Tests after the fixes: web Vitest 6 files, 44 tests (rail tests assert `aria-label` and `title`); `npm run e2e -w apps/web -- --project=chromium`: 29 passed (new: sheet target size, sheet closes on resize with focus on main, rail accessible names); a normal run leaves `docs/screens/` unchanged.
- Open: after a local e2e run, `npm run lint` reports `apps/web/test-results/.last-run.json` (Prettier reads only the root `.prettierignore`, outside this slice's files); delete `apps/web/test-results/` before linting, or the CI follow-up slice adds `apps/web/test-results` and `apps/web/playwright-report` to `.prettierignore`.

APPROVED by lheiiyy on 2026-11-18
