-- FS-29 T1: the active-name uniqueness of brands ignores case (plan S1 and S9; schema OK: Leo, issue #160).
-- Replaces the FS-28 partial index on name with one on lower(name), still only among active brands.
-- No column changes. Fails (and changes nothing) if two active brands already share a name in another case.
drop index brands_name_active_unique;
create unique index brands_name_active_unique on brands (lower(name)) where status = 'active';
