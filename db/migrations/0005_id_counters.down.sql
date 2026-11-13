-- FS-09 PR 1 rollback: removes id_counters, its trigger and function (local development and tests only).
drop table id_counters;
drop function id_counters_guard();
