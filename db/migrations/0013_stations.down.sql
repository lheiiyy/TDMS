-- FS-29 T4 rollback: removes stations and its index (local development and tests only). The STN counter
-- row in id_counters stays (counter rows cannot be deleted, 0005).
drop table stations;
