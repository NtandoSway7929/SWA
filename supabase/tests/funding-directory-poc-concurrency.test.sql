-- Post-gateway concurrency assertions. Run only after the local concurrent publish test.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(3);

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

select * from extensions.finish();
rollback;
