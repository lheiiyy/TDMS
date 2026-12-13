-- FS-29 T1 rollback: restores the FS-28 index (case-sensitive name among active brands). Local development
-- and tests only.
drop index brands_name_active_unique;
create unique index brands_name_active_unique on brands (name) where status = 'active';
