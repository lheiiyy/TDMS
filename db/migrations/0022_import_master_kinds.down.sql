-- FS-32 T1 rollback (local development and tests only): restores the FS-31 list of kinds. It fails, and changes
-- nothing, while a batch of a master kind exists, because import batches are never deleted (ENT-047).
alter table import_batches drop constraint import_batches_kind_values;
alter table import_batches add constraint import_batches_kind_values
  check (kind in ('trainee', 'hr_employee', 'history', 'other'));
