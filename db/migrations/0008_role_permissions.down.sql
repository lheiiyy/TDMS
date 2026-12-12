-- FS-18 T2 rollback: removes role_permissions and its insert-only guard (local development and tests
-- only). RPM counter rows in id_counters stay (they cannot be deleted, 0005).
drop table role_permissions;
drop function role_permissions_insert_only();
