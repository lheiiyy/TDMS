# PH-0 phase exit review (ROADMAP R-11)

Written in slice 0-010 (2026-10-19). It lists what passed and what did not, without rounding up. Status: **accepted by Leo on 2026-10-19**, with the gaps below (the dev push is still to be confirmed by Leo).

## Acceptance criteria (ROADMAP PH-0)

| Criterion | Result |
| --- | --- |
| `npm test` passes with the ARC checks active and proven to fail on a planted violation | **Pass.** 121 pass, 5 skipped (ARC-05, 06, 09, 11, 12 are pending by design), 0 fail. Each active check has planted-violation fixtures |
| dev, test and live each have their own Apps Script project, spreadsheet, Drive folder and Script Properties | **Pass** (0-002 to 0-004; the live shell is empty, no web app deployment) |
| A deliberately mismatched environment refuses to start | **Pass for the guard logic and the spike check** (S-08). The run-time refusal in the real pipeline is slice 2-006 |
| Spikes have a written result | **Partly, as amended by D074.** Written: S-01 (Android), S-05 (Android), S-06, S-08, S-09. S-07 is partial. Not run, moved just in time: S-04 and S-07 (before 2-003), S-02 (before 4-001), S-03 (before 6-005). S-05 on iOS Safari is open and is measured in 9-011 |
| Any failed spike has its fallback recorded in ARCHITECTURE | **Pass.** No spike failed; ARCHITECTURE Appendix A records each result and each gap |

## Definition of done

| Item | Result |
| --- | --- |
| Three environments exist and are documented | Pass ([dev-environment runbook](../archive/apps-script/runbooks/dev-environment.md)) |
| No secret or ID is committed | Pass (repo-wide ID test and ARC-13 are active) |
| PROJECT-STATE names the account owner and the environment table | Pass |
| Docs updated; PROJECT-STATE and CHANGELOG updated | Pass |
| Schema tag set | Not applicable: the first schema freeze (SG-1) is in PH-2 |
| Test environment promoted | **Gap.** The promotion tool (dev to test) and reset-to-seed are deferred until there is seed data; dev and test are pushed by hand with `tools/deploy.js` |

## Gaps and open items (honest list)

1. **Four spikes not run** (S-02, S-03, S-04, S-07), moved just in time by D074. A consumer slice whose spike has not run is not issued.
2. **S-05 on iOS Safari not measured** (and S-01 on iOS). Open; measured in slice 9-011 with a new small probe. The in-memory fallback of ARCHITECTURE §1.5 is neither triggered nor excluded.
3. **S-06 limits not measured:** trigger count and runtime, concurrent executions, run time, the Workspace figure. Open for Leo: whether 100 mails a day is enough.
4. **S-09:** run on the test items with Leo's main Gmail as the second account (rerun rule: a new Gmail). Still [VERIFY]: which account owns a moved trigger, whether "Review permissions" is asked, the mother-folder transfer, the mail sender. Findings F-S09-1 to F-S09-5 are findings only; D070 is unchanged (the projects sit in My Drive root, not `_apps-script`).
5. **Closed for test (2026-10-19):** Leo pushed the clean main to dev and test with `tools/deploy.js`, and the spike files are gone from the TDMS test project (Leo checked the editor). **Dev: pushed, not yet confirmed by Leo** (the manifest scope on both projects is also still to be confirmed). The live project has never been pushed; the live push is Leo's, after a dated backup (runbook, "Before any real data").
6. **G-08 is open** (sharing and 2-step verification on both accounts) and must close before the first real data import. **G-09 is open** (disable the Claude Drive and Sheets connectors for the live account before real employee data; the Drive connector is bound to the owner account, F-S09-5).
7. **No recorded decision** for using `clasp` (Apps Script API) to push to dev and test; Leo pushes by hand after each merge.
8. **S-01 on iOS Safari is not measured.** 4-006 is unblocked (Leo, 2026-10-19): it depends on the recorded S-01 result, and its acceptance is lazy load verified on iOS Safari, with the AD-03 fallback if it fails.
9. Model items still open elsewhere (not PH-0): M2, M3, M5, M6, M7, M8, `ai_call_log`, the coaching survey source, the "Closing" state, ISS-P2-09 (a `withdrawn` status for approval requests).

## Verdict

PH-0 delivers the repository, the test runner with the architecture checks, three isolated environments and the platform results that were measured. It does not meet the original "all nine spikes" line; D074 replaces that line. **Recommendation: accept PH-0 as closed with the gaps above**, then plan PH-1.
