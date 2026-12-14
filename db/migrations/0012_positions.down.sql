-- FS-29 T3 rollback: removes positions and its index (local development and tests only). The POS counter
-- row in id_counters stays (counter rows cannot be deleted, 0005).
drop table positions;
