-- Test fixture (not a real migration): a sequence-backed text ID and a CHECK, the raw SQL Prisma cannot express.
create sequence brand_seq;

create table brands (
  id text primary key default ('BRD-' || lpad(nextval('brand_seq')::text, 4, '0')),
  name text not null check (length(name) > 0),
  row_version integer not null default 1
);
