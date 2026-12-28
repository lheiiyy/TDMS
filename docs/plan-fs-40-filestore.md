# Plan: fs-40-filestore

SLICE PLAN: `FS-40-FILESTORE`, the production object-store adapter (Cloudflare R2) behind the existing FileStore port. Issue #243.
SLICE: feature, size M, one PR. Depends on FS-25, FS-26 and FS-40-GAPS (all merged). Blocked by: nothing in the repository; the dependency choice under "Leo decides" is settled by the approval of this plan. Cited: PLAN §15 items 10, 13 and 25; FS-40-CHECKLIST B2, B-3, B-7; D082 (1).

Plan check: 7 of 7 request items covered

| Request item | Task |
| --- | --- |
| 1. Provider `r2`, settings from environment names, pure checks | T2 |
| 2. Adapter for the whole port, private, safe errors | T1, T3 |
| 3. Tests with no network and no credential; contract tests on r2 | T1, T3, T4 |
| 4. `APP_ENV` rule; `PRODUCTION_REFUSED` stays | T2 |
| 5. Docs and status in the same PR | T5 |
| 6. Out of scope respected | all tasks; "Out of scope" and Files in scope |
| 7. Acceptance commands, no 100755, no secret, commit prefix | T5 (final run), Tests |

## 1. Business plan (Goal)

- **Problem:** `FILE_STORE_PROVIDER` accepts only `off`, `fake` or `local`, and `local` is refused on a host because a redeploy erases its disk (gap B2). Uploads and backups have nowhere durable to go.
- **Users:** the System Admin (backups, restore drill), every user who uploads a private file, and Leo, who sets the host settings.
- **Value:** private files and database backups can be kept off the app host. One of the two code gaps before production closes; B1 stays.
- **Scope:** request items 1 to 5. The build completes `ObjectFileStore` and its `ObjectClient` interface (`object.file-store.ts`, FS-25), which were made for this.
- **Out of scope:** B1 (`PRODUCTION_REFUSED`), any account, bucket, key, secret, paid service, deploy, tag, email provider, real personal data, migration, PERMISSIONS change, new route, malware scan, file backup scope (AO-05), streaming of large backups (item 13(g)), and a failure-envelope mapping for `EXTERNAL` (item 10: a storage failure still answers the default 500).
- **Success metrics:** the r2 adapter passes the same contract tests as `fake` and `local`; the signature equals the published AWS examples; no error, log or response carries an endpoint, bucket, key or driver message.
- **Risks and rollback:**
  - A signing mistake: every request is refused by R2 (it fails closed). Covered by the AWS vectors; the real check is Leo's staging trial.
  - R2 may differ from the fake endpoint, for example on `If-None-Match`. UNVERIFIED until the staging trial.
  - A slow store holds an upload transaction open; see decision 6.
  - Rollback: set `FILE_STORE_PROVIDER=off` or revert the PR. No data or schema changes.
- **Effort estimate:** M: 5 tasks, one PR, about 3 new source files and 3 new test files.

### Leo decides

R2 needs every request signed with AWS Signature V4.

| | Option A: hand-written signing (**pick**) | Option B: `@aws-sdk/client-s3` |
| --- | --- | --- |
| What | `node:crypto` HMAC-SHA256 and the built-in `fetch`; one small pure signing file | The official client |
| New dependency | None; `tools/approved-dependencies.json` and the lockfile stay unchanged | Yes, with its transitive packages; approved list and lockfile change |
| For | Five simple calls only; keys are a fixed safe pattern, so the hard parts of the signature (odd characters, streaming, multipart) do not occur; nothing extra to patch | Widely used and tested; retries and XML parsing included |
| Against | We own the code: a bug is ours to fix | Larger install and audit surface; its errors carry request details that we must strip anyway; more than we need |

**Pick: A.** The algorithm is public and fixed. While planning, a 25-line trial with `node:crypto` signed the three public AWS S3 examples (GET object, PUT object, list objects) and gave the signatures I know from the AWS documentation (the page itself was not opened); T1 checks each value against the public page and cites it. The remaining risk is a difference between AWS and R2, which Option B would also have to prove on a real bucket. If the staging trial fails for a reason we cannot fix simply, Option B is the fallback behind the same `ObjectClient` interface, as a new plan.

**No package is added before approval, and none at all under Option A.** Approving this plan without a note approves Option A. Option B needs `REVISE: Option B`, because its files are not in the scope below.

## 2. Architecture

- **Components** (all in `apps/api/src/files/`):
  - `sigv4.ts` (new): pure function; method, URL parts, headers, payload hash, credentials, region and instant in, signed headers out. No I/O and no clock.
  - `r2.object-client.ts` (new): `R2ObjectClient implements ObjectClient`; the only code that calls the store, by `fetch`. It takes the `Clock` port and a `fetch` function, so tests control both.
  - `object.file-store.ts` (existing): `ObjectClient` gains `exists`, so a check uses HEAD and does not download the object; `list` keeps only valid keys, as `local` does.
  - `files.config.ts` and `files.module.ts` (existing): read the settings and build the store. The backup and restore commands already use these two functions, so they need no change.
- **Data flow:** service -> `FileStore` port -> `ObjectFileStore` (key check) -> `R2ObjectClient` (sign, HTTPS) -> private bucket. Bytes reach a user only through the existing `GET /api/v1/files/:id/content`.
- **Schema changes:** none. **Migration path:** none; no stored file exists on a host. **PERM and routes:** none.
- **Integration points:** Cloudflare R2 S3 API, path-style address `<endpoint>/<bucket>/<key>`, region `auto`.

| Setting | Rule |
| --- | --- |
| `FILE_STORE_PROVIDER` | gains `r2`; allowed when `APP_ENV` is `development`, `test` or `staging`; any other value, `production` or blank, is refused |
| `FILE_STORE_R2_ENDPOINT` | required; `https:`, or `http:` in development and test only; origin only (no user, path, query or fragment) |
| `FILE_STORE_R2_BUCKET` | required; bucket-name form (3 to 63 lower-case letters, digits and hyphens) |
| `FILE_STORE_R2_ACCESS_KEY_ID`, `FILE_STORE_R2_SECRET_ACCESS_KEY` | required; secret |

Every refusal reads `File store settings refused: <NAME> <CODE>.` and never holds a value. The region is the constant `auto`, not a setting.

**Key decisions:**

1. `production` stays refused in the file store rule too, so this slice opens nothing. The B1 slice must lift it in both places; T5 writes that in the checklist.
2. `put` never overwrites: a HEAD check first, then PUT with `If-None-Match: *`; a 412 answer means "already exists", the error the other adapters give. The HEAD check keeps the rule for ordinary calls even if the store ignored the header.
3. The port has no content type, so every object is stored as `application/octet-stream`; the type stays in the `files` row, as with `local`. Size limits stay in `FilesService`.
4. All other failures (network, timeout, 403, 5xx, redirect, unreadable list answer) become `storeUnavailable()` (`EXTERNAL`) with no cause attached. A 404 is "missing" only for GET, HEAD and DELETE of an object, and a missing bucket (`NoSuchBucket`) on GET is `EXTERNAL`. HEAD has no body, so a wrong bucket is caught by the PUT that follows.
5. Redirects are refused, so signed headers never go to another host. No automatic retry: a repeated PUT could wrongly report "already exists".
6. Upload calls the store inside a database transaction that Prisma ends after 5 seconds by default. T3 gives that one transaction 30 seconds. The client stops a call on `files/` after 10 seconds and a call on `backups/` after 5 minutes. The upload makes two calls (HEAD, PUT), so the store always gives up first.
7. List reads all pages (`ListObjectsV2`, continuation token). Keys are read from the XML with a narrow pattern and checked against the known key forms, so no XML package is needed. A truncated answer without a token, or a repeated token, is an error, never a short list.

## 3. Task breakdown (Tasks)

All tasks: agent Code, in this order, one commit each, tests written first.

1. **T1 Signing.** Files: `apps/api/src/files/sigv4.ts` (new), `apps/api/src/files/sigv4.spec.ts` (new). Check (pass/fail): the three public AWS S3 examples give the exact published signatures; the source page is cited; the only key pair in the file is the AWS documentation example, marked as public and not real.
2. **T2 Settings.** Files: `apps/api/src/files/files.config.ts`, `apps/api/src/files/file-store.spec.ts`, `.env.example` (names only, commented, no value). Check: every rule of the settings table has a refusal test; no message contains a planted value; r2 is accepted on staging and refused on production and blank; `local` is still refused on staging; `packages/shared/src/config-rules.ts` is unchanged.
3. **T3 Adapter and wiring.** Files: `apps/api/src/files/r2.object-client.ts` (new), `apps/api/src/files/r2.object-client.spec.ts` (new), `apps/api/src/files/object.file-store.ts`, `apps/api/src/files/file-store.port.ts` (comment), `apps/api/src/files/files.module.ts`, `apps/api/src/files/files.service.ts` (transaction time limit only), `apps/api/src/files/file-store.spec.ts` (in-memory client gains `exists`). Check: with a request recorder, method, path, headers and signature presence are right for each call; decisions 2, 4, 5 and 7 and the two time limits of decision 6 each have a test; no error text holds the endpoint, bucket, access key, secret or answer body.
4. **T4 Contract tests.** Files: `apps/api/src/test-support/fake-s3-server.ts` (new; `node:http` on `127.0.0.1`, objects in memory, refuses an unsigned request, small list pages), `apps/api/src/files/file-store.spec.ts`. Check: the existing `describe.each` contract suite runs unchanged against r2 and passes, for `files/` and `backups/` keys.
5. **T5 Docs, status and final run.** Files:
   - `docs/STAGING.md`: settings rows and the Leo-only steps (Cloudflare account, private bucket with public access off, API token limited to that bucket, values only in the Render Environment page, then the trial: take a backup as Admin and see it in the list).
   - `docs/FS-40-CHECKLIST.md`: B2 becomes "adapter built, not verified on a real bucket"; B-3 wording; the FI-8 answer; the B1 row gets the note of decision 1.
   - `docs/RESTORE-PROCEDURE.md`: the r2 variables in step 2 and the error table. `docs/ARCHITECTURE.md`: the FileStore paragraph of §18.
   - `docs/PLAN.md` §15 items 10, 13 and 25: the adapter part is done; account, bucket, key and real run stay open.
   - `docs/PROJECT-STATE.md` (FS-40 row, paragraph, "In review", "Recently merged", "Next slices") and `docs/CHANGELOG.md`.

   Check: no document says the store is live or verified; every acceptance command exits 0.

Model plan: build opus; review opus (hard stop: credential handling and risk path .env.example); fix opus, opus on a second attempt

## 4. Test plan (Tests)

- **What and tooling:** Jest in `apps/api` (`npm test`): signing vectors, settings, client behaviour, contract suite. `npm run test:db` proves the existing upload, backup and restore tests still pass.
- **"Tests pass" means:** `npm ci`, lint, typecheck, `npm test` and `npm run test:db` exit 0 on the exact head, and CI `test` and `e2e` are green. `npm run check:deps` passes with `tools/approved-dependencies.json`, `package.json` files and `package-lock.json` unchanged. No file mode 100755 is added. A search of the diff finds no secret, real endpoint or account id; fake values use `example.invalid`, apart from the loopback test server and the public AWS documentation example in `sigv4.spec.ts`.
- **Cannot run in a cloud session:** a call to a real R2 bucket. It is Leo's staging trial after the merge, and the result is UNVERIFIED until then. If the session has no PostgreSQL, `test:db` is read from CI and the result says so.

## 5. Merge plan

- Branch: `claude/fs-40-filestore`, from updated `main`; one PR. Merge method: merge commit, not squash.
- Merge conditions: Lead verdict APPROVED on the exact head with `Request check: N of N`, green CI, then the owner proxy audit (`PASS`), then the Proxy merges under Rules v2 (Leo's option B), as issue #243 states. Code does not merge.
- Commits: every message starts with `FS-40-FILESTORE`, for example `FS-40-FILESTORE T1: AWS Signature V4 signing`.
- Needs a separate OK: security impact (credential handling) and the dependency choice, both asked in this plan. Schema, permission, scoring, LIVE: none expected; if one appears, Code stops with BLOCKED.
- Release policy: no deploy. Staging redeploys from `main` by itself after a merge; with `FILE_STORE_PROVIDER` unchanged there, behaviour stays the same.

Risk: high
CI required: yes
Files in scope: docs/plan-fs-40-filestore.md, apps/api/src/files/sigv4.ts, apps/api/src/files/sigv4.spec.ts, apps/api/src/files/r2.object-client.ts, apps/api/src/files/r2.object-client.spec.ts, apps/api/src/files/files.config.ts, apps/api/src/files/files.module.ts, apps/api/src/files/files.service.ts, apps/api/src/files/object.file-store.ts, apps/api/src/files/file-store.port.ts, apps/api/src/files/file-store.spec.ts, apps/api/src/test-support/fake-s3-server.ts, .env.example, docs/STAGING.md, docs/FS-40-CHECKLIST.md, docs/RESTORE-PROCEDURE.md, docs/ARCHITECTURE.md, docs/PLAN.md, docs/PROJECT-STATE.md, docs/CHANGELOG.md

## 6. Readiness

| Item | Status |
| --- | --- |
| FileStore port, object-store shape, contract tests | READY |
| New dependency, schema, permission, route | NOT REQUIRED (Option A) |
| Real credential, account or bucket for the build | NOT REQUIRED |
| `TEST_DATABASE_URL` | READY in CI; UNVERIFIED in this session |
| R2 account, private bucket, limited key (staging trial) | NEEDS SETUP (Leo, after the merge) |
| Behaviour on real R2 | UNVERIFIED until the staging trial |
| Production use | BLOCKED by B1 (later slice) |

Owner checklist:

1. Approve this plan (Option A), or reply `REVISE: Option B`.
2. After the merge, when you choose: do the new steps in `docs/STAGING.md` (account, private bucket, limited key, Render settings, one backup as a trial). Check first whether Cloudflare asks for a payment method for R2. Never paste a value in an issue or chat.
3. Synthetic data only, as before.

APPROVED by lheiiyy on 2026-12-28

## Status

- T1 to T5 are built on `claude/fs-40-filestore` (PR #244); in review, not merged.
- Option A is used: no new dependency.
- The four signatures in `sigv4.spec.ts` were recomputed and equal the known published values. The AWS page is cited but could not be opened from the build session (its host is blocked there), so a reviewer compares the values with the page.
- Stricter than decision 4: a missing bucket (`NoSuchBucket`) is `EXTERNAL` for DELETE too, not only for GET.
- Behaviour on real R2 is UNVERIFIED until Leo's staging trial.
