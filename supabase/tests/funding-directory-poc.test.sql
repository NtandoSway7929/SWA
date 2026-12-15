-- Disposable funding-directory read-model access tests.
-- Run only after funding-directory-poc-baseline.sql on a disposable local stack.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(18);

select ok(
  (select c.relrowsecurity from pg_class c
   where c.oid = 'funding_private.programmes'::regclass),
  'private programme source table has RLS enabled'
);
select ok(
  (select c.relrowsecurity from pg_class c
   where c.oid = 'public.funding_programmes_public'::regclass),
  'public read model has RLS enabled'
);

select ok(not has_schema_privilege('anon', 'funding_private', 'USAGE'),
  'anonymous role cannot use private schema');
select ok(not has_schema_privilege('authenticated', 'funding_private', 'USAGE'),
  'authenticated role cannot use private schema');
select ok(not has_table_privilege('anon', 'funding_private.programmes', 'SELECT'),
  'anonymous role has no SELECT privilege on private programme records');
select ok(not has_table_privilege('authenticated', 'funding_private.programmes', 'SELECT'),
  'authenticated role has no SELECT privilege on private programme records');

select ok(has_table_privilege('service_role', 'funding_private.programmes', 'SELECT'),
  'service role has the intended server-side access to private programme records');

select ok(has_table_privilege('anon', 'public.funding_programmes_public', 'SELECT'),
  'anonymous role has SELECT on public read model');
select ok(has_table_privilege('authenticated', 'public.funding_programmes_public', 'SELECT'),
  'authenticated role has SELECT on public read model');
select ok(not has_table_privilege('anon', 'public.funding_programmes_public', 'INSERT'),
  'anonymous role cannot insert into public read model');
select ok(not has_table_privilege('authenticated', 'public.funding_programmes_public', 'UPDATE'),
  'authenticated role cannot update public read model');
select ok(not has_table_privilege('authenticated', 'public.funding_programmes_public', 'DELETE'),
  'authenticated role cannot delete public read model');

set local role anon;
select is(
  (select count(*)::integer from public.funding_programmes_public),
  1,
  'anonymous visitor sees only the published programme'
);
select is(
  (select slug from public.funding_programmes_public limit 1),
  'synthetic-published',
  'anonymous visitor sees the published synthetic record'
);
reset role;

set local role authenticated;
select is(
  (select count(*)::integer from public.funding_programmes_public),
  1,
  'authenticated ordinary user sees only the published programme'
);
select is(
  (select slug from public.funding_programmes_public limit 1),
  'synthetic-published',
  'authenticated ordinary user sees the published synthetic record'
);
reset role;

select is(
  (select count(*)::integer from funding_private.programmes),
  2,
  'fixture retains both private source-of-truth records for the privileged test runner'
);
select is(
  (select count(*)::integer from public.funding_programmes_public
   where publication_status <> 'published'),
  1,
  'withdrawn record remains hidden by public RLS rather than being mistaken for published'
);

select * from extensions.finish();
rollback;
