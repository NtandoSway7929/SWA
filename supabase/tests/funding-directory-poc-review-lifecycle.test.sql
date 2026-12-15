-- Independent publisher rejection and change-request lifecycle tests.
-- Run only after publisher, membership and draft fixtures on a disposable local stack.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(35);

select ok((select prosecdef = false from pg_proc
  where oid = 'funding_publisher_private.review_revision(uuid,uuid,text,text)'::regprocedure),
  'review transaction uses SECURITY INVOKER');
select ok((select proconfig @> array['search_path=""'] from pg_proc
  where oid = 'funding_publisher_private.review_revision(uuid,uuid,text,text)'::regprocedure),
  'review transaction pins an empty search_path');
select ok(has_function_privilege('service_role',
  'funding_publisher_private.review_revision(uuid,uuid,text,text)', 'EXECUTE'),
  'trusted service role can execute the private review transaction');
select ok(not has_function_privilege('anon',
  'funding_publisher_private.review_revision(uuid,uuid,text,text)', 'EXECUTE'),
  'anonymous role cannot execute the private review transaction');
select ok(has_function_privilege('service_role',
  'public.funding_directory_review_revision_poc(uuid,uuid,text,text)', 'EXECUTE'),
  'trusted service role can call the narrow review entry point');
select ok(not has_function_privilege('anon',
  'public.funding_directory_review_revision_poc(uuid,uuid,text,text)', 'EXECUTE'),
  'anonymous role cannot call the review entry point');
select ok(not has_function_privilege('authenticated',
  'public.funding_directory_review_revision_poc(uuid,uuid,text,text)', 'EXECUTE'),
  'authenticated browser role cannot call the review entry point');

select ok(not has_table_privilege('service_role',
  'funding_publisher_private.review_decisions', 'UPDATE'),
  'even service_role cannot update an existing review decision');
select ok(not has_table_privilege('service_role',
  'funding_publisher_private.review_decisions', 'DELETE'),
  'even service_role cannot delete an existing review decision');
select ok(not has_table_privilege('service_role',
  'funding_publisher_private.publication_audit', 'UPDATE'),
  'even service_role cannot update an existing audit event');
select ok(not has_table_privilege('service_role',
  'funding_publisher_private.publication_audit', 'DELETE'),
  'even service_role cannot delete an existing audit event');

set local role service_role;

select is(
  public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000006',
    '10000000-0000-4000-8000-000000000002',
    'rejected',
    'The official source does not substantiate the stated grant amount.'
  ),
  '30000000-0000-4000-8000-000000000006'::uuid,
  'independent publisher can reject a pending revision'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000006'),
  'rejected',
  'rejection moves the revision to rejected state'
);
select is(
  (select decision from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000006'),
  'rejected',
  'rejection decision is recorded privately'
);
select is(
  (select reviewer_notes from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000006'),
  'The official source does not substantiate the stated grant amount.',
  'rejection reason is retained as a private reviewer note'
);
select is(
  (select reviewed_by from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000006'),
  '10000000-0000-4000-8000-000000000002'::uuid,
  'reviewer identity is recorded on the revision'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000006'
     and actor_id = '10000000-0000-4000-8000-000000000002'
     and action = 'rejected'),
  1,
  'rejection creates exactly one audit event'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000005'),
  0,
  'rejected programme is never exposed in the public read model'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000006',
    '10000000-0000-4000-8000-000000000002',
    'changes_requested','Duplicate decision attempt'
  )$$,
  'P0001',
  'Revision is not pending review',
  'a revision receives only one terminal review decision'
);

select is(
  public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000002',
    'changes_requested',
    'Clarify the province coverage and replace the unsupported programme link.'
  ),
  '30000000-0000-4000-8000-000000000007'::uuid,
  'independent publisher can request changes on a pending revision'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000007'),
  'changes_requested',
  'changes request moves the submitted revision to changes_requested'
);
select is(
  (select decision from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000007'),
  'changes_requested',
  'changes-requested decision is recorded privately'
);
select is(
  (select reviewer_notes from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000007'),
  'Clarify the province coverage and replace the unsupported programme link.',
  'changes-requested reason is retained privately'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000007'
     and action = 'changes_requested'),
  1,
  'change request creates exactly one audit event'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000006'),
  0,
  'changes-requested programme remains absent from the public read model'
);

select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000001',
    'rejected','Self-review must be denied.'
  )$$,
  '42501',
  'Submitter cannot review own revision',
  'submitter cannot review their own revision even when they also have publisher permission'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000008'),
  'pending_review',
  'failed self-review leaves the revision unchanged'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000009',
    '10000000-0000-4000-8000-000000000003',
    'rejected','Inactive administrator reviewer.'
  )$$,
  '42501',
  'Reviewer is not an active administrator',
  'inactive administrator cannot reject or request changes'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000010',
    '10000000-0000-4000-8000-000000000004',
    'rejected','Publisher grant is inactive.'
  )$$,
  '42501',
  'Reviewer is not an active publisher',
  'active administrator without publisher permission cannot review'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000002',
    'rejected','Submitting editor is inactive.'
  )$$,
  '42501',
  'Editor is not an active administrator',
  'revision from an inactive administrator cannot be reviewed'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    'rejected','Draft cannot be reviewed.'
  )$$,
  'P0001',
  'Revision is not pending review',
  'publisher cannot review a draft'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000008',
    '10000000-0000-4000-8000-000000000002',
    'rejected','   '
  )$$,
  '22023',
  'A non-empty private review reason is required',
  'blank reviewer reason is rejected'
);
select throws_ok(
  $$select public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000002',
    'rejected',repeat('x',1001)
  )$$,
  '22023',
  'Review reason must be no more than 1,000 characters',
  'reviewer reason is length limited'
);
select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'funding_programmes_publisher_poc'
      and column_name in ('reviewer_notes','reviewed_by','private_notes','source_evidence')
  ),
  'review notes and editorial evidence are absent from the public read model'
);
select is(
  (select count(*)::integer from funding_publisher_private.review_decisions
   where revision_id in (
     '30000000-0000-4000-8000-000000000006',
     '30000000-0000-4000-8000-000000000007'
   )),
  2,
  'rejection and change request each create exactly one immutable decision'
);

reset role;
select * from extensions.finish();
rollback;
