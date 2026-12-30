# Plan: FS-40-R2TRIAL-DOC (issue #253)

Docs only. No code, config, migration, permission, secret or decision text changes.

## Goal

- Problem: Leo's staging trial of the Cloudflare R2 file store passed on 2026-12-30, but the status documents still say the trial is not done, and some lines still say FS-40-SETTINGSEED is "in review" and waits for Leo's Merge tap (PR #252 was merged as e136937 on 2026-12-30; issue #251 is done).
- Users: Leo (tablet or phone) and the next Lead and Code runs, who read the status documents first.
- Value: the status documents state exactly what is verified and what is not, so no later slice assumes more than the trial proved.
- Scope: record the trial result (facts stated by Leo in chat on 2026-12-30: bucket and bucket-scoped token created, five FILE_STORE variables set on the Render staging API, `/health` ok, Admin Take backup succeeded, two backup objects in the bucket; Admin sees the Admin screens; Settings shows all defaults); fix the stale FS-40-SETTINGSEED lines.
- Verified (staging only, synthetic data only): the R2 adapter and a real backup write on a real R2 bucket.
- Stays UNVERIFIED: read-back and restore from R2 (the restore drill on real R2), file uploads to R2 from the app, the production bucket, production credentials, a scheduled nightly job, and B1 (`PRODUCTION_REFUSED` and `R2_ENVS` stay refused; D102).
- Architecture: none (documents only). No new D number, because the trial records a result and decides nothing (D098 to D102 already cover R2 and B1).
- Out of scope: any code, config, migration, permission, secret or decision text; a new D number (none needed; if one seems needed, park needs-leo).
- Risks: overclaiming the trial. Mitigation: each edited line names the verified part and the UNVERIFIED parts.
- Effort: small, 5 files.

## Tasks

1. `docs/STAGING.md`: R2 section (FS-40-FILESTORE): replace "Status: not done" with "staging trial passed 2026-12-30, steps 1 to 7 done" and the exact verified and UNVERIFIED lists; "First Admin on staging": note that the permission matrix and default settings are now loaded by migrations 0026 and 0027 (the sections above it already describe them; add the cross-note only). Check: no secret or real value; names only.
2. `docs/PROJECT-STATE.md`: "Recently merged" add FS-40-SETTINGSEED (PR #252, e136937, merged 2026-12-30); fix the "In review" line and the "waits for Leo's own Merge tap" text in "Next slices", the FS-40-SETTINGSEED paragraph and the FS-40 row of the Slice status table; add the trial result to the FS-40 row and the FS-40-FILESTORE wording ("adapter built, trial passed on staging, rest UNVERIFIED").
3. `docs/PLAN.md` §15: items 10, 13 and 25(b) (and the item 27 stale "in review" wording if present): record the passed staging trial and keep the UNVERIFIED list.
4. `docs/CHANGELOG.md`: one new entry dated 2026-12-30 for FS-40-R2TRIAL-DOC.
5. Verify: `npm ci`, `npm run lint`, `npm test` exit 0; `git ls-files -s` shows no mode 100755 added; grep the diff for secrets.

Model plan: build sonnet; review sonnet (docs only, no risk path); fix sonnet, opus on a second attempt.

Commits (each starts with `FS-40-R2TRIAL-DOC`): `FS-40-R2TRIAL-DOC T1: STAGING R2 trial result`, `T2: PROJECT-STATE`, `T3: PLAN section 15`, `T4: CHANGELOG`.

## Tests

No new tests (documents only). "Tests pass" means `npm ci`, `npm run lint` and `npm test` exit 0 on the exact head, CI `test` and `e2e` green, no file mode 100755, no secret or real value in the diff. `npm run test:db` is not needed (no database change).

## Merge plan

- Branch `claude/fs-40-r2trial-doc` from updated `main`; one PR; merge method: merge commit, not squash. Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI, every `merge` gate and the D083 lines.
- Release policy: no deploy.
- Commits: every message starts with `FS-40-R2TRIAL-DOC`.

Risk: normal
CI required: yes
Files in scope: docs/plan-fs-40-r2trial-doc.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md, docs/PLAN.md, docs/STAGING.md

## Readiness

| Item | Status |
| --- | --- |
| Repository lheiiyy/tdms, labels, CI, merge commits allowed | READY |
| Staging trial facts (Leo's chat statement of 2026-12-30) | READY as a statement by Leo; not independently checked by Code |
| Connectors, secrets, hosting, database, migrations, browser tests, external costs | NOT REQUIRED |
| Production bucket, credentials, restore from R2, uploads, nightly job, B1 | UNVERIFIED (stay so) |

Owner checklist: reply `APPROVED` to build. Nothing else to do by hand.

APPROVED by lheiiyy on 2026-12-30

## Status

Built in T1 to T4. Tests: npm ci, npm run lint and npm test exit 0 (488 web tests passed).
