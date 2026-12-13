# Pattern: master data API (FS-28, brands)

Status: reference pattern for FS-29, which repeats it for every other master-data entity. The worked example is brands (ENT-010, `apps/api/src/master-data/brands/`).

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

## Rules

1. Reads are `@SessionOnly` (any signed-in user); writes use one write PERM id (brands: PERM-061, Manager, Senior, Admin, scope `all`). A write without the `all` scope is refused with FORBIDDEN.
2. Validation errors are `VALIDATION` 400 with `fields` (path and code). Unknown fields are refused (`UNKNOWN_FIELD`). A duplicate code (any case) or active name is `VALIDATION` on that field.
3. Update and status changes send `row_version`; a stale value gives `CONFLICT` 409 with `current` (`row_version`, `updated_by_name`, `updated_at`).
4. The permanent code cannot be sent on update and the database trigger refuses a change.
5. Deactivate and reactivate are POST actions with an optional `reason`. Audit actions are `MASTER.<ENTITY>.CREATED|UPDATED|DEACTIVATED|REACTIVATED`.
6. List uses cursor paging: `status=active|inactive|all`, `page_size` 1..50, `cursor` is the last id; `meta.page` carries `has_more` and `next_cursor`.
7. An unknown id gives `NOT_FOUND` 404 (mapped in `ENVELOPE_STATUS`, approved by Leo on 2026-12-13). `NOT_IN_SCOPE` is not mapped yet; it is a follow-up.
8. No delete endpoint in FS-28 (plan L3, Leo's alternative). Deleting is deferred to FS-24 (Recycle bin); until then an entity is only deactivated.

## Test shape

- Shared: unit tests for the schema and transitions.
- Service: unit spec with fakes (rules, ports) and an integration spec (transaction, audit rolled back with the change).
- Repository: integration spec (paging, unique code, versioned update).
- HTTP: one integration spec per entity, per role from the seed (O, S, M, Sr, A, no session), CSRF, validation, duplicate, stale `row_version`, unknown id, no delete route.
- The PERM registry test must list every new route.

## Checklist for the next entity (FS-29)

- [ ] Migration up and down, trigger, README note, DATA-MODEL note, migrate and schema-lint test lists.
- [ ] Shared schema and tests.
- [ ] Repository, service, port, controller, module, `app.module.ts` wiring.
- [ ] PERM id, `@Perm` or `@SessionOnly` on every route, PERM registry test.
- [ ] Audit action ids and history rows.
- [ ] Unit, integration and HTTP tests; `npm test` and `npm run test:db` pass.
- [ ] `docs/PROJECT-STATE.md`, `docs/CHANGELOG.md` and the plan Status updated.
