-- Controlled publisher workflow POC tests.
-- Run only after funding-directory-poc-publisher-baseline.sql on a disposable local stack.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(37);

select ok(
  (select c.relrowsecurity from pg_class c
   where c.oid = 'funding_publisher_private.programme_revisions'::regclass),
  'private revisions have RLS enabled'
);
select ok(
  (select c.relrowsecurity from pg_class c
   where c.oid = 'public.funding_programmes_publisher_poc'::regclass),
  'public read model has RLS enabled'
);
select ok(not has_schema_privilege('anon', 'funding_publisher_private', 'USAGE'),
  'anonymous role cannot use the private funding schema');
select ok(not has_schema_privilege('authenticated', 'funding_publisher_private', 'USAGE'),
  'ordinary authenticated role cannot use the private funding schema');
select ok(not has_table_privilege('anon', 'funding_publisher_private.programme_revisions', 'SELECT'),
  'anonymous role cannot read revisions');
select ok(not has_table_privilege('authenticated', 'funding_publisher_private.review_decisions', 'SELECT'),
  'ordinary authenticated role cannot read review decisions');
select ok(not has_function_privilege('anon',
  'funding_publisher_private.publish_revision(uuid,uuid,text)', 'EXECUTE'),
  'anonymous role cannot execute the publisher routine');
select ok(not has_function_privilege('authenticated',
  'funding_publisher_private.publish_revision(uuid,uuid,text)', 'EXECUTE'),
  'ordinary authenticated role cannot execute the publisher routine');
select ok(has_function_privilege('service_role',
  'funding_publisher_private.publish_revision(uuid,uuid,text)', 'EXECUTE'),
  'trusted service role can execute the publisher routine');

select ok(has_function_privilege('service_role',
  'public.funding_directory_publish_revision_poc(uuid,uuid,text)', 'EXECUTE'),
  'trusted service role can execute the public publisher entry point');
select ok(not has_function_privilege('anon',
  'public.funding_directory_publish_revision_poc(uuid,uuid,text)', 'EXECUTE'),
  'anonymous role cannot execute the public publisher entry point');
select ok(not has_function_privilege('authenticated',
  'public.funding_directory_publish_revision_poc(uuid,uuid,text)', 'EXECUTE'),
  'authenticated role cannot execute the public publisher entry point');

select ok(has_table_privilege('anon', 'public.funding_programmes_publisher_poc', 'SELECT'),
  'anonymous visitors can read the public read model');
select ok(has_table_privilege('authenticated', 'public.funding_programmes_publisher_poc', 'SELECT'),
  'ordinary authenticated visitors can read the public read model');
select ok(not has_table_privilege('anon', 'public.funding_programmes_publisher_poc', 'INSERT'),
  'anonymous visitors cannot write to the public read model');
select ok(not has_table_privilege('authenticated', 'public.funding_programmes_publisher_poc', 'UPDATE'),
  'ordinary authenticated visitors cannot update the public read model');

set local role anon;
select throws_ok(
  $$select funding_publisher_private.publish_revision(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'self approval attempt'
  )$$,
  '42501',
  'permission denied for schema funding_publisher_private',
  'anonymous database role cannot call the publishing routine'
);
reset role;

set local role service_role;

select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'self approval attempt'
  )$$,
  '42501',
  'Submitter cannot approve own revision',
  'submitter cannot approve their own revision even when they also have publisher membership'
);

select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  'pending_review',
  'failed self-approval leaves the revision pending'
);

select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000004',
    'inactive reviewer attempt'
  )$$,
  '42501',
  'Reviewer is not an active publisher',
  'inactive publisher cannot approve a revision'
);

select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    'draft approval attempt'
  )$$,
  'P0001',
  'Revision is not pending review',
  'publisher cannot approve a draft revision'
);

select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000003',
    'inactive administrator attempt'
  )$$,
  '42501',
  'Reviewer is not an active administrator',
  'publisher membership cannot override inactive administrator status'
);

select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000002',
    'submitter missing editor grant'
  )$$,
  '42501',
  'Submitting editor is not active',
  'active administrator without editor permission cannot submit a publishable revision'
);

select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000003'),
  'pending_review',
  'missing editor permission leaves revision unchanged'
);

select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000002',
    'inactive submitter attempt'
  )$$,
  '42501',
  'Submitting editor is not an active administrator',
  'inactive administrator cannot submit a publishable revision'
);

select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000004'),
  'pending_review',
  'inactive submitter leaves revision unchanged'
);

select is(
  public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    'Reviewed synthetic evidence and public fields.'
  ),
  '30000000-0000-4000-8000-000000000001'::uuid,
  'different active publisher can publish the pending revision'
);
select throws_ok(
  $$select public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    'duplicate publication attempt'
  )$$,
  'P0001',
  'Revision is not pending review',
  'repeated publication request is rejected after the first successful publication'
);

select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc),
  1,
  'exactly one approved programme is present in the public read model'
);

select is(
  (select programme_name from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000001'),
  'Synthetic Growth Grant',
  'approved public programme fields are copied to the read model'
);

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'funding_programmes_publisher_poc'
      and column_name in ('private_notes','source_evidence','reviewer_notes','internal_notes')
  ),
  'private editorial and reviewer fields are absent from the public schema'
);

select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  'published',
  'published revision is marked published'
);

select is(
  (select reviewed_by from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  '10000000-0000-4000-8000-000000000002'::uuid,
  'reviewer identity is recorded privately'
);

select is(
  (select count(*)::integer from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and decision = 'approved'),
  1,
  'one approval decision is recorded'
);

select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and actor_id = '10000000-0000-4000-8000-000000000002'
     and action = 'published'),
  1,
  'publication creates an audit event'
);

reset role;

set local role anon;
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc),
  1,
  'anonymous visitor sees the published programme only'
);
reset role;

set local role authenticated;
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc),
  1,
  'ordinary authenticated visitor sees the published programme only'
);
reset role;

select * from extensions.finish();
rollback;
