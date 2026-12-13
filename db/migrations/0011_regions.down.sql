-- FS-29 T2 rollback: removes regions and its index (local development and tests only). The REG counter
-- row in id_counters stays (counter rows cannot be deleted, 0005).
drop table regions;
