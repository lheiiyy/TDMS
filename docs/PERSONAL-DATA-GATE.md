# Personal-data readiness gate: draft answers

**Status: DRAFT - NOT SIGNED - gate closed.**

This file records draft written answers to [PLAN](PLAN.md) §13 items 1 to 8, and restates item 9. It was drafted in slice FS-33 (issue #214) from the project documents only. It is not legal advice, and it does not replace advice on the Philippine Data Privacy Act. The gate is NOT passed by this file. It stays closed until Leo has answered every "Leo must confirm" point and signed each section in a later, separate step; until then FS-34 to FS-39 stay blocked and no real personal data enters any environment (CLAUDE.md; [PLAN](PLAN.md) §13 item 6).

Reading guide: "Draft answer" holds only facts that a repository document states (the document and section are named). "Proposal" marks a suggestion that is not a decision. "Leo must confirm" lists facts only Leo, HR or company IT can give. Nothing here states a region, a vendor setting, a retention period or a person's name that the repository documents do not state.

## 1. Data inventory (PLAN §13 item 1)

**Draft answer.** Personal data the system is designed to hold, from [DATA-MODEL](DATA-MODEL.md):

- Persons (ENT-020): first, middle and last name, suffix, mobile number, optional birth date (used only in the duplicate check, D072).
- Person aliases (ENT-021): TEMP ID and HR number values, with validity dates.
- Employees (ENT-022): HR employee number (text), location, position, employment type, agency name, status, date hired, regularization date, date separated.
- Employee assignments (ENT-023): dated location and position history.
- Users (ENT-024): HR number as sign-in handle, short name, email, role, password hash (argon2id), failed attempts, cooldown, last login time, EXECom flag. Sessions (ENT-030) and password resets (ENT-031) hold hashed tokens only.
- History and recovery stores (DATA-MODEL §3): status and record history with old and new values (ENT-118, append-only, so it keeps values after a correction), and recycle bin snapshots of deleted rows (ENT-116, whole row as JSON).
- Import rows (ENT-047): the raw values of every uploaded row, including the HR masterlist path (D022, D023), are kept with the batch as evidence.
- Station certifications (ENT-070): person, employee, station, dates and the officer who recorded them.
- CAPAR corrective actions (ENT-094): "person responsible" is a user or a named person; D082 (4) limits the pilot to position only, with no employee or trainee personal information.
- KPI and coaching records (ENT-101 to ENT-103): per-officer monthly targets, coaching survey results and team attendance (present, late, absent) by user.
- Records about people in later modules: trainee enrollments and station results (ENT-041, ENT-042), assessments and grades (ENT-043), TL enrollments (ENT-060), uniform transactions (ENT-063), validations and certifications (ENT-071), attendance (ENT-046), CAPAR findings and photos (ENT-092, ENT-093), files (ENT-005), the audit log (ENT-117, with `hr_employee_no` and old and new values) and the email log (ENT-007, recipient user and template only).
- Whose data: employees of the company, trainees and Team Leaders, and the Training and Development (TDD) staff who hold accounts ([PLAN](PLAN.md) §13 item 1; DATA-MODEL ENT-020 to ENT-024).
- What exists today: on staging, with synthetic data only ([STAGING](STAGING.md) intro), the tables built so far: users, sessions and password resets, the audit log, status and record history, the email log, files, the recycle bin, approvals, delegations and the import tables (migrations in `db/migrations`). The person, employee, trainee and CAPAR tables are built by FS-34 to FS-39 and later modules; FS-34 to FS-39 are blocked by this gate ([PLAN](PLAN.md) §11.6).

**Leo must confirm.**
- That this list is complete, and whether any field in it should not be collected at all (for example birth date, mobile number, agency name).
- Whether any category of special or sensitive personal information (as the law defines it) will be stored, for example in CAPAR findings or photos, and who judges that.
- The approximate number of people whose data will be held.

**Sign-off.** Leo: pending. Date: pending.

## 2. Purpose and who may see each field (PLAN §13 item 2)

**Draft answer.** Purpose: running training and development work (orientation, station certification, Team Leader monitoring, store visits and CAPAR follow-up) as described in [DATA-MODEL](DATA-MODEL.md) and [ROADMAP](ROADMAP.md). Visibility is by role and is enforced by the server, never by hiding a screen ([PERMISSIONS](PERMISSIONS.md) header, §3). From [PERMISSIONS](PERMISSIONS.md) §8 (module by action matrix) and §1:

- Person and Employee: view by O, S, M, Sr and A; create only by A through the HR import; edit and single add are open items (AMB-04); deactivation approval and administration by A. Store Head (SH) and Area Manager (AM) cells are provisional and deny in v1 because no SH or AM accounts exist (§1).
- Users and roles: view, create, edit and administer by A only (PERM-110).
- Trainees, Team Leaders and Proficiency: view by O, S, M, Sr and A (SH and AM denied for trainees and TLs); writes by the roles in the §8 rows.
- CAPAR: view by O, S, M, Sr and A; findings and photos by the assigned officer, S, M, Sr, and A with a reason.
- Audit log: view by Sr and A only (PERM-113); nobody edits or deletes it.
- Files: checked by category and role on every request; restricted library files S, M, Sr, A (PERM-071).
- Sensitive actions (role change, deactivation, password reset, Admin edit or delete) need a written reason (AR-11).
- EXECom flag: confers one capability (the trainee import decision) and no view right (§6).
- Field level: PERMISSIONS defines access by module and action, not by field. No document defines per-field visibility inside a record (for example hiding mobile number or birth date from a role that can view the person).

**Leo must confirm.**
- Whether every role that can view Person and Employee records (including Officers) needs the HR number, mobile number and birth date, or whether some fields should be limited to A or HR (this would be a PERMISSIONS and permission-id change, needing Leo's OK in its own slice).
- The AMB-04 decision on who may add or edit a single person or employee.
- The written purpose statement HR wants on file for each category in item 1.

**Sign-off.** Leo: pending. Date: pending.

## 3. Hosting, encryption, account ownership (PLAN §13 item 3)

**Draft answer.** From [STAGING](STAGING.md) intro and §Settings, [DECISIONS](DECISIONS.md) D082 and D090, [PLAN](PLAN.md) §7:

- Staging (synthetic data only): API on a Render free web service in the Singapore region (`region: singapore` in `render.yaml`, STAGING); PostgreSQL 16 on Neon free, "AWS Singapore" (STAGING intro; D082); web as a Render static site, whose location Render chooses and the Blueprint cannot set (STAGING, FS-04-BP2). D082 earlier named Cloudflare Pages for the web and Cloudflare R2 for files and backups "later"; STAGING (D090) now records the web on Render. Nothing in the repository says Cloudflare R2 is set up.
- Encryption in transit: the API refuses to start unless `DATABASE_URL` uses `sslmode=require` or `sslmode=verify-full`; `require` is the current staging value and `verify-full` is the target (STAGING, Settings and known risks). The Render and Neon endpoints are `https://` (STAGING, Addresses). Whether HTTPS is enforced at each host is the hosts' behaviour and is not documented in the repository.
- Encryption at rest: not documented in the repository for Render or Neon. D082 (5) says a nightly "encrypted `pg_dump`" to R2 is required before the pilot; the FS-26 backup as built does not state encryption (ARCHITECTURE §17). Do not assume it.
- Account holder: D082 (3) says the owner is Leo's personal Gmail with 2-step verification, "moved to a company account before any employee data". D095 (G-08) records Leo's answer that 2-step verification is on for GitHub, Render, Neon and Cloudflare and that a second admin or written recovery path is in place.
- Ownership transfer: D082 (3) requires the move to a company account before employee data; no written transfer procedure for Render, Neon or Cloudflare exists in the repository (the archived Apps Script transfer runbook is history only).
- Production hosting is not decided and production is refused until FS-40 (STAGING, Known risks; `APP_ENV`).

**Leo must confirm.**
- The production region for the database, API, web and file store, and whether data residency in the Philippines is expected by HR or legal advice.
- Whether the free tiers of Render and Neon are acceptable for any real data, and each host's encryption at rest and backup terms (company IT or the host documents).
- The company account that will own Render, Neon and Cloudflare, who holds it, the date of the move from the personal Gmail, and the written transfer steps.
- Whether a data processing agreement or equivalent is needed with each host.
- Cloudflare: whether R2 or Pages is actually in use, and in what region.

**Sign-off.** Leo: pending. Date: pending.

## 4. Retention and deletion (PLAN §13 item 4)

**Draft answer.** What the documents say today:

- "Delete" never physically deletes business data: it moves the record to the Recycle bin, Admin only, with a reason and an audit row; referenced records are deactivated instead (D021; [CONFIGURATION](CONFIGURATION.md) FX-025; [PERMISSIONS](PERMISSIONS.md) §8).
- Persons and employees are deactivated, and a hard delete is allowed only when nothing references the record (DATA-MODEL ENT-020, ENT-022). Aliases are end-dated and never removed (ENT-021). Appended history (assessments, assignments, audit) is never edited or removed; a correction is a new row (DATA-MODEL, ENT-043 and the "A" history code; "X" is the never-deleted or deactivated code, DATA-MODEL §1.2).
- The audit log is immutable, with a yearly archive past about 50,000 rows (DATA-MODEL ENT-117; PERMISSIONS §8 "Audit log").
- Purge of the Recycle bin is not built; the purge policy CD-25 is deferred (CONFIGURATION CD-25, 2026-12-18; PLAN §15 item 9).
- Database backups keep the newest 14 (CFG-093; G-02; CONFIGURATION CD-22).
- A daily purge of expired sessions, used reset tokens and old exports is designed as job J-09 (ARCHITECTURE §10.2). It is not built: the purge is deferred (DATA-MODEL ENT-030; migrations 0007 and 0016).
- [DATA-MODEL](DATA-MODEL.md) §13 (Data ownership matrix) already says: Person is "Kept; never deleted" (line for Person), and the audit log, status and record history and the recycle bin are "Kept forever" and edited by nobody. Import rows are kept as evidence (ENT-047).

**Proposal (not a decision; it conflicts with DATA-MODEL §13).** The proposal below goes against §13, which says Person is never deleted and the audit log, history and recycle bin are kept forever. It would need a change to DATA-MODEL §13 and ENT-116, which only Leo can approve in its own slice. Keep employee and training records while the person is employed and for a period after separation chosen by HR; at the end of that period, anonymise the person's name, mobile number and birth date in place instead of deleting the row, so that append-only history, audit rows and counts stay consistent; define this as one written rule for the Recycle bin purge (CD-25). Apply a shorter period to uploaded photos and files than to the training record. A request from a person to correct or erase data goes to the Admin, with a reason, and is answered by deactivate, correct (new row) or anonymise.

**Leo must confirm.**
- Whether to keep DATA-MODEL §13 as written (never delete a Person; keep audit, history and recycle bin forever, which leaves no way to erase a person's data) or to change it so that anonymisation in place and a Recycle bin purge are allowed.
- The retention period for each category in item 1 (no number is proposed here).
- Whether anonymisation in place is acceptable where the audit log holds `hr_employee_no` and old and new values.
- Who may approve an erasure or correction request, and the answer time.
- The CD-25 purge policy.

**Sign-off.** Leo: pending. Date: pending.

## 5. Backups (PLAN §13 item 5)

**Draft answer.** From [ARCHITECTURE](ARCHITECTURE.md) §17 and [PLAN](PLAN.md) §15 item 13 (FS-26):

- What is built: a full logical backup of every table in `public` except `_meta`, written through the FileStore port as one gzip object plus a manifest with a SHA-256 hash, read back and compared before old backups are pruned. Retention keeps the newest 14 (CFG-093, G-02). Triggers: the nightly job, the npm script, and on demand.
- Restore: only a CI restore drill into a separate migrated database exists. A reviewed manual restore procedure with the Admin is to be written before FS-40 (PLAN §15 item 13(d)). Who may restore in production is not yet written down.
- **Production backup target: UNVERIFIED.** The production object store, its account, bucket and credentials are not selected (PLAN §15 items 10 and 13(a)); until they exist `FILE_STORE_PROVIDER` is `fake` or `local`, which is for development and test only. No host schedule exists on Render or Neon (item 13(b)). D082 (5) names Neon's 6-hour restore "for now" and a nightly encrypted `pg_dump` to R2 as its own slice before the pilot; this file does not confirm either is in place.
- Uploaded files are not part of the backup (database only; AO-05 open; item 13(c)).
- The backup file contains the full data of every table, so it is itself personal data once real data exists.

**Leo must confirm.**
- The production backup location, its region and encryption, who holds the credentials, and the retention in days.
- Who may run a restore and who must be told when one is run.
- Whether uploaded files and photos need a backup (AO-05).
- That the nightly schedule is created on the host before real data enters.

**Sign-off.** Leo: pending. Date: pending.

## 6. No real data in development or staging (PLAN §13 item 6)

**Draft answer.** The rule is written in CLAUDE.md ("Development and staging never hold real personal data"; no real personal data in any environment before this gate, [PLAN](PLAN.md) §6 FS-33), in [STAGING](STAGING.md) ("Staging holds no real data of any kind") and in D082 (4) and D095 (G-09 point 1: only staging and dev exist, with no real personal data). Production is refused by the settings check until FS-40 (`APP_ENV`, STAGING Settings). Imports are tested with synthetic data (PLAN §11.6 FS-37). Open follow-ups that need Leo before real users: the iPhone test of staging sign-in (PROJECT-STATE) and the `training_type` lookup values (PROJECT-STATE).

**Leo must confirm.**
- That no real employee data is on staging or any development machine today, including in the FS-32 import test files (FS-32 imports master data, not people).
- How a real HR masterlist will be moved to production without passing through any Claude session (G-09), and who runs it.

**Sign-off.** Leo: pending. Date: pending.

## 7. Breach response (PLAN §13 item 7)

**Draft answer.** The repository documents contain no breach procedure. Facts that bear on it: the audit log records sensitive actions (PERMISSIONS §7, AR-11); sessions can be ended and users deactivated by an Admin (DATA-MODEL ENT-024); D095 (G-09 point 2) says the production `DATABASE_URL` is held only in the host settings; no production exists yet (STAGING, Known risks).

**Proposal (not a decision).** A suspected breach is reported at once to: ______ (name, to be filled by Leo). The decider is: ______ (name). Steps: (1) contain: end sessions, reset or deactivate affected accounts, rotate the host settings values; (2) decide within ____ hours whether personal data was exposed (to be set); (3) tell the company's data protection contact, HR and affected people within the time that legal advice sets; (4) record the event, its cause and the fix in DECISIONS or the issue register; (5) restore from backup only on the Admin's written instruction. Names, hours and the legal notice duty are blanks on purpose.

**Leo must confirm.**
- The names for "who is told" and "who decides", and a deputy for each.
- The time limits, from legal advice. No number is stated here.
- Whether the National Privacy Commission or affected people must be notified, and by whom (legal advice).
- Whether the hosts must be told, and their contact path.

**Sign-off.** Leo: pending. Date: pending.

## 8. Data protection officer or registration (PLAN §13 item 8)

**Draft answer.** OPEN. No repository document says whether a data protection officer must be named, whether a registration step applies, or who within the company carries this duty. This file does not decide it and gives no legal conclusion.

**Leo must confirm.**
- Whether the company already has a data protection officer or compliance contact for HR data, and their name (not written in this public repository unless Leo chooses).
- Whether Leo, HR or legal advice says a registration or notification applies to this system.
- Who owns privacy notices and consent wording shown to employees.

**Sign-off.** Leo: pending. Date: pending.

## 9. G-08 and G-09 (PLAN §13 item 9)

**Restated, not re-decided.** Leo answered both on 2026-12-25 and D095 records it ([DECISIONS](DECISIONS.md) D095; [DECISION-GATE](DECISION-GATE.md) G-08 and G-09).

- G-08: 2-step verification is on for GitHub, Render, Neon and Cloudflare, and a second admin or a written recovery path is in place (Leo: "Oo, tapos na lahat").
- G-09: (1) only staging and dev exist today, with no real personal data; (2) the production `DATABASE_URL` is set only by Leo in the Render settings; (3) the Lead, Code and night routines know staging only; (4) no connector (Drive, Sheets, Gmail, Cash Trail) is attached to a production database or file store.

**Re-confirm at sign-off.** Leo must confirm that both answers are still true on the day he signs.

**Sign-off.** Leo: pending. Date: pending.

## Overall

Gate status: **closed**. This draft records answers and open points only. Leo's signature on items 1 to 9 is a separate later step that only Leo takes; until then no real personal data is accepted and FS-34 to FS-39 stay blocked ([PLAN](PLAN.md) §6, §13, §15 item 6; [DECISIONS](DECISIONS.md) D096).
