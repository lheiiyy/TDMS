-- FS-40-SETTINGSEED T1 down: removes the seed rows that no later row supersedes (an Admin edit keeps the row it
-- replaced). settings is insert-only, so the down lifts its guard inside this transaction only.
-- The SET and AUD counter rows and the audit row stay (counters never go down; audit is append-only).
-- Local development and tests only: do not run it on a database that holds live settings.
alter table settings disable trigger settings_no_update_delete;
delete from settings r
 where r.reason = 'FS-40-SETTINGSEED: documented default loaded by migration 0027'
   and not exists (select 1 from settings s where s.supersedes_id = r.id);
alter table settings enable trigger settings_no_update_delete;
