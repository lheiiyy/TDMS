-- FS-24 T2 rollback: removes recycle_bin and reassignment_queue with their indexes (local development and
-- tests only). The RAQ and RCB counter rows in id_counters stay (counter rows cannot be deleted, 0005).
drop table reassignment_queue;
drop table recycle_bin;
drop function recycle_bin_guard();
