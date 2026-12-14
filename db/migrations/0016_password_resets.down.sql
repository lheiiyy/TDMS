-- FS-17 PR 1 rollback: removes password_resets and its index (local development and tests only). The
-- RST counter row in id_counters stays (counter rows cannot be deleted, 0005).
drop table password_resets;
