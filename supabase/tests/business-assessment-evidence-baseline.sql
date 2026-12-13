-- Minimal disposable baseline for the Business Opportunity Finder evidence migration.
-- Reproduces the administrator allowlist rather than hard-coding an authenticated
-- subject into the predicate.
create table public.business_assessments (
    id uuid primary key default gen_random_uuid(),
    business_profile jsonb not null default '{}'::jsonb
);

grant select on table public.business_assessments to authenticated;
grant all on table public.business_assessments to service_role;

create table public.admin_users (
    user_id uuid primary key,
    full_name text not null,
    email text,
    role text not null default 'team_member' check (role in ('owner','team_member')),
    active boolean not null default true
);

insert into public.admin_users (user_id, full_name, email, role, active)
values
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
     'BOF Evidence QA Owner', 'bof-evidence-owner@example.test', 'owner', true);

create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
          from public.admin_users au
         where au.user_id = auth.uid()
           and au.active is true
    );
$$;

create or replace function public.is_swayphics_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
          from public.admin_users au
         where au.user_id = auth.uid()
           and au.active is true
           and au.role = 'owner'
    );
$$;

revoke all on function public.is_swayphics_admin() from public, anon;
revoke all on function public.is_swayphics_owner() from public, anon;
grant execute on function public.is_swayphics_admin() to authenticated;
grant execute on function public.is_swayphics_owner() to authenticated;
