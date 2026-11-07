# Apps Script archive

Status: retired. TDMS moved to NestJS + PostgreSQL + React (ADR-0001, D079; ADR-0002, D080). This folder keeps the Apps Script code as it was, so nothing is lost. Nothing here is deployed or maintained.

## Contents

| Path | What it is |
| --- | --- |
| `src/` | Apps Script source (api, core, platform, repository, rules, services, ui) |
| `tools/` | owner-run deploy script and the contract-runner builder |
| `tests/` | the legacy test suite (320 pass, 5 skipped) |
| `runbooks/` | dev-environment and account-transfer runbooks |
| `spikes/` | note on the throwaway spikes |
| `.clasp.json.template` | clasp template (no script ID) |

The spike reports stay in `docs/spikes/`.

## Rules

- Do not use clasp or push to any Apps Script project. The projects (dev, test, live) are not touched by this repository.
- Do not add IDs, tokens or a real `.clasp.json` here.
- Run the legacy tests from the repository root with `npm run test:legacy`.
- The legacy suite stays dependency-free. Since FS-02 the repository root has dependencies, so PLAT-001 was replaced (same two tests): the suite is a plain `node --test` run, `archive/apps-script/` has no `package.json` or `node_modules`, and no legacy file requires a third-party package.
- Commands inside the moved docs (for example `node tools/deploy.js`) are history. Their paths are now under `archive/apps-script/`.

## Recovery point

The branch `archive/apps-script-final` is the last `main` before the move (commit `434be68`). Moved files keep their history: use `git log --follow`.
