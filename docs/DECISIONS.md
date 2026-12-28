# TDMS Decisions (approved only)

**Authority:** the Build Handover §4 holds the full text of every decision. This file is the stable index: `Dnnn` = Handover `Dn` (D024 = D24). It does not duplicate decision text. Decisions D1–D23 approved Oct 6 2026; D24–D42 Oct 7 2026 (after the Plan Audit); D43+ added Oct 7 2026 (Handover §4).
Not approved items (draft proposals, open questions) are **not** here: see [ISSUE-REGISTER](ISSUE-REGISTER.md) and [DECISION-GATE](DECISION-GATE.md).

## Approved decisions
| ID | Topic | Notes |
| --- | --- | --- |
| D001 | System name: TDMS | |
| D002 | v1 sign-in users: TDD team; Store Head and Area Manager accounts in v2 | Role model includes them from Phase 0 (§3) |
| D003 | Employee source of truth: HR masterlist; TDD adds trainees under TEMP ID | |
| D004 | Training Assistant Supervisor uses the Supervisor role | |
| D005 | Officer assignment by brand only; region is a filter | |
| D006 | Trainee identity check: mobile, birth date when available, duplicate on name+mobile(+birth date) | Template columns still to confirm (§11) |
| D007 | Back-dated changes do not alter submitted months; months lock at close | |
| D008 | Rule changes apply to new results only | |
| D009 | One monthly visit target per officer; annual computed | |
| D010 | One shared audit/failure type list | |
| D011 | Officers see their own KPI scorecard, read only | |
| D012 | Company Google account owns database and script | Superseded by D069 (2026-10-08) |
| D013 | Reports: PDF, Google Sheets, print | |
| D014 | No AI in LMS; non-AI help instead | |
| D015 | Delegation in v1 | |
| D016 | Calendar drag-and-drop in v1, mouse and touch | |
| D017 | One purpose per visit | |
| D018 | Visits shown in Calendar | Amended by D061 |
| D020 | All functions on phone, tablet, desktop | |
| D021 | Data edit and delete: Admin only, logged, restorable | |
| D022 | Trainee migration via fixed import template | |
| D023 | Month-end close; CAPAR stage SLAs; structured corrective actions; single Person; status history; email digest; one server-side permission system; import review screen | |
| D024 | Sign-in: Employee ID (HR number, digits, no fixed length) + password; salted repeated hashing | |
| D025 | One-time HR import; afterwards TDD maintains employee fields | |
| D026 | No fixed store owner; supervisor assigns tasks | |
| D027 | Files in private Drive, opened only through TDMS after role check | |
| D028 | Every visit counts in KPIs and risk score | |
| D029 | Store risk = SVMI Store Health v2.0.0 (Handover §5.8) | Source file not yet supplied |
| D030 | CAPAR intake, duplicate block, QA email with send date | |
| D031 | TL promotion: Supervisor or higher | |
| D032 | Training sessions created in Training, shown in Calendar | |
| D033 | KRA scorecard 25/25/20/20/10 | |
| D034 | Department KPI = total actual ÷ total target | |
| D035 | Visit files: PDF, no photos | |
| D036 | Month close by the 5th; working-day SLAs; Admin holiday list | |
| D037 | Trainee monitoring and EXECom: Training Dept only; Admin-set EXECom officer flag | |
| D038 | Employee record created at trainee Passed | |
| D039 | Reporting year = calendar year | |
| D040 | "My scorecard", calendar drag rules, Boards as stage tracker/workload | |
| D041 | Migration target: new PostgreSQL schema in `lheiiyy/TDMS` | |
| D042 | Deactivation: open items go to supervisor queue | |
| D043 | Two trainee tracks: Corporate 90-day, Franchise/Agency 15-day | |
| D044 | TEMP ID per trainee; links by ID, never name | |
| D045 | Location types; only Store counts in visits/coverage/Store Health | |
| D046 | DTS batch valid | |
| D047 | Databases built from scratch in proper Drive folders | |
| D048 | Every TL enrollment change kept as history | |
| D049 | Server-generated IDs on every record (§7.10) | |
| D050 | Orientation one week; exam on Friday | |
| D052 | Trainee final grade 10/20/70 with weight redistribution | |
| D053 | Legacy TL scoring outdated; current formula from Leo | Formula still to be supplied |
| D054 | Trainee pass mark per station, defaults 89 / 90 | |
| D055 | Station plans per position; stations graded and passed individually | |
| D056 | No retake limit within training period | |
| D057 | Passed stations become first certifications | |
| D058 | Cross-training eligibility guidance date (default 6 months) | |
| D059 | Cross-training record | See Handover §4 |
| D060 | Early cross-training allowed | See Handover §4 |
| D061 | Plan a visit from any screen with a store | Supersedes calendar-only planning (D018) |
| D062 | CAPAR verification is a visit | |
| D063 | Training duration as a setting | |
| D064 | Assessment component list | Starting list still to be supplied |
| D065 | CAPAR AI checklist (Gemini, testing) | Conditional on IT approval; scope conflict with §9: ISS-P0-18 |
| D066 | CAPAR photos | Limits still to be supplied |
| D067 | TL actions performed by the officer, no approval step | |
| D068 | TL quit handled separately | |
| D069 | One Google account owns the scripts, sheets and Drive for all environments: the personal Gmail `lheii.fcsitraining@gmail.com` (interim). Ownership must stay easy to transfer to another email | Supersedes D012 (company account). Decider: Leo, 2026-10-08. Transfer path: [account-transfer runbook](../archive/apps-script/runbooks/account-transfer.md); every Google ownership claim there is to verify in spike S-09 (slice 0-011). Conditions: G-08 (backup editor: named, not shared yet, open until sharing and 2-step verification are done) and G-09 (connectors, not yet disabled) before the first real data. The backup editor address is held in setting CFG-107 (a record only), never in code (ARC-13) |
| D070 | Drive layout: one mother folder `TDMS` in the Drive root of the D069 account, holding `TDMS-dev`, `TDMS-test`, `TDMS-live` (each with its own database sheet `TDMS-<env>-DB`) and `_apps-script` (reserved for the Apps Script projects, moved there by hand). `DRIVE_ROOT_ID` is an environment subfolder, never the mother. The mother folder is never shared; only an environment subfolder is shared | Extends D069. Decider: Leo, 2026-10-08. Moving the folders kept every ID. See [dev-environment runbook](../archive/apps-script/runbooks/dev-environment.md) and [account-transfer](../archive/apps-script/runbooks/account-transfer.md) |
| D071 | Batch approval per slice: one approved plan covers one whole ROADMAP row, then the builder works through its tasks without asking again | Decider: Leo, 2026-10-16. Working rule: [CLAUDE.md](../CLAUDE.md) (Batch approval per slice) and [HANDOFF-MODEL §3A](HANDOFF-MODEL.md). Context, decision and consequences below. Supersedes the earlier habit of one OK per step; no earlier decision is replaced |
| D072 | Gate G-05: DATA-MODEL and the history design (PROP-004) approved, with seven decisions | Decider: Leo, 2026-10-17. Context, decision and consequences below. Resolves ISS-P0-02, DATA-MODEL M1 and M4, CD-03 (ISS-P2-01); replaces the INFERRED line in ENT-114. No earlier D-decision is reopened (D031 and D067 are kept) |
| D073 | Builder merges on Leo's word: the builder may merge a PR only when Leo says so in the session, naming the PR | Decider: Leo, 2026-10-17. Working rule: [CLAUDE.md](../CLAUDE.md) (Working with Leo, Batch approval per slice). Context, decision and consequences below. Narrows the "never merge" line of D071; nothing else in D071 changes |
| D074 | Spikes S-02, S-03, S-04 and S-07 run just in time, not before the PH-0 close | Decider: Leo, 2026-10-19. Context, decision and consequences below. Changes the PH-0 acceptance line "all nine spikes have a written result"; no earlier decision is reopened |
| D075 | Core may call rules, one way: `core/` may call `rules/`; `rules/` never references `core/` | Decider: Leo, 2026-10-19 (slice 1-002, Q1). Context, decision and consequences below. Adds a row for `core/` to the layer table; no earlier decision is reopened |
| D076 | `core/env` is the Props adapter and the only `PropertiesService` user; there is no `platform/props.js` | Decider: Leo, 2026-10-19 (slice 1-003, Q1). Context, decision and consequences below. Settles a conflict between ARC-04 and the platform adapter lists; ARC-04 is unchanged |
| D077 | Durable cache epochs live in Script Properties, written through `core/env` only (`Env.epochStore()`) | Decider: Leo, 2026-10-19 (slice 1-004, option A). Context, decision and consequences below. Keeps ARC-04 unchanged and the Props port read only |
| D078 | Apps Script API / clasp may be used on DEV and TEST only, under conditions; never LIVE | Decider: Leo, 2026-10-19. Context, decision and consequences below. Records the exception to CLAUDE.md that Leo approved; D071 is not involved |
| D079 | Drop Apps Script and Sheets as the runtime; go full stack | Decider: Leo, 2026-11-06 (accepted, PR #32). Full text: [ADR-0001](adr/0001-drop-apps-script.md). Supersedes ARCHITECTURE §0.1 and D078; amends D041 |
| D080 | Stack: NestJS, PostgreSQL, React (Vite), TypeScript | Decider: Leo, 2026-11-06 (accepted, PR #32). Full text: [ADR-0002](adr/0002-stack-choice.md). Phases: [PLAN](PLAN.md) |
| D081 | ORM: Prisma 7.10.1 as the query client only; SQL migrations (`db/migrations`, in-repo runner) stay the schema source; layer checks with dependency-cruiser | Decider: Leo, 2026-11-07 (slice FS-03). Prisma Migrate is not used (no down migrations, no CHECK support). Details: [ADR-0002](adr/0002-stack-choice.md) |
| D082 | Hosting, data and pilot rules for staging and pilot: (1) free tiers, PHP 0/month: web on Cloudflare Pages (not Vercel Hobby, which is non-commercial use only), API on a Render free web service (Singapore), PostgreSQL on Neon free (Singapore), private files and backups later in Cloudflare R2; (2) standard PostgreSQL only, connected only through `DATABASE_URL` with `sslmode=require`; no Neon-specific features or drivers; (3) the account owner is Leo's personal Gmail with 2-step verification, moved to a company account before any employee data; (4) the pilot is for Training Department users only, with real work data (stores, visits, CAPAR) but no employee or trainee personal information; the CAPAR "person responsible" is entered as a position, not a name (data-entry guidance, no schema change); (5) backups: Neon's 6-hour restore for now; a nightly encrypted `pg_dump` to R2 is its own slice and is required before the pilot starts | Decider: Leo, 2026-11-10/11. Resolves the hosting item of PLAN §7 and §15; FS-04 is no longer blocked. G-08 and G-09 are restated for this stack in DECISION-GATE and stay open until FS-21 (amended for staging by D090) |
| D083 | Cross-audit between Lead and Code on every slice: (1) Code compares the approved plan with the issue request item by item before building and reports `Plan check: N of N request items covered`; (2) every Lead verdict runs the tests fresh, needs green CI on the exact head, lists each request item with its file and carries `Request check: N of N items done`; (3) Code merges only after checking that the verdict names the exact head and shows N of N; (4) for Risk: high, Leo's Opus proxy session audits the PR and posts PASS or FIX before Leo's Merge tap | Decider: Leo, 2026-11-12 (LOOP-CROSS-AUDIT, issue #49). Reason: gaps seen in #45 and #47 (no plan check, approval while CI was running, high-risk review on sonnet). Adds to D071 and D073; supersedes none. Rules are by instruction only; no script enforces them |
| D084 | Auto-merge for Risk: normal PRs: the per-PR merge phrase is switched off (`merge_phrase: null` in `.github/github-loop.json`). Code merges a Risk: normal PR (merge commit, never squash) after the Lead's APPROVED verdict on the exact head, green CI and every `loop_gh.py merge` gate, and after confirming the D083 lines (see entry below). A Risk: high PR still waits for Leo's own Merge tap | Decider: Leo, 2026-11-12 (LOOP-AUTO-MERGE, issue #53). Amends D073; supersedes none. Context, decision and consequences below |
| D086 | One dated audit exception: GHSA-fc5q-39xc-vjpf (picomatch <= 4.0.7, high, ReDoS, no patched release, dev tools only) is allowed by `tools/audit-exceptions.json` until 2026-12-18; the CI step "Audit all dependencies" runs `tools/audit-exceptions.mjs`. Future exceptions: dev only, no patched release, one advisory per entry, expiry at most 30 days, Leo's OK each time and for each renewal | Decider: Leo, 2026-11-18 (issue #95, FS-04). Supersedes none. Context, decision and consequences below |
| D088 | Closes D086: the audit exception for GHSA-fc5q-39xc-vjpf (picomatch) ended on 2026-11-19, before its 2026-12-18 expiry, because the advisory is no longer reported; `tools/audit-exceptions.json` is now an empty allowlist. The script, the CI step and the fail-closed checks stay; D086's rule for future exceptions is unchanged | Decider: Leo, 2026-11-19 (issue #99, FS-04). Ends D086; supersedes none. Context, decision and consequences below |
| D089 | Override the transitive package `effect` to exactly 3.22.5 (npm `overrides` in the root `package.json`) to clear the production audit advisory GHSA-7589-6fvf-x4pw; the two-week age rule is waived for this one pin; the override is recorded and checked in `tools/approved-dependencies.json` and `npm run check:deps` | Decider: Leo, 2026-11-20 (issue #101, FS-04). Supersedes none; prisma is not changed. Context, decision and removal rule below |
| D090 | Staging web host: the staging web runs as a Render free static site (`tdms-web-staging`) instead of Cloudflare Pages; API and database unchanged (Render free web service, Neon free). Staging only; the production web host is decided later (FS-40) | Decider: Leo, 2026-11-18 (FS-04, issue #86). Amends D082 (1) for staging only. Context below; steps in [STAGING](STAGING.md) |
| D091 | CI runs once per PR push: `ci.yml` triggers `push` on `main` only plus `pull_request`, with a concurrency group that cancels superseded `pull_request` runs (never a `main` run); no job or step changes | Decider: Leo, 2026-11-20 (option 1, reduce CI), issue #107 (LOOP-CI-MIN). Context below |
| D093 | CD-01 (sender of reset mail) stays on the interim answer of D069: the personal Gmail address recorded there, until the personal-data gate (FS-33). Before go-live Leo chooses the final sender and provider; the candidate discussed is a transactional email provider (API) with a role address on the company domain figaro.ph, which needs the company IT to add SPF and DKIM DNS records. The final choice is not made here | Decider: Leo, 2026-12-12 (answered in chat; issue #154, TDMS-CD01-DECISION). D069 is unchanged. Reason: with the NestJS stack the old Apps Script rule (the sender must equal the script owner) no longer applies, and no real employee data or real send exists before FS-33. FS-17 is no longer blocked by CD-01 for the build (PLAN §15 item 4) |
| D094 | Permission matrix completion (gate G-06, answered by Leo in chat on 2026-12-12): (a) System Admin is the one role that edits the role-permission matrix, with an audit row and a last-Admin guard (the editing screen and the guard code belong to FS-22); (b) every cell marked `?` in PERMISSIONS.md is DENY until a later decision; (c) "Supervisor or higher" (D031) includes System Admin, following the Roles spec, since Admin keeps its approval rights. Effect on the matrix (FS-18): PERM-118 is Y for A and deny for O, S, M, Sr; PERM-034 is Y for A. Resolves AMB-01 and AMB-02. | Leo | 2026-12-12 |
| D095 | G-08 and G-09 closed for FS-21 (2026-12-25, Leo, issue #209, FS-20b). Facts, as Leo stated them in the Proxy chat on Fri 2026-12-25 (Manila). G-08: "Oo, tapos na lahat": 2-step verification is on for GitHub, Render, Neon and Cloudflare, and a second admin or a written recovery path is in place; confirmed by Leo. G-09: first "Hindi pa sigurado"; after the four-point explanation Leo wrote "G 09 ok" at 20:52 Manila; confirmed by Leo. The four points: (1) only staging and dev exist today, with no real personal data; (2) the production `DATABASE_URL` is set only by Leo in the Render settings, never in the repo, chat or any Claude routine; (3) the Lead, Code and night routines know staging only; (4) no connector (Drive, Sheets, Gmail, Cash Trail) is attached to a production database or file store. Both gates are answered and no longer block FS-21; both are re-confirmed in the FS-33 gate (PLAN §13 item 9). What G-08 and G-09 require is unchanged. This supersedes the open status in D082 context only; D082 itself is unchanged. | Leo | 2026-12-25 |
| D096 | FS-33 draft answers recorded, gate stays closed until Leo signs (2026-12-26). Leo said "Draft" in the Proxy chat (issue #214); the Lead drafted written answers to PLAN §13 items 1 to 8 from the repository documents and restated item 9 (D095) in [PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md), marked "DRAFT - NOT SIGNED - gate closed". Every open fact is listed as "Leo must confirm" and every suggestion as a proposal; nothing is legal advice. The gate is NOT passed: Leo's answers and signature are a separate later step that only Leo takes, and FS-34 to FS-39 stay blocked until then. No code, schema, permission, dependency or secret changed. | Leo (draft requested); sign-off pending | 2026-12-26 |
| D097 | FS-33 personal-data gate signed by Leo (2026-12-26). Leo answered items 1 to 9 of PLAN §13 in the Proxy chat and wrote "Pirmado" at 15:35 Manila; slice FS-33b (issue #216) records them in [PERSONAL-DATA-GATE](PERSONAL-DATA-GATE.md). (1) Position is added to the inventory as its own line. (2) The HR number, mobile number and birth date are visible to higher roles only; ASSUMPTION: higher roles = S, M, Sr, A (Officers do not see the three fields), which Leo can change in one word; this field-level rule is not in PERMISSIONS and needs its own later slice (PERMISSIONS change, possible new permission id, Risk: high, Leo's OK then); PERMISSIONS and code are unchanged. (3) The hosting accounts stay on Leo's personal Gmail: a deviation from D082 (3), which is NOT met; risk: the account holder is a person, not the company; revisit before FS-40 and before real data. (4) Records are never deleted; a person is deactivated and left out of active lists, which matches DATA-MODEL §13 (no change); the anonymise and purge proposal is not adopted; open: no erasure path, no retention periods (ask the company DPO); CD-25 stays deferred. (5) The System Admin (Leo) runs restores; the production backup location, region and encryption stay open before FS-40. (6) No real data in dev or staging today. (7) Breach response as proposed: Leo contains; the decider is his Training Assistant Supervisor or the HR head (name blank); HR and the company DPO or compliance contact are told at once; the company notifies the NPC and the people (NPC Circular 16-03 72-hour rule: to be confirmed by the company DPO or legal; not legal advice). (8) The company, not Leo, holds the DPO duty (NPC Circular 2022-04; to be confirmed by the company DPO or legal); Leo asks HR; the DPO reviews the gate before real data; no name recorded. (9) G-08 and G-09 confirmed still true. Gate status: SIGNED 2026-12-26, open for FS-34 to FS-39 on SYNTHETIC DATA ONLY. Real personal data is still refused until FS-40 and the follow-ups listed in PERSONAL-DATA-GATE are closed. Supersedes the "signature pending" part of D096. No code, schema, permission, dependency or secret changed. Not legal advice. | Leo (answers and "Pirmado") | 2026-12-26 |
| D098 | Production hosting (2026-12-28, Leo, in chat; issue #245, FS-40-DECISIONS). Production runs on Render (the API as a web service and the web as a static site, with the same-origin `/api` rewrite as in D092) and Neon PostgreSQL on a paid plan, region Singapore. This picks Option A of the "Hosting pick" in [FS-40-CHECKLIST](FS-40-CHECKLIST.md) (B-1) and settles the production host left open by D090 and D092. Nothing is created, bought or live: the paid plans, the services and the database are Leo's later steps (B-2, B-5). How to undo: a later decision names another host; no code depends on the choice (the code is host-neutral). | Leo | 2026-12-28 |
| D099 | Two-step verification is on for every host account (2026-12-28, Leo, in chat; issue #245). It covers GitHub, Render, Neon and the file store account when it exists. It restates and extends D095 (G-08), which named GitHub, Render, Neon and Cloudflare on Leo's word; this is recorded on Leo's word and is not checkable from the repository. How to undo: a later decision; a host account without two-step verification must not hold real data. | Leo | 2026-12-28 |
| D100 | CD-01, email provider: Option A (2026-12-28, Leo, in chat; issue #245). No email provider yet. `MAIL_PROVIDER` stays unset and the System Admin issues temporary passwords. The owner account stays the personal Gmail (D097 item 3, still a deviation from D082 (3)). This settles the "CD-01 pick" and row B-10 of [FS-40-CHECKLIST](FS-40-CHECKLIST.md) and the choice that D093 left to Leo before go-live. How to undo: a later decision picks a provider (Option B: SMTP, SPF and DKIM from company IT, one secret); that is its own slice. | Leo | 2026-12-28 |
| D101 | Production file store: Cloudflare R2 (2026-12-28, Leo, in chat; issue #245). Cloudflare R2 is the production file store for private files and backups (D082 (1); checklist B2 and B-3). The adapter was merged in FS-40-FILESTORE (PR #244) and tested only against a local test server; it is NOT verified on a real bucket. No account, bucket or key exists yet; the staging trial in [STAGING](STAGING.md) comes first. How to undo: a later decision names another store; the adapter sits behind the FileStore port. | Leo | 2026-12-28 |
| D102 | Timing of the B1 lift (2026-12-28, Leo, in chat; issue #245). `PRODUCTION_REFUSED` is lifted as its own slice at the very end: after the R2 staging trial and the other pre-live items, and before the production deploy. That slice must lift both places: `packages/shared/src/config-rules.ts` and `R2_ENVS` in `apps/api/src/files/files.config.ts`. It is Risk: high and needs its own plan and Leo's OK. NOT done now: the API still refuses `APP_ENV=production`. How to undo: a later decision changes the timing. | Leo | 2026-12-28 |

## D071 · Batch approval per slice (2026-10-16, Leo)

**Context.** Each task needed a plan and an OK, and small steps inside a task needed more OKs. That slowed the work without adding control: Leo already reviews every PR.

**Decision.** One approved plan covers one whole slice, which is one ROADMAP row (`<phase>-<nnn>`, one task packet, R-05) with every part named in its task text. After the OK the builder does the tasks in order, with the planned commits and PRs, and does not ask again. Slices are never grouped unless Leo asks. A task outside the ROADMAP is its own slice.

**What does not change.** Leo reviews every PR. The builder never merges and never pushes to `main`. The stop rule applies and any BLOCKED item stops the slice. A separate OK is still required for a schema change beyond the packet, a scoring or calculation rule, a permission or scope change, security impact, a cross-module change, anything touching LIVE, any decision listed in DECISION-GATE, and any push or deploy to an Apps Script project. LIVE deploy stays manual with a dated backup. No real data before slice 2-006 and gate G-09.

**Consequences.** The plan follows the template in HANDOFF-MODEL §3A (tasks, files, tests, acceptance, expected commits and PRs, decisions, risks). Where a slice is split into PRs, the builder stops after each PR until Leo merges it (no stacked PRs). A scope change stops the slice and needs a new plan and OK. The end report is at most 10 lines. The working rule lives in CLAUDE.md; this entry is the record.

## D072 · Gate G-05: DATA-MODEL and the history design approved (2026-10-17, Leo)

**Context.** Slice 2-001 and every data-layer slice waited for gate G-05. The model had one open point in its history design (§7.10 "one row per changed field, for every table") and a list of items marked † (proposed by the model).

**Decision.** Leo approved DATA-MODEL v1.0 and PROP-004, by section:
1. **History (§3).** `audit_log`, `status_history` and `record_history` are approved. §7.10 "one row per changed field" applies to history-bearing tables only (marked F), not to every table. M1 is resolved.
2. **People and access (§4).** All † items approved. `persons.birth_date` is optional and is used only in the duplicate check.
3. **Platform and master data (§5, §6).** All † items approved; `ai_call_log` stays a placeholder until the AI decision (ISS-P0-18). Location types are complete for now but extendable: `location_type` values come from a lookup Admin can extend (CFG-011, which moves from DECISION to CONFIGURABLE; CD-03 is answered). Store is a system value that cannot be disabled; only Store counts in visits, coverage and Store Health.
4. **Training (§7).** All † items approved. A grade correction is a new `assessments` row linked by `supersedes_id` with a required `correction_reason` (a new column; `remark` is not reused); the latest row of the chain counts; grades are never edited directly.
5. **Team Leader and proficiency (§8).** All † items approved. `uniform_transactions` has no uniqueness guard: the same DR number, item and size may repeat and rows stay append-only. A soft duplicate warning (not a block) is shown when DR + item + size already exist; the detail is confirmed in the TL packet.
6. **Field operations and CAPAR (§9).** All † items approved. M4 is resolved: one corrective action per numbered finding in v1 (lettered sub-findings stay in the same block); the separate table stays so 1..n needs no migration.
7. **KPI, close, library, admin (§10, §11).** All † items approved. M7, the coaching survey source and the "Closing" state stay open in their packets. **Approvals** (replaces the INFERRED line in ENT-114): every action that needs a decision by another role is an `approval_requests` row (pending / approved / rejected) shown in an approver inbox; on approval the status transition is also written to `status_history`. The kinds are delegation, employee deactivation and CAPAR closure. It does not apply to actions D067 lets an officer do without approval, nor to TL promotion (D031), which a Supervisor or higher performs directly with no request. Self-approval is not allowed. A kind with a specific approver rule keeps it (delegation: the next-higher role, DL-02; employee deactivation: Admin, E-03); the general rule (another Supervisor or higher) covers only kinds with no specific approver, which today is CAPAR closure. **One exception, CAPAR closure only:** a Supervisor, Manager, Senior Training Manager or Admin who moved the case to Endorsed may also close it; if an Officer endorsed it, a Supervisor or higher closes it; both steps are written to `status_history`. The delegation decision lives only in `approval_requests`; the delegations table keeps cancel and the derived dates.

**What "all † approved" means.** It approves the fields, tables and IDs marked †. An entry that carries its own pending flag stays open: M2 (PROP-001), M3 (ISS-P1-02), M5, M6, M8, the memo tables (D051), and every TBD value.

**Consequences.** DATA-MODEL, DECISION-GATE, ISSUE-REGISTER (ISS-P0-02, PROP-004, ISS-P2-01), ARCHITECTURE (AO-07), ROADMAP (2-001 and 2-005 no longer blocked by G-05; 7-002 no longer blocked by CD-03) and CONFIGURATION (CFG-011, CD-03, counts) are updated. A second change, made after this one is merged, applies decision 7 to WORKFLOWS (WF-004, WF-007, WF-008), PERMISSIONS, API-CONTRACT and the ROADMAP (a new slice for the ApprovalService core before 5-004; the screens stay in PH-16). §7.10 is read as history-bearing tables because DATA-MODEL §3 itself left the point open; the Handover text is not in this repository.

## D073 · Builder merges on Leo's word (2026-10-17, Leo)

**Context.** Leo reviews every PR but merging by hand slowed the work, and twice a merge reported as done had not happened. D071 said the builder never merges.

**Decision.** The builder may merge a PR only when Leo explicitly says so in the session and names the PR (for example "OK i-merge #N"). Before merging, CI is green and the PR is mergeable. The merge is a merge commit (not squash), the branch is deleted, `main` is pulled, and the merge commit hash is reported. Without that message the builder never merges.

**What does not change.** Leo approves every plan; the stop rule; the separate-OK list of D071; LIVE deploy stays manual. The builder never pushes to `main` directly, and never merges a PR that touches the LIVE deploy or the live manifest without a dated backup.

**Consequences.** A general "go ahead" or an approved plan is not a merge order. A merge order covers only the PR it names. CLAUDE.md carries the working rule; this entry is the reason.

## D074 · Spikes S-02, S-03, S-04 and S-07 run just in time (2026-10-19, Leo)

**Context.** PH-0 could not close: slices 0-007 (S-02), 0-008 (S-04 and S-07) and 0-009 (S-03) had not run, and nothing in PH-0 needs their numbers. Each result is needed only by the slice that uses it.

**Decision.** The four spikes move to just before their first consumer and stop blocking PH-0: S-04 and S-07 (slice 0-008) before 2-003, the first repository slice; S-02 (slice 0-007) before 4-001, the first auth slice that hashes passwords; S-03 (slice 0-009) before 6-005, the file service. The slice IDs stay. S-05 on iOS Safari also stays open and is measured in slice 9-011 with a new small probe. The PH-0 acceptance line now reads: spikes S-01, S-05 (Android), S-06, S-08 and S-09 have a written result, and the others are scheduled as above.

**Consequences.** ROADMAP: 0-010 no longer depends on 0-007 to 0-009; 2-003 depends on 0-008; 6-005 depends on 0-009 (4-001 already depends on 0-007). The PH-0 exit review lists these as gaps, not as passed. A consumer slice whose spike has not run is not issued. ARCHITECTURE Appendix A marks each spike as run, partial or moved.

## D075 · Core may call rules, one way (2026-10-19, Leo)

**Context.** The validation kernel in `core/` needs the date and timestamp checks that live in `rules/dates.js`. The layer table did not list `core/`.

**Decision.** `core/` may call `rules/` and other `core/` files. `rules/` must never reference a `core/` global or path. The alternatives (put the validation kernel in `rules/`, or copy the date check into `core/`) were not chosen: the first mixes transport concerns into rules and the second keeps two versions of one rule.

**Consequences.** The layer table in CLAUDE.md and ARCHITECTURE §0.2 has a `core/` row. Check ARC-14 fails the build if a file under `rules/` names a `core/` global or path. `core/` still calls no service, repository, UI or platform adapter, except `core/env` with `PropertiesService` (ARC-04).

## D076 · `core/env` is the Props adapter (2026-10-19, Leo)

**Context.** ARC-04 and the layer table allow `PropertiesService` only in `core/env`, but the platform adapter lists (ARCHITECTURE §0.2 and §0.3, ROADMAP 1-004) named a Props adapter under `platform/`. A `platform/props.js` would have broken ARC-04.

**Decision.** `core/env` is the Props adapter and stays the only user of `PropertiesService`. There is no `platform/props.js`. The Props port (`get`, `keys`, read only) is defined in `src/platform/ports.js` with an in-memory fake; slice 1-004 makes `core/env` implement it. ARC-04 is unchanged.

**Consequences.** ARCHITECTURE (adapter list, repository row, folder layout), CLAUDE.md and ROADMAP 1-004 say "props via `core/env`". The Repository reads Script Properties only through `core/env`.

## D077 · Durable cache epochs live in Script Properties (2026-10-19, Leo)

**Context.** The cache epoch protocol (ARCHITECTURE §12) needs counters that survive cache eviction. The Props port is read only, and `PropertiesService` is allowed only in `core/env` (ARC-04, D076). Options: Script Properties through `core/env` (A), the `_meta` tab through the repository (B), or time-based epochs with no store (C).

**Decision.** Option A. `Env.epochStore()` in `core/env` reads and writes only keys that start with `EPOCH_`; any other key is refused. A value is a whole number from 0 and never goes down: a bump reads, adds 1, reads again and goes above any value another execution wrote meanwhile; a stored value that is not a whole number is refused. The Cache adapter receives the store as an argument, so `platform/` never calls `core/`. The Props port stays read only. `bump` must be called while holding the script lock (`withLock`).

**Consequences.** ARCHITECTURE §12 is reworded. Option B stays open for PH-2: the store interface (`read`, `bump`) is the seam, so the counters can move to `_meta` without changing the Cache port. Script Properties writes are rare (only when a cached table changes), so their daily quota is not a concern; this is checked in the dev run.

## D078 · Apps Script API and clasp for DEV and TEST only (2026-10-19, Leo)

**Context.** Pushing code to the Apps Script projects needs the Apps Script API (clasp). CLAUDE.md required a separate OK for every push to an Apps Script project, and no exception for clasp had been recorded.

**Decision.** Leo approved the use of the Apps Script API and clasp for **DEV and TEST only**. **Not allowed:** any access to LIVE; a LIVE script ID in the repository; creating new deployments; credentials in chat, in a commit or in a log; pushing to `main` or merging by clasp. **Conditions:** the target is DEV or TEST only; the working tree is clean; Leo approves each push; a new version is created before a deployment is updated; the report states only whether a script ID is present, the version and the commit hash (no IDs in chat).

**Consequences.** CLAUDE.md carries the rule (Working with Leo). The separate OK for each push stays. `tools/deploy.js` still refuses LIVE without `--live` and a dated backup, and LIVE stays Leo's by hand (D069, CLAUDE.md).

## D079 · Drop Apps Script, go full stack (2026-11-06, Leo)

Summary only; the full context, decision and consequences are in [ADR-0001](adr/0001-drop-apps-script.md). Apps Script and Sheets are no longer the runtime. DATA-MODEL, PERMISSIONS, WORKFLOWS, BUSINESS-RULES, IDs and the history design are kept. The Apps Script code is archived (tag `apps-script-final`, then a move in slice FS-01), never deleted. D078 (clasp) is superseded; no clasp use after this decision.

## D080 · Stack: NestJS, PostgreSQL, React (Vite) (2026-11-06, Leo)

Summary only; see [ADR-0002](adr/0002-stack-choice.md). TypeScript on both sides, npm workspaces, REST under `/api/v1`, PostgreSQL 16 with SQL migrations (ORM confirmed in FS-03), argon2id and cookie sessions (security OK in FS-14).

## D084 · Auto-merge for Risk: normal PRs (2026-11-12, Leo)

**Context.** Leo delegated reviewing and merging to his Claude proxy session. Every comment Claude posts carries an attribution footer, so a proxy-posted "OK i-merge #N" never matches the exact phrase of D073. Loosening the match would let any Claude task approve its own merge, so the phrase is switched off instead and the merge stays with the loop's existing gates.

**Decision.** `merge_phrase` is `null` in `.github/github-loop.json`. A Risk: normal PR is merged by Code (merge commit, never squash, branch deleted) after the Lead's APPROVED verdict on the exact head, green CI and every gate of `loop_gh.py merge`; no owner phrase is needed. `merge` does not enforce the D083 cross-audit lines, so before merging a Risk: normal PR Code also confirms that its own phase 2 result carries `Plan check: N of N request items covered` and that the Lead's verdict on the exact head carries `Request check: N of N items done`. If either line is missing or short, Code posts a CONTINUE question and does not merge. A Risk: high PR still waits for Leo's own Merge tap. Leo's Claude proxy session audits every plan and PR and may post APPROVED, REVISE or CONTINUE; it never merges.

**What does not change.** Leo approves every plan; no push to `main`; merge commit only; no merge of a PR touching the LIVE deploy or the live manifest without a dated backup; the stop rule and the separate-OK list of D071.

**Consequences.** Amends D073: the phrase requirement is off, the rest of D073 stands. Leo restores the phrase at any time by setting `merge_phrase` back to `"OK i-merge #{n}"`. The D083 line check is by instruction only. The first proof is the next Risk: normal PR, whose `loop_gh.py merge` must pass without exit 10.

## D085 · `GET /ready` is the second public endpoint (2026-11-13, Leo's proxy OK, issue #57)

**Decision.** `GET /ready` (outside `/api/v1`, beside `/health`) is public under the same rule as `/health`: no PERM id, a fixed body (200 `{"status":"ready"}` or 503 `{"status":"not_ready"}`), no version, commit, host or database detail; the cause of a failure is logged with the request id and never returned. It runs one cheap query (`select 1`) through a repository and gives up after 2 seconds.

**Consequences.** The FS-18 PERM registry test must list `/health` and `/ready` as the only public endpoints. Any other public endpoint still needs Leo's OK. Slice FS-05 (`docs/plan-fs-05.md`).

## D086 · Dated audit exception for GHSA-fc5q-39xc-vjpf (picomatch) (2026-11-18, Leo)

**Context.** The CI step "Audit all dependencies (high or critical fails)" turned red on `main` and held every merge. The only high advisory is GHSA-fc5q-39xc-vjpf (picomatch <= 4.0.7, ReDoS), which has no patched release. picomatch reaches the repository only through dev tools (jest, vitest, vite, @nestjs/cli, dependency-cruiser); `npm audit --omit=dev` finds 0 advisories. The full audit shows 47 high package rows, all traced through `via` chains to that one advisory.

**Decision.** Leo allows one narrow, dated exception. `tools/audit-exceptions.json` holds one entry for GHSA-fc5q-39xc-vjpf (package picomatch, decision D086, added 2026-11-18, expires 2026-12-18). The CI step "Audit all dependencies" runs `node tools/audit-exceptions.mjs` instead of `npm audit --audit-level=high`. The script judges advisories, not package rows, and fails on any high or critical advisory that no valid entry covers, on an entry after its expiry date (the expiry day itself still passes), on an allowlisted advisory found in the production report, on a stale entry whose advisory is no longer reported, and on a malformed allowlist (which is then not applied at all). Moderate and lower advisories do not fail, as before. The step "Audit production dependencies (any advisory fails)" is unchanged.

**Rule for future exceptions.** An entry is allowed only for an advisory that reaches dev tools only (never the production tree) and has no patched release. One advisory per entry. The expiry is at most 30 days after the date added. Each new entry and each renewal needs Leo's OK at the time, recorded as a decision.

**Removal.** When picomatch ships a fix, the lockfile is updated in its own approved slice and the entry is deleted. The stale-entry check forces this: once the advisory is no longer reported, the step fails until the entry is removed.

**Consequences.** The merge hold on `main` ends with this change. The exception ends on 2026-12-18 unless Leo renews it; PROJECT-STATE carries the open item.

## D088 · Closure of the D086 audit exception (2026-11-19, Leo)

**Context.** On 2026-11-19 `npm audit` on `main` reports 0 high and 0 critical advisories (27 moderate, which do not fail CI). The advisory GHSA-fc5q-39xc-vjpf is no longer reported, while the lockfile still holds picomatch 4.0.7, unchanged. The fail-closed check of D086 worked as designed: `tools/audit-exceptions.mjs` reported a stale allowlist entry and exited 1, so the CI step "Audit all dependencies" was red on `main` and on the open PRs.

**Decision.** The D086 exception ends on 2026-11-19, before its 2026-12-18 expiry. The one entry is deleted from `tools/audit-exceptions.json`, which stays as an empty allowlist (`[]`) with the same schema. The script `tools/audit-exceptions.mjs`, the CI step and every fail-closed check (uncovered high or critical, expired, stale or malformed entry, allowlisted advisory in the production report) stay unchanged. No dependency or lockfile change.

**Consequences.** Any high or critical advisory now fails CI at once. D086's rule for future exceptions is unchanged: a new entry needs Leo's OK at the time, recorded as a decision. D086's text is kept as history.

## D089 · Override of effect for GHSA-7589-6fvf-x4pw (2026-11-20, Leo)

**Context.** The advisory GHSA-7589-6fvf-x4pw (effect <= 3.22.0, high, ReDoS in `Schema.TemplateLiteral`) fails the CI step "Audit production dependencies (any advisory fails)". The chain is prisma 7.10.1 -> @prisma/config 7.10.1 -> effect 3.20.0 (exact pin by @prisma/config). The app does not use effect directly and no user input reaches it. Prisma 7.10.1 is the latest 7.x and has no release with a fixed effect; `npm audit fix --force` would install prisma 6.12.0, a breaking downgrade, and is not used. effect 3.22.5 was published on 2026-11-19; its dependencies (`fast-check ^3.23.1`, `@standard-schema/spec ^1.0.0`) are the same as in 3.20.0.

**Decision.** The root `package.json` gets `"overrides": { "effect": "3.22.5" }` (exact pin). The lockfile changes for effect only (`version`, `resolved`, `integrity`). `tools/approved-dependencies.json` gains an `overrides` record (version, reason, decision id) and `tools/check-deps.mjs` fails when the root overrides differ from it or are not exact pins. The two-week age rule for new pins is waived for this one pin only, because it is a security fix (Leo, 2026-11-20). The production audit step stays with no exception; D086 and D088 are unchanged.

**Removal rule.** Delete the override (and its record in the approved list) when prisma ships a release whose @prisma/config depends on effect >= 3.22.5, or when prisma drops effect, by a lockfile update in its own approved slice.

**Consequences.** `npm audit --omit=dev` reports 0 advisories again. effect 3.22.5 runs under an @prisma/config that pins 3.20.0; build, `prisma generate` and all tests are the proof. The advisory's "first patched" field was not verifiable in the build session; it is implied by the range <= 3.22.0 and the 0-advisory audit.

## D090 · Staging web on a Render static site (2026-11-18, Leo, issue #86)

**Context.** During FS-04 step L3, Cloudflare Pages failed on every attempt with "Failed: an internal error occurred" before the build started (new project, correct settings, no reported outage).

**Decision.** For staging only, the web is a Render free static site, `tdms-web-staging`: build command `npm ci && npm run build -w packages/shared && npm run build -w apps/web`, publish directory `apps/web/dist`, settings `NODE_VERSION` and `VITE_API_BASE_URL`. The API (Render free web service) and the database (Neon free) are unchanged.

**Consequences.** Amends D082 (1) for staging only; the production web host is decided later (FS-40). The code stays host-neutral (a static `dist` folder and one build variable). The web and the API are on different `onrender.com` sites, so the cross-site cookie risk recorded for FS-14 still holds. Steps and rollback: [STAGING](STAGING.md).

## D091 · Reduce CI minutes (2026-11-25, Leo, issue #107, LOOP-CI-MIN)

**Context.** On 2026-11-20 the account had used 1,801 of 2,000 included Actions minutes (90%) with 11 days left in the cycle, and about 1,270 workflow runs that month. `ci.yml` ran on `push` (every branch) and on `pull_request`, so each push to a PR branch ran the full job (about 4 minutes) twice. The Loop fire workflow is about 10 seconds a run and is not the cause.

**Decision.** Triggers are `push` with `branches: [main]` and `pull_request` (no branch filter). A top-level `concurrency` group `ci-${{ github.workflow }}-${{ github.ref }}` has `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`, so a newer push to a PR branch cancels the older run and a `main` run is never cancelled. Every job, step, name and permission is unchanged, including the job name `test`.

**Consequences.** One CI run per PR push (event `pull_request`, on the exact head); `main` still runs CI after every merge. A running `main` CI is never cancelled. GitHub keeps only one pending run per concurrency group, so the middle one of several quick pushes to `main` can be replaced by the newest. The merge gate in `loop_gh.py` (`checks_on`) reads the check runs of the PR head commit and does not need a separate `push` run, so no gate changed. A hard stop on spending is Leo's own optional step: set a $0 Actions budget in GitHub billing. The minutes cycle resets on December 1.

## D092 · Staging is same-origin through a Render rewrite (2026-11-26, Leo, issue #114, FS-16)

**Context.** The staging web and API are on two `onrender.com` hosts, which are different sites, so the `SameSite=Lax` session cookie would not be sent on cross-site calls (D090).

**Decision.** The web static site `tdms-web-staging` has a Render rewrite `/api/*` to `https://tdms-api-staging.onrender.com/api/*`. The browser sees one origin. `VITE_API_BASE_URL` on the web service is the web staging origin (`https://tdms-web-staging.onrender.com`); the API's `WEB_ORIGIN` stays that same URL so the CSRF Origin check passes. No change to the API or to the base-URL rules in `apps/web/src/api-base.ts`.

**Consequences.** Not yet proven in a browser: that Set-Cookie and Cookie pass through the proxy; Leo proves it with the FS-16 checklist in STAGING. If it fails, FS-16 stops as BLOCKED and the fallback, a custom domain, is Leo's cost decision. Production hosting stays open (FS-40).

## Not in force (not approved; kept out of the record)
D019 visit "Next action" (on hold) · D051 training memo (proposed) · Audit W14 Admin loses approval rights · "Other activity" log · single employee profile hub.

## Rules for this file
New decisions continue from D102. Longer decisions may live in `docs/adr/` and are listed here. Record the date, the decider and the superseded ID. A decision is reopened only by explicit request, a documented contradiction, a technical blocker, or a later decision; the reason is recorded first.

## Older sources superseded by approved decisions (traceability)
Several purposes per visit → D017 · Plan §6 risk formula → D029 · 5 roles → Handover §3 (7 roles) · Employee ID `EMP-000000` → D024, D049 · Roles-spec "certify = approve" → D067 · Roles-spec promotion Manager/Senior → D031 · Trainee page 14-day/4 equal parts/pass 85 → D043, D052, D054, D055 · repo `TddProjectai/TDMS_Project` and SVMI schema base → D041 · calendar-only planning (D018) → D061.
