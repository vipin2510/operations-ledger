-- Operations Ledger — one-time data migration: public.ops_ledger (jsonb blob) → ledgeop.* tables.
-- Idempotent-ish: uses ON CONFLICT DO NOTHING so re-running won't duplicate.
-- Run AFTER 0001_schema.sql, in the Supabase SQL editor of the ledger's project.

do $migrate$
declare
  doc jsonb;
begin
  if to_regclass('public.ops_ledger') is not null then
    execute 'select data from public.ops_ledger where id = ''main''' into doc;
  end if;
  if doc is null then
    raise notice 'No public.ops_ledger row (id=main). Seeding default pipelines only.';
    doc := '{}'::jsonb;
  end if;
  if jsonb_typeof(doc) = 'array' then
    doc := jsonb_build_object('projects', doc);
  end if;

  -- ── pipelines from the doc (preferred) ────────────────────────────────────
  insert into ledgeop.pipelines (key, label, icon, examples, position)
  select p.key,
         coalesce(p.value->>'label', p.key),
         coalesce(p.value->>'icon', 'building'),
         coalesce(p.value->'examples', '[]'::jsonb),
         (p.ord)::int
  from jsonb_each(coalesce(doc->'pipelines', '{}'::jsonb)) with ordinality as p(key, value, ord)
  on conflict (key) do nothing;

  insert into ledgeop.pipeline_stages (pipeline_key, stage_id, label, full_label, position)
  select p.key, s.value->>'id',
         coalesce(s.value->>'label', s.value->>'id'),
         coalesce(s.value->>'full', s.value->>'label', s.value->>'id'),
         (s.ord)::int
  from jsonb_each(coalesce(doc->'pipelines', '{}'::jsonb)) as p(key, value),
       lateral jsonb_array_elements(coalesce(p.value->'stages', '[]'::jsonb))
         with ordinality as s(value, ord)
  on conflict (pipeline_key, stage_id) do nothing;

  -- ── default pipelines (fallback so project FKs always resolve) ────────────
  insert into ledgeop.pipelines (key, label, icon, examples, position) values
    ('ai','AI Solutions','building','["SECR Raipur — AI Modules","CG Forest Dept — AI Command Suite"]',0),
    ('gem','GeM Tenders','tree','["Forest Dept — Field Equipment Supply"]',1),
    ('training','Training Dept','cap','["Bilaspur District Court — AI Training"]',2)
  on conflict (key) do nothing;

  insert into ledgeop.pipeline_stages (pipeline_key, stage_id, label, full_label, position) values
    ('ai','lead','Lead','Lead Identified',0),
    ('ai','meeting','Meeting','Initial Meeting / Discussion',1),
    ('ai','proposal','Proposal','Proposal / Quotation Sent',2),
    ('ai','followup','Follow-up','Follow-up & Negotiation',3),
    ('ai','approved','PO','Approved / Purchase Order Received',4),
    ('ai','delivered','Delivered','Delivered & Installed',5),
    ('ai','paid','Paid','Payment Received',6),
    ('gem','tender','Tender','Tender Identified',0),
    ('gem','docs','Docs','Paperwork Prepared',1),
    ('gem','submitted','Bid','Bid Submitted on GeM',2),
    ('gem','wo','Work Order','Work Order Received',3),
    ('gem','supply','Supply','Supply Completed',4),
    ('gem','paid','Payment In','Payment Received',5),
    ('gem','reconciled','Reconcile','Accounts Reconciled',6),
    ('gem','suppliers_paid','Suppliers','Suppliers Paid',7),
    ('training','lead','Lead','Inquiry / Opportunity Identified',0),
    ('training','scoping','Scoping','Needs Assessment & Audience Mapping',1),
    ('training','proposal','Proposal','Curriculum & Quotation Sent',2),
    ('training','confirmed','Confirmed','Approved / Booked',3),
    ('training','setup','Batch Setup','Schedule, Materials & Trainers Ready',4),
    ('training','delivered','Delivered','Training Sessions Conducted',5),
    ('training','certified','Certified','Certificates Issued',6),
    ('training','paid','Paid','Payment Received',7)
  on conflict (pipeline_key, stage_id) do nothing;

  -- ── people (objects or legacy strings) ────────────────────────────────────
  insert into ledgeop.people (id, name, phone, email, role, note)
  select coalesce(nullif(pe.value->>'id',''), 'pe_' || md5(coalesce(pe.value->>'name', pe.value#>>'{}'))),
         coalesce(pe.value->>'name', pe.value#>>'{}'),
         coalesce(pe.value->>'phone',''), coalesce(pe.value->>'email',''),
         coalesce(pe.value->>'role',''),  coalesce(pe.value->>'note','')
  from jsonb_array_elements(coalesce(doc->'people','[]'::jsonb)) as pe(value)
  where coalesce(pe.value->>'name', pe.value#>>'{}') is not null
    and coalesce(pe.value->>'name', pe.value#>>'{}') <> ''
  on conflict (id) do nothing;

  -- ── projects ──────────────────────────────────────────────────────────────
  insert into ledgeop.projects (id, pipeline_key, name, client, contact, status, assignee, notes, created_at, updated_at)
  select pr.value->>'id',
         pr.value->>'pipeline',
         coalesce(pr.value->>'name','Untitled Project'),
         coalesce(pr.value->>'client',''),
         coalesce(pr.value->>'contact',''),
         coalesce(nullif(pr.value->>'status',''),'pipeline'),
         coalesce(pr.value->>'assignee',''),
         coalesce(pr.value->>'notes',''),
         coalesce(nullif(pr.value->>'createdAt','')::date, current_date),
         coalesce(nullif(pr.value->>'updatedAt','')::date, current_date)
  from jsonb_array_elements(coalesce(doc->'projects','[]'::jsonb)) as pr(value)
  where pr.value->>'id' is not null
    and (pr.value->>'pipeline') in (select key from ledgeop.pipelines)
  on conflict (id) do nothing;

  -- firms: from firms[] if present, else synthesize one row from {firm,value}
  insert into ledgeop.project_firms (project_id, firm, value, position)
  select pr.value->>'id', f.value->>'firm',
         coalesce(nullif(f.value->>'value','')::numeric, 0), (f.ord)::int
  from jsonb_array_elements(coalesce(doc->'projects','[]'::jsonb)) as pr(value),
       lateral jsonb_array_elements(pr.value->'firms') with ordinality as f(value, ord)
  where jsonb_typeof(pr.value->'firms') = 'array'
    and jsonb_array_length(pr.value->'firms') > 0
    and pr.value->>'id' in (select id from ledgeop.projects)
  on conflict do nothing;

  insert into ledgeop.project_firms (project_id, firm, value, position)
  select pr.value->>'id', coalesce(pr.value->>'firm',''),
         coalesce(nullif(pr.value->>'value','')::numeric, 0), 0
  from jsonb_array_elements(coalesce(doc->'projects','[]'::jsonb)) as pr(value)
  where (jsonb_typeof(pr.value->'firms') is distinct from 'array'
         or coalesce(jsonb_array_length(pr.value->'firms'),0) = 0)
    and (coalesce(pr.value->>'firm','') <> '' or coalesce(nullif(pr.value->>'value','')::numeric,0) > 0)
    and pr.value->>'id' in (select id from ledgeop.projects)
  on conflict do nothing;

  -- steps: from steps[] if present, else synthesize one from nextStep
  insert into ledgeop.project_steps (id, project_id, text, assignee, due, done, done_at, position)
  select coalesce(nullif(s.value->>'id',''), 'st_' || md5(pr.value->>'id' || (s.ord)::text)),
         pr.value->>'id', s.value->>'text', coalesce(s.value->>'assignee',''),
         nullif(s.value->>'due','')::date,
         coalesce((s.value->>'done')::boolean, false),
         nullif(s.value->>'doneAt','')::date, (s.ord)::int
  from jsonb_array_elements(coalesce(doc->'projects','[]'::jsonb)) as pr(value),
       lateral jsonb_array_elements(pr.value->'steps') with ordinality as s(value, ord)
  where jsonb_typeof(pr.value->'steps') = 'array'
    and jsonb_array_length(pr.value->'steps') > 0
    and coalesce(s.value->>'text','') <> ''
    and pr.value->>'id' in (select id from ledgeop.projects)
  on conflict (id) do nothing;

  insert into ledgeop.project_steps (id, project_id, text, assignee, due, done, done_at, position)
  select 'st_' || md5(pr.value->>'id' || 'legacy'), pr.value->>'id',
         pr.value->>'nextStep', coalesce(pr.value->>'assignee',''),
         nullif(pr.value->>'nextDue','')::date, false, null, 0
  from jsonb_array_elements(coalesce(doc->'projects','[]'::jsonb)) as pr(value)
  where (jsonb_typeof(pr.value->'steps') is distinct from 'array'
         or coalesce(jsonb_array_length(pr.value->'steps'),0) = 0)
    and coalesce(pr.value->>'nextStep','') <> ''
    and pr.value->>'id' in (select id from ledgeop.projects)
  on conflict (id) do nothing;

  -- stages (object keyed by stage id → {status,date})
  insert into ledgeop.project_stages (project_id, stage_id, status, date)
  select pr.value->>'id', st.key,
         st.value->>'status',
         coalesce(nullif(st.value->>'date','')::date, current_date)
  from jsonb_array_elements(coalesce(doc->'projects','[]'::jsonb)) as pr(value),
       lateral jsonb_each(coalesce(pr.value->'stages','{}'::jsonb)) as st(key, value)
  where (st.value->>'status') in ('done','in_progress')
    and pr.value->>'id' in (select id from ledgeop.projects)
  on conflict (project_id, stage_id) do nothing;

  -- ── meetings ────────────────────────────────────────────────────────────
  insert into ledgeop.meetings (id, title, datetime, location, attendees, agenda, transcript, summary, done, completed_at, processed_at, created_at)
  select m.value->>'id', coalesce(m.value->>'title','Untitled'),
         coalesce(m.value->>'datetime',''), coalesce(m.value->>'location',''),
         coalesce((select array_agg(a) from jsonb_array_elements_text(coalesce(m.value->'attendees','[]'::jsonb)) as a), '{}'),
         coalesce(m.value->>'agenda',''), coalesce(m.value->>'transcript',''), coalesce(m.value->>'summary',''),
         coalesce((m.value->>'done')::boolean,false), nullif(m.value->>'completedAt','')::date,
         nullif(m.value->>'processedAt','')::timestamptz, coalesce(nullif(m.value->>'createdAt','')::date, current_date)
  from jsonb_array_elements(coalesce(doc->'meetings','[]'::jsonb)) as m(value)
  where m.value->>'id' is not null
  on conflict (id) do nothing;

  -- ── tasks ───────────────────────────────────────────────────────────────
  insert into ledgeop.tasks (id, title, assignees, priority, sort_order, due, status, project_id, pipeline_key, meeting_id, source, delay_reason, notified_at, completed_at, created_at)
  select t.value->>'id', coalesce(t.value->>'title',''),
         coalesce((select array_agg(a) from jsonb_array_elements_text(coalesce(t.value->'assignees','[]'::jsonb)) as a), '{}'),
         coalesce(nullif(t.value->>'priority',''),'normal'),
         coalesce(nullif(t.value->>'order','')::int, 0),
         nullif(t.value->>'due','')::date,
         coalesce(nullif(t.value->>'status',''),'open'),
         case when t.value->>'projectId' in (select id from ledgeop.projects) then t.value->>'projectId' else null end,
         case when t.value->>'pipeline' in (select key from ledgeop.pipelines) then t.value->>'pipeline' else null end,
         null,
         coalesce(nullif(t.value->>'source',''),'manual'),
         nullif(t.value->>'delayReason',''),
         nullif(t.value->>'notifiedAt','')::timestamptz,
         nullif(t.value->>'completedAt','')::date,
         coalesce(nullif(t.value->>'createdAt','')::date, current_date)
  from jsonb_array_elements(coalesce(doc->'tasks','[]'::jsonb)) as t(value)
  where t.value->>'id' is not null and coalesce(t.value->>'title','') <> ''
  on conflict (id) do nothing;

  -- link meeting → tasks via meeting.taskIds[]
  update ledgeop.tasks tk set meeting_id = m.value->>'id'
  from jsonb_array_elements(coalesce(doc->'meetings','[]'::jsonb)) as m(value),
       lateral jsonb_array_elements_text(coalesce(m.value->'taskIds','[]'::jsonb)) as tid
  where tk.id = tid and tk.meeting_id is null;

  -- ── targets ─────────────────────────────────────────────────────────────
  insert into ledgeop.targets (pipeline_key, amount)
  select tg.key, coalesce((tg.value#>>'{}')::numeric, 0)
  from jsonb_each(coalesce(doc->'targets','{}'::jsonb)) as tg(key, value)
  where tg.key in (select key from ledgeop.pipelines)
  on conflict (pipeline_key) do nothing;

  raise notice 'Migration complete: % projects, % people, % tasks, % meetings',
    (select count(*) from ledgeop.projects), (select count(*) from ledgeop.people),
    (select count(*) from ledgeop.tasks), (select count(*) from ledgeop.meetings);
end
$migrate$;
