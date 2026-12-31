# UAT script: platform parts (FS-01 to FS-39)

Prepared by slice FS-40-PREP (issue #236, documents only). It is part of the FS-40 exit ([FS-40-CHECKLIST](FS-40-CHECKLIST.md), step B-11). Nobody has run it yet: every box is empty.

## Rules for this script

- Run it on staging first (`https://tdms-web-staging.onrender.com`, [STAGING](STAGING.md)), on a phone, a tablet and a desktop. The first load after idle takes 30 to 60 seconds; wait and tap Try again.
- **Synthetic data only.** Every value below is made up. Never type a real name, real Employee ID, real mobile number, real address or real password. If a step needs a value, use the fake one printed here or invent a similar one clearly marked `UAT`.
- Fake values used: Employee IDs `900001` to `900006` (the sign-in handle, digits only); names `Uat Admin`, `Uat Senior`, `Uat Manager`, `Uat Supervisor`, `Uat Officer`; people `Ana Testperson`, `Ben Sampleperson`; mobile numbers `09000000001` and `09000000002`; sender and addresses only at `example.test`. Passwords are typed by you and are never written in this file, an issue or a chat.
- Who: the role that does the step. Roles are Officer, Supervisor, Manager, Senior Manager and System Admin. "API" means the step has no screen yet (queue, approvals inbox, delegations); call the route with `curl` as shown, using a cookie file from step U-01 and the header `X-TDMS-CSRF: 1` on every write. Replace `<web>` with the site address.
- Pass or fail: tick one box. A fail gets an issue with the step number, what the screen showed and the time; never paste a secret. Stop the run on a fail marked **STOP**.
- Screen labels were read from the source on 2026-12-27. If a label differs slightly on your screen, tick Pass when the meaning is the same and write the difference in the note.

`curl` pattern for API steps (bash; the cookie file holds the session and is deleted at the end of the run):

```
curl -s -c uat.cookies -H "Content-Type: application/json" -H "X-TDMS-CSRF: 1" -d '{"hr_employee_no":"900001","password":"<typed on your computer>"}' <web>/api/v1/auth/sign-in
curl -s -b uat.cookies <web>/api/v1/auth/me
curl -s -b uat.cookies -H "Content-Type: application/json" -H "X-TDMS-CSRF: 1" -d '{ ... }' <web>/api/v1/<route>
```

The web client sends the sign-in body `hr_employee_no` and `password` (`apps/web/src/auth/client.ts`); API-CONTRACT `auth.signIn` names the same field (the earlier gap, PLAN §15 item 25(g), was closed by FS-40-APICONTRACT). A write also sends the CSRF header. Do not store the password in the shell history if it can be avoided.

## Setup (once)

| Step | Who | Action | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| S-1 | System Admin (Leo) | On staging, confirm the database holds only synthetic data (no real person). If unsure, stop and ask. | You can say yes with certainty. | [ ] | [ ] |
| S-2 | System Admin | Run the first-Admin script from [STAGING](STAGING.md) "First Admin on staging" with Employee ID `900001` and short name `Uat Admin`, only if no user exists yet. If an Admin exists, use it. | The script prints one user ID. | [ ] | [ ] |

## U-01 to U-05 Sign in, sign out, password change and reset

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-01 | Any | Open the site. On the Employee ID field type `900001` and the temporary password; tap Sign in. Repeat on a real iPhone (open item: iPhone test, PROJECT-STATE). | The change-password screen is the only screen shown. Signed-in name appears. | [ ] | [ ] |
| U-02 | Any | Change the password: a wrong current password first, then a weak new password, then a good one. | Wrong current password: the same kind of message as a wrong sign-in. Weak password: the rule is shown. Good password: the shell opens with the short name and a Sign out button. | [ ] | [ ] |
| U-03 | Any | Reload the page. | Still signed in. | [ ] | [ ] |
| U-04 | Any | Tap Sign out. Reload. | Sign-in screen; still signed out after reload. | [ ] | [ ] |
| U-05 | Any | Type a wrong password for `900001` until paused. | First failures: "The Employee ID or password is not correct." After the limit: "Too many attempts. Try again in N minutes." An unknown ID `999999` shows the same wrong-password message. | [ ] | [ ] |
| U-06 | Any (API) | `POST /api/v1/auth/password-reset/request` with the identifier `900001` and again with `999999`. | Both answers look the same (no hint which ID exists). With mail off, no mail is sent. | [ ] | [ ] |
| U-07 | System Admin | The sign-in screen says to ask the System Admin for a new temporary password. On the Users screen use the Temporary password action for `Uat Officer`, then sign in as that user. | The change-password screen is forced again. | [ ] | [ ] |
| U-08 | Any | Leave a signed-in session idle past the idle limit (CFG-001), or ask Leo to end it from Users. Then act. | The sign-in screen with a notice that the session ended. | [ ] | [ ] |

## U-10 to U-15 Users administration

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-10 | System Admin | Open Administration, Users. | The list shows `Uat Admin`. No sideways scroll at any width. | [ ] | [ ] |
| U-11 | System Admin | New user: Employee ID `900002`, Name `Uat Senior`, role Senior Manager. Repeat for `900003` Manager, `900004` Supervisor, `900005` Officer. | Each user appears; a temporary password is shown once on screen (write it on paper, not in a file). | [ ] | [ ] |
| U-12 | System Admin | Create `900002` again. | A clear "already exists" style message; nothing duplicated. | [ ] | [ ] |
| U-13 | System Admin | Change the role of `Uat Officer` to Supervisor and back; the screen asks for a reason. | The role changes; the reason is required. The Audit log (U-33) shows both changes. | [ ] | [ ] |
| U-14 | System Admin | Try to change your own role, or deactivate the only System Admin. | Refused with a plain message ("the last active System Admin cannot be changed"). | [ ] | [ ] |
| U-15 | System Admin | Deactivate `Uat Officer` with a reason; then reactivate. While deactivated, try to sign in as that user. | Deactivated: sign-in refused with the same message as a wrong password. After reactivation, sign-in works with a new temporary password. | [ ] | [ ] |

## U-20 to U-24 Roles and permissions

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-20 | Officer | Sign in as `900005`. Look at the menu. | Administration items for Users, Settings, Audit log and Permission matrix are not shown. | [ ] | [ ] |
| U-21 | Officer (API) | `GET /api/v1/admin/users` with the Officer's cookie. | `FORBIDDEN` (403) with a plain message; no data. | [ ] | [ ] |
| U-22 | System Admin | Open Permission matrix. Change one cell for a test role, save with a reason, then change it back. | The change saves with an audit row; the next request by that role uses the new cell. Restore the cell. | [ ] | [ ] |
| U-23 | Manager | Sign in as `900003`. Open Settings and Audit log. | Settings: not shown or denied. Audit log: shown only for Senior Manager and System Admin; a Manager is refused. | [ ] | [ ] |
| U-24 | Any (API) | Call `GET /api/v1/auth/me` without a cookie. | `AUTH_REQUIRED` (401). | [ ] | [ ] |

## U-30 to U-34 Master data, settings and audit

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-30 | System Admin | Open Brands. Create `UAT Brand` with code `UATB`. Edit its name. Deactivate it with a reason, then reactivate. | Each change shows; a deactivated brand is left out of active lists. | [ ] | [ ] |
| U-31 | System Admin | Do the same for Regions, Locations (type store, brand `UATB`), Positions, Stations and Programs. | Same result for each. A record that something refers to is deactivated, never deleted. | [ ] | [ ] |
| U-32 | System Admin | Open Lookups and Holidays and Settings. Read them; change one holiday date to a fake one and back. | Values show; changes need a reason where asked. | [ ] | [ ] |
| U-33 | System Admin | Open Audit log. Filter by the user and by a date. | Rows for U-11, U-13, U-15 and U-30 appear with who, what and when. No password, token or full address in any row. | [ ] | [ ] |
| U-34 | Senior Manager | Open Audit log as `900002`. | The log opens (read only); no edit or delete control. | [ ] | [ ] |

## U-40 to U-45 Imports with review

Use only the made-up CSV text below, saved by you as a file or pasted where the screen allows. Column names are the required ones of each kind (`packages/shared/src/master-import-rules.ts` and `packages/shared/src/hr-masterlist-rules.ts`). Upload size limit is 2 MB.

Brands file (kind Brands):

```
legacy_ref,code,name
UAT-B1,UATB2,UAT Brand Two
UAT-B2,UATB3,UAT Brand Three
```

HR masterlist file (kind HR employees); `location_ref` is the reference of a store you created in U-31, and `position_ref` that of a position:

```
legacy_ref,first_name,last_name,mobile,hr_employee_no,location_ref,position_ref
UAT-H1,Ana,Testperson,09000000001,900101,<store ref>,<position ref>
UAT-H2,Ben,Sampleperson,09000000002,900102,<store ref>,<position ref>
```

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-40 | System Admin | Imports: choose Brands, upload the brands file. Follow Validate, then preview. | Status moves Uploaded, Validated, Previewed. Counts match the file (2 valid). | [ ] | [ ] |
| U-41 | System Admin | Submit, then Verify and Commit (an Admin decides master data kinds). | Status Committed; the two brands appear in Brands. | [ ] | [ ] |
| U-42 | System Admin | Upload the same file again. | Rows show "Already imported" or a clear duplicate message; nothing doubles. | [ ] | [ ] |
| U-43 | System Admin | Upload a file with a missing required column (delete `name`). | Refused at validation with the column named; nothing is saved. | [ ] | [ ] |
| U-44 | System Admin | Upload the HR masterlist file. Review: reconciliation block, possible duplicates, rejected rows. Commit. | Two people and employees are created; the reconciliation block adds up; one-time temporary passwords are NOT part of the HR kind (it makes no accounts). | [ ] | [ ] |
| U-45 | Non-Admin | As a Manager, open Imports. | A Manager cannot decide an Admin import; the Verify and Commit controls are absent or refused. A Trainee import is decided only by an EXECom officer. | [ ] | [ ] |
| U-46 | System Admin | Upload the TDD team kind with two synthetic users (columns per `packages/shared/src/tdd-team-rules.ts`, a digits-only HR number such as `900201`). Commit. | Accounts are made with one-time temporary passwords shown once; closing the panel clears them. | [ ] | [ ] |

## U-50 to U-56 People screens

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-50 | System Admin | Open People, Employees. Search and filter by Active, Deactivated and location. | The two employees from U-44 show; filters work on the loaded page. | [ ] | [ ] |
| U-51 | System Admin | Open `Ana Testperson`. Read the profile. | HR number, location, position, status, dates and person record show. | [ ] | [ ] |
| U-52 | System Admin | Add a person `Cara Fakeperson` with mobile `09000000003`. | Created with a person ID. | [ ] | [ ] |
| U-53 | System Admin | Add a person with the same name and mobile as `Ana Testperson`. | A possible-duplicate prompt lists the match; you can stop or continue as the screen offers. | [ ] | [ ] |
| U-54 | System Admin | Merge the duplicate into the person to keep, with a reason. | The merge succeeds; one person remains; the history shows the merge. | [ ] | [ ] |
| U-55 | Manager | Open People as `900003`. | The screen opens read only for roles that may read; write buttons are absent. Officer and Supervisor cannot open People (open item, PLAN §15 item 19(a)). | [ ] | [ ] |
| U-56 | Manager | Check that the HR number, mobile and birth date show to Manager. | Records what is shown today. **Not a pass or fail:** field-level visibility (gate C-1) is not built; write what you saw. | [ ] | [ ] |

## U-60 to U-65 Deactivation approval

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-60 | System Admin | On `Ben Sampleperson`'s profile choose the deactivation request and give a reason. | A request appears under Deactivation requests with status Pending. The employee is still Active. | [ ] | [ ] |
| U-61 | System Admin (API) | `GET /api/v1/approvals` (cookie of a Senior Manager, `900002`). | The request is listed for a role that may decide; your own requests never show in your own inbox. | [ ] | [ ] |
| U-62 | Senior Manager (API) | `POST /api/v1/approvals/<approval id>/decision` with `{"row_version":<n>,"decision":"approved","remark":"UAT"}`. | The employee becomes Deactivated and drops from active lists. If the employee has a linked user, that user loses access at once. | [ ] | [ ] |
| U-63 | System Admin (API) | Request another deactivation, then `POST /api/v1/deactivations/<approval id>/withdraw` with a reason. | The request is withdrawn; the employee stays Active. | [ ] | [ ] |
| U-64 | Senior Manager (API) | Try to decide a request that this user made. | Refused. | [ ] | [ ] |
| U-65 | System Admin | Deactivate a linked user (a user with an employee) through the user path. | The user cannot sign in; the audit log shows the action with the reason. | [ ] | [ ] |

## U-70 to U-73 Queue

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-70 | Supervisor (API) | `GET /api/v1/queue` after U-62. | Items that the deactivation left open (none if nothing was assigned: record "empty", a valid answer on synthetic data). | [ ] | [ ] |
| U-71 | Supervisor (API) | If an item exists: `POST /api/v1/queue/<id>/reassign` with `{"row_version":<n>,"new_assignee":"<user id>","remark":"UAT"}`. | The item moves to the new assignee; one audit row `QUEUE.REASSIGNED`. | [ ] | [ ] |
| U-72 | Supervisor (API) | `POST /api/v1/queue/<id>/close` with `{"row_version":<n>,"reason":"UAT"}`. | The item closes; one audit row `QUEUE.CLOSED`. | [ ] | [ ] |
| U-73 | Officer (API) | `GET /api/v1/queue`. | `FORBIDDEN`. | [ ] | [ ] |

No production source registers queue items yet (PLAN §15 item 21(b)), so an empty queue is expected until each owning module is built.

## U-80 to U-84 Delegations

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-80 | Supervisor (API) | `POST /api/v1/delegations` with `{"to_user_id":"<Manager user id>","start_date":"<today>","end_date":"<in 3 days>","reason":"UAT"}`. | A delegation request is created, pending. | [ ] | [ ] |
| U-81 | Manager or Senior Manager (API) | `GET /api/v1/delegations`, then decide it through the approvals route as in U-62, by the role the DL-02 rule allows (PLAN §15 item 11). | After approval the acting banner shows for the delegate on the screen, with the delegated role. | [ ] | [ ] |
| U-82 | Supervisor (API) | `POST /api/v1/delegations/<id>/cancel` with `{"row_version":<n>,"reason":"UAT"}` (requester only). | Cancelled; the banner is gone. | [ ] | [ ] |
| U-83 | System Admin (API) | `POST /api/v1/delegations/<id>/end` with `{"row_version":<n>,"reason":"UAT"}`. | Ended early by Admin; audit row `DELEGATION.ENDED`. | [ ] | [ ] |
| U-84 | Officer (API) | `POST /api/v1/delegations`. | `FORBIDDEN`. | [ ] | [ ] |

## U-90 to U-93 Operations (System Admin)

| Step | Who | What to click or call | Expected | Pass | Fail |
| --- | --- | --- | --- | --- | --- |
| U-90 | System Admin (API) | `POST /api/v1/admin/backups`, then `GET /api/v1/admin/backups`. Only on staging. | A backup appears, newest first, with a manifest hash. A non-Admin is refused. | [ ] | [ ] |
| U-91 | System Admin (API) | `POST /api/v1/admin/integrity`. | A report with no problems on synthetic data. | [ ] | [ ] |
| U-92 | Any | Open the API address (see [STAGING](STAGING.md), Addresses) followed by `/health`, then by `/ready`. | `/health` returns only `{"status":"ok"}`; `/ready` returns `{"status":"ready"}`. | [ ] | [ ] |
| U-93 | Any | Test at three widths (phone, tablet, desktop) on a sample of screens: Users, People, Imports. | No sideways scrolling; buttons are easy to tap; focus is visible. | [ ] | [ ] |

## Sign-off

- Run on: staging / production (circle one). Date: ______. Build: ______ (the commit hash shown by the deploy).
- Steps run: ______ of 59. Failed steps with issue numbers: ______.
- Run by: ______ (Leo). After the run, delete `uat.cookies` and end all test sessions.
