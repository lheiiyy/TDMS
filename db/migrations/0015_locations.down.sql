-- FS-29 T9 rollback: removes locations and its indexes (local development and tests only). The LOC
-- counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table locations;
