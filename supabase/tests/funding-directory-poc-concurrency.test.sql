-- Post-gateway concurrency assertions. Run only after the local concurrent publish test.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(8);

select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where programme_id = '20000000-0000-4000-8000-000000000001'
     and revision_id = '30000000-0000-4000-8000-000000000001'),
  1,
  'concurrent publication creates exactly one public programme row'
);

select is(
  (select count(*)::integer from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and decision = 'approved'),
  1,
  'concurrent publication creates exactly one approval decision'
);

select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000001'
     and action = 'published'),
  1,
  'concurrent publication creates exactly one audit event'
);
select is(
  (select count(*)::integer from public.funding_programmes_publisher_poc
   where revision_id = '30000000-0000-4000-8000-000000000005'),
  0,
  'revoked publisher cannot publish the second pending revision'
);
select is(
  (select status from funding_publisher_private.programme_revisions
   where id = '30000000-0000-4000-8000-000000000005'),
  'pending_review',
  'revocation race leaves the second revision pending review'
);
select is(
  (select count(*)::integer from funding_publisher_private.review_decisions
   where revision_id = '30000000-0000-4000-8000-000000000005'),
  0,
  'revocation race creates no approval decision'
);
select is(
  (select count(*)::integer from funding_publisher_private.publication_audit
   where revision_id = '30000000-0000-4000-8000-000000000005'),
  0,
  'revocation race creates no publication audit event'
);
select is(
  (select active from funding_membership_private_poc.memberships
   where user_id = (select actor_id from funding_publisher_private.publication_audit
                    where revision_id = '30000000-0000-4000-8000-000000000001'
                      and action = 'published')
     and permission = 'publisher'),
  false,
  'revocation transaction commits inactive publisher membership'
);

select * from extensions.finish();
rollback;
