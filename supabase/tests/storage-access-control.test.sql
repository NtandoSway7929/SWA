-- Storage bucket and RLS behaviour regression tests.
-- Run only in the disposable Supabase stack created by storage-access-control-qa.yml.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(55);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('11111111-1111-4111-8111-111111111111', 'authenticated', 'authenticated',
   'storage-portfolio-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('22222222-2222-4222-8222-222222222222', 'authenticated', 'authenticated',
   'storage-admin@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('33333333-3333-4333-8333-333333333333', 'authenticated', 'authenticated',
   'storage-owner@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('44444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated',
   'storage-inactive-admin@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('55555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated',
   'storage-outsider@example.invalid', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.admin_users(user_id, role, active)
values
  ('11111111-1111-4111-8111-111111111111', 'owner', true),
  ('22222222-2222-4222-8222-222222222222', 'team_member', true),
  ('33333333-3333-4333-8333-333333333333', 'owner', true),
  ('44444444-4444-4444-8444-444444444444', 'team_member', false);

insert into public.storage_access_control_objects(bucket_id, name, metadata)
values
  ('portfolio', 'projects/ci-visible.jpg', '{"mimetype":"image/jpeg","size":10}'::jsonb),
  ('portfolio', 'archive/ci-not-public-by-policy.jpg', '{"mimetype":"image/jpeg","size":10}'::jsonb),
  ('swayphics-client-files', 'clients/ci-client.pdf', '{"mimetype":"application/pdf","size":10}'::jsonb),
  ('swayphics-email-attachments', 'messages/ci-email.pdf', '{"mimetype":"application/pdf","size":10}'::jsonb),
  ('swayphics-budget-receipts', 'expenses/ci-budget.pdf', '{"mimetype":"application/pdf","size":10}'::jsonb),
  ('swayphics-payment-proofs', 'submissions/ci-proof.pdf', '{"mimetype":"application/pdf","size":10}'::jsonb),
  ('swayphics-payment-receipts', 'receipts/ci-receipt.pdf', '{"mimetype":"application/pdf","size":10}'::jsonb);

create function pg_temp.try_storage_insert(p_bucket text, p_name text)
returns boolean language plpgsql as $$
begin
  insert into public.storage_access_control_objects(bucket_id, name, metadata)
  values (p_bucket, p_name, '{"mimetype":"application/pdf","size":10}'::jsonb);
  return true;
exception when insufficient_privilege then
  return false;
end;
$$;

create function pg_temp.try_storage_delete(p_bucket text, p_name text)
returns boolean language plpgsql as $$
declare changed integer;
begin
  delete from public.storage_access_control_objects where bucket_id=p_bucket and name=p_name;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

-- Bucket privacy and policy surface.
select extensions.ok((select public from storage.buckets where id='portfolio'), 'portfolio bucket is public');
select extensions.ok((select public is false from storage.buckets where id='swayphics-client-files'), 'client files bucket is private');
select extensions.ok((select public is false from storage.buckets where id='swayphics-email-attachments'), 'email attachments bucket is private');
select extensions.ok((select public is false from storage.buckets where id='swayphics-payment-proofs'), 'payment proofs bucket is private');
select extensions.ok((select public is false from storage.buckets where id='swayphics-payment-receipts'), 'payment receipts bucket is private');
select extensions.ok((select public is false from storage.buckets where id='swayphics-budget-receipts'), 'budget receipts bucket is private');
select extensions.ok((select relrowsecurity from pg_class where oid='public.storage_access_control_objects'::regclass), 'Storage access fixture RLS is enabled');
select extensions.ok((select relrowsecurity from pg_class where oid='storage.buckets'::regclass), 'Storage buckets RLS is enabled');

select extensions.ok(
  not exists (select 1 from pg_policies where schemaname='public' and tablename='storage_access_control_objects' and 'anon'=any(roles)),
  'no Storage policies grant access to anon'
);
select extensions.ok(
  not exists (select 1 from pg_policies where schemaname='public' and tablename='storage_access_control_objects' and 'public'=any(roles)),
  'no Storage policies grant access to PUBLIC'
);
select extensions.ok(
  not exists (select 1 from pg_policies where schemaname='public' and tablename='storage_access_control_objects'
    and (coalesce(qual,'') like '%swayphics-payment-proofs%' or coalesce(with_check,'') like '%swayphics-payment-proofs%')),
  'payment proofs have no direct user Storage policy'
);
select extensions.ok(
  not exists (select 1 from pg_policies where schemaname='public' and tablename='storage_access_control_objects'
    and (coalesce(qual,'') like '%swayphics-payment-receipts%' or coalesce(with_check,'') like '%swayphics-payment-receipts%')),
  'payment receipts have no direct user Storage policy'
);
select extensions.ok(
  (select count(*)=1 from pg_policies where schemaname='public' and tablename='storage_access_control_objects'
    and policyname='Swayphics admins can read email attachments' and cmd='SELECT' and roles='{authenticated}'),
  'email attachments expose only authenticated SELECT policy'
);
select extensions.ok(
  (select count(*)=4 from pg_policies where schemaname='public' and tablename='storage_access_control_objects'
    and (coalesce(qual,'') like '%swayphics-client-files%' or coalesce(with_check,'') like '%swayphics-client-files%')),
  'client files have four administrator-scoped policies'
);
select extensions.ok(
  (select count(*)=3 from pg_policies where schemaname='public' and tablename='storage_access_control_objects'
    and (coalesce(qual,'') like '%swayphics-budget-receipts%' or coalesce(with_check,'') like '%swayphics-budget-receipts%')),
  'budget receipts have owner SELECT, INSERT and DELETE policies'
);
select extensions.ok(
  (select count(*)=2 from pg_policies where schemaname='public' and tablename='storage_access_control_objects'
    and (coalesce(qual,'') like '%portfolio%' or coalesce(with_check,'') like '%portfolio%')),
  'portfolio has separate scoped metadata and upload policies'
);

-- Anonymous direct metadata access to private objects must be denied.
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-client-files'), 'anon cannot select client file metadata');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-email-attachments'), 'anon cannot select email attachment metadata');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-budget-receipts'), 'anon cannot select budget receipt metadata');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-payment-proofs'), 'anon cannot select payment proof metadata');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-payment-receipts'), 'anon cannot select payment receipt metadata');
reset role;

-- A signed-in user who is not an administrator has no private-bucket access.
set local role authenticated;
select set_config('request.jwt.claim.sub', '55555555-5555-4555-8555-555555555555', true);
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-client-files'), 'non-admin cannot read client files');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-email-attachments'), 'non-admin cannot read email attachments');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-budget-receipts'), 'non-owner cannot read budget receipts');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-payment-proofs'), 'non-admin cannot directly read payment proofs');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-payment-receipts'), 'non-admin cannot directly read payment receipts');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='portfolio'), 'non-uploader cannot read portfolio metadata through RLS');
select extensions.ok(not pg_temp.try_storage_insert('swayphics-client-files','ci-denied/non-admin.pdf'), 'non-admin cannot upload client files');
select extensions.ok(not pg_temp.try_storage_insert('swayphics-budget-receipts','ci-denied/non-owner.pdf'), 'non-owner cannot upload budget receipts');
select extensions.ok(not pg_temp.try_storage_insert('portfolio','projects/ci-denied.jpg'), 'non-uploader cannot upload portfolio images');
reset role;

-- Active administrator: client files and email attachments, not budget receipts.
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
select extensions.ok((select count(*)=1 from public.storage_access_control_objects where bucket_id='swayphics-client-files'), 'active administrator can read client files');
select extensions.ok((select count(*)=1 from public.storage_access_control_objects where bucket_id='swayphics-email-attachments'), 'active administrator can read email attachments');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-budget-receipts'), 'team-member administrator cannot read owner-only budget receipts');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-payment-proofs'), 'administrator cannot bypass payment-proof server mediation');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-payment-receipts'), 'administrator cannot directly read payment receipts');
select extensions.ok(pg_temp.try_storage_insert('swayphics-client-files','ci-admin/upload.pdf'), 'active administrator can upload client files');
select extensions.ok(not pg_temp.try_storage_insert('swayphics-email-attachments','ci-admin/email.pdf'), 'administrator cannot directly upload email attachments');
select extensions.ok(not pg_temp.try_storage_insert('swayphics-budget-receipts','ci-admin/budget.pdf'), 'team-member administrator cannot upload owner-only budget receipts');
select extensions.ok(not pg_temp.try_storage_insert('swayphics-payment-proofs','ci-admin/proof.pdf'), 'administrator cannot directly upload payment proofs');
select extensions.ok(not pg_temp.try_storage_insert('swayphics-payment-receipts','ci-admin/receipt.pdf'), 'administrator cannot directly upload payment receipts');
select extensions.ok(pg_temp.try_storage_delete('swayphics-client-files','clients/ci-client.pdf'), 'active administrator can delete client files');
reset role;

-- Active owner: owner-only budget receipts plus administrator read access.
set local role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
select extensions.ok((select count(*)=1 from public.storage_access_control_objects where bucket_id='swayphics-budget-receipts'), 'active owner can read budget receipts');
select extensions.ok((select count(*)=1 from public.storage_access_control_objects where bucket_id='swayphics-client-files'), 'active owner can read client files');
select extensions.ok((select count(*)=1 from public.storage_access_control_objects where bucket_id='swayphics-email-attachments'), 'active owner can read email attachments');
select extensions.ok(pg_temp.try_storage_insert('swayphics-budget-receipts','ci-owner/upload.pdf'), 'active owner can upload budget receipt files');
select extensions.ok(pg_temp.try_storage_delete('swayphics-budget-receipts','expenses/ci-budget.pdf'), 'active owner can delete budget receipt files');
reset role;

-- Inactive administrators lose policy-based access.
set local role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-client-files'), 'inactive administrator cannot read client files');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-email-attachments'), 'inactive administrator cannot read email attachments');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='swayphics-budget-receipts'), 'inactive administrator cannot read budget receipts');
reset role;

-- Portfolio metadata access is narrower than public object download.
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select extensions.ok((select count(*)=1 from public.storage_access_control_objects where bucket_id='portfolio' and name='projects/ci-visible.jpg'), 'designated uploader can view projects metadata');
select extensions.ok((select count(*)=0 from public.storage_access_control_objects where bucket_id='portfolio' and name='archive/ci-not-public-by-policy.jpg'), 'designated uploader cannot view metadata outside projects prefix');
select extensions.ok(pg_temp.try_storage_insert('portfolio','projects/ci-upload.jpg'), 'designated uploader can upload projects media');
select extensions.ok(not pg_temp.try_storage_insert('portfolio','archive/ci-upload-denied.jpg'), 'designated uploader cannot upload outside projects prefix');
reset role;

-- Service role is the intended server-side route for payment documents.
set local role service_role;
select extensions.ok(pg_temp.try_storage_insert('swayphics-payment-proofs','ci-server/proof.pdf'), 'service role can insert payment proof object');
select extensions.ok(pg_temp.try_storage_insert('swayphics-payment-receipts','ci-server/receipt.pdf'), 'service role can insert payment receipt object');
reset role;

select * from extensions.finish();
rollback;
