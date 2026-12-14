-- Disposable-only Storage authorization fixture.
-- Mirrors the reviewed production bucket flags and storage.objects policy scopes.
-- Never apply this fixture to a hosted project.
begin;

create table public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','team_member')),
  active boolean not null default true
);

create or replace function public.is_swayphics_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users au
    where au.user_id = auth.uid() and au.active is true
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
    select 1 from public.admin_users au
    where au.user_id = auth.uid() and au.active is true and au.role = 'owner'
  );
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('portfolio', 'portfolio', true, null, null),
  ('swayphics-client-files', 'swayphics-client-files', false, null, null),
  ('swayphics-email-attachments', 'swayphics-email-attachments', false, 10485760, null),
  ('swayphics-payment-proofs', 'swayphics-payment-proofs', false, 5242880,
    array['application/pdf','image/jpeg','image/png','image/webp']::text[]),
  ('swayphics-payment-receipts', 'swayphics-payment-receipts', false, 2097152,
    array['application/pdf']::text[]),
  ('swayphics-budget-receipts', 'swayphics-budget-receipts', false, 10485760,
    array['application/pdf','image/jpeg','image/png','image/webp']::text[])
on conflict (id) do update
set name=excluded.name, public=excluded.public,
    file_size_limit=excluded.file_size_limit,
    allowed_mime_types=excluded.allowed_mime_types;

-- Supabase owns storage.objects with an internal role that the local
-- database connection cannot assume. Keep the policy semantics on an owned,
-- disposable table with the same bucket_id/name/metadata contract. The separate
-- HTTP test exercises actual Storage API bucket visibility and signed downloads.
create table public.storage_access_control_objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null,
  metadata jsonb
);

alter table public.storage_access_control_objects enable row level security;
grant select, insert, update, delete
on public.storage_access_control_objects
to anon, authenticated, service_role;

drop policy if exists "Admin can view portfolio object metadata" on public.storage_access_control_objects;
create policy "Admin can view portfolio object metadata" on public.storage_access_control_objects
for select to authenticated using (
  bucket_id='portfolio'
  and (storage.foldername(name))[1]='projects'
  and auth.uid()='11111111-1111-4111-8111-111111111111'::uuid
);

drop policy if exists "Admin can upload portfolio images" on public.storage_access_control_objects;
create policy "Admin can upload portfolio images" on public.storage_access_control_objects
for insert to authenticated with check (
  bucket_id='portfolio'
  and (storage.foldername(name))[1]='projects'
  and auth.uid()='11111111-1111-4111-8111-111111111111'::uuid
);

drop policy if exists "Swayphics admins can read client files" on public.storage_access_control_objects;
create policy "Swayphics admins can read client files" on public.storage_access_control_objects
for select to authenticated using (
  bucket_id='swayphics-client-files' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics admins can upload client files" on public.storage_access_control_objects;
create policy "Swayphics admins can upload client files" on public.storage_access_control_objects
for insert to authenticated with check (
  bucket_id='swayphics-client-files' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics admins can update client files" on public.storage_access_control_objects;
create policy "Swayphics admins can update client files" on public.storage_access_control_objects
for update to authenticated
using (bucket_id='swayphics-client-files' and public.is_swayphics_admin())
with check (bucket_id='swayphics-client-files' and public.is_swayphics_admin());

drop policy if exists "Swayphics admins can delete client files" on public.storage_access_control_objects;
create policy "Swayphics admins can delete client files" on public.storage_access_control_objects
for delete to authenticated using (
  bucket_id='swayphics-client-files' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics admins can read email attachments" on public.storage_access_control_objects;
create policy "Swayphics admins can read email attachments" on public.storage_access_control_objects
for select to authenticated using (
  bucket_id='swayphics-email-attachments' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics owners can read budget receipt files" on public.storage_access_control_objects;
create policy "Swayphics owners can read budget receipt files" on public.storage_access_control_objects
for select to authenticated using (
  bucket_id='swayphics-budget-receipts' and public.is_swayphics_owner()
);

drop policy if exists "Swayphics owners can upload budget receipt files" on public.storage_access_control_objects;
create policy "Swayphics owners can upload budget receipt files" on public.storage_access_control_objects
for insert to authenticated with check (
  bucket_id='swayphics-budget-receipts' and public.is_swayphics_owner()
);

drop policy if exists "Swayphics owners can delete budget receipt files" on public.storage_access_control_objects;
create policy "Swayphics owners can delete budget receipt files" on public.storage_access_control_objects
for delete to authenticated using (
  bucket_id='swayphics-budget-receipts' and public.is_swayphics_owner()
);

commit;
