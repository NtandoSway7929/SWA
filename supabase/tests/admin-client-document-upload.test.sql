-- Administrator client-document ownership, private Storage and MIME-limit tests.
-- The workflow applies the exact SQL block from swayphics-dashboard-upgrades.sql
-- to a disposable local Supabase stack before executing this file.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(25);

select extensions.has_table(
    'public',
    'client_documents',
    'the administrator client-document table exists'
);

select extensions.ok(
    (select relrowsecurity
       from pg_class
      where oid = 'public.client_documents'::regclass),
    'client documents have row-level security enabled'
);

select extensions.ok(
    has_table_privilege('authenticated', 'public.client_documents', 'SELECT')
    and has_table_privilege('authenticated', 'public.client_documents', 'INSERT')
    and has_table_privilege('authenticated', 'public.client_documents', 'UPDATE')
    and has_table_privilege('authenticated', 'public.client_documents', 'DELETE'),
    'authenticated administrators have the required document table privileges'
);

select extensions.ok(
    not has_table_privilege('anon', 'public.client_documents', 'SELECT')
    and not has_table_privilege('anon', 'public.client_documents', 'INSERT')
    and not has_table_privilege('anon', 'public.client_documents', 'UPDATE')
    and not has_table_privilege('anon', 'public.client_documents', 'DELETE'),
    'anonymous users have no document table privileges'
);

select extensions.ok(
    exists (
        select 1
          from pg_trigger
         where tgrelid = 'public.client_documents'::regclass
           and tgname = 'enforce_client_document_ownership'
           and not tgisinternal
    ),
    'client-document ownership is enforced by a database trigger'
);

select extensions.ok(
    not has_function_privilege('anon', 'public.enforce_client_document_ownership()', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.enforce_client_document_ownership()', 'EXECUTE'),
    'the SECURITY DEFINER trigger function cannot be called directly by API roles'
);

select extensions.ok(
    exists (
        select 1
          from pg_policies
         where schemaname = 'public'
           and tablename = 'client_documents'
           and policyname = 'Swayphics admins can manage client documents'
           and cmd = 'ALL'
           and 'authenticated' = any(roles)
           and coalesce(qual, '') ilike '%is_swayphics_admin%'
           and coalesce(with_check, '') ilike '%is_swayphics_admin%'
    ),
    'client documents are readable and writable only through the administrator policy'
);

select extensions.ok(
    (select public = false
       from storage.buckets
      where id = 'swayphics-client-files'),
    'the client-document Storage bucket is private'
);

select extensions.ok(
    (select file_size_limit = 20971520
       from storage.buckets
      where id = 'swayphics-client-files'),
    'the client-document Storage bucket has a 20 MB server-side object limit'
);

select extensions.ok(
    (
        array[
            'application/pdf',
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/zip',
            'application/x-zip-compressed'
        ]::text[]
        <@
        (select allowed_mime_types
           from storage.buckets
          where id = 'swayphics-client-files')
    ),
    'the bucket allow-list includes preview formats and onboarding DOC, DOCX and ZIP formats'
);

select extensions.ok(
    (select relrowsecurity
       from pg_class
      where oid = 'storage.objects'::regclass),
    'Storage object access is protected by row-level security'
);

select extensions.ok(
    exists (
        select 1
          from pg_policies
         where schemaname = 'storage'
           and tablename = 'objects'
           and policyname = 'Swayphics admins can read client files'
           and cmd = 'SELECT'
           and 'authenticated' = any(roles)
           and coalesce(qual, '') ilike '%swayphics-client-files%'
           and coalesce(qual, '') ilike '%is_swayphics_admin%'
    ),
    'only administrators can read objects in the private client bucket'
);

select extensions.ok(
    exists (
        select 1
          from pg_policies
         where schemaname = 'storage'
           and tablename = 'objects'
           and policyname = 'Swayphics admins can upload client files'
           and cmd = 'INSERT'
           and 'authenticated' = any(roles)
           and coalesce(with_check, '') ilike '%swayphics-client-files%'
           and coalesce(with_check, '') ilike '%is_swayphics_admin%'
    ),
    'only administrators can upload objects in the private client bucket'
);

select extensions.ok(
    exists (
        select 1
          from pg_policies
         where schemaname = 'storage'
           and tablename = 'objects'
           and policyname = 'Swayphics admins can update client files'
           and cmd = 'UPDATE'
           and 'authenticated' = any(roles)
           and coalesce(qual, '') ilike '%swayphics-client-files%'
           and coalesce(qual, '') ilike '%is_swayphics_admin%'
           and coalesce(with_check, '') ilike '%swayphics-client-files%'
           and coalesce(with_check, '') ilike '%is_swayphics_admin%'
    ),
    'only administrators can update objects in the private client bucket'
);

select extensions.ok(
    exists (
        select 1
          from pg_policies
         where schemaname = 'storage'
           and tablename = 'objects'
           and policyname = 'Swayphics admins can delete client files'
           and cmd = 'DELETE'
           and 'authenticated' = any(roles)
           and coalesce(qual, '') ilike '%swayphics-client-files%'
           and coalesce(qual, '') ilike '%is_swayphics_admin%'
    ),
    'only administrators can delete objects in the private client bucket'
);

insert into public.clients (id)
values
    ('11111111-1111-4111-8111-111111111111'),
    ('22222222-2222-4222-8222-222222222222');

insert into public.client_projects (id, client_id)
values
    ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111'),
    ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222');

insert into public.admin_users (user_id)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

select extensions.lives_ok(
    $$
        insert into public.client_documents (
            id, client_id, project_id, file_name, storage_path,
            mime_type, size_bytes, uploaded_by
        )
        values (
            '55555555-5555-4555-8555-555555555555',
            '11111111-1111-4111-8111-111111111111',
            '33333333-3333-4333-8333-333333333333',
            'proposal.pdf',
            '11111111-1111-4111-8111-111111111111/proposal.pdf',
            'application/pdf',
            123,
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    'an administrator can save a document under the selected client and owned project'
);

select extensions.ok(
    exists (
        select 1
          from public.client_documents
         where id = '55555555-5555-4555-8555-555555555555'
           and client_id = '11111111-1111-4111-8111-111111111111'
           and project_id = '33333333-3333-4333-8333-333333333333'
    ),
    'the valid document row retains the selected client and project'
);

select extensions.throws_ok(
    $$
        insert into public.client_documents (
            client_id, project_id, file_name, storage_path, mime_type, size_bytes
        )
        values (
            '11111111-1111-4111-8111-111111111111',
            '44444444-4444-4444-8444-444444444444',
            'wrong-project.pdf',
            '11111111-1111-4111-8111-111111111111/wrong-project.pdf',
            'application/pdf',
            123
        )
    $$,
    'P0001',
    'Project does not belong to the selected client',
    'the database rejects a project owned by another client'
);

select extensions.throws_ok(
    $$
        insert into public.client_documents (
            client_id, project_id, file_name, storage_path, mime_type, size_bytes
        )
        values (
            '11111111-1111-4111-8111-111111111111',
            '33333333-3333-4333-8333-333333333333',
            'forged.pdf',
            '22222222-2222-4222-8222-222222222222/forged.pdf',
            'application/pdf',
            123
        )
    $$,
    'P0001',
    'Invalid client document storage path',
    'the database rejects a Storage path rooted under another client'
);

select extensions.throws_ok(
    $$
        insert into public.client_documents (
            client_id, project_id, file_name, storage_path, mime_type, size_bytes
        )
        values (
            '11111111-1111-4111-8111-111111111111',
            '33333333-3333-4333-8333-333333333333',
            'nested.pdf',
            '11111111-1111-4111-8111-111111111111/subfolder/nested.pdf',
            'application/pdf',
            123
        )
    $$,
    'P0001',
    'Invalid client document storage path',
    'the database rejects nested Storage paths'
);

select extensions.throws_ok(
    $$
        insert into public.client_documents (
            client_id, project_id, file_name, storage_path, mime_type, size_bytes
        )
        values (
            '11111111-1111-4111-8111-111111111111',
            '33333333-3333-4333-8333-333333333333',
            'traversal.pdf',
            '11111111-1111-4111-8111-111111111111/report..pdf',
            'application/pdf',
            123
        )
    $$,
    'P0001',
    'Invalid client document storage path',
    'the database rejects traversal-like path segments'
);

select extensions.throws_ok(
    $$
        insert into public.client_documents (
            client_id, project_id, file_name, storage_path, mime_type, size_bytes
        )
        values (
            '11111111-1111-4111-8111-111111111111',
            '33333333-3333-4333-8333-333333333333',
            'backslash.pdf',
            '11111111-1111-4111-8111-111111111111/' || chr(92) || 'backslash.pdf',
            'application/pdf',
            123
        )
    $$,
    'P0001',
    'Invalid client document storage path',
    'the database rejects backslashes in Storage paths'
);

select extensions.throws_ok(
    $$
        update public.client_documents
           set project_id = '44444444-4444-4444-8444-444444444444'
         where id = '55555555-5555-4555-8555-555555555555'
    $$,
    'P0001',
    'Project does not belong to the selected client',
    'the database also enforces project ownership on document updates'
);

set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

select extensions.is(
    (select count(*)::integer from public.client_documents),
    0,
    'a signed-in non-administrator cannot read client documents'
);

select extensions.throws_ok(
    $$
        insert into public.client_documents (
            client_id, project_id, file_name, storage_path, mime_type, size_bytes
        )
        values (
            '22222222-2222-4222-8222-222222222222',
            '44444444-4444-4444-8444-444444444444',
            'blocked.pdf',
            '22222222-2222-4222-8222-222222222222/blocked.pdf',
            'application/pdf',
            123
        )
    $$,
    '42501',
    'new row violates row-level security policy for table "client_documents"',
    'a signed-in non-administrator cannot create document records'
);

reset role;

select * from extensions.finish();
rollback;
