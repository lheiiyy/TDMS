# Master data list and form pattern (FS-30)

Status: PR 1 of 2 (pattern, navigation, brands; PR #201) and PR 2 of 2 (regions, locations, positions, stations and programs; PR #202). Screenshots at 360, 768 and 1280 px: `locations-<width>.png` and `station-form-<width>.png` in this folder.

## Purpose

One list and form pattern for every master data entity, so each screen is a config and not new code. It reuses the FS-27b Admin parts (`ScreenFrame` helpers, `DetailPanel`, `usePaged`, `FailedState`) and the FS-16 client. It adds no API route, PERM id, schema, dependency or error mapping.

## Where the code is

| Part | File (`apps/web/src/masterdata/`) |
| --- | --- |
| Types: `EntityConfig`, `FieldDef`, `MasterRow` | `types.ts` |
| One config per entity | `entities.ts` (brands, regions, locations, positions, stations, programs) |
| Calls: list, create, update, deactivate, reactivate | `client.ts` |
| Pure form rules (check, build body, place server errors) | `formRules.ts` |
| Pure views (list, detail, form, confirm step) | `MasterViews.tsx` |
| The stateful screen | `MasterDataScreen.tsx` |
| Nav item id = entity id, wired in | `admin/screens.tsx`, `shell/nav.ts` |

## The screen

1. **Title, notice line, toolbar.** The toolbar has a status filter (Active, Inactive, All; the API takes `status`) and a "New <entity>" button. The API has no text search, so none is built. The notice line (`role="status"`) says what the last write did.
2. **List.** A table with the entity columns, Status and Last change, and an Open button per row. Cursor paging with "Load more" (page size 25; a failed next page keeps the rows and says so).
3. **Detail panel.** Opens above the list in `DetailPanel` (it takes the focus and scrolls into view). It shows every field, Status, Last change and who made it, and the actions Edit, Deactivate or Reactivate and Close. An entity with `writable: false` shows no action.
4. **Form (create and edit).** One column, labels above the fields, 44 px targets, 16 px text (no zoom on iOS). A field marked `createOnly` (a code) is a field on create and plain text on edit, and is never sent on edit. Checks run before the call (required, length, pattern). The call sends only the changed fields plus `row_version`; nothing changed shows "Change at least one entry before you save." without a call.
5. **Deactivate and reactivate.** A confirm step with the effect in one sentence and no reason field (plan L3: the API takes none). Exception: locations (WF-011) need a reason to deactivate, so `deactivateReason: true` adds a required Reason entry (1 to 500 characters) to that confirm step; reactivation never asks. The call carries the `row_version` of the row shown.

## States

| State | What shows |
| --- | --- |
| Loading | "Loading" (`role="status"`) |
| Empty | "There are no <entities> to show." |
| Error | The fixed message for the code and a "Try again" button; the server text is never shown |
| Permission-denied | A 403 shows "You do not have access to this screen." and no retry; the toolbar is hidden; the capability list is read again |
| Validation | A VALIDATION error puts a fixed message under each field named by `fields[].path`; a path that is not a field goes to the form message |
| Conflict | A CONFLICT (stale `row_version`) shows "This record was changed by someone else. Reload to see the latest version, then try again." and a Reload button that closes the panel and reloads the list |
| Not found, network, other | A fixed line from the code, kept in the panel so the typed values are not lost |

A 401 from any call goes to the session (back to sign-in) through `reportError`. No value typed in a form is logged, stored or put in the URL.

## Field kinds

`text`, `colour`, `select` (fixed list, a lookup category or an active master data list; shown with names, never ids), `bool` (Yes or No), `int` (whole number within a range) and `date` (year-month-day). A field marked `nullable` is sent as `null` when cleared on edit and left out on create. A rule that spans fields (station validity with a certificate, location closing date) is a `crossCheck` of the config. A stored choice that is no longer active stays selectable on edit so an edit does not drop it. Choices load once per screen; a failed load shows a fixed message.

## Rules for a new entity

- Add one `EntityConfig` to `entities.ts`; the nav item id is the entity id and its `path` is the API route.
- Mirror the shared rule of each field (`packages/shared/src/master-data.ts`) in `FieldDef`; the API stays the authority.
- Add a new kind only with the entity that needs it, with its own tests.
- A new route, PERM id or reason field is out of scope: stop and ask.

## Navigation and permissions

The nav item carries PERM-061 with the `all` scope (the same rule as Lookups and Holidays), so it shows only when the `/auth/me` capability list holds it; no role name is read. A hash path to a hidden item shows the permission-denied page. Reads are open to every signed-in role at the API, but the capability list has no read-only entry, so only writers see the screens (plan L2, option A). The API still denies every write without PERM-061 (FS-28 and FS-29 integration tests). Store Head and Area Manager location scope waits for `user_locations` and is not built.
