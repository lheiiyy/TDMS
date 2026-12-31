# TDMS API Contract v1.0 — envelope, rules and method catalogue

Status: FINAL contract for review. Replaces v0.1. Logical specification; no code. Request/response **shapes per method** are completed by each task packet (TDMS-<phase>-<nnn>); this document fixes everything that is common and the **names, kinds, permissions and concurrency** of every method.
Architecture: [ARCHITECTURE](ARCHITECTURE.md) (pipeline §0.4, API §2). Permissions: [PERMISSIONS](PERMISSIONS.md) (Appendix A `PERM-nnn`, §8 matrix). Workflows and audit events: [WORKFLOWS](WORKFLOWS.md). Entities: [DATA-MODEL](DATA-MODEL.md). Settings: [CONFIGURATION](CONFIGURATION.md).

---

## 1. Principles

1. **One server entry point**, `tdmsApi(envelope)`; `api.js` is the only client. Methods are named `module.action`.
2. **The server is the authority.** Every rule, permission, scope and validation is enforced server-side; the client's checks are conveniences.
3. **Identity comes from the session token**, never from the payload.
4. **Deny by default.** A method that is not in the registry does not exist. A method with no PERM id is not registered (ARC-06).
5. **Explicit DTOs.** Responses list their fields; stored rows are never returned. Credential fields are never returned.
6. **Scope before data.** Reads are scope-filtered before anything leaves the server.
7. **Additive evolution inside v1.** New optional fields and new methods only; removing or retyping a field is a new API version.
8. **The same envelope and names move to HTTP** at the PostgreSQL migration (ARCHITECTURE §18).

---

## 2. Transport and envelope

### 2.1 Request

| Field | Type | Req. | Meaning |
| --- | --- | --- | --- |
| `v` | int | yes | API version (1) |
| `build` | text | yes | Client build id; a mismatch with the server returns `CLIENT_OUTDATED` |
| `rid` | text (UUID) | yes | Client correlation id (echoed in `meta`); the server's own `request_id` is authoritative for audit |
| `method` | text | yes | `module.action` from the registry |
| `params` | object | yes | Method input (may be `{}`) |
| `token` | text | except pre-auth methods | Session token |
| `client_ref` | text (UUID) | for creates that can come from an offline draft | Dedupe key; unique per (user, `client_ref`) |
| `reason` | text | for methods that require it (§6.5) | Written reason, stored in the audit row |

Unknown top-level fields and unknown `params` fields are rejected (`VALIDATION`). Maximum envelope size is set by Spike S-03 (file calls are the largest).

### 2.2 Response

Success:

| Field | Meaning |
| --- | --- |
| `ok` | `true` |
| `data` | The method's DTO (object, list or `null`) |
| `meta.request_id` | Server request id (quote in support) |
| `meta.rid` | Echo of the client `rid` |
| `meta.server_time` | ISO-8601 UTC timestamp |
| `meta.server_date` | Today in the organisation time zone, `yyyy-mm-dd` (the UI uses this, never the device clock, for rules) |
| `meta.api_version`, `meta.build` | Server versions |
| `meta.page` | For lists: `{mode, page, page_size, total, has_more, next_cursor}` |
| `meta.as_of` | For summary-backed data: the summary's `updated_at` |

Failure:

| Field | Meaning |
| --- | --- |
| `ok` | `false` |
| `error.code` | One of §4 |
| `error.message` | Developer-oriented text (the UI builds user text from the code) |
| `error.fields` | `VALIDATION`: list of `{path, code, message}`. `path` is the field path (`name`, `rows[1].qty`, `$` for the whole input); `code` is one of `REQUIRED`, `TYPE`, `UNKNOWN_FIELD`, `FORMAT`, `VALUE` (a value the server does not support, such as the API version), `LENGTH`, `RANGE`, `ENUM`; `message` is fixed developer text and never carries the submitted value |
| `error.rule_id` | `BLOCKED_BY_RULE` / `LOCKED`: the RULE-nnn that stopped it |
| `error.retry_after` | `AUTH_LOCKED`, `BUSY`: seconds |
| `error.current` | `CONFLICT`: `{row_version, updated_by_name, updated_at}` so the UI can say "changed by X, reload" |
| `meta` | As above |

No stack trace, sheet name, spreadsheet/Drive ID or internal path appears in any response.

### 2.3 Failure outside the envelope

If `google.script.run` itself fails (network loss, 6-minute limit), the client reports `TRANSPORT`. For a **write** the outcome is unknown: the client reloads the record before offering a retry (ARCHITECTURE §2 rule 11). `TRANSPORT` is a client-side condition, not a server code.

---

## 3. Data conventions

| Item | Convention |
| --- | --- |
| Format | JSON-compatible only. No `Date`, no functions, no `undefined` |
| IDs | Prefixed text (`PER-000001`, `CAP-2026-0001`, …; DATA-MODEL §2). Opaque to the client |
| Dates | `yyyy-mm-dd` text, organisation time zone (business dates) |
| Timestamps | ISO-8601 UTC, `…Z` |
| Booleans, numbers | JSON booleans and numbers. Grades are numbers 0–100 |
| Text that looks numeric | Always text: Employee ID (HR number), mobile, batch code |
| Null vs absent | Absent in a patch = unchanged; `null` = clear (where allowed) |
| Enums | Upper-snake or the exact configured label as defined by the entity; unknown value → `VALIDATION` |
| Names | Display only; every reference is by ID (D049) |
| Lists | Always paged (§6.1); no method returns an unbounded list |
| Money | None in v1 |
| Language | Codes and rule ids are stable; messages may change |
| Size | Text fields have schema length limits; no field may carry more than 50,000 characters (cell limit) |

---

## 4. Error codes

| Code | When | Retry? | UI behaviour |
| --- | --- | --- | --- |
| `AUTH_FAILED` | Wrong ID/password (generic; never says which) | user | Show generic message |
| `AUTH_LOCKED` | Sign-in paused after CFG-002 failures; `retry_after` | after pause | Show wait time |
| `AUTH_REQUIRED` | No or invalid token | no | Show sign-in |
| `SESSION_EXPIRED` | Idle limit (CFG-001) or ended by Admin | no | Show sign-in, keep drafts |
| `FORBIDDEN` | Role lacks the PERM id, or the action is not allowed in this state for this role | no | "Not permitted" |
| `NOT_IN_SCOPE` | A filter/parameter names a brand/store outside the caller's scope | no | "Not available" |
| `NOT_FOUND` | Unknown method, unknown ID, **or a record outside the caller's scope** (no existence leak) | no | "Not found" |
| `VALIDATION` | Bad shape, type, required, range, enum, uniqueness | user | Show against `fields` |
| `CONFLICT` | `row_version` mismatch, or VER head ≠ `supersedes_id`; `current` returned | after reload | "Changed by X, reload" |
| `LOCKED` | Closed month or closed record; `rule_id` | no | Explain lock; offer the note path (WF-006) |
| `BLOCKED_BY_RULE` | A business rule or state machine refuses the action; `rule_id` | no | Show rule text |
| `CONFIG_MISSING` | A required setting is still REQUIRES DECISION / unset (CONFIGURATION R14); HTTP 503 with the failure envelope; fails closed | no | "Needs setup (Admin)" |
| `BUSY` | Script lock wait timed out; `retry_after` | reads yes; writes after user confirms | "Try again" |
| `QUOTA` | An Apps Script service quota was hit | later | "Try again shortly" |
| `EXTERNAL` | Mail, Drive or AI call failed; the business write is not lost (queued) | automatic | Show job status |
| `CLIENT_OUTDATED` | Client build older than the server's minimum | after reload | "Reload" |
| `SERVER` | Unexpected error; `request_id` only | user may retry reads | "Something went wrong; quote the id" |

v0.1 listed `AUTH_REQUIRED, FORBIDDEN, NOT_IN_SCOPE, VALIDATION, CONFLICT, NOT_FOUND, LOCKED, BLOCKED_BY_RULE, SERVER`; this version adds `AUTH_FAILED, AUTH_LOCKED, SESSION_EXPIRED, CONFIG_MISSING, BUSY, QUOTA, EXTERNAL, CLIENT_OUTDATED`.

---

## 5. Authentication methods (pre-authorization)

These are the only methods callable without a token (except `auth.me`/`auth.signOut`/`auth.changePassword`, which need one).

| Method | K | Input | Output | Notes |
| --- | --- | --- | --- | --- |
| `system.ping` | R | — | `{ok, server_date, build, min_build}` | No data; used by the shell to detect outdated builds before sign-in |
| `auth.signIn` | W | `hr_employee_no` (text as entered; digits for a sign-in account), `password` | `{user{user_id, hr_employee_no, short_name, role_code}, must_change_password, capabilities, scope, flags, acting_as?}`; the session is a cookie, not a token in the body (as built, see section 12) | Throttle CFG-002/003; generic failure; audit `AUTH.SIGNIN` / `.FAILED` / `.LOCKED` |
| `auth.signOut` | W | — | `{}` | Ends the session; `AUTH.SIGNOUT` |
| `auth.me` | R | — | Same user/scope/capabilities block, plus `acting_as{delegation_id, role, delegator, until}` when delegated | Also the keep-alive; updates last activity at most once a minute |
| `auth.changePassword` | W | `current`, `new` | `{}` | Rule FX-002; allowed while `must_change_password` is set; ends other sessions; `AUTH.PASSWORD_CHANGED` |
| `auth.requestReset` | W | `identifier` (Employee ID digits, or email; FS-17) | `{}` always | Never reveals whether the identifier exists; mail queued (J-07); link valid 30 min (FX-001); at most 3 per user per hour |
| `auth.completeReset` | W | `token`, `new_password` | `{}` | Single use; rule FX-002; ends every session of the user; does not sign in; `AUTH.RESET_COMPLETED` |

While `must_change_password` is set, every other method returns `FORBIDDEN` (gate in pipeline step 4).

---

## 6. Common patterns (apply to every module)

### 6.1 List methods

Input `params`:

| Field | Meaning |
| --- | --- |
| `filters` | Object of whitelisted filters (equality, `in`, ranges). Unknown key → `VALIDATION` |
| `sort` | One whitelisted key + direction; the server adds an ID tiebreak |
| `page`, `page_size` | Offset mode; `page_size` ≤ 50 (server maximum) |
| `cursor` | Cursor mode for audit/history/notifications; replaces `page` |
| `q` | Optional text search on declared columns only |

Output: `data` = list of DTOs; `meta.page = {mode, page, page_size, total|null, has_more, next_cursor|null}`. Scope is applied first. Totals never count out-of-scope rows. Summary-backed lists add `meta.as_of`.

### 6.2 Get methods

`module.get {id}` returns the DTO including `row_version` for MUT entities. Out-of-scope or unknown → `NOT_FOUND`.

### 6.3 Create

`module.create {…fields}` with optional `client_ref`. Returns the created DTO (with ID, `row_version`). Duplicate rules return `BLOCKED_BY_RULE` (blocking duplicates, e.g. CAPAR) or `data.warnings[]` with `requires_confirm:true` and a repeat call with `confirm:true` (non-blocking duplicates, e.g. same store/date/purpose visit, D028).

### 6.4 Update and state transitions

`module.update {id, row_version, patch}` for field edits. `module.<verb> {id, row_version, …}` for state transitions (`certify`, `extend`, `markVerified`, `close`, …). Both check `row_version` under the lock; both return the new DTO. A transition not allowed from the current state → `BLOCKED_BY_RULE` with `rule_id`.

### 6.5 `reason`

Required (top-level `reason`, non-empty) for: Admin edit/delete/restore/purge; month reopen; settings and permission changes marked A2 (CONFIGURATION CD-31); EXECom flag changes; delegation approvals' rejections; early cross-training (a short `remark` field, D060); return TL to probation; any method the registry marks `reason:required`. Missing → `VALIDATION`.

### 6.6 Deactivate / delete / restore

`module.deactivate {id, row_version, reason?}` and `module.reactivate`: status change, history kept. `admin.delete {entity, id, reason}` moves to the Recycle bin (Admin only, D021); `admin.restore {recycle_id, reason}`. No other method removes a record. Referenced records cannot be deleted (only deactivated, §7.9).

### 6.7 Long-running work (jobs)

A method that cannot finish inside a request returns `{job_id, status:"Queued"}` (kind **J**). The client polls `jobs.get {job_id}` (Pending → Running → Done | Failed) or reads the notification. Results that are files are opened with `files.open`. Used by: PDF/exports, Store Health refresh on demand, month snapshot, imports over a threshold, AI draft, batch memos.

### 6.8 Batch of reads

`api.batch {calls:[{id, method, params}, …]}` executes up to **N** read methods (N set by Spike S-04) with one authentication; returns `{results:[{id, ok, data|error}]}`. A write inside a batch → `VALIDATION`. Each call is authorized and scope-filtered individually.

### 6.9 Files

- Upload: `files.upload {kind, owner_ref{type,id}, name, mime, size, content_base64, client_ref}` → `{file_id, name, size, sha256}`. The server validates type, size (CFG-062/016) and magic bytes. It is called in the same logical step as the record it attaches to (the record's create/update may reference `file_id`).
- **FS-25 routes:** `files.upload` is `POST /api/v1/files` (201), `files.info` is `GET /api/v1/files/:id`, `files.open` is `GET /api/v1/files/:id/content`, all PERM-130 plus the owning record's rule; the orphan report is `GET /api/v1/admin/files/orphans` (PERM-114, Admin, read-only). The upload route alone takes a JSON body of up to 16 MB. A file is named `<file id>.<ext>` on open; the client name is not stored (`files` has no name column).
- **FS-26 routes (PERM-114, Admin only, organisation-wide):** `admin.backup.take` is `POST /api/v1/admin/backups` (201; an on-demand backup; the data is the manifest summary `{backup_id, created_at, trigger, schema_version, tables, rows, data_bytes, data_sha256}`), `admin.backup.list` is `GET /api/v1/admin/backups` (`{backups: [{backup_id, valid, summary}]}`, newest first) and `admin.integrity.run` is `POST /api/v1/admin/integrity` (201; the read-only report `{generated_at, ok, checks{orphan_references, history_chains, audit_gaps, backup_hashes: {count, entries[{ref, detail}], truncated}}, unchecked_types, backups_checked}`, at most 200 entries per check). No response carries a storage key, a path, a URL, a connection string or a database row. With `FILE_STORE_PROVIDER=off` a backup answers `EXTERNAL`; a missing CFG-093 answers `CONFIG_MISSING`. Audit: `BACKUP.CREATED`, `BACKUP.PRUNED`, `INTEGRITY.RUN`. There is no restore route (the restore drill runs in CI) and no maintenance route (deferred, PLAN section 15).
- Open: `files.open {file_id}` → `{name, mime, size, content_base64}` after PERM-130 and record scope are checked. No Drive URL is ever returned.
- Delete: through `admin.delete` / the owning record's method; never directly.

### 6.10 Concurrency summary

| Entity profile | Input requirement |
| --- | --- |
| MUT | `row_version` on every update/transition |
| APP | none (append) — duplicates by `client_ref` or business rule |
| VER | `supersedes_id` (the head the caller saw) |
| SYS | server only |

### 6.11 Audit

Every write method names its **audit event** (WORKFLOWS event codes). Reads are not audited, except `files.open` of restricted categories, `audit.*` reads and `reports.run` of EXECom/confidential reports (events `FILE.OPENED`, `AUDIT.VIEWED`, `REPORT.RUN`).

---

## 7. Method registry (what every registry row contains)

| Attribute | Meaning |
| --- | --- |
| `method` | `module.action` |
| `kind` | R read · W write · J job · F file |
| `perm` | One or more `PERM-nnn` (PERMISSIONS Appendix A) or `§8 <row>/<action>` where no PERM id exists; **deny until decided** where marked ⛔ |
| `scope` | Scope strategy: own, assigned brand, assigned store, all, delegated, none |
| `schema` | Input schema (types, required, enums, lengths) |
| `lock` | Whether the write takes the script lock |
| `concurrency` | row_version / supersedes_id / none |
| `audit` | Event code or "none" |
| `reason` | required / optional / none |
| `gate` | Open item that blocks building it (DECISION-GATE / ISSUE-REGISTER) |

---

## 8. Method catalogue

Conventions: **K** = kind (R/W/J/F). **Conc** = `rv` (row_version), `sup` (supersedes_id), `—`. ⛔ = permission or behaviour not decided; implemented as deny until decided. "Gate" cites the open item. Every list method follows §6.1 and every get §6.2.

### 8.1 System and session

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `system.ping` | R | none (pre-auth) | — | none |
| `system.health` | R | §8 Administration (Admin; Senior view) | — | Last job runs, queue depth, backup status, error counts, cell budget, environment, build |
| `jobs.get` | R | caller's own job, or Admin | — | none |
| `jobs.list` | R | Admin | — | none |
| `jobs.retry` | W | Admin | rv | `JOB.RETRIED` |
| `api.batch` | R | per call | — | none |

### 8.2 Auth, users, permissions, delegation

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `auth.signIn` / `signOut` / `me` / `changePassword` / `requestReset` / `completeReset` | W/R | §5 | — | AUTH.* |
| `users.list` / `get` | R | PERM-110 | — | none. FS-27a: `GET /api/v1/admin/users?cursor&limit` (1..50, newest first) and `GET /api/v1/admin/users/:id`; fields only `id, hr_employee_no, short_name, role_code, status, execom_officer, must_change_password, last_login_at, created_at, updated_at, row_version`; no hash, e-mail, throttle counter or token; unknown id `NOT_FOUND` |
| `users.create` | W | PERM-110 | — | `USER.CREATED` (temporary password issued once, shown once). FS-21: `POST /api/v1/admin/users` with `{hr_employee_no, short_name, role_code, reason?}`; `role_code` is one of the five T&D roles; the response is the user view plus `temporary_password` (16 characters, in this response only; stored as an argon2id hash, never logged, never in an audit row); `must_change_password` is true; a duplicate employee number or active short name answers `VALIDATION` (`DUPLICATE`); the response is sent with `Cache-Control: no-store` |
| `users.update` | W | PERM-110 (no self-role-change) | rv | `USER.ROLE_CHANGED` (FS-21, role only). `PUT /api/v1/admin/users/:id/role` with `{role_code, reason, row_version}`; own role or the last active Admin answers `BLOCKED_BY_RULE` (`RULE-006`); the user's sessions stay open and the next request reads the new role |
| `users.setBrands` | W | PERM-110 | rv | `USER.BRANDS_SET` (assigned brands, D005) |
| `users.resetPassword` | W | PERM-111 | rv | `USER.PASSWORD_RESET` (new temporary password; forces change) |
| `users.clearCooldown` | W | PERM-111 | rv | `USER.COOLDOWN_CLEARED` |
| `users.setExecomFlag` | W | PERM-117 | rv | `USER.FLAG_SET`, reason required; at least one active holder |
| `users.deactivate` | W | PERM-115 (Admin approves; requester ⛔ AMB-15) | rv | `USER.DEACTIVATED`, `SESSION.ENDED_BY_ADMIN`; last-Admin guard; opens queue items (WF-012). FS-21: `PUT /api/v1/admin/users/:id/status` with `{status: "deactivated", reason, row_version}`; not self; the last active EXECom holder answers `BLOCKED_BY_RULE` (`RULE-010`); ends every open session in the same transaction; the queue items, approval request (AMB-15) and delegation end stay with FS-36 and FS-24 |
| `users.reactivate` | W | PERM-110 | rv | `USER.REACTIVATED`. FS-21: the same route with `{status: "active", reason, row_version}`; a short name or e-mail that an active user now holds answers `VALIDATION` (`DUPLICATE`) |
| `perms.matrix.get` | R | PERM-112 / Admin | — | none |
| `perms.matrix.set` | W | PERM-118 ⛔ (editor undecided, G-06; proposed Admin) | sup | `PERM.CHANGED`, reason required; last-Admin lockout guard |
| `delegation.request` | W | PERM-101 | — | `DELEGATION.REQUESTED`; `POST /api/v1/delegations` `{to_user_id, role_code?, start_date, end_date, reason}` (FS-20; length at most CFG-105) |
| `delegation.list` / `get` | R | PERM-100; the service shows own, parties, the pending ones the caller approves, all for Admin | — | none; `GET /api/v1/delegations`, `GET /api/v1/delegations/:id` (FS-20; `status` is derived: pending, rejected, withdrawn, cancelled, scheduled, active, ended) |
| `delegation.approve` / `reject` | W | **no route (FS-20, plan L1):** decided on `POST /api/v1/approvals/:id/decision` (PERM-100 plus the DL-02 rule; never self, never through a delegated role) | rv | `DELEGATION.APPROVED` / `.REJECTED` |
| `delegation.cancel` | W | PERM-101, the service allows the requester only | rv | `DELEGATION.CANCELLED`; `POST /api/v1/delegations/:id/cancel` `{row_version, reason}`; a pending request becomes `withdrawn` |
| `delegation.end` | W | PERM-103 (Admin) | rv | `DELEGATION.ENDED`; access removed at once; reason required; `POST /api/v1/delegations/:id/end` `{row_version, reason}` |

### 8.3 Configuration (settings, lookups, holidays)

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `settings.list` | R | M Sr A view (S ⛔ AMB-07). FS-27a: PERM-112, so Admin only until a read-only id exists (PLAN §15 item 14) | — | Definitions + value in force. FS-27a: `GET /api/v1/settings`, each item `{key, value_type, group, in_force}`; `in_force` is null when no approved value exists (never a default) |
| `settings.get` | R | same | — | Value in force and version history. FS-27a: `GET /api/v1/settings/:key` adds `history` (newest first); an unregistered key is `NOT_FOUND` |
| `settings.set` | W | PERM-112; per setting "Who" (CFG-082: S or M). FS-40-SETTINGSEED: `PUT /api/v1/settings/:key`, Admin only (scope all), body `{value, effective_from, supersedes_id, reason?}`, answers the saved version; an unknown field or key, a bad value or a back-dated or not-later date is `VALIDATION`, a stale `supersedes_id` is `CONFLICT` | sup | `SETTING.CHANGED` (old/new/effective_from); reason for A2; validation per CONFIGURATION R7 (whole bundle); `CONFIG_MISSING` consumers unaffected until set |
| `settings.bundle.get` | R | internal (services) | — | Returns the bundle version in force for a date |
| `lookups.list` / `get` | R | all roles (non-sensitive lists). FS-27a: PERM-061, so Manager, Senior and Admin for now (PLAN §15 item 14) | — | none. FS-27a: `GET /api/v1/lookups` (categories with counts), `GET /api/v1/lookups/:group?active_only=` |
| `lookups.create` / `update` / `deactivate` / `reactivate` | W | PERM-112 | rv | `LOOKUP.*`; system items refuse rename/disable (FX-027) |
| `holidays.list` | R | all. FS-27a: PERM-061, as lookups | — | none. FS-27a: `GET /api/v1/holidays?from&to&active_only` |
| `holidays.create` / `update` / `deactivate` | W | PERM-112 | rv | `HOLIDAY.*` |

### 8.4 Master data

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `brands.*`, `regions.*`, `positions.*`, `stations.*` (list, get, create, update, deactivate, reactivate) | R/W | view all; write PERM-061 (M Sr A) | rv | `MASTER.<ENTITY>.*`; brand code immutable |
| `locations.list` / `get` | R | all (scope for SH/AM) | — | none |
| `locations.create` / `update` | W | PERM-061 | rv | `LOCATION.*` |
| `locations.deactivate` | W | PERM-115/061 (WF-011) | rv | `LOCATION.DEACTIVATED`; opens queue items |
| `programs.*` | R/W | write PERM-061 (M per Handover §3; AMB-07) | rv | `PROGRAM.*` |
| `stationPlans.get` / `set` | R/W | PERM-112 | sup | `PLAN.CHANGED` (CFG-033, effective-dated) |
| `components.*`, `stationComponents.*` | R/W | PERM-112 | rv / sup | `COMPONENT.*` (CFG-034/035) |
| `durations.get` / `set` | R/W | PERM-112 | sup | `DURATION.CHANGED` (CFG-030) |

### 8.5 Person, employee

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `persons.get` | R | PERM-061 (M Sr A) | — | none. FS-34: `GET /api/v1/persons/:id` with its aliases |
| `persons.matchCandidates` | R | PERM-061 (M Sr A) | — | Duplicate/possible-match check (D006, D044): returns proposals only. FS-34: `POST /api/v1/persons/duplicate-check` |
| `persons.merge` | W | PERM-114 (A, reason) | rv | `PERSON.MERGED`; person ID never changes. FS-34: `POST /api/v1/persons/:id/merge`; `{into_id}` previews, `{into_id, confirm: true, reason, row_version, into_row_version}` merges; the merged-away person is deactivated and linked (`merged_into_id`), never deleted. FS-35: the answer carries `moves: {employee, user}`; the employee and the user account of the merged-away person move to the survivor in the same transaction (`EMPLOYEE.PERSON_LINK_MOVED`, `USER.PERSON_LINK_MOVED`); when both persons already have an employee, or both a user account, the preview and the merge answer VALIDATION on `into_id` and write nothing |
| `persons.list` | R | PERM-061 (M Sr A) | — | none. FS-34: `GET /api/v1/persons`, `include_inactive`, cursor |
| `persons.create` | W | PERM-110 (A) | — | `PERSON.CREATED`. FS-34: `POST /api/v1/persons`; a possible duplicate gives CONFLICT unless `confirm_not_duplicate` and `reason` are sent |
| `persons.update` | W | PERM-110 (A) | rv | `PERSON.UPDATED`. FS-34: `PATCH /api/v1/persons/:id` |
| `persons.deactivate` / `reactivate` | W | PERM-114 (A, reason) | rv | `PERSON.DEACTIVATED` / `PERSON.REACTIVATED`. FS-34 |
| `persons.aliasAdd` / `aliasEndDate` | W | PERM-110 (A) | — | `PERSON.ALIAS_ADDED` / `PERSON.ALIAS_ENDED`. FS-34: `POST /api/v1/persons/:id/aliases` and `.../aliases/:aliasId/end-date`; no remove |
| `employees.list` / `get` | R | all TDD; SH/AM scope (v2) | — | none. FS-35: PERM-061 (M Sr A for now); `GET /api/v1/employees` (`include_inactive`, cursor) and `GET /api/v1/employees/:id` with its assignments |
| `employees.create` | W | A (HR import) / single add ⛔ AMB-04 | — | `EMPLOYEE.CREATED`. FS-35: `POST /api/v1/employees` (PERM-110, Admin; the first assignment is created with it; the HR number is text) |
| `employees.update` | W | ⛔ AMB-04; A(reason) | rv | `EMPLOYEE.UPDATED` (field history). FS-35: `PATCH /api/v1/employees/:id` (PERM-110); location and position change through an assignment |
| `employees.requestDeactivation` | W | PERM-115 ⛔ | — | `EMPLOYEE.DEACTIVATION_REQUESTED` |
| `employees.decideDeactivation` | W | Admin | rv | `EMPLOYEE.DEACTIVATED` / `.REJECTED`; opens queue items |
| `employees.reactivate` | W | Admin | rv | `EMPLOYEE.REACTIVATED`. FS-35: `POST /api/v1/employees/:id/reactivate` and `.../deactivate` (PERM-114, reason required; the deactivate route is the direct Admin path, the approval workflow is FS-36) |
| `employees.assignmentAdd` / `assignmentEndDate` | W | PERM-110 (A) | — | `EMPLOYEE.ASSIGNMENT_ADDED` / `EMPLOYEE.ASSIGNMENT_ENDED`. FS-35: `POST /api/v1/employees/:id/assignments` and `.../assignments/:assignmentId/end-date`; no remove |
| `employees.recordRegularization` | W | per packet (D057) | rv | `TRAINEE.REGULARIZATION_RECORDED` |

### 8.6 Visits, plans, calendar, Store Health

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `calendar.load` | R | PERM-015 | — | One composite read: plans, visits, sessions for a range; scope-filtered |
| `plans.create` | W | PERM-012 | — | `VISIT.PLANNED`; warns on same-day plan for the store; linked from CAPAR/TL/expiry when given |
| `plans.move` | W | PERM-013 (officer own/assigned; Admin ⛔) | rv | `VISIT.MOVED`; D040; "Move to date" uses the same method |
| `plans.reassign` | W | PERM-014 | rv | `VISIT.REASSIGNED` |
| `plans.cancel` | W | S M Sr; O own | rv | `VISIT.CANCELLED` (PROP-002) |
| `visits.list` / `get` | R | PERM-015 | — | none |
| `visits.log` | W | PERM-010 | — | `VISIT.COMPLETED`; one purpose (D017); duplicate warning (D028); `client_ref` for drafts |
| `visits.edit` | W | PERM-011 (officer within CFG-004 window) | rv | `VISIT.EDITED` |
| `visits.attachReport` | F | PERM-010/011 | rv | `VISIT.REPORT_ATTACHED` (PDF only, D035) |
| `visits.generateReport` | J | PERM-121 ⛔ (Option A/B open, ISS-P1-18) | rv | `VISIT.REPORT_GENERATED` |
| `visits.createVerificationVisit` | internal | called by CaparService only | — | `CAPAR.VERIFICATION_VISIT_CREATED` / `_LINKED` (D062, no double count) |
| `health.list` | R | PERM-015 (scope) | — | Summary-backed; `meta.as_of` |
| `health.get` | R | same | — | Score parts, tier, action, attention reason; "as of" settings version |
| `health.refresh` | J | S M Sr A | — | `HEALTH.REFRESH_REQUESTED`; normally enqueued by saves |
| `reports.dailyActivities` | R | PERM-121 ⛔ | — | Messenger-ready text for a date |
| `reports.storeVisitReport` | J | PERM-121 ⛔ | — | per ISS-P1-18 |

### 8.7 CAPAR

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `capar.list` / `get` | R | O S M Sr A; SH/AM ⛔ | — | none |
| `capar.open` | W | PERM-020 | — | `CAPAR.OPENED`; duplicate (store + audit type + audit date) → `BLOCKED_BY_RULE`; QA report file required (FX-013) |
| `capar.draftFromReport` | J | PERM-025 | rv | `CAPAR.AI_DRAFT_REQUESTED`; **gate ISS-P0-18** (AI v1 or v2); output flagged `ai_drafted` until accepted |
| `capar.confirmFindings` | W | PERM-025 | rv | `CAPAR.AI_DRAFT_CONFIRMED`; report's own numbering preserved |
| `capar.findings.save` | W | PERM-025 | rv | `CAPAR.FINDING_EDITED`; one block per numbered finding, sub-findings a/b/c inside |
| `capar.photos.attach` | F | PERM-025 | rv | `CAPAR.PHOTO_ATTACHED`; limits CFG-062 (**gate** ISS-P1-15) |
| `capar.schedule` | W | PERM-021 ⛔ (AMB-05) | rv | `CAPAR.SCHEDULED`; stage due date stamped with `sla_version_id` |
| `capar.markVerified` | W | PERM-022 | rv | `CAPAR.VERIFIED` + visit create/link; counts for the marking officer (**gate** ISS-P1-19) |
| `capar.sendToQa` | J | PERM-023 | rv | `CAPAR.REPORT_SENT_TO_QA`; PDF + email; send date; address used stamped (**gate** CFG-061) |
| `capar.recordEndorsement` | W | PERM-023 | rv | `CAPAR.QA_ENDORSED`; sets `qa_endorsed_on`; trigger undefined (**gate** ISS-P1-01) |
| `capar.close` | W | PERM-024 | rv | `CAPAR.CLOSED`; refused without QA endorsement date; Closed is locked |
| `capar.reassign` | W | PERM-116 | rv | `CAPAR.REASSIGNED` |
| `capar.report.pdf` | J | O S M Sr A | — | Generates the CAPAR PDF with photos under each finding |

### 8.8 Trainees, batches, imports, EXECom

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `batches.list` / `get` | R | PERM-040 (TDD only; SH/AM never) | — | none |
| `batches.create` | W | PERM-042 ⛔ (AMB-06) | — | `BATCH.CREATED`; batch code text, DTS valid (D046) |
| `batches.update` | W | PERM-042 ⛔ | rv | `BATCH.UPDATED` |
| `trainees.list` / `get` | R | PERM-040 | — | none |
| `trainees.enroll` | W | PERM-041 | — | `TRAINEE.ENROLLED`; milestone dates from the timeline bundle; duplicate check D006 (`persons.matchCandidates`) |
| `trainees.adjustDates` | W | PERM-043 (logged) | rv | `TRAINEE.DATES_ADJUSTED` |
| `trainees.recordGrade` | W | PERM-041 | rv | `TRAINEE.GRADE_RECORDED` (assessment row) |
| `trainees.confirmStationResult` | W | PERM-041 | rv | `TRAINEE.GRADE_CONFIRMED`, `.STATION_PASSED` / `.STATION_FAILED`; stamps `settings_version_id`, `passing_mark_used` |
| `trainees.scheduleRetake` | W | PERM-041 | rv | `TRAINEE.RETAKE_SCHEDULED` (next Friday; unlimited within the period, D056) |
| `trainees.setStatus` | W | PERM-046 ⛔ (pass below mark / correct final status) | rv | `TRAINEE.STATUS_CHANGED`; remark required; `LOCKED` in a closed month |
| `trainees.recordHrEndorsement` | W | per packet | rv | `TRAINEE.HR_ENDORSEMENT_RECORDED` (result values **gate** CFG-038) |
| `import.start` | W | PERM-044 | — | `IMPORT.STARTED`; chooses template (trainee, HR, TL, certifications, CAPAR history, SVMI history, sessions) |
| `import.upload` | F | PERM-044 | — | `IMPORT.UPLOADED` |
| `import.validate` | J | PERM-044 | — | `IMPORT.VALIDATED`; row statuses valid/skipped/error |
| `import.rows.list` | R | submitter, FLAG-001 | — | Review screen rows |
| `import.rows.fix` / `skip` | W | submitter before submit | rv | `IMPORT.ROW_FIXED` / `.ROW_SKIPPED` |
| `import.submit` | W | PERM-044 | rv | `IMPORT.SUBMITTED` (trainee imports go to verification) |
| `import.verify` / `commit` / `reject` | W/J | PERM-045 (FLAG-001 only) | rv | `IMPORT.VERIFIED` / `.COMMITTED` / `.REJECTED`; backup taken before commit (AD-14) |

| `execom.report` | R | PERM-040 | — | Computed from status on the report date, never typed; summary-backed |

**As built in FS-31 PR 1 (plan `docs/plan-fs-31.md`):** `POST /api/v1/imports` `{kind}`; `POST /imports/{id}/upload` `{file_name, csv}` (UTF-8 CSV text, at most 5,000 data rows); `POST /imports/{id}/validate` (the dry run, writes no target record); `GET /imports`, `GET /imports/{id}` (with the review report: counts per row status and the rejected rows by row number and code), `GET /imports/{id}/rows` (`?status=&after=&limit=1..200`); `PATCH /imports/{id}/rows/{rowId}` `{row_version, decision: fix | skip | accept, values?}`; `POST /imports/{id}/submit | verify | commit` `{row_version}`; `POST /imports/{id}/reject` `{row_version, reason}`. Every route is on PERM-044; verify, commit and reject also apply the PERM-045 rule in the service (trainee kind: a FLAG-001 holder who did not submit, `BLOCKED_BY_RULE` RULE-010 for the submitter; other kinds: an Admin). Submit with a pending or invalid row answers `BLOCKED_BY_RULE` RULE-091. The uploader never decides their own import (verify, commit and reject answer `BLOCKED_BY_RULE`, RULE-010, for any kind). A batch is visible to its uploader and to an Admin; a FLAG-001 holder also sees every `trainee` batch and nothing of another kind; anyone else gets `NOT_FOUND`. A commit of one kind waits for any other commit of that kind (an advisory lock), so a `legacy_ref` is created once. Upload, validate and commit use bulk writes and a 120 s transaction timeout, so the 5,000-row cap fits one transaction. The commit takes a backup first (trigger `on_demand`) and runs in one transaction.

**As built in FS-32 PR 1 (plan `docs/plan-fs-32.md`, issue #206): the master data importers.** Five kinds are registered with the FS-31 framework: `brand`, `region`, `store`, `position`, `station` (migration `0022_import_master_kinds` adds them to the kind CHECK). Each importer checks a row with the same shared rules as the owning service (`packages/shared/src/master-import-rules.ts`) and creates the record through that service's `createIn(tx, body, actor)`, so audit, field rules and `row_version` stay the service's own and the whole batch commits or rolls back as one transaction. The upload body limit of `POST /imports/{id}/upload` only is 2 MB; every other route keeps 100 kb. Run the kinds in this order: `brand` and `region` before `store`; `position` and `station` have no dependency. A header may list the columns in any order and may hold extra columns (ignored). Values are trimmed; a blank optional cell means none. Boolean cells are `true` or `false` in any case. Dates are `yyyy-mm-dd`.

| Kind | Required columns | Optional columns | Rules (a problem is reported by column and code, never by value) |
| --- | --- | --- | --- |
| `brand` | `legacy_ref`, `code`, `name` | `colour` | `code` 2 to 10 capital letters or digits and unused by any brand (case-insensitive); `name` 1 to 80 characters and unused by an active brand; `colour` `#RRGGBB`. |
| `region` | `legacy_ref`, `name` | none | `name` 1 to 80 characters and unused by an active region. |
| `store` | `legacy_ref`, `name`, `brand_code`, `location_type` | `region_name`, `date_opened`, `date_closed`, `visit_frequency`, `ownership_type`, `address` | `brand_code` names an active brand and `region_name` an active region, else `VALUE` on that column (so a store file loaded before its brands is rejected row by row); `location_type` and `visit_frequency` are values of an active lookup; `name` unused by an active store of the same brand; `date_closed` not before `date_opened`. Written as a location. |
| `position` | `legacy_ref`, `name`, `level`, `requires_ho_techval` | none | `level` is `staff` or `manager`; `name` unused by an active position. |
| `station` | `legacy_ref`, `name`, `certification_required` | `validity_months` | `validity_months` 1 to 120, required when `certification_required` is `true` and empty when it is `false`; `name` unused by an active station. |

`legacy_ref` is the source system's own reference for the row (required, at most 100 characters). A row whose `legacy_ref` already made a record is `already_imported` (reported as unchanged) and is never changed or duplicated; a row whose natural key (code or name) is held by a record made by hand, or by an earlier row of the same file (`DUPLICATE`), is rejected. The review report of a master batch carries `report.summary`: `new`, `unchanged`, `rejected`, `skipped` and `checksum`. The checksum is the SHA-256 (hex) of the canonical source rows: for each row the trimmed values of the kind's columns in the order of the table above (required, then optional; a missing column is empty), joined by U+001F, the rows sorted by `legacy_ref` and joined by a line feed. It does not change with the file's column order, quoting, line endings or row order. The dry run and the commit result show the same `new`, `unchanged`, `rejected` and `checksum` for the same file, and the commit audit row `IMPORT.COMMITTED` carries the checksum. A fix of a row changes the checksum, so after a fix the report no longer matches the source copy; compare the checksum only for a file whose rows were not fixed. A row that is already imported writes nothing and does not reserve its code or name for the other rows of the file. To reproduce the checksum from a copy, run this once from the repository root after `npm run build` (replace `<file.csv>` and `<kind>`; it prints the SHA-256 for every row of the file, as the dry run does):

```
node --input-type=module -e "import fs from 'node:fs'; import {createHash} from 'node:crypto'; import {importRules, masterImportRules} from '@tdms/shared'; const r = importRules.parseCsv(fs.readFileSync(process.argv[1], 'utf8')); if (!r.ok) throw new Error(r.code); console.log(createHash('sha256').update(masterImportRules.canonicalRowsText(process.argv[2], r.value.rows), 'utf8').digest('hex'))" <file.csv> <kind>
```


**As built in FS-37 (plan `docs/plan-fs-37.md`, issue #227): the TDD team importer.** Kind `tdd_team` (migration `0025_import_tdd_team` adds it to the kind CHECK). One CSV row is one team member: a person, an employee and, when `user_role` is given, a sign-in account. It runs on the same routes, permissions (PERM-044; verify, commit and reject by an Admin, never the uploader or submitter) and states as every other kind; no new route, no new PERM id. **System Admin only:** PERM-044 is open to every role, and the dry run of this kind shows whether a person, an HR number or a short name already exists, so the service refuses every other role with `FORBIDDEN` (403) on start and on every later call on a batch of this kind; a batch the caller neither uploaded nor may see stays `NOT_FOUND`. Load the `store` and `position` masters first: `location_ref` and `position_ref` are their ids (`LOC-nnnn`, `POS-nnnn`). Values are trimmed, except `hr_employee_no`, which is kept exactly as text ("9E-26" and a 12-digit number round-trip). Synthetic data only until FS-40 (D096, D097).

**As built in FS-38 (plan `docs/plan-fs-38.md`, issue #229): the HR masterlist importer.** Kind `hr_employee` (already in the kind CHECK since migration 0021; no migration). One CSV row is one employee: a person and an employee, never a sign-in account. Required columns: `legacy_ref`, `first_name`, `last_name`, `mobile`, `hr_employee_no`, `location_ref` (a LOC id), `position_ref` (a POS id). Optional: `middle_name`, `suffix`, `birth_date`, `employment_type`, `agency_name`, `date_hired`. A file with a `user_role`, `short_name`, `password` or `temporary_password` column is refused at upload with 400 VALIDATION, code `NOT_ALLOWED` on `csv.<column>`. The HR number is kept exactly as text. Same routes, PERM-044 and states as every kind; no new route, no new PERM id. **System Admin only** (as `tdd_team`): any other role gets 403 FORBIDDEN on start and on every later call on the batch. Match order per row: (1) `legacy_ref` already made a record: `already_imported`, unchanged; (2) the HR number is held by an active employee: the same first and last name (normalised) is `matched` (the row is valid, recorded at commit with no write), another name is rejected `DUPLICATE` on `hr_employee_no`; (3) the D006 check by name and mobile: `POSSIBLE_DUPLICATE` on `mobile`; (4) the same name with an open assignment at the row's location: `POSSIBLE_DUPLICATE` on `location_ref`; (5) otherwise the person and employee are created with the owning services. Rows in (2) to (4) are review rows: never written, merged or updated. Other row codes: `REQUIRED`, `FORMAT`, `LENGTH`, `VALUE` (unknown or inactive location or position), `RANGE` (`date_hired` in the future). The batch response (`GET /api/v1/imports/:id` and the validate and commit answers) carries `report.reconciliation`: `{source_rows, created, matched, unchanged, review, rejected, skipped, pending, source_sha256, reconciled}`; `reconciled` is true when the counts add up to `source_rows`, and `source_sha256` is the SHA-256 of the uploaded copy. It is null for every other kind. Counts and a hash only: no name, mobile or HR number. Round 1 additions: upload refuses any column that is not in the contract (`NOT_ALLOWED`); a committed row that matched an existing HR number carries the note `{field: hr_employee_no, code: MATCHED}` in its `errors`; a row skipped after review keeps its problem and is counted as review or rejected in the reconciliation. Two rows of one file with the same name and store, or the same name and mobile, give `POSSIBLE_DUPLICATE` on the later row.



| Required columns | Optional columns | Rules (a problem is reported by column and code, never by value) |
| --- | --- | --- |
| `legacy_ref`, `first_name`, `last_name`, `mobile`, `hr_employee_no`, `location_ref`, `position_ref` | `middle_name`, `suffix`, `birth_date`, `employment_type`, `agency_name`, `date_hired`, `user_role`, `short_name` | Person, employee and account fields follow the shared rules of `persons.create`, `employees.create` and `users.create` (`packages/shared/src/tdd-team-rules.ts`). `user_role` is one of `officer`, `supervisor`, `manager`, `senior`, `admin`; blank means no account, and then `short_name` must be blank too. With a role, `short_name` is required and the HR number must be digits only (the sign-in handle, PLAN section 15 item 20(b)): otherwise `user_role` is `HR_NUMBER_NOT_DIGITS`. `hr_employee_no` held by an active employee or by an account, or a `short_name` already used by an active account, is `DUPLICATE` on that column (never updated). A possible duplicate person (D006: same names and mobile, and the same birth date when both have one) is `POSSIBLE_DUPLICATE` on `mobile`: the row is rejected, never merged and never created; the matches are read with `POST /persons/duplicate-check` (PERM-061; each match carries its id, names, active flag and `row_version`, never a mobile or birth date). Two rows of one file with the same HR number, short name or person key are flagged `DUPLICATE` on the later row. |

Commit creates, for each valid row and in this order, the person (`persons.createIn`), the employee with its first assignment (`employees.createIn`, `legacy_ref` = the row's reference) and the account (`users.createIn`, linked to the person, `must_change_password` true), all in the commit transaction after the backup; a row whose `legacy_ref` already made a person is `already_imported` and a re-run creates nothing. **One-time passwords:** the commit response of the call that created accounts carries `temporary_passwords`, a list of `{legacy_ref, user_id, temporary_password}`, sent with `Cache-Control: no-store`. The plain value exists in memory for that request only: it is not stored (only the argon2id hash is), and it is not in `import_rows`, the batch, the review report, any audit or history row, or any log. A later read of the batch or a repeated commit (`CONFLICT`, the batch is already recorded) shows no password; an Admin issues a new one with `users.resetPassword`. Error codes used: `VALIDATION` with the column codes above, `CONFLICT`, `BLOCKED_BY_RULE` (RULE-091, RULE-010) as for every kind.

### 8.9 Team Leaders

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `tl.list` / `get` / `history` | R | O S M Sr A (SH/AM never) | — | History view over status/record history (D048) |
| `tl.enroll` | W | PERM-030 | — | `TL.ENROLLED`; one open enrollment per person; deadline = entry + probation (CFG-040) |
| `tl.recordEntryGrade` | W | PERM-030 | rv | `TL.ENTRY_GRADE_RECORDED` |
| `tl.recordCertCheck` | W | PERM-031 | rv | `TL.CERT_CHECK_RECORDED` (checklist, exam, ≥ 1 feedback score); final computed, **formula gate** D053/CFG-044 |
| `tl.certify` | W | PERM-031 (no approval, D067) | rv | `TL.CERTIFIED`; stamps pass mark and weights used |
| `tl.extend` | W | PERM-031 | rv | `TL.EXTENDED`; numbered extension row; limit **gate** CFG-047 |
| `tl.close` | W | PERM-031 | rv | `TL.FAILED`; reason |
| `tl.quit` | W | PERM-032 | rv | `TL.QUIT`; closes as Quit (not Failed); cancels open TLTC plan; reason from CFG-018 (**gate** values) |
| `tl.returnToProbation` | W | PERM-033 | rv | `TL.RETURNED_TO_PROBATION`; note required |
| `tl.promote` | W | PERM-034 ⛔ (Admin "higher", AMB-02); S M Sr | rv | `TL.PROMOTED`; only a Certified TL |
| `tl.uniform.log` | W | PERM-035 | — | `TL.UNIFORM_LOGGED`; same entry cannot be logged twice |

### 8.10 Proficiency, cross-training, expiry

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `certs.matrix` | R | PERM-051 (scope) | — | Summary-backed; one row per employee, one column per station; `meta.as_of` |
| `certs.get` / `history` | R | PERM-051 | — | none |
| `certs.recordValidation` | W | PERM-050 | — | `CERT.VALIDATION_RECORDED`; requires grades and photo proof for every required component (D059, D064); new record supersedes the old |
| `certs.recordCrossTraining` | W | PERM-050 | — | `CERT.CROSS_TRAINING_RECORDED`; early (< CFG-053) needs `remark` and sets the early flag (D060); pass rule **gate** CFG-054 |
| `certs.correct` | W | A(reason) only | rv | `CERT.CORRECTED` |
| `expiry.list` / `get` | R | O(asg) S M Sr A | — | One task per store (§5.4); summary-backed |
| `expiry.assign` | W | PERM-052 | rv | `EXPIRY_TASK.ASSIGNED` |
| `expiry.schedule` | W | PERM-053 | rv | `EXPIRY_TASK.SCHEDULED` (creates a plan linked to the task) |
| `expiry.complete` | W | assignee, S M Sr | rv | `EXPIRY_TASK.COMPLETED` |
| `queue.list` | R | PERM-116 | — | Reassignment queue (WF-013) |
| `queue.reassign` / `close` | W | PERM-116 | rv | `QUEUE.REASSIGNED` / `.CLOSED`; close requires a reason. FS-24: `GET /api/v1/queue` (cursor, limit 1..50, `status`), `POST /api/v1/queue/:id/reassign {row_version, new_assignee, remark?}`, `POST /api/v1/queue/:id/close {row_version, reason}` |

### 8.11 Training sessions, library, LMS

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `training.sessions.list` / `get` | R | O S M Sr A | — | none |
| `training.sessions.create` / `update` | W | PERM-060 | rv | `SESSION.CREATED` / `.UPDATED`; type "Team Leader" supported (D032) |
| `training.sessions.move` | W | PERM-060 (drag in Calendar) | rv | `SESSION.MOVED` |
| `training.attendance.mark` | W | PERM-060 | rv | `ATTENDANCE.MARKED` (by person ID); post-test score uses CFG-037 |
| `library.categories.*` | R/W | write PERM-112 | rv | `LIBRARY.CATEGORY.*` |
| `library.resources.list` / `get` | R | PERM-073; restricted PERM-071 | — | Restricted files hidden from others |
| `library.resources.create` / `update` | W/F | PERM-070 | rv | `LIBRARY.UPLOADED` / `.UPDATED`; allowed types CFG-016 |
| `lms.search` | R | PERM-073 | — | Filters brand and topic; FAQ suggestions |
| `lms.ask` | W | ⛔ AMB-13 | — | `LMS.QUESTION_ASKED` |
| `lms.answer` / `faq.publish` | W | PERM-072 | rv | `LMS.ANSWERED` / `FAQ.PUBLISHED` |

### 8.12 KPI/KRA, attendance, survey

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `kpi.myScorecard` | R | PERM-080 (own, read only) | — | none |
| `kpi.scorecards.list` / `get` | R | PERM-081 | — | Summary-backed; closed months from the snapshot |
| `kpi.department` | R | PERM-081 | — | Σ actual ÷ Σ target per KRA (D034) |
| `kpi.targets.get` | R | PERM-081 | — | none |
| `kpi.targets.set` | W | PERM-082 (S, M; Sr/A ⛔ AMB-08) | sup | `KPI.TARGET_SET` |
| `kpi.kra.get` / `set` | R/W | PERM-112 | sup | `KRA.CHANGED` (weights CFG-080, bands CFG-081) |
| `attendance.mark` | W | PERM-083 ⛔ (S; M/Sr undecided) | rv | `ATTENDANCE_LOG.MARKED` |
| `survey.import` | W/J | PERM-084 ⛔ | — | `SURVEY.IMPORTED`; source and maximum **gate** CFG-084 |

### 8.13 Month close

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `close.status` | R | O S M Sr A | — | Month state, deadline, checks |
| `close.request` | W | PERM-090 ⛔ (S; M Sr A undecided, AMB-10) | rv | `MONTH.CLOSE_REQUESTED`; enqueues the staged snapshot job (PROP-003) |
| `close.snapshot.get` | R | O S M Sr A | — | Frozen rows: EXECom, KPI scorecards, coverage, Store Health, CAPAR status; stamps shown |
| `close.reopen` | W | PERM-091 (M, A; Sr ⛔) | rv | `MONTH.REOPENED`, reason required; backup taken first |
| `close.noteLateChange` | W | via the owning service | — | `MONTH.LATE_CHANGE_NOTED`; shows in the next open month |

### 8.14 Reports, notifications, approvals

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `reports.list` | R | PERM-120 | — | Registry of reports the caller may run |
| `reports.run` | R/J | PERM-120 per report (EXECom: PERM-040) | — | `REPORT.RUN` for confidential reports; inline or job |
| `reports.export` | J | PERM-120 | — | PDF / spreadsheet download / print HTML (AD-15 open) |
| `notifications.list` | R | own | — | Cursor paging |
| `notifications.markRead` | W | own | — | none |
| `digest.preferences.get` / `set` | R/W | own ⛔ (opt-out undecided, CFG-091) | rv | `DIGEST.PREFERENCE_CHANGED` |
| `approvals.list` / `get` | R | PERM-100 | — | Approver inbox: the pending `approval_requests` (kinds DELEGATION, EMPLOYEE_DEACTIVATION, CAPAR_CLOSURE) the caller may decide; "awaiting approval" (D072) |
| `approvals.decide` | W | PERM-100, then the kind's own right: CAPAR_CLOSURE PERM-024, EMPLOYEE_DEACTIVATION PERM-115 (Admin), DELEGATION by the DL-02 approver rule (the PERM-102 cells are qualified and denied until FS-20) | rv | the item's own event; writes the decision in `approval_requests` and the `status_history` row; refuses self-approval (`FORBIDDEN`, rule AR-15) except CAPAR closure by the user who endorsed it (D072) | FS-19: `GET /api/v1/approvals` (cursor, limit 1..50, `status`), `GET /api/v1/approvals/:id`, `POST /api/v1/approvals/:id/decision {row_version, decision: approved or rejected, remark?}` (a remark is required to reject and to approve a deactivation); audit `APPROVAL.APPROVED` / `.REJECTED`; a request the caller's role may not decide answers `NOT_FOUND` on get; a final request or a stale `row_version` answers `CONFLICT`. Create and withdraw have no route here (service methods for FS-20, FS-36 and the CAPAR module); FS-36 adds the two `deactivations.*` routes below.
| `deactivations.request` | W | PERM-115 (Admin) | — | `APPROVAL.CREATED`; FS-36 PR 1: `POST /api/v1/deactivations {subject_type: "employee", subject_id, reason}` returns the pending approval request (kind `EMPLOYEE_DEACTIVATION`, subject type `employees`), 201. Refuses the requester's own employee record (`BLOCKED_BY_RULE`), an unknown or deactivated employee (`VALIDATION`), and a second pending request (`CONFLICT`). The Admin decides on `approvals.decide` (rule 9); on approval the employee is deactivated, the queue hook runs, and any failure rolls back. The direct `employees.deactivate` route stays as the Admin emergency path. FS-36 PR 2: `subject_type: "user"` (`subject_id` `USR-nnnn`, stored as `users`) uses the same route and kind: the requester's own user, HR number or person is refused (`BLOCKED_BY_RULE`); an unknown or deactivated user is `VALIDATION`. On approval the user is deactivated with status history, `USER.DEACTIVATED`, every session ended (`SESSION.ENDED_BY_ADMIN`), delegations ended (`DELEGATION.ENDED`) and the queue hook run; the last active Admin or EXECom officer answers `BLOCKED_BY_RULE` and rolls everything back. An approved employee request also deactivates the linked active user. |
| `deactivations.withdraw` | W | PERM-115 (requester only) | — | `APPROVAL.WITHDRAWN`, `EMPLOYEE.DEACTIVATION_WITHDRAWN` or `USER.DEACTIVATION_WITHDRAWN`; FS-36 PR 1: `POST /api/v1/deactivations/:approvalId/withdraw {reason}`; another user is `FORBIDDEN`, an unknown or other-kind request `NOT_FOUND`, a request no longer pending `CONFLICT`. |

### 8.15 Audit, recycle bin, files, admin

| Method | K | Perm | Conc | Audit / note |
| --- | --- | --- | --- | --- |
| `audit.list` | R | PERM-113 (Admin; Senior view incl. Admin actions) | — | Cursor paging; current + archive; `AUDIT.VIEWED`. FS-23: `GET /api/v1/audit?cursor&limit(1..50, default 50)&user_id&entity&record_id&action&from&to`, newest first, unknown filter `VALIDATION`; live table only (archive read is open, PLAN §15) |
| `history.get` | R | the record's PERM | — | Status/field history of a record the caller can read |
| `recycle.list` / `get` | R | PERM-114 | — | none. FS-24: `GET /api/v1/recycle` (cursor, limit 1..50) and `GET /api/v1/recycle/:id` |
| `admin.edit` | W | PERM-114 | rv | `ADMIN.EDITED` (old/new), reason required, row_version +1. FS-23: `POST /api/v1/admin/edit {entity, id, row_version, changes, reason}`; stale version `CONFLICT`; a closed month (AMB-16, RULE-145) is recorded in the next open month |
| `admin.delete` | W | PERM-114 | rv | `ADMIN.DELETED` (to Recycle bin), reason required; only if unreferenced. FS-24: `POST /api/v1/admin/delete {entity, id, row_version, reason}`; a referenced record `409 BLOCKED_BY_RULE`; an unregistered entity `VALIDATION` |
| `admin.restore` | W | PERM-114 | — | `ADMIN.RESTORED`, reason required. FS-24: `POST /api/v1/admin/restore {recycle_id, reason}`; a unique-key or missing-parent conflict `CONFLICT` |
| `admin.purge` | W | PERM-114 ⛔ (policy CD-25) | — | `ADMIN.PURGED`, reason required. Not built (CD-25 deferred 2026-12-18) |
| `files.upload` / `open` | F | PERM-130 per category and record scope | — | `FILE.UPLOADED`; `FILE.OPENED` for restricted categories |
| `files.info` | R | PERM-130 | — | Metadata only |

---

## 9. Rules for adding or changing a method

1. Added only through a task packet that names the method, PERM id, scope, schema, concurrency, audit event, error codes and tests.
2. Permission not in PERMISSIONS → **BLOCKED**; no invented PERM id.
3. A method that writes a result that depends on a configurable rule returns the stamp (bundle version) in its DTO.
4. A method affecting another module's entity calls that module's service, not its tables.
5. Names are never reused with a different meaning. A removed method stays reserved.
6. Breaking changes → API version 2 and a compatibility period; v1 changes are additive.
7. Every method gets contract tests (§10).

---

## 10. Contract tests (map into the TEST-STRATEGY families PLAT-, AUTH-, PERM-)

| ID | Test |
| --- | --- |
| API-001 | Unknown method → `NOT_FOUND`; method without PERM id cannot be registered |
| API-002 | Missing/invalid token → `AUTH_REQUIRED`; idle token → `SESSION_EXPIRED` |
| API-003 | `must_change_password` blocks every method except the three allowed |
| API-004 | Role without the PERM id → `FORBIDDEN`; out-of-scope record → `NOT_FOUND`; out-of-scope filter → `NOT_IN_SCOPE` |
| API-005 | Payload `user_id`/role fields are ignored or rejected; identity only from the token |
| API-006 | Unknown params field → `VALIDATION` with `fields` |
| API-007 | Stale `row_version` → `CONFLICT` with `current`; version +1 on success; Admin edit also +1 |
| API-008 | Repeated create with the same `client_ref` saves once |
| API-009 | List: page ≤ 50 enforced; unknown filter rejected; scope applied before total; stable order |
| API-010 | No response contains a stack trace, spreadsheet/Drive ID, sheet name or credential field |
| API-011 | Closed month write → `LOCKED` with `rule_id`; closed snapshot unchanged |
| API-012 | `CONFIG_MISSING` when a REQUIRES-DECISION setting is unset; no default applied |
| API-013 | Every write produces its audit event with the request id; a write without audit is a failure |
| API-014 | `reason`-required methods reject empty `reason` |
| API-015 | Write inside `api.batch` rejected |
| API-016 | Old client build → `CLIENT_OUTDATED` |
| API-017 | A file response never contains a Drive URL; `files.open` re-checks permission each call |
| API-018 | Deactivated user's token is refused at once |
| API-019 | Delegation end removes extra access on the next call |
| API-020 | Dates are `yyyy-mm-dd`, timestamps UTC `Z`; numeric-looking IDs (HR number, batch `9E-26`) round-trip as text |

---

## 11. Open items affecting the contract

| Item | Effect | Source |
| --- | --- | --- |
| ⛔ methods | Built as deny until the decision is made | PERMISSIONS AMB-01..16, G-06 |
| AI methods (`capar.draftFromReport`, Option A report) | Not built until IT approval and the AI-in-v1 decision | ISS-P0-18 |
| `visits.generateReport`, `reports.storeVisitReport` | Option A vs B | ISS-P1-18 |
| `reports.export` spreadsheet format | .xlsx download proposed (no sharing) | AO-04 |
| `capar.recordEndorsement` trigger, QA status values | Undefined | ISS-P1-01, CFG-019 |
| `lms.ask`, `survey.import`, `attendance.mark` roles | Undecided | AMB-13, 09 |
| `import.*` template columns | Still "approve" | ISS-P1-12 |
| `api.batch` size N, upload size limit | Set by spikes | S-03, S-04 |

---

## 12. REST mapping of the authentication methods (FS-14, `/api/v1/auth`)

The envelope (section 2) and the error codes (section 4) are unchanged. Every body is JSON. The session token is carried only in a cookie and never appears in a body, a log or an error. Unknown body fields give `VALIDATION` (the problem names the field, never a value). `settings_public` is still left out. FS-27a (additive, no field removed or renamed): sign-in and `auth.me` also return `capabilities` (`[{perm, scope}]`: the PERM ids the user may do now with the scope kind `all`, `brand`, `stores` or `own`; a denied id is absent; computed on every call from the matrix over the own role plus active delegated roles, so it equals what the guard enforces, with one exception: while `must_change_password` is true the session guard refuses every PERM route, although the list stays full), `scope` (the widest scope kind in the list, or null), `flags` (`{execom_officer}`, the caller's own FLAG-001 only) and `acting_as` (`{delegation_id, role, delegator, until}`, present only while a delegation is in force).

| Route | Method in section 5 | Needs | Body in | `data` out | Errors |
| --- | --- | --- | --- | --- | --- |
| `POST /api/v1/auth/sign-in` | `auth.signIn` | CSRF header; no session (PUBLIC) | `hr_employee_no`, `password` | `{user{user_id, hr_employee_no, short_name, role_code}, must_change_password, capabilities, scope, flags, acting_as?}` (the last four are the FS-27a additive block); sets the cookie | `AUTH_FAILED` 401 (unknown ID, wrong password and deactivated user look the same), `AUTH_LOCKED` 429 with `retry_after`, `VALIDATION` 400, `FORBIDDEN` 403 (CSRF) |
| `POST /api/v1/auth/sign-out` | `auth.signOut` | CSRF header, session | none | `{signed_out: true}`; clears the cookie | `AUTH_REQUIRED`, `SESSION_EXPIRED` 401, `FORBIDDEN` 403 (CSRF) |
| `GET /api/v1/auth/me` | `auth.me` | session | none | same user block and the FS-27a additive block (`capabilities`, `scope`, `flags`, `acting_as`) | `AUTH_REQUIRED`, `SESSION_EXPIRED` 401 |
| `POST /api/v1/auth/change-password` | `auth.changePassword` | CSRF header, session | `current_password`, `new_password` | `{changed: true, must_change_password: false}`; other sessions of the user end | `AUTH_FAILED` 401 (wrong current password, counted like a wrong sign-in), `AUTH_LOCKED` 429, `VALIDATION` 400 (rule FX-002), `FORBIDDEN` 403 (CSRF) |
| `POST /api/v1/auth/password-reset/request` | `auth.requestReset` | CSRF header; no session (PUBLIC, FS-17) | `identifier` | `{}` for every well-formed body: known, unknown, invalid, deactivated and address-less identifiers and a 4th request in an hour look the same | `VALIDATION` 400 (body shape only), `AUTH_LOCKED` 429 with `retry_after` (address limit), `FORBIDDEN` 403 (CSRF) |
| `POST /api/v1/auth/password-reset/complete` | `auth.completeReset` | CSRF header; no session (PUBLIC, FS-17) | `token`, `new_password` | `{}`; sets no cookie | `VALIDATION` 400 (`token` with `INVALID_OR_EXPIRED` for an unknown, used, expired or malformed token, always the same; `new_password` with the FX-002 codes, and the token stays usable), `AUTH_LOCKED` 429 with `retry_after` (address limit), `FORBIDDEN` 403 (CSRF) |

HTTP status per code: `AUTH_FAILED`, `AUTH_REQUIRED`, `SESSION_EXPIRED` 401; `FORBIDDEN` 403; `VALIDATION` 400; `AUTH_LOCKED` 429; `CONFLICT` 409; `CONFIG_MISSING` 503 (a required setting such as CFG-001 to CFG-003 is not set yet; sign-in fails closed until the first-Admin bootstrap or an Admin sets it).

**Cookie.** Staging and production: `__Host-tdms_session=<token>; Path=/; HttpOnly; SameSite=Lax; Secure` (no `Domain`, no `Max-Age`; the limit is the server-side idle rule CFG-001, checked at the next request). Development and test: `tdms_session`, without `Secure`. The token is 32 random bytes in base64url; only its SHA-256 is stored.

**CSRF.** Every `POST`, `PUT`, `PATCH` and `DELETE`, sign-in included, must send `X-TDMS-CSRF: 1`; when an `Origin` header is present it must equal `WEB_ORIGIN`. Otherwise `FORBIDDEN` and nothing changes. CORS allows `WEB_ORIGIN` only, with credentials, and the headers `Content-Type`, `X-TDMS-CSRF` and `X-Request-Id`. The web client (FS-16) must send `credentials: 'include'` on every call and the CSRF header on every write.

**Password reset (FS-17).** One `identifier` field: digits are an Employee ID, text with `@` is an email (compared without regard to case), so the answer never says which matched. A known, active user with an email gets a single-use token (32 random bytes, base64url; only its SHA-256 is stored in `password_resets`), valid 30 minutes (FX-001), and earlier unused tokens of that user end. The mail is queued as a `mail.send` job (J-07) and carries the link `APP_BASE_URL/reset-password#token=<token>`: the token is in the URL fragment, so it never reaches a server log or a referrer. The address is read from `users` when the mail is sent and is never copied. Audit: `AUTH.RESET_REQUESTED` and `AUTH.RESET_COMPLETED` (entity `password_resets`, no token, hash or address), each in the transaction of its change; nothing is audited for an unknown identifier. Limits (code constants, not settings): at most 3 requests per user in 60 minutes (the 4th answers `{}` and does nothing), and at most 10 calls of the two routes together per client address in 60 seconds, in process memory only (the address is never stored or logged); a refusal is `AUTH_LOCKED` 429 with `retry_after` and a `Retry-After` header. Completion does not sign the person in.

**Forced change.** While `must_change_password` is set, every endpoint except `me`, `change-password` and `sign-out` returns `FORBIDDEN`. Since FS-18 the session check and this gate are global (`AuthzGuard`): a route with no marker is refused, and a route opts out only by an explicit `@Public()` marker (the three public endpoints listed in CLAUDE.md, and the two FS-17 password reset routes, Leo's OK on issue #164).

**Expired session on sign-out (note for FS-16).** `sign-out` with an expired or ended session returns `SESSION_EXPIRED` or `AUTH_REQUIRED` 401 and does not clear the cookie; the web client treats any 401 as signed out and drops its own state.

**Staging decision for FS-16 (D092, no contract change).** Staging is same-origin: the Render rewrite `/api/*` on `tdms-web-staging` points to the API, so the `SameSite=Lax` cookie is sent. The web build sets `VITE_API_BASE_URL` to the web staging origin.

**Web client rules (FS-16).** `apps/web/src/auth/client.ts` is the only code that calls HTTP. It sends the session cookie with every call (fetch mode `include`), `X-TDMS-CSRF: 1` on every write, unwraps the envelope and never throws on an API error. User text is built from the code, never from the server message: `AUTH_FAILED` one message for any cause; `AUTH_LOCKED` with `retry_after` in whole minutes, rounded up; `AUTH_REQUIRED` and `SESSION_EXPIRED` return to sign-in; `FORBIDDEN`, `CONFLICT`, `VALIDATION`, `CONFIG_MISSING` (503) and a network failure have fixed plain messages. Any 401 outside sign-in and change-password means signed out; on change-password, `AUTH_FAILED` means a wrong current password and the person stays signed in. While `must_change_password` is set, only the change-password screen (and Sign out) is reachable; the API gate stays the authority. No password, token or cookie value is kept in state, storage, URL or logs.
- **FS-22 routes (Admin only, scope all):** `admin.user.execom_flag` is `PUT /api/v1/admin/users/:id/execom-flag` (PERM-117; body `{execom_officer, reason, row_version}`; reason 5 to 500 characters; a stale `row_version` answers `CONFLICT`; clearing the last active holder answers `BLOCKED_BY_RULE` with `rule_id` RULE-010; setting it on a deactivated user answers `VALIDATION`). `admin.matrix.read` is `GET /api/v1/admin/permission-matrix` (PERM-118; `{cells: [{permission_code, role_code, decision, scope_kind, effective_from}]}` for O, S, M, Sr, A). `admin.matrix.edit` is `PUT /api/v1/admin/permission-matrix` (PERM-118; body `{reason, edits: [1 to 10 {permission_code, role_code, decision, scope_kind}]}`, all or none; locked cells and a lock-out answer `BLOCKED_BY_RULE`, RULE-006). Audit: `USER.EXECOM_FLAG_SET`, `USER.EXECOM_FLAG_CLEARED`, `PERMISSION_MATRIX.EDITED`.
