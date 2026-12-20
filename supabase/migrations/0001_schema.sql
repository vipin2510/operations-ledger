-- Operations Ledger — relational schema (replaces the single public.ops_ledger jsonb row).
-- Run once in the Supabase SQL editor of the project that hosts the ledger.
-- All access is server-side via the service-role key (which bypasses RLS); RLS is
-- enabled with no policies so anon/authenticated are denied.

create schema if not exists ops;

-- ── pipelines (heads / sections) ───────────────────────────────────────────
create table if not exists ops.pipelines (
  key        text primary key,
  label      text not null,
  icon       text not null default 'building',
  examples   jsonb not null default '[]'::jsonb,
  position   int  not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists ops.pipeline_stages (
  id           uuid primary key default gen_random_uuid(),
  pipeline_key text not null references ops.pipelines(key) on delete cascade,
  stage_id     text not null,
  label        text not null,
  full_label   text not null,
  position     int  not null default 0,
  unique (pipeline_key, stage_id)
);

-- ── people ─────────────────────────────────────────────────────────────────
create table if not exists ops.people (
  id         text primary key,
  name       text not null,
  phone      text not null default '',
  email      text not null default '',
  role       text not null default '',
  note       text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists people_name_ci on ops.people (lower(name));

-- ── projects ───────────────────────────────────────────────────────────────
-- value is DERIVED from project_firms (sum); not stored.
create table if not exists ops.projects (
  id           text primary key,
  pipeline_key text not null references ops.pipelines(key),
  name         text not null,
  client       text not null default '',
  contact      text not null default '',
  status       text not null default 'pipeline' check (status in ('pipeline','sanctioned','completed')),
  assignee     text not null default '',
  notes        text not null default '',
  created_at   date not null default current_date,
  updated_at   date not null default current_date
);
create index if not exists projects_pipeline_idx on ops.projects (pipeline_key);

create table if not exists ops.project_firms (
  id         uuid primary key default gen_random_uuid(),
  project_id text not null references ops.projects(id) on delete cascade,
  firm       text not null default '',
  value      numeric not null default 0,
  position   int not null default 0
);
create index if not exists project_firms_project_idx on ops.project_firms (project_id);

create table if not exists ops.project_steps (
  id         text primary key,
  project_id text not null references ops.projects(id) on delete cascade,
  text       text not null,
  assignee   text not null default '',
  due        date,
  done       boolean not null default false,
  done_at    date,
  position   int not null default 0
);
create index if not exists project_steps_project_idx on ops.project_steps (project_id);

create table if not exists ops.project_stages (
  project_id text not null references ops.projects(id) on delete cascade,
  stage_id   text not null,
  status     text not null check (status in ('done','in_progress')),
  date       date not null default current_date,
  primary key (project_id, stage_id)
);

-- ── meetings ───────────────────────────────────────────────────────────────
-- datetime kept as the raw datetime-local wall-clock string (Asia/Kolkata).
create table if not exists ops.meetings (
  id           text primary key,
  title        text not null,
  datetime     text not null default '',
  location     text not null default '',
  attendees    text[] not null default '{}',
  agenda       text not null default '',
  transcript   text not null default '',
  summary      text not null default '',
  done         boolean not null default false,
  completed_at date,
  processed_at timestamptz,
  created_at   date not null default current_date
);

-- ── tasks (standalone todos + project/meeting-sourced) ──────────────────────
create table if not exists ops.tasks (
  id           text primary key,
  title        text not null,
  assignees    text[] not null default '{}',
  priority     text not null default 'normal' check (priority in ('high','normal','low')),
  sort_order   int  not null default 0,
  due          date,
  status       text not null default 'open' check (status in ('open','done')),
  project_id   text references ops.projects(id) on delete set null,
  pipeline_key text references ops.pipelines(key) on delete set null,
  meeting_id   text references ops.meetings(id) on delete set null,
  source       text not null default 'manual' check (source in ('manual','project','meeting')),
  delay_reason text,
  notified_at  timestamptz,
  completed_at date,
  created_at   date not null default current_date
);
create index if not exists tasks_status_idx on ops.tasks (status);
create index if not exists tasks_project_idx on ops.tasks (project_id);
create index if not exists tasks_meeting_idx on ops.tasks (meeting_id);

-- ── targets (per head) ─────────────────────────────────────────────────────
create table if not exists ops.targets (
  pipeline_key text primary key references ops.pipelines(key) on delete cascade,
  amount       numeric not null default 0
);

-- ── RLS: deny everyone; service role (server) bypasses it ───────────────────
do $$
declare t text;
begin
  foreach t in array array['pipelines','pipeline_stages','people','projects',
    'project_firms','project_steps','project_stages','meetings','tasks','targets']
  loop
    execute format('alter table ops.%I enable row level security;', t);
  end loop;
end $$;

-- ── grants + expose schema to PostgREST (so the JS client can use .schema('ops')) ──
grant usage on schema ops to anon, authenticated, service_role;
grant all privileges on all tables in schema ops to service_role;
grant all privileges on all sequences in schema ops to service_role;
alter default privileges in schema ops grant all on tables to service_role;
alter default privileges in schema ops grant all on sequences to service_role;

-- Expose the `ops` schema to the REST API. (Alternatively: Dashboard →
-- Project Settings → API → "Exposed schemas" → add `ops`.)
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, ops';
notify pgrst, 'reload config';
