-- FS-17 PR 1: email_log (DATA-MODEL ENT-007, profile APP; history A, delete X). Plan:
-- docs/plan-fs-17.md (section Schema, item 2); schema OK: Leo, issue #164 (decision 1, EML-nnnnnn ids).
-- One row per send attempt of the mail.send job (Sent or Failed). There is no recipient address
-- column: the address is read from users at send time and never copied (personal data stays in one
-- place). No token, link or message body is stored. error_code is a safe code (for example
-- MAIL_DISABLED), never a provider message. job_id has no foreign key: jobs are purged on their own
-- schedule. Append only: the repository has no update or delete path.
-- The id comes from IdService (EML-nnnnnn). The id_counters CHECK already lists EML (0005, no year
-- part) and the allocator creates the counter row on first use, so neither is changed here.
create table email_log (
  id text primary key constraint email_log_id_format check (id ~ '^EML-[0-9]{6}$'),
  to_user_id text not null constraint email_log_to_user_fk references users (id),
  template text not null constraint email_log_template_not_empty check (template <> ''),
  record_type text constraint email_log_record_type_not_empty check (record_type <> ''),
  record_id text constraint email_log_record_id_not_empty check (record_id <> ''),
  job_id bigint,
  provider text not null constraint email_log_provider_values check (provider in ('fake', 'smtp')),
  result text not null constraint email_log_result_values check (result in ('Sent', 'Failed')),
  error_code text constraint email_log_error_code_length check (char_length(error_code) between 1 and 100),
  sent_at timestamptz not null default now()
);

-- "the mails of this user" and "the mails of this record"
create index email_log_to_user_idx on email_log (to_user_id, sent_at);
create index email_log_record_idx on email_log (record_type, record_id);
