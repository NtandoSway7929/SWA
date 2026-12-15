-- Private-schema membership authorization POC.
-- DISPOSABLE LOCAL SUPABASE ONLY. Run after funding-directory-poc-publisher-baseline.sql.
-- This fixture deliberately keeps feature memberships out of exposed schemas.

begin;

create schema funding_membership_private_poc;

create table funding_membership_private_poc.memberships (
  user_id uuid not null,
  permission text not null check (permission in ('editor', 'publisher')),
  active boolean not null default true,
  primary key (user_id, permission)
);

alter table funding_membership_private_poc.memberships enable row level security;
revoke all on schema funding_membership_private_poc from public, anon, authenticated;
revoke all on funding_membership_private_poc.memberships from public, anon, authenticated;
grant usage on schema funding_membership_private_poc to service_role;
grant select, insert, update on funding_membership_private_poc.memberships to service_role;


-- The public-schema RPC is an intentionally narrow server-only entry point.
-- It is SECURITY INVOKER: when called with the service-role key, its database
-- privileges are those of service_role. It exposes only a boolean decision.
create function public.funding_directory_authorize_poc(
  p_actor_id uuid,
  p_permission text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;

  if p_permission not in ('editor', 'publisher') then
    return false;
  end if;

  return exists (
    select 1
    from public.admin_users a
    join funding_membership_private_poc.memberships m
      on m.user_id = a.user_id
    where a.user_id = p_actor_id
      and a.active = true
      and m.permission = p_permission
      and m.active = true
  );
end;
$function$;

revoke all on function public.funding_directory_authorize_poc(uuid, text)
  from public, anon, authenticated;
grant execute on function public.funding_directory_authorize_poc(uuid, text)
  to service_role;

-- Test-only local helper for inserting/deactivating synthetic membership rows.
-- It is not part of the proposed production API.
create function public.funding_directory_test_set_membership_poc(
  p_actor_id uuid,
  p_permission text,
  p_active boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  if p_permission not in ('editor', 'publisher') then
    raise exception using errcode = '22023', message = 'Unsupported permission';
  end if;
  insert into funding_membership_private_poc.memberships (user_id, permission, active)
  values (p_actor_id, p_permission, p_active)
  on conflict (user_id, permission) do update set active = excluded.active;
end;
$function$;
revoke all on function public.funding_directory_test_set_membership_poc(uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.funding_directory_test_set_membership_poc(uuid, text, boolean)
  to service_role;

-- Test-only revocation helper. It updates the private row, publishes a signal,
-- then holds the transaction open so a concurrent publication must wait.
create function public.funding_directory_test_revoke_membership_poc(
  p_actor_id uuid,
  p_permission text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  -- First advisory lock marks the helper transaction as active. The second
  -- lock is acquired only after the membership row has been updated.
  perform pg_catalog.pg_advisory_xact_lock(4242, 20261215);
  update funding_membership_private_poc.memberships
  set active = false
  where user_id = p_actor_id
    and permission = p_permission
    and active = true;
  if not found then
    raise exception using errcode = 'P0001', message = 'Active membership not found';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(4243, 20261215);
  perform pg_catalog.pg_sleep(2);
end;
$function$;
revoke all on function public.funding_directory_test_revoke_membership_poc(uuid, text)
  from public, anon, authenticated;
grant execute on function public.funding_directory_test_revoke_membership_poc(uuid, text)
  to service_role;

-- Returns true only while the revocation transaction has updated the row
-- and is still holding the post-update advisory lock.
create function public.funding_directory_test_revoke_lock_held_poc()
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if current_user <> 'service_role' then
    raise exception using errcode = '42501', message = 'Trusted server execution required';
  end if;
  return not pg_catalog.pg_try_advisory_xact_lock(4243, 20261215);
end;
$function$;
revoke all on function public.funding_directory_test_revoke_lock_held_poc()
  from public, anon, authenticated;
grant execute on function public.funding_directory_test_revoke_lock_held_poc()
  to service_role;

-- Synthetic fixtures only. User 1 is an active admin/editor with an inactive publisher grant;
-- user 2 has feature membership but is not an administrator;
-- user 3 is inactive as an administrator.
insert into public.admin_users (user_id, full_name, role, active) values
  ('41000000-0000-4000-8000-000000000001', 'Synthetic Active Admin', 'team_member', true),
  ('41000000-0000-4000-8000-000000000003', 'Synthetic Inactive Admin', 'team_member', false);

insert into funding_membership_private_poc.memberships (user_id, permission, active) values
  ('41000000-0000-4000-8000-000000000001', 'editor', true),
  ('41000000-0000-4000-8000-000000000002', 'editor', true),
  ('41000000-0000-4000-8000-000000000003', 'editor', true),
  ('41000000-0000-4000-8000-000000000001', 'publisher', false),
  ('10000000-0000-4000-8000-000000000001', 'editor', true),
  ('10000000-0000-4000-8000-000000000001', 'publisher', true),
  ('10000000-0000-4000-8000-000000000002', 'publisher', true),
  ('10000000-0000-4000-8000-000000000003', 'publisher', true),
  ('10000000-0000-4000-8000-000000000004', 'publisher', false),
  ('10000000-0000-4000-8000-000000000006', 'editor', true)
on conflict (user_id, permission) do update
set active = excluded.active;

commit;
