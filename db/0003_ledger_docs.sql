-- App documents (ledger 'main', 'access', 'reports') — one jsonb row per id, read/written by server/store.js.
-- The relational tables from 0001 don't model comments, roles, daily reports or board columns, so the app keeps its
-- documents here; the relational tables stay available for reporting.
create table if not exists ledgeop.ledger_docs (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table ledgeop.ledger_docs enable row level security;   -- no policies: only service_role (bypasses RLS) can touch it
grant all on ledgeop.ledger_docs to service_role;
