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

-- Supabase owns its Storage catalog tables with supabase_storage_admin.
-- Create the fixture policies as that role, as the local postgres login is not
-- the owner of storage.objects in the Supabase-managed stack.
set role supabase_storage_admin;

drop policy if exists "Admin can view portfolio object metadata" on storage.objects;
create policy "Admin can view portfolio object metadata" on storage.objects
for select to authenticated using (
  bucket_id='portfolio'
  and (storage.foldername(name))[1]='projects'
  and auth.uid()='11111111-1111-4111-8111-111111111111'::uuid
);

drop policy if exists "Admin can upload portfolio images" on storage.objects;
create policy "Admin can upload portfolio images" on storage.objects
for insert to authenticated with check (
  bucket_id='portfolio'
  and (storage.foldername(name))[1]='projects'
  and auth.uid()='11111111-1111-4111-8111-111111111111'::uuid
);

drop policy if exists "Swayphics admins can read client files" on storage.objects;
create policy "Swayphics admins can read client files" on storage.objects
for select to authenticated using (
  bucket_id='swayphics-client-files' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics admins can upload client files" on storage.objects;
create policy "Swayphics admins can upload client files" on storage.objects
for insert to authenticated with check (
  bucket_id='swayphics-client-files' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics admins can update client files" on storage.objects;
create policy "Swayphics admins can update client files" on storage.objects
for update to authenticated
using (bucket_id='swayphics-client-files' and public.is_swayphics_admin())
with check (bucket_id='swayphics-client-files' and public.is_swayphics_admin());

drop policy if exists "Swayphics admins can delete client files" on storage.objects;
create policy "Swayphics admins can delete client files" on storage.objects
for delete to authenticated using (
  bucket_id='swayphics-client-files' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics admins can read email attachments" on storage.objects;
create policy "Swayphics admins can read email attachments" on storage.objects
for select to authenticated using (
  bucket_id='swayphics-email-attachments' and public.is_swayphics_admin()
);

drop policy if exists "Swayphics owners can read budget receipt files" on storage.objects;
create policy "Swayphics owners can read budget receipt files" on storage.objects
for select to authenticated using (
  bucket_id='swayphics-budget-receipts' and public.is_swayphics_owner()
);

drop policy if exists "Swayphics owners can upload budget receipt files" on storage.objects;
create policy "Swayphics owners can upload budget receipt files" on storage.objects
for insert to authenticated with check (
  bucket_id='swayphics-budget-receipts' and public.is_swayphics_owner()
);

drop policy if exists "Swayphics owners can delete budget receipt files" on storage.objects;
create policy "Swayphics owners can delete budget receipt files" on storage.objects
for delete to authenticated using (
  bucket_id='swayphics-budget-receipts' and public.is_swayphics_owner()
);

reset role;

commit;
