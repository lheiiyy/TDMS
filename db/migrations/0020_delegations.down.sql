-- FS-20 T2 rollback: removes delegations with its indexes (local development and tests only).
-- The DLG counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table delegations;
