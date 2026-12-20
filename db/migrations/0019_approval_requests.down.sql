-- FS-19 T2 rollback: removes approval_requests with its indexes (local development and tests only).
-- The APR counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table approval_requests;
