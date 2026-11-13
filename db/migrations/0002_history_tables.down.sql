-- FS-08 PR 2 rollback: removes status_history and record_history with their lock (local development and tests only).
drop table record_history;
drop table status_history;
drop function history_append_only();
