-- FS-14 PR 1 rollback: removes sessions, users and roles and the audit_log key (local development and
-- tests only). audit_log rows are kept; their user_id values stay as plain text.
alter table audit_log drop constraint audit_log_user_fk;
drop table sessions;
drop table users;
drop table roles;
