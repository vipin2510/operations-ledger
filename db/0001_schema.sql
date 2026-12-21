-- Operations Ledger — relational schema (schema "ledgeop"). Derived from 0002_migrate_from_jsonb.sql's column usage.
create schema if not exists ledgeop;

create table if not exists ledgeop.pipelines (
  key text primary key, label text not null, icon text not null default 'building',
  examples jsonb not null default '[]'::jsonb, position int not null default 0
);
create table if not exists ledgeop.pipeline_stages (
  pipeline_key text not null references ledgeop.pipelines(key) on update cascade on delete cascade,
  stage_id text not null, label text not null, full_label text not null default '', position int not null default 0,
  primary key (pipeline_key, stage_id)
);
create table if not exists ledgeop.people (
  id text primary key, name text not null, phone text not null default '', email text not null default '',
  role text not null default '', note text not null default ''
);
create table if not exists ledgeop.projects (
  id text primary key,
  pipeline_key text not null references ledgeop.pipelines(key) on update cascade,
  name text not null, client text not null default '', contact text not null default '',
  status text not null default 'pipeline', assignee text not null default '', notes text not null default '',
  created_at date not null default current_date, updated_at date not null default current_date
);
create index if not exists projects_pipeline_idx on ledgeop.projects (pipeline_key);
create table if not exists ledgeop.project_firms (
  project_id text not null references ledgeop.projects(id) on update cascade on delete cascade,
  firm text not null default '', value numeric not null default 0, position int not null default 0,
  primary key (project_id, position)
);
create table if not exists ledgeop.project_steps (
  id text primary key,
  project_id text not null references ledgeop.projects(id) on update cascade on delete cascade,
  text text not null, assignee text not null default '', due date,
  done boolean not null default false, done_at date, position int not null default 0
);
create index if not exists project_steps_project_idx on ledgeop.project_steps (project_id);
create table if not exists ledgeop.project_stages (
  project_id text not null references ledgeop.projects(id) on update cascade on delete cascade,
  stage_id text not null, status text not null check (status in ('done','in_progress')), date date not null default current_date,
  primary key (project_id, stage_id)
);
create table if not exists ledgeop.meetings (
  id text primary key, title text not null default 'Untitled', datetime text not null default '', location text not null default '',
  attendees text[] not null default '{}', agenda text not null default '', transcript text not null default '', summary text not null default '',
  done boolean not null default false, completed_at date, processed_at timestamptz, created_at date not null default current_date
);
create table if not exists ledgeop.tasks (
  id text primary key, title text not null, assignees text[] not null default '{}',
  priority text not null default 'normal', sort_order int not null default 0, due date,
  status text not null default 'open',
  project_id text references ledgeop.projects(id) on update cascade on delete set null,
  pipeline_key text references ledgeop.pipelines(key) on update cascade on delete set null,
  meeting_id text references ledgeop.meetings(id) on update cascade on delete set null,
  source text not null default 'manual', delay_reason text, notified_at timestamptz, completed_at date,
  created_at date not null default current_date
);
create index if not exists tasks_project_idx on ledgeop.tasks (project_id);
create index if not exists tasks_status_idx on ledgeop.tasks (status);
create table if not exists ledgeop.targets (
  pipeline_key text primary key references ledgeop.pipelines(key) on update cascade on delete cascade,
  amount numeric not null default 0
);

-- Only the server (service key) touches these tables; keep them closed to anon/authenticated.
grant usage on schema ledgeop to service_role;
grant all on all tables in schema ledgeop to service_role;
alter default privileges in schema ledgeop grant all on tables to service_role;
