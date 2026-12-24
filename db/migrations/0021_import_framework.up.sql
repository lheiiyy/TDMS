-- FS-31 T1: import framework (DATA-MODEL ENT-047, profile MUT / APP). Plan: docs/plan-fs-31.md (L1, option A).
-- A batch is one uploaded file; a row is one line of it. Raw values are kept as text. Nothing here writes to a target
-- table: the commit goes through the owning service (the importer port) in the application layer. The id_counters
-- CHECK already lists IMP and IMR (0005, six digits, no year part).
create table import_batches (
  id text primary key constraint import_batches_id_format check (id ~ '^IMP-[0-9]{6}$'),
  kind text not null constraint import_batches_kind_values check (kind in ('trainee', 'hr_employee', 'history', 'other')),
  -- the uploaded CSV: its name (as sent, shown only) and the SHA-256 of its bytes; file_id is reserved for the FileStore link
  file_name text constraint import_batches_file_name_not_blank check (file_name is null or btrim(file_name) <> ''),
  file_sha256 text constraint import_batches_file_sha256_format check (file_sha256 is null or file_sha256 ~ '^[0-9a-f]{64}$'),
  file_id text constraint import_batches_file_fk references files (id),
  status text not null default 'uploaded'
    constraint import_batches_status_values check (status in ('uploaded', 'validated', 'previewed', 'submitted', 'verified', 'rejected', 'recorded')),
  row_count integer not null default 0 constraint import_batches_row_count_nonneg check (row_count >= 0),
  uploaded_by text not null constraint import_batches_uploaded_by_fk references users (id),
  submitted_by text constraint import_batches_submitted_by_fk references users (id),
  verified_by text constraint import_batches_verified_by_fk references users (id),
  reject_reason text,
  backup_id text,
  row_version integer not null default 1 constraint import_batches_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint import_batches_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint import_batches_updated_by_fk references users (id),
  is_active boolean not null default true
);
create index import_batches_status_idx on import_batches (status, created_at desc);

create table import_rows (
  id text primary key constraint import_rows_id_format check (id ~ '^IMR-[0-9]{6}$'),
  import_id text not null constraint import_rows_import_fk references import_batches (id),
  row_no integer not null constraint import_rows_row_no_positive check (row_no >= 1),
  -- raw cell values as text, keyed by the CSV header
  raw jsonb not null,
  -- pending (not validated yet), valid, invalid, already_imported, skipped, committed
  row_status text not null default 'pending'
    constraint import_rows_status_values check (row_status in ('pending', 'valid', 'invalid', 'already_imported', 'skipped', 'committed')),
  -- the validation result: a list of {field, code}; never raw values
  errors jsonb not null default '[]'::jsonb,
  decision text constraint import_rows_decision_values check (decision is null or decision in ('accept', 'fix', 'skip')),
  legacy_ref text constraint import_rows_legacy_ref_not_blank check (legacy_ref is null or btrim(legacy_ref) <> ''),
  created_record_type text,
  created_record_id text,
  row_version integer not null default 1 constraint import_rows_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint import_rows_batch_row_no_key unique (import_id, row_no),
  constraint import_rows_created_pair check ((created_record_type is null) = (created_record_id is null))
);
create index import_rows_import_status_idx on import_rows (import_id, row_status, row_no);

-- Rows are never deleted, and a row that created a record is immutable (DATA-MODEL ENT-047: rows immutable after commit).
create function import_rows_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'import_rows: DELETE is not allowed' using errcode = 'restrict_violation';
  end if;
  if old.created_record_id is not null then
    raise exception 'import_rows: a committed row cannot change' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;
create trigger import_rows_guard_trg before update or delete on import_rows
  for each row execute function import_rows_guard();
