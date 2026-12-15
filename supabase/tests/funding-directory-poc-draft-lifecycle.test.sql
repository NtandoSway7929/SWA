-- Draft creation, ownership, editing and submission tests.
-- Run only after the publisher and private-membership fixtures on a disposable local stack.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(25);

select ok(has_function_privilege('service_role',
  'funding_publisher_private.create_draft(uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb)', 'EXECUTE'),
  'trusted service role can create drafts');
select ok(has_function_privilege('service_role',
  'funding_publisher_private.update_draft(uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb)', 'EXECUTE'),
  'trusted service role can update drafts');
select ok(has_function_privilege('service_role',
  'funding_publisher_private.submit_revision(uuid,uuid)', 'EXECUTE'),
  'trusted service role can submit revisions');
select ok(has_function_privilege('service_role',
  'public.funding_directory_create_draft_poc(uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb)', 'EXECUTE'),
  'trusted service role can call the narrow draft entry point');
select ok(not has_function_privilege('anon',
  'public.funding_directory_create_draft_poc(uuid,uuid,text,text,text,text,text,text[],text,text,timestamptz,text,jsonb)', 'EXECUTE'),
  'anonymous role cannot create drafts');
select ok(not has_function_privilege('authenticated',
  'public.funding_directory_submit_revision_poc(uuid,uuid)', 'EXECUTE'),
  'authenticated browser role cannot submit revisions');

set local role service_role;

select throws_ok(
  $$select public.funding_directory_create_draft_poc(
    '20000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000005',
    'Synthetic Funder','https://example.invalid','No Grant Draft','Private test.',
    'grant',array['national'],'unconfirmed','https://example.invalid/no-grant',
    now(),'private','{}'::jsonb
  )$$,
  '42501',
  'Editor is not active',
  'administrator without active editor membership cannot create a draft'
);

select throws_ok(
  $$select public.funding_directory_create_draft_poc(
    '20000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000006',
    'Synthetic Funder','https://example.invalid','Inactive Admin Draft','Private test.',
    'grant',array['national'],'unconfirmed','https://example.invalid/inactive',
    now(),'private','{}'::jsonb
  )$$,
  '42501',
  'Editor is not an active administrator',
  'inactive administrator cannot create a draft'
);

select ok(
  public.funding_directory_create_draft_poc(
    '20000000-0000-4000-8000-000000000004',
    '10000000-0000-4000-8000-000000000001',
    'Synthetic Funder','https://example.invalid','Synthetic Draft v1','Original private draft summary.',
    'grant',array['national'],'unconfirmed','https://example.invalid/draft-v1',
    now(),'PRIVATE DRAFT NOTES','{"source":"synthetic"}'::jsonb
  ) is not null,
  'active editor can create a draft'
);

select is(
  (select status from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  'draft',
  'new revision begins in draft state'
);
select is(
  (select revision_number from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  1,
  'first draft receives revision number one'
);
select is(
  (select submitted_by from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  '10000000-0000-4000-8000-000000000001'::uuid,
  'draft records the trusted editor identity'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  0,
  'private draft is absent from the public read model'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where programme_id = '20000000-0000-4000-8000-000000000004'
     and action = 'draft_created'
     and actor_id = '10000000-0000-4000-8000-000000000001'),
  1,
  'draft creation appends exactly one audit event'
);

select is(
  public.funding_directory_update_draft_poc(
    (select id from funding_publisher_private.programme_revisions
     where programme_id = '20000000-0000-4000-8000-000000000004'),
    '10000000-0000-4000-8000-000000000001',
    'Synthetic Funder','https://example.invalid','Synthetic Draft v1 revised',
    'Updated summary after editorial review.','grant',array['national','gauteng'],
    'unconfirmed','https://example.invalid/draft-v1-revised',
    now(),'PRIVATE DRAFT NOTES UPDATED','{"source":"synthetic","revision":2}'::jsonb
  ),
  (select id from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  'owner can update their own draft'
);
select is(
  (select programme_name from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  'Synthetic Draft v1 revised',
  'draft update changes private revision content'
);

select throws_ok(
  $$select public.funding_directory_update_draft_poc(
    (select id from funding_publisher_private.programme_revisions
     where programme_id = '20000000-0000-4000-8000-000000000004'),
    '10000000-0000-4000-8000-000000000002',
    'Synthetic Funder','https://example.invalid','Attempted takeover','No.',
    'grant',array['national'],'unconfirmed','https://example.invalid/takeover',
    now(),'private','{}'::jsonb
  )$$,
  '42501',
  'Only the submitting editor can edit this draft',
  'a different administrator cannot edit another editor draft'
);

select is(
  public.funding_directory_submit_revision_poc(
    (select id from funding_publisher_private.programme_revisions
     where programme_id = '20000000-0000-4000-8000-000000000004'),
    '10000000-0000-4000-8000-000000000001'
  ),
  (select id from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  'draft owner can submit the current revision'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  'pending_review',
  'submission transitions the revision to pending review'
);
select ok(
  (select submitted_at is not null from funding_publisher_private.programme_revisions
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  'submission timestamp is recorded'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where programme_id = '20000000-0000-4000-8000-000000000004'
     and action = 'submitted'
     and actor_id = '10000000-0000-4000-8000-000000000001'),
  1,
  'submission appends exactly one audit event'
);
select throws_ok(
  $$select public.funding_directory_update_draft_poc(
    (select id from funding_publisher_private.programme_revisions
     where programme_id = '20000000-0000-4000-8000-000000000004'),
    '10000000-0000-4000-8000-000000000001',
    'Synthetic Funder','https://example.invalid','Mutated Submitted Revision','No.',
    'grant',array['national'],'unconfirmed','https://example.invalid/mutated',
    now(),'private','{}'::jsonb
  )$$,
  'P0001',
  'Only draft revisions can be edited',
  'submitted revision is frozen against further edits'
);
select throws_ok(
  $$select public.funding_directory_submit_revision_poc(
    (select id from funding_publisher_private.programme_revisions
     where programme_id = '20000000-0000-4000-8000-000000000004'),
    '10000000-0000-4000-8000-000000000001'
  )$$,
  'P0001',
  'Only draft revisions can be submitted',
  'duplicate submission is rejected'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000004'),
  0,
  'submitted revision remains private until publisher approval'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where programme_id = '20000000-0000-4000-8000-000000000004'
     and action in ('draft_created','draft_updated','submitted')),
  3,
  'create, edit and submit are each audited once'
);

reset role;
select * from extensions.finish();
rollback;
