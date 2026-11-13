-- FS-08 PR 4: files (ENT-005, MUT), jobs and job_schedule. Plan: docs/plan-fs-08.md.
-- created_by, updated_by and uploaded_by hold a user_id and have no foreign key yet: users arrives
-- in FS-14, which adds it (plan decision 2). files.id comes from the caller in the FS-07 format
-- FIL-000000 (allocation is FS-09, plan decision 3). jobs and job_schedule are internal queue rows,
-- never shown to users: their id is a database identity, a named exception to the ID registry
-- (Leo, issue #59), like error_log. The PR 5 schema lint lists the three exceptions.

-- files: one row per uploaded file, metadata only (DATA-MODEL ENT-005, profile MUT). The file
-- itself is kept by the FileStore (later slice) and opened only through TDMS after a role check
-- (D027). drive_file_id is the private storage key of the FileStore: never returned to a client.
-- sha256 is a dagger field in DATA-MODEL, so it is optional; when present it is 64 hex characters.
create table files (
  id text primary key constraint files_id_format check (id ~ '^FIL-[0-9]{6}$'),
  drive_file_id text not null constraint files_drive_file_id_not_empty check (drive_file_id <> ''),
  owner_record_type text not null constraint files_owner_record_type_not_empty check (owner_record_type <> ''),
  owner_record_id text not null constraint files_owner_record_id_not_empty check (owner_record_id <> ''),
  kind text not null constraint files_kind_not_empty check (kind <> ''),
  mime text not null constraint files_mime_not_empty check (mime <> ''),
  size bigint not null constraint files_size_not_negative check (size >= 0),
  sha256 text constraint files_sha256_format check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by text,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  is_active boolean not null default true,
  row_version integer not null default 1,
  legacy_ref text,
  constraint files_drive_file_id_unique unique (drive_file_id),
  constraint files_row_version_positive check (row_version >= 1)
);

-- "the files of this record" is the read path of every record page
create index files_owner_record_idx on files (owner_record_type, owner_record_id);

-- jobs: the background job queue (ARCHITECTURE §10, PLAN §3). DATA-MODEL gives no field list; the
-- fields are the ones Leo confirmed in plan decision 1. A job is created Pending, a worker moves it
-- to Running, then Done or Failed (status changes are allowed: the table is not append-only).
-- dedupe_key stops a second open job of the same type for the same thing (see the unique index).
create table jobs (
  id bigint generated always as identity primary key,
  type text not null constraint jobs_type_not_empty check (type <> ''),
  dedupe_key text constraint jobs_dedupe_key_not_empty check (dedupe_key <> ''),
  payload jsonb constraint jobs_payload_size check (length(payload::text) <= 50000),
  status text not null default 'Pending' constraint jobs_status_values check (status in ('Pending', 'Running', 'Done', 'Failed')),
  attempts integer not null default 0 constraint jobs_attempts_not_negative check (attempts >= 0),
  max_attempts integer not null default 3 constraint jobs_max_attempts_positive check (max_attempts >= 1),
  run_after timestamptz not null default now(),
  cursor text,
  last_error text constraint jobs_last_error_length check (length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  row_version integer not null default 1 constraint jobs_row_version_positive check (row_version >= 1),
  constraint jobs_attempts_within_max check (attempts <= max_attempts)
);

-- At most one open (Pending or Running) job per (type, dedupe_key). A Done or Failed job no longer
-- blocks the same key. A job without a dedupe_key is never deduplicated.
create unique index jobs_open_dedupe_unique on jobs (type, dedupe_key)
  where status in ('Pending', 'Running') and dedupe_key is not null;

-- the worker's claim query: due Pending jobs, oldest first
create index jobs_due_idx on jobs (run_after) where status = 'Pending';

-- job_schedule: the recurring jobs (backup, digest, expiry scan) and when each is next due (profile
-- MUT without legacy_ref: there is nothing to import). One row per job type.
create table job_schedule (
  id bigint generated always as identity primary key,
  job_type text not null constraint job_schedule_job_type_not_empty check (job_type <> ''),
  cadence text not null constraint job_schedule_cadence_not_empty check (cadence <> ''),
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  created_by text,
  updated_at timestamptz not null default now(),
  updated_by text,
  is_active boolean not null default true,
  row_version integer not null default 1,
  constraint job_schedule_job_type_unique unique (job_type),
  constraint job_schedule_row_version_positive check (row_version >= 1)
);

create index job_schedule_due_idx on job_schedule (next_run_at) where is_active;
