-- FS-37 T1 rollback (local development and tests only): restores the FS-32 list of kinds. It fails, and changes
-- nothing, while a batch of the tdd_team kind exists, because import batches are never deleted (ENT-047).
alter table import_batches drop constraint import_batches_kind_values;
alter table import_batches add constraint import_batches_kind_values
  check (kind in ('trainee', 'hr_employee', 'history', 'other', 'brand', 'region', 'store', 'position', 'station'));
