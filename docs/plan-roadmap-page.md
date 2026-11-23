# Plan: roadmap-page

Task ID for commits: `TDMS-ROADMAP-PAGE`. Not a ROADMAP row, so it is its own slice. Approved by Leo on 2026-11-21 with answers 1a, 2a and 3 yes. Repo identity checked: lheiiyy/tdms.

## Goal

One self-contained, read-only HTML page that shows the platform roadmap. It is built from `docs/PLAN.md` and `docs/PROJECT-STATE.md` on every push to `main` and hosted on Cloudflare Pages through Cloudflare's Git integration. The page has no framework, no runtime dependency, no secret and no personal data.

## Decisions (Leo, 2026-11-21)

1. Status source: a `## Slice status` table in `docs/PROJECT-STATE.md` (1a). The rest of the file is unchanged.
2. Deploy: the Cloudflare Pages Git integration builds and hosts the page (2a). No wrangler and no Cloudflare token in GitHub.
3. Cloudflare Access restricts the page to Leo's email only (3 yes).
4. Conditions: draft PR, Risk: high, Leo merges himself (D073); never push to `main`; CLAUDE.md is not touched in this slice; the PR description lists every status row inferred from prose.

## Parse rules

- Slices and phases: `parsePlan` from `tools/status-dashboard/core.js` (reused, not copied) reads the `| FS-nn |` rows under each `### 11.x` heading of `docs/PLAN.md`.
- Milestones: the `docs/PLAN.md` §12 table (`| M1 | FS-16 | ... |`).
- Status: the `## Slice status` table in `docs/PROJECT-STATE.md`, columns `ID | Status | Note`. Status is one of `Done`, `In progress`, `Next` or `Blocked`. An FS id that is not in the table is shown as `Not started`. An unknown status word, an unknown FS id, a duplicate row or a missing table fails the build.
- Needs Leo: the numbered items of `docs/PLAN.md` §15, without the struck-through (`~~...~~`) ones; every row with status `Blocked`; the "Blocked by" cell of each `Next` row that names a gate or an OK.

## Tasks and commits

1. This plan. `TDMS-ROADMAP-PAGE: plan`.
2. Failing tests: `tools/roadmap-page/core.test.mjs` and fixtures. `TDMS-ROADMAP-PAGE: failing tests for the roadmap parser`.
3. `tools/roadmap-page/core.mjs` (pure: no I/O, no clock) and `tools/roadmap-page/build.mjs` (reads the docs and writes `dist/roadmap/index.html`). `TDMS-ROADMAP-PAGE: parser, renderer and build script`.
4. `.github/workflows/roadmap.yml` (push to `main` on the docs and tool paths, and manual run; `contents: read`; builds and uploads the page as an artifact; no deploy, no push, no secret), `test:roadmap` and `build:roadmap` scripts in `package.json`, and `dist/roadmap/` in `.gitignore`. `TDMS-ROADMAP-PAGE: build workflow and scripts`.
5. The `## Slice status` table in `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and `tools/roadmap-page/README.md` (Cloudflare steps). `TDMS-ROADMAP-PAGE: slice status table, changelog and Cloudflare steps`.

## Checks

`npm test`, `npm run lint`, `node tools/roadmap-page/build.mjs`, and screenshots of the built page at 390, 768 and 1280 px in light and dark. The live Cloudflare check is Leo's after he connects the project.

## Merge plan

- Branch: the session branch (the cloud session allows pushes to one named branch only). Draft PR, merge commit, never squash.
- Risk: high (adds a `.github/workflows` file and changes the format of `docs/PROJECT-STATE.md`). Leo taps Merge himself.
- Files in scope: `tools/roadmap-page/`, `.github/workflows/roadmap.yml`, `package.json`, `.gitignore`, `docs/plan-roadmap-page.md`, `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md`.

## Risks

- Cloudflare Pages failed before for staging (D090). The workflow artifact is the fallback copy of the page.
- Without Cloudflare Access the roadmap, gate names and decision numbers would be public on `pages.dev`.
- The page is only as current as the status table; until a later task adds the update to the definition of done, the table can drift.
