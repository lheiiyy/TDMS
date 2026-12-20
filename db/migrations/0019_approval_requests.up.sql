-- FS-19 T2: approval_requests (DATA-MODEL ENT-114, profile MUT), with the status `withdrawn`
-- (ISS-P2-09, decided by Leo 2026-12-18). Plan: docs/plan-fs-19.md. The id_counters CHECK already lists APR (0005).
-- A decided request is final: the service refuses a second decision, and the CHECKs below keep decided_by and
-- decided_at together with the status. A withdrawn request has decided_by (the actor) and the reason in remark.
create table approval_requests (
  id text primary key constraint approval_requests_id_format check (id ~ '^APR-[0-9]{6}$'),
  kind text not null constraint approval_requests_kind_values check (kind in ('DELEGATION', 'EMPLOYEE_DEACTIVATION', 'CAPAR_CLOSURE')),
  subject_type text not null constraint approval_requests_subject_type_format check (subject_type ~ '^[a-z][a-z0-9_]{0,59}$'),
  subject_id text not null constraint approval_requests_subject_id_not_empty check (subject_id <> ''),
  requested_by text not null constraint approval_requests_requested_by_fk references users (id),
  status text not null default 'pending' constraint approval_requests_status_values check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by text constraint approval_requests_decided_by_fk references users (id),
  decided_at timestamptz,
  remark text constraint approval_requests_remark_not_blank check (remark is null or btrim(remark) <> ''),
  row_version integer not null default 1 constraint approval_requests_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint approval_requests_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint approval_requests_updated_by_fk references users (id),
  is_active boolean not null default true,
  constraint approval_requests_decided_consistent check (
    (status = 'pending' and decided_by is null and decided_at is null)
    or (status in ('approved', 'rejected', 'withdrawn') and decided_by is not null and decided_at is not null)
  ),
  constraint approval_requests_reason_required check (status not in ('rejected', 'withdrawn') or remark is not null)
);

-- one pending request per subject and kind
create unique index approval_requests_pending_unique on approval_requests (kind, subject_type, subject_id) where status = 'pending';
-- the inbox: newest first, filtered by status and kind
create index approval_requests_inbox_idx on approval_requests (status, kind, created_at desc, id desc);
