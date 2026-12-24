-- FS-31 T1 rollback: removes the import tables and the guard function (local development and tests only).
-- The IMP and IMR counter rows in id_counters stay (counter rows cannot be deleted, 0005).
drop table import_rows;
drop function import_rows_guard();
drop table import_batches;
