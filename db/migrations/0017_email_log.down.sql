-- FS-17 PR 1 rollback: removes email_log and its indexes (local development and tests only). The EML
-- counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table email_log;
