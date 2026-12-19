create table public.leads (
 id uuid primary key default gen_random_uuid(), business_name text, contact_name text,
 email text, phone text, service_interest text, source text, status text,
 assigned_to uuid, notes text, created_at timestamptz not null default now()
);
create table public.website_enquiries (
 id uuid primary key default gen_random_uuid(), name text, email text, phone text,
 business_name text, service text, message text, converted_lead_id uuid references public.leads(id), status text not null default 'new', created_at timestamptz not null default now()
);
create or replace function public.is_swayphics_admin()
returns boolean language sql stable set search_path = ''
as $$ select auth.uid() is not null; $$;
grant execute on function public.is_swayphics_admin() to authenticated;


-- Reproduce the production administrator allowlist predicates and owner-only
-- admin_users policy boundary instead of treating every signed-in user as admin.
create table public.admin_users (
 user_id uuid primary key,
 full_name text not null,
 email text,
 role text not null default 'team_member' check (role in ('owner','team_member')),
 active boolean not null default true
);
insert into public.admin_users (user_id, full_name, role, active) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'BOF QA Owner', 'owner', true),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', 'BOF QA Team Member', 'team_member', true),
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac', 'BOF QA Inactive Owner', 'owner', false);

-- Synthetic QA fixture models the AAL2 administrator boundary expected by the separate MFA workstream.
-- This fixture is not evidence that production MFA enrollment or PR #496 is complete.
create or replace function public.is_swayphics_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.uid() is not null and (auth.jwt() ->> 'aal') = 'aal2' and exists (select 1 from public.admin_users where user_id=auth.uid() and active=true), false); $$;
create or replace function public.is_swayphics_owner()
returns boolean language sql stable security definer set search_path = ''
as $$ select coalesce(auth.uid() is not null and (auth.jwt() ->> 'aal') = 'aal2' and exists (select 1 from public.admin_users au where au.user_id=auth.uid() and au.active is true and au.role='owner'), false); $$;
revoke all on function public.is_swayphics_admin() from public, anon;
revoke all on function public.is_swayphics_owner() from public, anon;
grant execute on function public.is_swayphics_admin() to authenticated;
grant execute on function public.is_swayphics_owner() to authenticated;

alter table public.admin_users enable row level security;
grant select, insert, update, delete on public.admin_users to authenticated;
create policy "Swayphics admins can view admin users"
 on public.admin_users for select to authenticated
 using (public.is_swayphics_admin());
create policy "Swayphics owners can create admin users"
 on public.admin_users for insert to authenticated
 with check (public.is_swayphics_owner());
create policy "Swayphics owners can update admin users"
 on public.admin_users for update to authenticated
 using (public.is_swayphics_owner())
 with check (public.is_swayphics_owner());
create policy "Swayphics owners can delete admin users"
 on public.admin_users for delete to authenticated
 using (public.is_swayphics_owner());
