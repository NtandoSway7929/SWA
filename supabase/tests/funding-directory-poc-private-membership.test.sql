-- Private-schema membership authorization POC tests.
-- Run after funding-directory-poc-private-membership-baseline.sql.
begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(26);

select ok(
  has_schema_privilege('service_role', 'funding_membership_private_poc', 'USAGE'),
  'service role can use the private membership schema'
);
select ok(
  has_table_privilege('service_role', 'funding_membership_private_poc.memberships', 'SELECT'),
  'service role can read private membership records'
);
select ok(
  not has_schema_privilege('anon', 'funding_membership_private_poc', 'USAGE'),
  'anonymous role cannot use the private membership schema'
);
select ok(
  not has_schema_privilege('authenticated', 'funding_membership_private_poc', 'USAGE'),
  'authenticated role cannot use the private membership schema'
);
select ok(
  not has_table_privilege('anon', 'funding_membership_private_poc.memberships', 'SELECT'),
  'anonymous role cannot read private membership records'
);
select ok(
  not has_table_privilege('authenticated', 'funding_membership_private_poc.memberships', 'SELECT'),
  'authenticated role cannot read private membership records'
);
select ok(
  (select c.relrowsecurity from pg_class c
   where c.oid = 'funding_membership_private_poc.memberships'::regclass),
  'private membership table has RLS enabled'
);
select ok(
  not (select p.prosecdef from pg_proc p
       where p.oid = 'public.funding_directory_authorize_poc(uuid,text)'::regprocedure),
  'authorization RPC is SECURITY INVOKER'
);
select ok(
  exists (
    select 1 from pg_proc p
    where p.oid = 'public.funding_directory_authorize_poc(uuid,text)'::regprocedure
      and coalesce(array_to_string(p.proconfig, ','), '') like '%search_path=%'
      and coalesce(array_to_string(p.proconfig, ','), '') like '%""%'
  ),
  'authorization RPC has an explicitly empty search_path'
);
select ok(
  has_function_privilege('service_role',
    'public.funding_directory_authorize_poc(uuid,text)', 'EXECUTE'),
  'service role can execute the narrow authorization RPC'
);
select ok(
  not has_function_privilege('anon',
    'public.funding_directory_authorize_poc(uuid,text)', 'EXECUTE'),
  'anonymous role cannot execute the authorization RPC'
);
select ok(
  not has_function_privilege('authenticated',
    'public.funding_directory_authorize_poc(uuid,text)', 'EXECUTE'),
  'authenticated role cannot execute the authorization RPC'
);
select ok(
  has_function_privilege('service_role',
    'public.funding_directory_test_set_membership_poc(uuid,text,boolean)', 'EXECUTE'),
  'service role can execute the local-only membership fixture helper'
);
select ok(
  not has_function_privilege('anon',
    'public.funding_directory_test_set_membership_poc(uuid,text,boolean)', 'EXECUTE'),
  'anonymous role cannot execute the local-only membership fixture helper'
);
select ok(
  not has_function_privilege('authenticated',
    'public.funding_directory_test_set_membership_poc(uuid,text,boolean)', 'EXECUTE'),
  'authenticated role cannot execute the local-only membership fixture helper'
);
select ok(
  has_function_privilege('service_role',
    'public.funding_directory_test_revoke_membership_poc(uuid,text)', 'EXECUTE'),
  'service role can execute the local-only revocation race helper'
);
select ok(
  not has_function_privilege('anon',
    'public.funding_directory_test_revoke_membership_poc(uuid,text)', 'EXECUTE'),
  'anonymous role cannot execute the local-only revocation race helper'
);
select ok(
  not has_function_privilege('authenticated',
    'public.funding_directory_test_revoke_membership_poc(uuid,text)', 'EXECUTE'),
  'authenticated role cannot execute the local-only revocation race helper'
);
select ok(
  has_function_privilege('service_role',
    'public.funding_directory_test_revoke_lock_held_poc()', 'EXECUTE'),
  'service role can execute the local-only revocation lock probe'
);
select ok(
  not has_function_privilege('anon',
    'public.funding_directory_test_revoke_lock_held_poc()', 'EXECUTE'),
  'anonymous role cannot execute the local-only revocation lock probe'
);
select ok(
  not has_function_privilege('authenticated',
    'public.funding_directory_test_revoke_lock_held_poc()', 'EXECUTE'),
  'authenticated role cannot execute the local-only revocation lock probe'
);

set local role service_role;
select is(
  public.funding_directory_authorize_poc(
    '41000000-0000-4000-8000-000000000001', 'editor'
  ),
  true,
  'active administrator with active editor membership is authorized'
);
select is(
  public.funding_directory_authorize_poc(
    '41000000-0000-4000-8000-000000000001', 'publisher'
  ),
  false,
  'inactive feature membership is denied'
);
select is(
  public.funding_directory_authorize_poc(
    '41000000-0000-4000-8000-000000000002', 'editor'
  ),
  false,
  'feature member without active administrator status is denied'
);
select is(
  public.funding_directory_authorize_poc(
    '41000000-0000-4000-8000-000000000003', 'editor'
  ),
  false,
  'inactive administrator is denied'
);
select is(
  public.funding_directory_authorize_poc(
    '41000000-0000-4000-8000-000000000001', 'owner'
  ),
  false,
  'unsupported permission is denied'
);
reset role;

select * from extensions.finish();
rollback;
