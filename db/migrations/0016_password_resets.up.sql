-- FS-17 PR 1: password_resets (DATA-MODEL ENT-031, profile APP; history A, delete X). Plan:
-- docs/plan-fs-17.md (section Schema, item 1); schema OK: Leo, issue #164 (decision 1).
-- One row per reset request of a known, active user with an email address. Only the SHA-256 of the
-- single-use token is stored (32 bytes), never the token. A row is live while used_at is null and
-- expires_at is later than now(); the 30 minutes are FX-001, a code constant (RESET_TOKEN_MINUTES).
-- The id comes from IdService (RST-nnnnnn). The id_counters CHECK already lists RST (0005, no year
-- part) and the allocator creates the counter row on first use, so neither is changed here.
-- No row_version: the rows are never edited except the single used_at stamp (concurrency: none,
-- DATA-MODEL ENT-031); the consume statement matches only "used_at is null and expires_at > now()",
-- so two parallel completions cannot both win. The purge of expired rows is deferred.
create table password_resets (
  id text primary key constraint password_resets_id_format check (id ~ '^RST-[0-9]{6}$'),
  user_id text not null constraint password_resets_user_fk references users (id),
  token_hash bytea not null
    constraint password_resets_token_hash_length check (octet_length(token_hash) = 32)
    constraint password_resets_token_hash_unique unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint password_resets_expiry_after_creation check (expires_at > created_at)
);

-- the per-user rate limit counts the requests of the last hour; "end earlier unused" reads the same rows
create index password_resets_user_created_idx on password_resets (user_id, created_at);
