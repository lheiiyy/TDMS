-- FS-34 T1 rollback: removes the person tables and the users.person_id key (local development and tests only).
-- Safe only while no person row exists: dropping the tables destroys every person and alias, and the history and audit
-- rows that name them stay behind. The PER and PAL counter rows in id_counters stay (counter rows cannot be deleted, 0005).
alter table users drop constraint users_person_fk;
drop table person_aliases;
drop table persons;
