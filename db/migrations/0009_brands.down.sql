-- FS-28 T1 rollback: removes brands and its code guard (local development and tests only). The BRD
-- counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table brands;
drop function brands_code_permanent();
