-- FS-37 T1: the import kind of the TDD team importer (plan docs/plan-fs-37.md, L(c) option A, approved by Leo on
-- issue #227). Only the CHECK on import_batches.kind widens: tdd_team is added. No new table, column or index; the
-- idempotency key is read from the committed import_rows, as for the FS-32 kinds (migration 0022).
alter table import_batches drop constraint import_batches_kind_values;
alter table import_batches add constraint import_batches_kind_values
  check (kind in ('trainee', 'hr_employee', 'history', 'other', 'brand', 'region', 'store', 'position', 'station', 'tdd_team'));
