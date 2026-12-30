-- FS-40-PERMSEED T1 down: removes the seed rows that no later row supersedes (an Admin edit keeps the row it
-- replaced). role_permissions is insert-only, so the down lifts its guard inside this transaction only.
-- The RPM and AUD counter rows and the audit row stay (counters never go down; audit is append-only).
-- Local development and tests only: do not run it on a database that holds a live matrix.
alter table role_permissions disable trigger role_permissions_no_update_delete;
delete from role_permissions r
 where r.effective_from = '2026-12-12T00:00:00Z'::timestamptz
   and not exists (select 1 from role_permissions s where s.supersedes_id = r.id);
alter table role_permissions enable trigger role_permissions_no_update_delete;
