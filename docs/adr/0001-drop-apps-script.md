# ADR-0001 · Drop Apps Script, go full stack

- **Status:** Proposed. Becomes accepted when Leo merges the PR that carries it.
- **Decider:** Leo. **Date:** 2026-11-06. **Decision log entry:** D079 in [DECISIONS](../DECISIONS.md).
- **Supersedes:** ARCHITECTURE v1.0 §0.1 (approved platform) and D078 (clasp for DEV and TEST). Amends D041 (the move to PostgreSQL is now, not later).

## Context

Version 1 was designed for Google Sheets and Apps Script, with a boundary built to be cheap to cross later (ARCHITECTURE §18). During PH-0 and PH-1 the following costs became clear:

- All users run as one owner account, so quotas are shared (mail: 100 a day; one script lock; execution and trigger limits).
- Sheets has no indexes, no constraints and no real transactions. Locks, cache epochs and `row_version` checks are emulated in code.
- The system is tied to the owner Google account (G-01, G-08, G-09, spike S-09 findings F-S09-1 to F-S09-5).
- Several platform spikes are still open (S-05 on iOS Safari) and may force further workarounds.

No real data exists yet. The TDMS sheets hold test data only and live is an empty shell, so changing platform now has the lowest possible data cost.

## Decision

Drop Apps Script and Google Sheets as the runtime. Build TDMS as a full-stack web application (stack in [ADR-0002](0002-stack-choice.md)).

Kept unchanged: DATA-MODEL v1.0, PERMISSIONS v1.0, WORKFLOWS, BUSINESS-RULES, prefixed IDs, the API envelope and error codes, pure rules, `row_version`, and the history and audit design.

The Apps Script code is archived, not deleted: an annotated tag `apps-script-final` on `main`, then a history-preserving move to `archive/apps-script/` (slice FS-01 in [PLAN](../PLAN.md)).

## Consequences

Positive: real transactions, foreign keys and indexes; standard authentication; a responsive UI on desktop, tablet and phone; normal CI and deployment; no TDMS data to migrate.

Negative: hosting cost and an owner-run service (backups, patching, personal-data obligations under the Philippine Data Privacy Act); rework of the platform slices of PH-0 to PH-8; legacy sheets stay the source until their imports finish.

Superseded in practice: spikes S-01 to S-09, the Drive and Script runbooks, D078, and the Google-account parts of G-01, G-08 and G-09. Each is marked, not deleted.

## Alternatives rejected

- **Stay on Apps Script:** quota and owner-account risk stay.
- **Sheets as the database behind a Node API:** keeps the weakest part of the old design.
- **A managed backend-as-a-service:** vendor lock-in, and rules and audit would be split between vendor and code.
