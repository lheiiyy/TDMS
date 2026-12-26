-- FS-35 T1 rollback: removes the employee tables (local development and tests only).
-- Safe only while no employee row exists: dropping the tables destroys every employee and assignment, and the history and
-- audit rows that name them stay behind. The EMP and ASG counter rows in id_counters stay (counter rows cannot be deleted, 0005).
drop table employee_assignments;
drop table employees;
