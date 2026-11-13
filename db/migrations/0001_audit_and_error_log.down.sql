-- FS-08 PR 1 rollback: removes error_log and audit_log with its lock (local development and tests only).
drop table error_log;
drop table audit_log;
drop function audit_log_append_only();
