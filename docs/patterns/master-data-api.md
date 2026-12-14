# Pattern: master data API (FS-28, brands; FS-29, the other entities)

Status: reference pattern for master data. The worked example is brands (ENT-010, `apps/api/src/master-data/brands/`). FS-29 PR 1 repeats it for regions, positions, stations and training programs (ENT-011, ENT-013, ENT-014, ENT-019) on shared helpers, and holds all of them to one conformance test. FS-29 PR 2 adds locations (ENT-012) and the WF-011 skeleton, with one conformance descriptor.

## File layout (per entity)

| File                                                 | Role                                                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `db/migrations/NNNN_<entity>.up.sql` and `.down.sql` | Table, constraints, trigger that refuses a change of the permanent code; notes in `db/migrations/README.md`; ENT note in `docs/DATA-MODEL.md`.                        |
| `packages/shared/src/master-data.ts` and test        | Pure field schema for the validation kernel, formats, status transitions. No I/O, no clock.                                                                           |
| `<entity>.repository.ts`                             | Extends `BaseRepository`: cursor list, `findInScope`, `updateVersioned`. Only layer that touches the database.                                                        |
| `<entity>.service.ts`                                | One unit of work per write: validate, check uniqueness, write, write the history and audit rows in the same transaction.                                              |
| `<entity>-reference-check.port.ts`                   | Port that tells the service whether a record is referenced. Brands use a temporary port (plan L4); the real check arrives with the modules that reference the entity. |
| `<entity>.controller.ts`                             | Route `/api/v1/<entity>`. Every route carries `@Perm` or `@SessionOnly`; every answer is the envelope.                                                                |
| `master-data.module.ts`                              | Wires the providers; imported in `app.module.ts`.                                                                                                                     |

## Shared helpers (FS-29)

The FS-29 entities do not copy the brands files; they extend three helpers in `apps/api/src/master-data/`, so the entities cannot drift apart. Brands keep their own FS-28 files.

| File                          | Role                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `master-record.repository.ts` | `MasterRecordRepository`: the table name and its own columns (`name` first). Cursor list, `findById`, `getForUpdate`, `activeNameTaken` (any case), `insert`, `update` (one versioned UPDATE that also stamps `updated_at`). Maps `<table>_name_active_unique` to `VALIDATION` on `name`. Refuses a scope other than `all`.                                                                       |
| `master-record.service.ts`    | `MasterRecordService`: list, get, create, update, deactivate, reactivate, with field history and audit in the same transaction. An entity adds rules through two hooks: `checkInput` (before the transaction, for checks against another module, for example the programs lookup check) and `checkMerged` (inside it, on the record as it will be saved, for example the stations validity rule). |
| `master-record.controller.ts` | `MASTER_WRITE` (PERM-061), `writer()` (the `all` scope or FORBIDDEN) and the envelope base class. Each entity controller still declares its own six routes, each with one marker.                                                                                                                                                                                                                 |

Each entity folder holds `<entity>.repository.ts`, `<entity>.service.ts`, `<entity>-reference-check.port.ts` (temporary `NotReferencedCheck`) and `<entity>.controller.ts`, with a unit spec, a repository integration spec (table rules included) and an HTTP integration spec. HTTP specs start the app with `apps/api/src/test-support/master-data-http.ts`; unit specs use `apps/api/src/test-support/master-record-fakes.ts`.

## Rules

1. Reads are `@SessionOnly` (any signed-in user); writes use one write PERM id (brands: PERM-061, Manager, Senior, Admin, scope `all`). A write without the `all` scope is refused with FORBIDDEN.
2. Validation errors are `VALIDATION` 400 with `fields` (path and code). Unknown fields are refused (`UNKNOWN_FIELD`). A duplicate code (any case) or active name is `VALIDATION` on that field. The name is trimmed before validation and storage (`trimName` in `packages/shared`), and the active-name uniqueness ignores case (a unique index on `lower(name)` where `status = 'active'`; FS-29 S9).
3. Update and status changes send `row_version`; a stale value gives `CONFLICT` 409 with `current` (`row_version`, `updated_by_name`, `updated_at`).
4. The permanent code cannot be sent on update and the database trigger refuses a change.
5. Deactivate and reactivate are POST actions with an optional `reason`. Audit actions are `MASTER.<ENTITY>.CREATED|UPDATED|DEACTIVATED|REACTIVATED`. Training programs use `PROGRAM.*` (API-CONTRACT section 8.4).
6. List uses cursor paging: `status=active|inactive|all`, `page_size` 1..50, `cursor` is the last id; `meta.page` carries `has_more` and `next_cursor`.
7. An unknown id gives `NOT_FOUND` 404 (mapped in `ENVELOPE_STATUS`, approved by Leo on 2026-12-13). A filter outside the caller's scope gives `NOT_IN_SCOPE` 403 (mapped in FS-29, plan S8).
8. No delete endpoint in FS-28 (plan L3, Leo's alternative). Deleting is deferred to FS-24 (Recycle bin); until then an entity is only deactivated.
9. An update is one UPDATE statement: `updateVersioned` with `{ stampUpdatedAt: true }` sets `updated_at = now()` with the change (FS-29 S9); a repository never reads the application clock.
10. A value that must be a lookup value (for example `training_type`) is checked by the service against an active lookup of its category; an unknown or inactive value is `VALIDATION` on that field.

## Test shape

- Shared: unit tests for the schema and transitions.
- Service: unit spec with fakes (rules, ports) and an integration spec (transaction, audit rolled back with the change).
- Repository: integration spec (paging, unique code, versioned update).
- HTTP: one integration spec per entity, per role from the seed (O, S, M, Sr, A, no session), CSRF, validation, duplicate, stale `row_version`, unknown id, no delete route.
- The PERM registry test must list every new route.

## Conformance test (FS-29)

`apps/api/src/master-data/master-data.conformance.int.spec.ts` runs one table of entity descriptors (route, table, id prefix, audit prefix, a valid body, bodies that must fail, a valid change, optional setup rows) through the same checks over HTTP:

- validation: the bodies that must fail give `VALIDATION` 400 with the expected field codes;
- an unknown field gives `UNKNOWN_FIELD` on create and on update;
- every role from the FS-18 seed reads; writes are allowed exactly for the roles the seed gives PERM-061 (read from `role_permissions`), and refused with 403 for the others; no session gives 401 on every route; a write without the CSRF header is refused;
- the audit row is written in the same transaction as the change: a test trigger refuses a marked audit row, and the create or status change then leaves no record, no version bump, no history and no audit row;
- a stale `row_version` gives `CONFLICT` 409 with `current`;
- an unknown id gives `NOT_FOUND` 404 on get, update, deactivate and reactivate;
- deactivate and reactivate change the status, filter the list, write status history and audit with the reason;
- there is no DELETE route.

A new master data entity adds one descriptor; the suite fails when a descriptor does not match the entity.

What PR 2 adds to the conformance test (FS-29 T10): a `locations` descriptor (with setup rows for the `location_type` lookup and a brand). The deactivate calls of the test always send a `reason`, because WF-011 requires one (it is optional for the other entities). The audit rollback check also counts `status_history`, so a failure after the change leaves no status history row either.

## Entities with extra rules (locations, FS-29 PR 2)

- **Name group.** The active name of a location is unique inside its brand: `MasterTable.nameGroup` (`brand_id`) makes `activeNameTaken` compare inside the group, and the service checks again when the brand changes or a location is reactivated.
- **Date columns.** `MasterTable.dateFields` names the SQL `date` columns: they are written with a `::date` cast and read as `yyyy-mm-dd`.
- **Other modules.** The service checks `location_type` and `visit_frequency` against active lookups, and `brand_id` and `region_id` against active brands and regions, before the transaction; an unknown or inactive value is `VALIDATION` on that field.
- **Status hooks.** `checkTransitionBody` lets an entity ask for a stricter deactivation body (WF-011: a required reason and an effective date); `afterStatusChange` writes extra rows in the transaction (the `status_history` row of a location).
- **Reference checks.** Locations are the first table that stores a brand id and a region id, so `BrandReferencedByLocations` and `RegionReferencedByLocations` replace the temporary checks (the delete itself is FS-24). Locations keep a temporary `LocationNotReferencedCheck`.
- **Follow-up (FS-30).** Station updates need `validity_months` null when `certification_required` is set to false in the same request (plan S1); the screens must send both fields.

## Checklist for the next entity

- [ ] Migration up and down (trigger only for a permanent column), README note, DATA-MODEL note, migrate and schema-lint test lists.
- [ ] Shared schema and tests.
- [ ] Repository, service, port, controller on the shared helpers; module wiring.
- [ ] One descriptor in the conformance test.
- [ ] PERM id, `@Perm` or `@SessionOnly` on every route, PERM registry test.
- [ ] Audit action ids and history rows.
- [ ] Unit, integration and HTTP tests; `npm test` and `npm run test:db` pass.
- [ ] `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and the plan Status updated.
