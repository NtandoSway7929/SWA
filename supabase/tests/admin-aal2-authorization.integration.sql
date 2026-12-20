-- Disposable PostgreSQL integration test for the production AAL2 migration.
-- This fixture is intentionally synthetic and must never be pointed at production.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end
$$;

create schema if not exists auth;
create schema if not exists innerme_private;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  )
$$;

grant usage on schema auth to authenticated;
grant execute on all functions in schema auth to authenticated;

create table public.admin_users (
  user_id uuid primary key,
  active boolean not null default true,
  role text not null
);

insert into public.admin_users (user_id, active, role) values
  ('11111111-1111-4111-8111-111111111111', true, 'admin'),
  ('22222222-2222-4222-8222-222222222222', true, 'owner'),
  ('33333333-3333-4333-8333-333333333333', false, 'admin');

grant select on public.admin_users to authenticated;

create table public.innerme_agents (id integer primary key);
create table public.innerme_decisions (id integer primary key);
create table public.innerme_insights (id integer primary key);
create table public.innerme_playbooks (id integer primary key);
create table public.innerme_preferences (id integer primary key);

insert into public.innerme_agents values (1);
insert into public.innerme_decisions values (1);
insert into public.innerme_insights values (1);
insert into public.innerme_playbooks values (1);
insert into public.innerme_preferences values (1);

alter table public.innerme_agents enable row level security;
alter table public.innerme_decisions enable row level security;
alter table public.innerme_insights enable row level security;
alter table public.innerme_playbooks enable row level security;
alter table public.innerme_preferences enable row level security;

create policy "Swayphics admins can manage InnerMe agents"
  on public.innerme_agents for all to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true))
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true));
create policy "Swayphics admins can manage InnerMe decisions"
  on public.innerme_decisions for all to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true))
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true));
create policy "Swayphics admins can manage InnerMe insights"
  on public.innerme_insights for all to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true))
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true));
create policy "Swayphics admins can manage InnerMe playbooks"
  on public.innerme_playbooks for all to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true))
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true));
create policy "Swayphics admins can manage InnerMe preferences"
  on public.innerme_preferences for all to authenticated
  using (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true))
  with check (exists (select 1 from public.admin_users au where au.user_id = auth.uid() and au.active = true));

grant select, insert, update, delete on
  public.innerme_agents,
  public.innerme_decisions,
  public.innerme_insights,
  public.innerme_playbooks,
  public.innerme_preferences
to authenticated;

create or replace function innerme_private.generate_admin_due_notifications_internal()
returns integer
language sql
security definer
set search_path = ''
as $$ select 42 $$;

create or replace function public.generate_admin_due_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.admin_users au
    where au.user_id = auth.uid() and au.active = true
  ) then
    raise exception 'Swayphics admin access required.' using errcode = '42501';
  end if;
  return innerme_private.generate_admin_due_notifications_internal();
end;
$$;
grant execute on function public.generate_admin_due_notifications() to authenticated;

\ir ../migrations/20261220130000_enforce_aal2_admin_authorization.sql

set role authenticated;

do $$
declare
  visible_count integer;
  denied boolean;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","aal":"aal1"}', false);

  if public.is_swayphics_admin() then
    raise exception 'AAL1 session unexpectedly passed the administrator helper';
  end if;
  if public.is_swayphics_owner() then
    raise exception 'AAL1 session unexpectedly passed the owner helper';
  end if;

  select count(*) into visible_count from public.innerme_agents;
  if visible_count <> 0 then
    raise exception 'AAL1 session unexpectedly read InnerMe agents';
  end if;

  denied := false;
  begin
    perform public.generate_admin_due_notifications();
  exception when sqlstate '42501' then
    denied := true;
  end;
  if not denied then
    raise exception 'AAL1 session unexpectedly executed the privileged RPC';
  end if;

  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","aal":"aal2"}', false);
  if not public.is_swayphics_admin() then
    raise exception 'AAL2 active administrator was not accepted';
  end if;

  select count(*) into visible_count from public.innerme_agents;
  if visible_count <> 1 then
    raise exception 'AAL2 administrator could not read InnerMe agents';
  end if;
  select count(*) into visible_count from public.innerme_decisions;
  if visible_count <> 1 then
    raise exception 'AAL2 administrator could not read InnerMe decisions';
  end if;
  select count(*) into visible_count from public.innerme_insights;
  if visible_count <> 1 then
    raise exception 'AAL2 administrator could not read InnerMe insights';
  end if;
  select count(*) into visible_count from public.innerme_playbooks;
  if visible_count <> 1 then
    raise exception 'AAL2 administrator could not read InnerMe playbooks';
  end if;
  select count(*) into visible_count from public.innerme_preferences;
  if visible_count <> 1 then
    raise exception 'AAL2 administrator could not read InnerMe preferences';
  end if;

  if public.generate_admin_due_notifications() <> 42 then
    raise exception 'AAL2 administrator could not execute the privileged RPC';
  end if;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  perform set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","aal":"aal2"}', false);
  if not public.is_swayphics_owner() then
    raise exception 'AAL2 active owner was not accepted';
  end if;

  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","aal":"aal2"}', false);
  if public.is_swayphics_admin() then
    raise exception 'Inactive administrator unexpectedly passed the AAL2 helper';
  end if;
end
$$;

reset role;
do $$
declare
  policy_count integer;
begin
  select count(*) into policy_count
  from pg_policies
  where schemaname = 'public'
    and tablename in ('innerme_agents','innerme_decisions','innerme_insights','innerme_playbooks','innerme_preferences')
    and qual ilike '%is_swayphics_admin%'
    and with_check ilike '%is_swayphics_admin%';
  if policy_count <> 5 then
    raise exception 'Expected five AAL2-gated InnerMe policies, found %', policy_count;
  end if;
end
$$;

select 'AAL2 database migration integration test passed' as result;
