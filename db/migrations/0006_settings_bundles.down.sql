-- FS-12 PR 1 rollback: removes settings_bundle_members and settings_bundles with their locks and guard,
-- and restores the 0005 id_counters CHECK (local development and tests only). The restored CHECK is
-- refused while an SBV or SBM counter row exists; id_counters rows cannot be deleted (0005).
drop table settings_bundle_members;
drop table settings_bundles;
drop function settings_bundle_members_guard();
drop function settings_bundles_insert_only();
alter table id_counters drop constraint id_counters_prefix_year_rule;
alter table id_counters add constraint id_counters_prefix_year_rule check (
  (prefix in ('PER', 'EMP', 'FIL', 'RST', 'AUD', 'USR', 'LOC', 'DLG', 'HIS', 'BRD', 'REG', 'POS', 'STN', 'PRG', 'LKP', 'CMP', 'AIL', 'APR', 'ASG', 'CCA', 'CFB', 'CFP', 'COF', 'CSR', 'EML', 'ETI', 'ETK', 'FAQ', 'HOL', 'IMP', 'IMR', 'KRA', 'KTG', 'LMQ', 'MCL', 'MSN', 'MTP', 'NTF', 'PAL', 'PLN', 'RAQ', 'RCB', 'RCT', 'RES', 'RPM', 'SAT', 'SCM', 'SET', 'SFA', 'SPB', 'SPL', 'TAT', 'TDU', 'TLO', 'TLX', 'UBR', 'ULC', 'VFT', 'VOF') and year = 0)
  or (prefix in ('BAT', 'TRN', 'TLE', 'CAP', 'SES', 'ASM', 'TST', 'CRT', 'VAL', 'VIS', 'TEMP', 'UNF', 'MEM') and year between 1 and 9999)
);
