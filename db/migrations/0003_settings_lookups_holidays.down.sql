-- FS-08 PR 3 rollback: removes holidays, lookups and settings with its lock (local development and tests only).
drop table holidays;
drop table lookups;
drop table settings;
drop function settings_insert_only();
