-- Follow-up revisions and programme withdrawal tests.
-- Run after the publisher, private-membership and lifecycle fixtures on a disposable local stack.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(51);

select ok((select prosecdef = false from pg_proc
  where oid = 'funding_publisher_private.create_followup_revision(uuid,uuid)'::regprocedure),
  'follow-up revision transaction uses SECURITY INVOKER');
select ok((select proconfig @> array['search_path=""'] from pg_proc
  where oid = 'funding_publisher_private.create_followup_revision(uuid,uuid)'::regprocedure),
  'follow-up revision transaction pins an empty search_path');
select ok(has_function_privilege('service_role',
  'funding_publisher_private.create_followup_revision(uuid,uuid)', 'EXECUTE'),
  'trusted service role can execute private follow-up routine');
select ok(not has_function_privilege('anon',
  'funding_publisher_private.create_followup_revision(uuid,uuid)', 'EXECUTE'),
  'anonymous role cannot execute private follow-up routine');
select ok(has_function_privilege('service_role',
  'public.funding_directory_create_followup_revision_poc(uuid,uuid)', 'EXECUTE'),
  'trusted service role can execute follow-up entry point');
select ok(not has_function_privilege('anon',
  'public.funding_directory_create_followup_revision_poc(uuid,uuid)', 'EXECUTE'),
  'anonymous role cannot execute follow-up entry point');
select ok(not has_function_privilege('authenticated',
  'public.funding_directory_create_followup_revision_poc(uuid,uuid)', 'EXECUTE'),
  'authenticated browser role cannot execute follow-up entry point');
select ok(exists (
  select 1 from pg_constraint
  where conrelid = 'funding_publisher_private.programme_revisions'::regclass
    and contype = 'u'
    and pg_get_constraintdef(oid) ilike '%supersedes_revision_id%'
  ),
  'each reviewed revision can have at most one follow-up revision');

select ok((select prosecdef = false from pg_proc
  where oid = 'funding_publisher_private.withdraw_programme(uuid,uuid,text)'::regprocedure),
  'withdrawal transaction uses SECURITY INVOKER');
select ok((select proconfig @> array['search_path=""'] from pg_proc
  where oid = 'funding_publisher_private.withdraw_programme(uuid,uuid,text)'::regprocedure),
  'withdrawal transaction pins an empty search_path');
select ok(has_function_privilege('service_role',
  'funding_publisher_private.withdraw_programme(uuid,uuid,text)', 'EXECUTE'),
  'trusted service role can execute private withdrawal routine');
select ok(not has_function_privilege('anon',
  'funding_publisher_private.withdraw_programme(uuid,uuid,text)', 'EXECUTE'),
  'anonymous role cannot execute private withdrawal routine');
select ok(has_function_privilege('service_role',
  'public.funding_directory_withdraw_programme_poc(uuid,uuid,text)', 'EXECUTE'),
  'trusted service role can execute withdrawal entry point');
select ok(not has_function_privilege('anon',
  'public.funding_directory_withdraw_programme_poc(uuid,uuid,text)', 'EXECUTE'),
  'anonymous role cannot execute withdrawal entry point');
select ok(not has_function_privilege('authenticated',
  'public.funding_directory_withdraw_programme_poc(uuid,uuid,text)', 'EXECUTE'),
  'authenticated browser role cannot execute withdrawal entry point');

set local role service_role;

select is(
  public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000002',
    'changes_requested',
    'Clarify the programme geography and verify the replacement source link.'
  ),
  '30000000-0000-4000-8000-000000000007'::uuid,
  'publisher places first parent revision into changes-requested state'
);
select is(
  public.funding_directory_create_followup_revision_poc(
    '30000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000001'
  ) is not null,
  true,
  'original submitting editor can create a follow-up draft'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000007'),
  'changes_requested',
  'parent revision remains preserved in changes-requested state'
);
select is(
  (select decision from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000007'),
  'changes_requested',
  'original review decision remains unchanged'
);
select is(
  (select reviewer_notes from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000007'),
  'Clarify the programme geography and verify the replacement source link.',
  'original private reviewer reason remains preserved'
);
select is(
  (select count(*)::integer from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'),
  1,
  'exactly one follow-up revision is linked to the reviewed parent'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'),
  'draft',
  'follow-up revision begins in draft state'
);
select is(
  (select revision_number from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'),
  3,
  'follow-up uses the next programme revision number'
);
select is(
  (select submitted_by from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'),
  '10000000-0000-4000-8000-000000000001'::uuid,
  'follow-up retains the original submitting editor'
);
select is(
  (select programme_name from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'),
  'Synthetic Revision Changes Requested',
  'follow-up starts from the previous revision content for editing'
);
select is(
  (select private_notes from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'),
  'PRIVATE CHANGE REQUEST NOTE',
  'private editorial context is copied only into the private follow-up'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000006'),
  0,
  'follow-up draft and changes-requested parent remain outside public read model'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = (
     select id from funding_publisher_private.programme_revisions
     where supersedes_revision_id = '30000000-0000-4000-8000-000000000007'
   )
   and action = 'revision_created'
   and actor_id = '10000000-0000-4000-8000-000000000001'),
  1,
  'follow-up creation appends one audit event for the editor'
);
select throws_ok(
  $$select public.funding_directory_create_followup_revision_poc(
    '30000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000001'
  )$$,
  'P0001',
  'A follow-up revision already exists',
  'duplicate follow-up creation is rejected'
);
select throws_ok(
  $$select public.funding_directory_create_followup_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001'
  )$$,
  'P0001',
  'Parent revision is not awaiting changes',
  'editor cannot create a follow-up from a pending-review parent'
);
select throws_ok(
  $$select public.funding_directory_create_followup_revision_poc(
    '30000000-0000-4000-8000-000000000007',
    '10000000-0000-4000-8000-000000000002'
  )$$,
  '42501',
  'Only the original submitting editor can create this follow-up revision',
  'publisher cannot create a follow-up on behalf of the original editor'
);

select is(
  public.funding_directory_review_revision_poc(
    '30000000-0000-4000-8000-000000000013',
    '10000000-0000-4000-8000-000000000002',
    'changes_requested',
    'Provide a more specific programme eligibility statement.'
  ),
  '30000000-0000-4000-8000-000000000013'::uuid,
  'second parent revision also receives changes-requested decision'
);
select is(
  public.funding_directory_create_followup_revision_poc(
    '30000000-0000-4000-8000-000000000013',
    '10000000-0000-4000-8000-000000000001'
  ) is not null,
  true,
  'editor can create a separate follow-up for a second parent revision'
);
select is(
  (select revision_number from funding_publisher_private.programme_revisions
   where supersedes_revision_id = '30000000-0000-4000-8000-000000000013'),
  4,
  'separate follow-up uses the next unique programme revision number'
);

select is(
  public.funding_directory_publish_revision_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    'Approved synthetic programme before withdrawal test.'
  ),
  '30000000-0000-4000-8000-000000000001'::uuid,
  'pending revision is published before withdrawal tests'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000001'),
  1,
  'published programme is present before withdrawal'
);
select throws_ok(
  $$select public.funding_directory_withdraw_programme_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000004',
    'Publisher permission is inactive.'
  )$$,
  '42501',
  'Reviewer is not an active publisher',
  'active administrator without active publisher permission cannot withdraw a published programme'
);
select throws_ok(
  $$select public.funding_directory_withdraw_programme_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    '   '
  )$$,
  '22023',
  'A non-empty private withdrawal reason is required',
  'blank withdrawal reason is rejected'
);
select throws_ok(
  $$select public.funding_directory_withdraw_programme_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    repeat('x',1001)
  )$$,
  '22023',
  'Withdrawal reason must be no more than 1,000 characters',
  'withdrawal reason is length limited'
);
select is(
  public.funding_directory_withdraw_programme_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    ' The official funder confirmed this programme is discontinued. '
  ),
  '30000000-0000-4000-8000-000000000001'::uuid,
  'active publisher can withdraw a published programme'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  'withdrawn',
  'withdrawal marks the historical revision withdrawn'
);
select is(
  (select withdrawn_by from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  '10000000-0000-4000-8000-000000000002'::uuid,
  'withdrawal records publisher identity'
);
select ok(
  (select withdrawn_at is not null from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  'withdrawal timestamp is recorded'
);
select is(
  (select withdrawal_reason from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  'The official funder confirmed this programme is discontinued.',
  'private withdrawal reason is trimmed and preserved'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000001'),
  0,
  'withdrawn programme is removed from the public read model'
);
select is(
  (select count(*)::integer from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and decision = 'approved'),
  1,
  'original approval decision remains preserved after withdrawal'
);
select is(
  (select private_notes from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000001'),
  'PRIVATE REVISION NOTE - MUST NEVER BE PUBLIC',
  'private revision snapshot remains preserved after withdrawal'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and actor_id = '10000000-0000-4000-8000-000000000002'
     and action = 'withdrawn'),
  1,
  'withdrawal appends exactly one audit event'
);
select throws_ok(
  $$select public.funding_directory_withdraw_programme_poc(
    '30000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000002',
    'Repeated withdrawal must be rejected.'
  )$$,
  'P0001',
  'Only a published programme can be withdrawn',
  'repeated withdrawal is rejected without adding a second audit event'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and action = 'withdrawn'),
  1,
  'repeated withdrawal leaves exactly one audit event'
);
select throws_ok(
  $$select public.funding_directory_withdraw_programme_poc(
    '30000000-0000-4000-8000-000000000005',
    '10000000-0000-4000-8000-000000000002',
    'Cannot withdraw a revision that was never published.'
  )$$,
  'P0001',
  'Only a published programme can be withdrawn',
  'publisher cannot withdraw a pending-review revision'
);

reset role;
select * from extensions.finish();
rollback;
