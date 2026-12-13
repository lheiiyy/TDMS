-- FS-29 T5 rollback: removes training_programs and its index (local development and tests only). The PRG
-- counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table training_programs;
