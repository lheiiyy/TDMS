-- FS-32 T1: the import kinds of the master data importers (plan docs/plan-fs-32.md, S1 option A, approved by Leo).
-- Only the CHECK on import_batches.kind widens: brand, region, store, position and station are added. No new table
-- or column, and the five master tables get no legacy_ref column (S2 A: the idempotency key is read from the
-- committed import_rows).
alter table import_batches drop constraint import_batches_kind_values;
alter table import_batches add constraint import_batches_kind_values
  check (kind in ('trainee', 'hr_employee', 'history', 'other', 'brand', 'region', 'store', 'position', 'station'));
