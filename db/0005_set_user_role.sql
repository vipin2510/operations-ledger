-- Feed or change a user's role straight from the database — handy when nobody can reach Team & Roles (e.g. putting an admin back).
--   select ledgeop.set_user_role('someone@example.com', 'Their Name', 'admin');
-- Same rules as the app, enforced here as well:
--   · one person, one role: an email appears once, and a name can't belong to two different emails;
--   · the role must exist (admin, ceo, manager, developer, intern, or any custom role saved in the app);
--   · at least one active admin must always remain.
-- Safe to run again: running it with the same values changes nothing. Nothing personal is stored in this file.
create or replace function ledgeop.set_user_role(p_email text, p_name text, p_role text)
returns jsonb
language plpgsql
set search_path = ledgeop, pg_temp
as $$
declare
  v_email text := lower(trim(p_email));
  v_name  text := nullif(trim(p_name), '');
  v_data  jsonb;
  v_out   jsonb := '[]'::jsonb;
  v_found boolean := false;
  u       jsonb;
begin
  if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Invalid email: %', p_email; end if;
  v_name := coalesce(v_name, split_part(v_email, '@', 1));

  select data into v_data from ledger_docs where id = 'access' for update;
  if v_data is null then v_data := jsonb_build_object('users', '[]'::jsonb, 'roles', '{}'::jsonb); end if;

  if p_role not in ('admin', 'ceo', 'manager', 'developer', 'intern') and not coalesce(v_data->'roles' ? p_role, false) then
    raise exception 'Unknown role: %', p_role;
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(v_data->'users', '[]'::jsonb)) x
             where lower(x->>'email') <> v_email and lower(trim(x->>'name')) = lower(v_name)) then
    raise exception 'Someone else is already called "%" — one person can have only one role', v_name;
  end if;

  for u in select * from jsonb_array_elements(coalesce(v_data->'users', '[]'::jsonb)) loop
    if lower(u->>'email') = v_email then
      u := u || jsonb_build_object('role', p_role, 'name', v_name, 'active', true);
      v_found := true;
    end if;
    v_out := v_out || jsonb_build_array(u);
  end loop;
  if not v_found then
    v_out := v_out || jsonb_build_array(jsonb_build_object('email', v_email, 'name', v_name, 'role', p_role, 'active', true,
                                                           'reportsTo', '', 'calendarId', '', 'addedAt', now()));
  end if;

  if not exists (select 1 from jsonb_array_elements(v_out) x
                 where x->>'role' = 'admin' and coalesce((x->>'active')::boolean, true)) then
    raise exception 'At least one active admin must remain';
  end if;

  insert into ledger_docs (id, data) values ('access', jsonb_set(v_data, '{users}', v_out))
  on conflict (id) do update set data = excluded.data, updated_at = now();
  return v_out;
end
$$;

revoke all on function ledgeop.set_user_role(text, text, text) from public, anon, authenticated;
grant execute on function ledgeop.set_user_role(text, text, text) to service_role;
