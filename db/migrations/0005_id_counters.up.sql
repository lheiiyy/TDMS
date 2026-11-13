-- FS-09 PR 1: id_counters (DATA-MODEL ENT-002, class SYS). Plan: docs/plan-fs-09.md; schema OK: Leo, issue #66.
-- One row per ID prefix and year. last_value is the last number handed out; the next record gets
-- last_value + 1. The number only goes up: the database rejects a decrease, a DELETE and a TRUNCATE.
-- year is the year of the record date, supplied by the caller (never the clock; DATA-MODEL §2, §8);
-- 0 means the prefix has no year part (PREFIX-nnnn). No row_version and no audit columns: the table
-- is internal to the allocator and has no user-facing edit. Gaps are not a defect; repeats are.
create table id_counters (
  prefix text not null,
  year smallint not null,
  last_value integer not null,
  updated_at timestamptz not null default now(),
  constraint id_counters_pkey primary key (prefix, year),
  -- the FS-07 registry (packages/shared/src/ids.ts): prefixes without a year part ...
  constraint id_counters_prefix_year_rule check (
    (prefix in ('PER', 'EMP', 'FIL', 'RST', 'AUD', 'USR', 'LOC', 'DLG', 'HIS', 'BRD', 'REG', 'POS', 'STN', 'PRG', 'LKP', 'CMP', 'AIL', 'APR', 'ASG', 'CCA', 'CFB', 'CFP', 'COF', 'CSR', 'EML', 'ETI', 'ETK', 'FAQ', 'HOL', 'IMP', 'IMR', 'KRA', 'KTG', 'LMQ', 'MCL', 'MSN', 'MTP', 'NTF', 'PAL', 'PLN', 'RAQ', 'RCB', 'RCT', 'RES', 'RPM', 'SAT', 'SCM', 'SET', 'SFA', 'SPB', 'SPL', 'TAT', 'TDU', 'TLO', 'TLX', 'UBR', 'ULC', 'VFT', 'VOF') and year = 0)
    -- ... and prefixes with a year part (full year, or the year of a short yy)
    or (prefix in ('BAT', 'TRN', 'TLE', 'CAP', 'SES', 'ASM', 'TST', 'CRT', 'VAL', 'VIS', 'TEMP', 'UNF', 'MEM') and year between 1 and 9999)
  ),
  constraint id_counters_last_value_positive check (last_value >= 1)
);

-- Rejects a decrease of last_value, a change of the key, any DELETE and any TRUNCATE.
create function id_counters_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.prefix <> old.prefix or new.year <> old.year then
      raise exception 'id_counters: the key (prefix, year) cannot change'
        using errcode = 'restrict_violation';
    end if;
    if new.last_value < old.last_value then
      raise exception 'id_counters: last_value cannot go down (% to %)', old.last_value, new.last_value
        using errcode = 'restrict_violation';
    end if;
    return new;
  end if;
  raise exception 'id_counters: % is not allowed', tg_op using errcode = 'restrict_violation';
end;
$$;

create trigger id_counters_no_decrease_delete
  before update or delete on id_counters
  for each row execute function id_counters_guard();

create trigger id_counters_no_truncate
  before truncate on id_counters
  for each statement execute function id_counters_guard();
