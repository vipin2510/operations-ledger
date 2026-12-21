-- First admin for the ledger. Run once (after 0003), replacing the email. Everyone else is then added in the app
-- under Team & Roles. Roles/perms are filled in by the server on first load (default roles).
insert into ledgeop.ledger_docs (id, data)
values ('access', jsonb_build_object(
  'users', jsonb_build_array(jsonb_build_object(
    'email', lower('CHANGE_ME@example.com'), 'name', 'Admin', 'role', 'admin', 'active', true, 'addedAt', now())),
  'roles', '{}'::jsonb))
on conflict (id) do update
  set data = jsonb_set(ledgeop.ledger_docs.data, '{users}',
        coalesce(ledgeop.ledger_docs.data->'users', '[]'::jsonb) || excluded.data->'users'),
      updated_at = now();
