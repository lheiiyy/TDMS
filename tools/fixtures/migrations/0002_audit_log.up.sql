-- Test fixture: an append-only table (history rows reject UPDATE and DELETE), as FS-08 will need.
create table audit_log (
  id bigserial primary key,
  what text not null,
  at timestamptz not null default now()
);

create function audit_log_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end;
$$;

create trigger audit_log_no_change
  before update or delete on audit_log
  for each row execute function audit_log_append_only();
