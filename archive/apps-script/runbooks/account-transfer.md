# Runbook: moving TDMS to another Google account

Status: **draft. No step has been rehearsed.** Decision: D069 (one personal Gmail owns dev, test and live; ownership must stay easy to move). Owner: Leo.

**[VERIFY]** means "to verify in spike S-09 (slice 0-011)". It marks every claim about how Google handles ownership, deployments, triggers, quotas or sign-in that has not been checked. Until S-09 is done and its results are written here, treat every [VERIFY] item as unknown. Nothing below is a guarantee.

## 1. What is tied to the account

| Item | How it is tied | Survives a move? | If not |
| --- | --- | --- | --- |
| Apps Script project (one per environment) | Owned by the account that created it; has a script ID | **Ownership transfers; script ID unchanged** (S-09, 2026-10-19, test project) | Recreate the project under the new account (new script ID), push the same commit |
| Script Properties (`ENV`, `DB_ID`, `DRIVE_ROOT_ID`; later `ARCHIVE_IDS`, `BACKUP_ROOT_ID`, mail sender, AI key if used) | Stored inside the project | **Travel with the project; all 3 present, values same** (S-09, 2026-10-19) | Enter them again; Leo keeps the values offline, never in the repository |
| Database spreadsheet | Owned by the account; has an ID | **Ownership transfers; ID unchanged** (S-09, 2026-10-19; a shortcut stays at the old location, F-S09-1) | A copy gets a new ID: change `DB_ID` |
| Mother folder `TDMS` and its Drive folder tree (D070): `TDMS-dev`, `TDMS-test`, `TDMS-live`, `_apps-script`, files, nightly backups | Owned by the account; `TDMS` is the single unit to transfer | **Folder: ownership transfers, ID unchanged, contents do not move with it** (S-09, 2026-10-19, `TDMS-test` only; after a transfer only a shortcut remains inside the folder, F-S09-3). The whole mother-folder transfer stays [VERIFY] | The `files` table stores Drive file IDs (ARCHITECTURE §9). Copies get new IDs, so a remap tool would be needed (not built) |
| Web app deployment and URL | Runs as the owner (`USER_DEPLOYING`, AD-01) | **Deployment and URL survive; "Execute as" follows the new owner** (S-09, 2026-10-19, F-S09-2) | Create a new versioned deployment; tell users the new URL |
| Triggers (the time-driven job worker, AD-07) | Created by and run as one account | [VERIFY] The trigger was still listed after the move, but which account owns it was not confirmed (S-09 T10); Google's documentation says installable triggers belong to the account that created them | Delete and recreate under the new owner |
| Authorisation of scopes | The owner authorises the script | First run by the new owner passed the environment guard (S-09 T7, 2026-10-19). Whether "Review permissions" is asked was not reported, so that part stays [VERIFY] | Open the project and run once as the new owner |
| Mail sender (CFG-007) | The address that sends reset links and notices | Daily mail limit of the new (personal) account: 100 (S-09 T8, 2026-10-19). Whether it may send as the configured address stays [VERIFY] | Change CFG-007 to the new account |
| Quotas (mail, triggers, run time, concurrency) | Per account type | Mail: 100 a day on a personal account (measured). Triggers, run time, concurrency and the Workspace figure stay [VERIFY] | Re-size digest and job rates |
| Editors (backup editor, G-08: `Hrad.tnd@gmail.com`, spelling confirmed by Leo 2026-10-09; answered 2026-10-08, not shared yet; recorded in setting CFG-107) | Sharing lists on the `TDMS-live` folder and the "TDMS live" project only (never the mother folder, D070, except the temporary share for the move in section 3 step 4) | Not carried over by default [VERIFY] | Read the address from CFG-107 and share again by hand with the same person |
| `clasp` login | `.clasprc.json` on each computer, per account | No | `clasp logout`, `clasp login` as the new account, delete the old file |
| `.clasp.<env>.json` | Holds the script ID, local and git-ignored | Only if the script ID is unchanged | Edit `scriptId` |
| Account security | 2-step verification and recovery options of the account | No | Turn on 2-step verification on the new account before it owns anything |
| Claude Drive/Sheets connectors | Connected to one account (gate G-09: to be disabled for the live account before real employee data, answered 2026-10-08) | No | Keep them off for live; reconnect only as Leo decides |
| GitHub `lheiiyy/TDMS`, CI | Not Google-bound; CI holds no Google credential | Yes | Nothing |

**Where things live (D070).** The mother folder `TDMS` holds `TDMS-dev`, `TDMS-test`, `TDMS-live` (each with its database sheet) and `_apps-script`. Apps Script projects are created at script.google.com and moved by hand into `_apps-script`; whether a project counts as part of the folder when ownership moves is [VERIFY]. In S-09 the projects were found in My Drive root, not in `_apps-script` (F-S09-4; finding only, D070 is unchanged). Moving a Drive item keeps its ID (confirmed for the folders and sheets on 2026-10-08), so `DRIVE_ROOT_ID` and `DB_ID` are not affected by the layout.

TDMS users and audit columns use employee IDs (D024), not Google accounts, so history does not depend on who owns the files.

## 2. Before a move

1. The backup editor is `Hrad.tnd@gmail.com` (G-08, answered 2026-10-08, spelling confirmed by Leo 2026-10-09), recorded in setting CFG-107. CFG-107 is a record and an input to this runbook; it grants no access. Leo shares by hand, in Drive and in Apps Script, and only the `TDMS-live` folder and the "TDMS live" project. The mother folder `TDMS` is never shared for this purpose (D070); it is shared only temporarily, and only with the new owner, during a move (section 3, step 4). Only Leo holds the password of this mailbox (Leo's statement). Turn on 2-step verification on both accounts, the owner account and the backup editor. It is the safest second hand-holder, and the natural first recipient.
2. Have the new account ready: 2-step verification on, recovery email and phone set.
3. S-09 was run on 2026-10-19 (T1 to T14 recorded in [spikes/S-09](../../../docs/spikes/S-09.md), including the round trip and the cleanup). The rehearsal used Leo's main Gmail as the second account; for any rerun use a new Gmail made only for the test. Rehearse on **test** first, never on live.

## 3. Steps

1. **Announce a maintenance window** and stop writes. Use the maintenance flag in `_meta` once slice 2-006 exists; before that, live has no users, so just stop using it.
2. **Take a dated backup** of the database and the Drive tree (ARCHITECTURE §17). Write down the date. The live deploy script asks for it as `--backup-date`.
3. **Record the inventory**: script ID, deployment ID and URL, the list of triggers, the Script Property names and values (kept offline).
4. **Add the new account as editor** on the Apps Script project, the spreadsheet and the mother folder `TDMS`. This is the only time the mother folder is shared (normally it is never shared, D070): only the new owner account, only for the move. Leo confirms this exception at move time; the alternative is to share and transfer each environment subfolder one by one and recreate `TDMS` under the new account.
5. **Transfer ownership** of the mother folder `TDMS` (one unit), then the spreadsheets and the Apps Script projects, in that order (S-09: ownership of a folder does not carry the items inside it; the old owner still owns them and only a shortcut remains inside the folder. After the transfer, put the real files back in the environment folder and check the contents of `DRIVE_ROOT_ID`, F-S09-3. The whole mother-folder transfer stays [VERIFY].). If an item cannot be transferred, stop and use section 4.
6. **As the new owner**: open the project, authorise it, and check that the Script Properties are present (they travelled in S-09). Re-enter any that are missing. `ENV` must stay `live`.
7. **Create a new versioned web app deployment** (execute as the owner; access as AD-01 allows) and note the URL. In S-09 the existing deployment and URL survived and "Execute as" followed the new owner, so a new deployment may not be needed (F-S09-2).
8. **Check the triggers**, and recreate them under the new owner if needed [VERIFY: S-09 did not confirm which account owns a moved trigger].
9. **Update** CFG-007 (mail sender), `clasp login`, and `.clasp.live.json` if the script ID changed. Push code only if needed, with `node tools/deploy.js live --live --backup-date yyyy-mm-dd`.
10. **Smoke test**: the environment guard (`ENV` equals the `_meta` marker), then sign-in, one read and one write (and `system.ping` once it exists).
11. **Lift the maintenance flag.**
12. **Remove the old account's access** to all three items, delete its `.clasprc.json`, and review the connectors. Record the date and the new owner in DECISIONS and PROJECT-STATE.

## 4. Fallback when ownership cannot be transferred (copy and re-point)

1. Make copies of the spreadsheet and the Drive tree under the new account (all IDs change).
2. Create a new Apps Script project there and push the same commit with `clasp`.
3. Enter the Script Properties again, with the new `DB_ID` and `DRIVE_ROOT_ID`.
4. Remap the Drive file IDs stored in the `files` table. **No tool exists for this**; it would be a new slice.
5. Continue from step 7 above.

## 5. Verification (spike S-09, slice 0-011)

Run on the **test** environment, moving it to a second Gmail. The click-by-click steps and the per-check report lines are in [spikes/S-09](../../../docs/spikes/S-09.md) (per-environment path plus a dummy folder; the whole mother-folder transfer stays [VERIFY] until a real move). Leo must provide the second Gmail, and the "TDMS test" Apps Script project must already exist. For every [VERIFY] row, record: what worked, what did not, the exact steps used, and any change of ID or URL. Then replace "[VERIFY]" in this file with the result and the date.

**Results (2026-10-19).** T1 to T14 are recorded in [spikes/S-09](../../../docs/spikes/S-09.md); the [VERIFY] marks above are replaced only where those results answer them. **Round trip verified (2026-10-19, test items):** the spreadsheet, the project and the `TDMS-test` folder were transferred to the second account and back, all three accepted, IDs unchanged, Script Properties present, the environment guard passed, and the old owner kept access. Afterwards the folders were put back in place by hand and the transfer shortcuts removed, which confirms the step "put the real files back and check `DRIVE_ROOT_ID`". The mother-folder transfer, triggers, "Review permissions", the mail sender and the Workspace limits stay [VERIFY].

## 6. Not covered

A move to a company Google Workspace domain (where the "within the company domain" access fallback of AD-01 exists), and the later PostgreSQL migration.
