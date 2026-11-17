-- FS-12 PR 1: settings_bundles (VER) and settings_bundle_members (APP), DATA-MODEL ENT-009 (one heading,
-- as ENT-015 does). Plan: docs/plan-fs-12.md; schema OK: Leo, issue #81 (decisions 1, 2 and 5; ENT-009
-- shared). A bundle version is one row; its members are rows, not a blob (DM-A0, P10). Both tables are
-- insert-only. set_by holds a user_id and has no foreign key yet (users arrives in FS-14). Ids come from
-- IdService in the FS-07 formats SBV-000000 and SBM-000000.

-- The ID registry gains SBV and SBM (no year part): the id_counters CHECK from 0005 is replaced by the
-- same list plus the two new prefixes (see db/migrations/README.md, notes on 0005).
alter table id_counters drop constraint id_counters_prefix_year_rule;
alter table id_counters add constraint id_counters_prefix_year_rule check (
  (prefix in ('PER', 'EMP', 'FIL', 'RST', 'AUD', 'USR', 'LOC', 'DLG', 'HIS', 'BRD', 'REG', 'POS', 'STN', 'PRG', 'LKP', 'CMP', 'AIL', 'APR', 'ASG', 'CCA', 'CFB', 'CFP', 'COF', 'CSR', 'EML', 'ETI', 'ETK', 'FAQ', 'HOL', 'IMP', 'IMR', 'KRA', 'KTG', 'LMQ', 'MCL', 'MSN', 'MTP', 'NTF', 'PAL', 'PLN', 'RAQ', 'RCB', 'RCT', 'RES', 'RPM', 'SAT', 'SBM', 'SBV', 'SCM', 'SET', 'SFA', 'SPB', 'SPL', 'TAT', 'TDU', 'TLO', 'TLX', 'UBR', 'ULC', 'VFT', 'VOF') and year = 0)
  or (prefix in ('BAT', 'TRN', 'TLE', 'CAP', 'SES', 'ASM', 'TST', 'CRT', 'VAL', 'VIS', 'TEMP', 'UNF', 'MEM') and year between 1 and 9999)
);

-- settings_bundles: one row per bundle version (profile VER). version_no counts 1, 2, 3 per bundle_key.
-- The supersedes chain has the same rules as settings: a version is superseded at most once, only by a
-- version of the same bundle_key, never by itself; version 1 is the only one with no supersedes_id.
create table settings_bundles (
  id text primary key constraint settings_bundles_id_format check (id ~ '^SBV-[0-9]{6}$'),
  bundle_key text not null constraint settings_bundles_key_not_empty check (bundle_key <> ''),
  version_no integer not null constraint settings_bundles_version_no_positive check (version_no >= 1),
  effective_from date not null,
  set_by text,
  reason text,
  supersedes_id text,
  created_at timestamptz not null default now(),
  constraint settings_bundles_key_version_unique unique (bundle_key, version_no),
  constraint settings_bundles_key_effective_from_unique unique (bundle_key, effective_from),
  -- target of the composite foreign key below (id is already unique as the primary key)
  constraint settings_bundles_id_key_unique unique (id, bundle_key),
  constraint settings_bundles_supersedes_id_unique unique (supersedes_id),
  constraint settings_bundles_supersedes_same_key foreign key (supersedes_id, bundle_key)
    references settings_bundles (id, bundle_key),
  constraint settings_bundles_not_self_superseding check (supersedes_id is null or supersedes_id <> id),
  constraint settings_bundles_first_version_only_unsuperseding
    check ((version_no = 1) = (supersedes_id is null))
);

-- settings_bundle_members: one row per member setting of a bundle version (profile APP, rows not a
-- blob, P10). The composite foreign key makes a member point at a real version of its own setting_key.
-- No created_by: the writer is set_by on the bundle row.
create table settings_bundle_members (
  id text primary key constraint settings_bundle_members_id_format check (id ~ '^SBM-[0-9]{6}$'),
  bundle_version_id text not null
    constraint settings_bundle_members_bundle_fk references settings_bundles (id),
  setting_key text not null constraint settings_bundle_members_key_not_empty check (setting_key <> ''),
  setting_version_id text not null,
  created_at timestamptz not null default now(),
  constraint settings_bundle_members_version_key_unique unique (bundle_version_id, setting_key),
  constraint settings_bundle_members_setting_fk foreign key (setting_version_id, setting_key)
    references settings (id, setting_key)
);

-- No separate index on settings_bundle_members (bundle_version_id): the unique constraint above leads
-- with it. The setting foreign key is checked against settings_id_key_unique.

-- Insert-only, enforced by the database: UPDATE, DELETE and TRUNCATE are rejected on both tables.
create function settings_bundles_insert_only() returns trigger language plpgsql as $$
begin
  raise exception '% is insert-only: % is not allowed', tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

create trigger settings_bundles_no_update_delete
  before update or delete on settings_bundles
  for each row execute function settings_bundles_insert_only();

create trigger settings_bundles_no_truncate
  before truncate on settings_bundles
  for each statement execute function settings_bundles_insert_only();

create trigger settings_bundle_members_no_update_delete
  before update or delete on settings_bundle_members
  for each row execute function settings_bundles_insert_only();

create trigger settings_bundle_members_no_truncate
  before truncate on settings_bundle_members
  for each statement execute function settings_bundles_insert_only();

-- Member guards (plan decision 5). (a) No future member: the setting version must be in force on the
-- bundle version's effective_from. (b) A member can be added only in the transaction that created its
-- bundle version, so an old version never gains a member: now() is the start time of the current
-- transaction and stays the same inside it (savepoints included), and created_at defaults to it. The
-- FS-12 test showed xmin is not reliable here (a row inserted under a savepoint carries the
-- subtransaction's id). A bundle row inserted with a created_at other than now() can never get a member.
create function settings_bundle_members_guard() returns trigger language plpgsql as $$
declare
  b_from date;
  b_created timestamptz;
  s_from date;
begin
  select effective_from, created_at into b_from, b_created
    from settings_bundles where id = new.bundle_version_id;
  if not found then
    return new; -- the foreign key reports the missing bundle version
  end if;
  if b_created <> now() then
    raise exception 'settings_bundle_members: bundle version % is closed; members are added only in the transaction that creates it', new.bundle_version_id
      using errcode = 'restrict_violation';
  end if;
  select effective_from into s_from
    from settings where id = new.setting_version_id and setting_key = new.setting_key;
  if found and s_from > b_from then
    raise exception 'settings_bundle_members: setting version % starts on %, after bundle version % (%)', new.setting_version_id, s_from, new.bundle_version_id, b_from
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger settings_bundle_members_insert_guard
  before insert on settings_bundle_members
  for each row execute function settings_bundle_members_guard();
