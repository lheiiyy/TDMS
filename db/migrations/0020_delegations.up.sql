-- FS-20 T2: delegations (DATA-MODEL ENT-029, profile MUT). Plan: docs/plan-fs-20.md (L2: two stored statuses).
-- The decision (who, when, approved or rejected) is not stored here: it lives in approval_requests, kind DELEGATION
-- (D072). `status` keeps only `requested` (default) and `cancelled`; scheduled, active and ended are derived from the
-- dates. The id_counters CHECK already lists DLG (0005, four digits, no year part).
create table delegations (
  id text primary key constraint delegations_id_format check (id ~ '^DLG-[0-9]{4}$'),
  from_user_id text not null constraint delegations_from_user_fk references users (id),
  to_user_id text not null constraint delegations_to_user_fk references users (id),
  role_code text not null constraint delegations_role_fk references roles (role_code)
    constraint delegations_role_delegable check (role_code in ('supervisor', 'manager', 'senior')),
  start_date date not null,
  end_date date not null,
  reason text not null constraint delegations_reason_not_blank check (btrim(reason) <> ''),
  status text not null default 'requested' constraint delegations_status_values check (status in ('requested', 'cancelled')),
  row_version integer not null default 1 constraint delegations_row_version_positive check (row_version >= 1),
  created_at timestamptz not null default now(),
  created_by text constraint delegations_created_by_fk references users (id),
  updated_at timestamptz not null default now(),
  updated_by text constraint delegations_updated_by_fk references users (id),
  is_active boolean not null default true,
  constraint delegations_not_self check (from_user_id <> to_user_id),
  constraint delegations_dates_ordered check (end_date >= start_date)
);

-- the effective-role read: one delegate, by dates
create index delegations_to_user_dates_idx on delegations (to_user_id, start_date, end_date);
-- the overlap check and the requester's own list
create index delegations_from_user_dates_idx on delegations (from_user_id, start_date, end_date);
