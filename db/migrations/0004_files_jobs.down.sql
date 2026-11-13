-- FS-08 PR 4 rollback: removes job_schedule, jobs and files (local development and tests only).
drop table job_schedule;
drop table jobs;
drop table files;
