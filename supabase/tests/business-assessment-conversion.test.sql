begin;
create extension if not exists pgtap with schema extensions;
select extensions.plan(69);
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aal', 'aal2')::text, true);
select extensions.throws_ok(
 $bof_null_action$ select public.convert_business_assessment_to_lead('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', null) $bof_null_action$,
 '22023', 'Choose a valid assessment conversion action.', 'a NULL conversion action is rejected'
);

insert into public.leads (id, business_name, contact_name, email, phone, source, status, notes)
values
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'Mismatch Lead A', 'A Contact', 'a@example.test', '0821111111', 'Manual', 'qualified', 'Do not change A'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'Mismatch Lead B', 'B Contact', 'b@example.test', '0822222222', 'Referral', 'contacted', 'Do not change B'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', 'Existing Match Co', 'Existing Contact', 'match@example.test', '0823333333', 'Manual CRM', 'qualified', 'Preserve this note'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4', 'Recovered Lead', 'Recovery Contact', 'recover@example.test', '0824444444', 'Referral', 'new', 'Existing recovery record');

insert into public.business_assessments (
 id, assessment_version, status, business_name, industry, business_profile,
 responses, findings, report, contact_requested, submission_key, lead_id
) values
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'bof-test-v1', 'contact_requested', 'Fresh Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1', null),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc2', 'bof-test-v1', 'converted', 'Mismatch Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'bof-test-v1', 'converted', 'Missing Enquiry Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd3', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc4', 'bof-test-v1', 'contact_requested', 'Recovered Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4', null),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc5', 'bof-test-v1', 'contact_requested', 'Existing Match Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd5', null),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc6', 'bof-test-v1', 'contact_requested', 'Respondent Typo Name', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd6', null),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc7', 'bof-test-v1', 'contact_requested', 'Late Match Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd7', null),
 ('cccccccc-cccc-4ccc-8ccc-ccccccccccc8', 'bof-test-v1', 'contact_requested', 'Rollback Co', 'Retail', '{}'::jsonb, '[]'::jsonb, '[]'::jsonb, '{}'::jsonb, true, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd8', null);

insert into public.website_enquiries (id, assessment_id, name, email, phone, business_name, status, converted_lead_id)
values
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'Fresh Contact', 'fresh@example.test', '0825555555', 'Fresh Co', 'new', null),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2', 'Mismatch Contact', 'a@example.test', '0821111111', 'Mismatch Co', 'converted', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4', 'Recovery Contact', 'recover@example.test', '0824444444', 'Recovered Co', 'converted', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc5', 'New Contact', 'match@example.test', '0823333333', 'Existing Match Co', 'new', null),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc6', 'Correction Contact', 'correction@example.test', '0826666666', 'Respondent Typo Name', 'new', null),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee7', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc7', 'Late Match Contact', 'late-match@example.test', '0827777777', 'Late Match Co', 'new', null),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee8', 'cccccccc-cccc-4ccc-8ccc-ccccccccccc8', 'Rollback Contact', 'rollback@example.test', '0828888888', 'Rollback Co', 'new', null);

create temporary table conversion_results (case_name text primary key, result jsonb);
insert into conversion_results select 'create', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'create_new', null, null, true, array[]::uuid[]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='create'), 'created', 'new conversion creates a CRM lead');
select extensions.ok((select result ->> 'lead_id' is not null from conversion_results where case_name='create'), 'new conversion returns a lead identifier');
select extensions.ok((select a.lead_id = e.converted_lead_id from public.business_assessments a join public.website_enquiries e on e.assessment_id=a.id where a.id='cccccccc-cccc-4ccc-8ccc-ccccccccccc1'), 'assessment and enquiry receive the same lead identifier');
select extensions.is((select l.source from public.leads l join conversion_results r on l.id=(r.result ->> 'lead_id')::uuid where r.case_name='create'), 'Business Opportunity Finder', 'new lead has the BOF source');
select extensions.is((select l.status from public.leads l join conversion_results r on l.id=(r.result ->> 'lead_id')::uuid where r.case_name='create'), 'new', 'new lead starts at the New stage');
select extensions.is((select l.assigned_to from public.leads l join conversion_results r on l.id=(r.result ->> 'lead_id')::uuid where r.case_name='create'), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, 'new lead is assigned to the converting administrator');
select extensions.is((select result ->> 'last_contacted_at' from conversion_results where case_name='create'), null::text, 'conversion does not fabricate a contacted timestamp');

insert into conversion_results select 'repeat', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'create_new', null, null, true, array[]::uuid[]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='repeat'), 'already_converted', 'repeated conversion is idempotent');
select extensions.is((select result ->> 'lead_id' from conversion_results where case_name='repeat'), (select result ->> 'lead_id' from conversion_results where case_name='create'), 'repeat conversion returns the original lead');

insert into conversion_results select 'mismatch', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2', 'create_new', null, null, true, array[]::uuid[]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='mismatch'), 'relationship_conflict', 'conflicting assessment and enquiry links are rejected');
select extensions.is((select lead_id from public.business_assessments where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc2'), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'::uuid, 'conflict does not overwrite assessment lead reference');
select extensions.is((select converted_lead_id from public.website_enquiries where assessment_id='cccccccc-cccc-4ccc-8ccc-ccccccccccc2'), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'::uuid, 'conflict does not overwrite enquiry lead reference');

insert into conversion_results select 'missing', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3', 'create_new', null, null, true, array[]::uuid[]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='missing'), 'relationship_conflict', 'assessment lead without its contact request is rejected');

insert into conversion_results select 'recovery', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4', 'create_new', null, null, true, array[]::uuid[]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='recovery'), 'already_converted', 'existing enquiry lead link is recognized');
select extensions.is((select lead_id from public.business_assessments where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc4'), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4'::uuid, 'existing enquiry link is reconciled onto assessment');

insert into conversion_results select 'link', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc5', 'link_existing', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', null, false
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='link'), 'linked_existing', 'administrator can explicitly link a matching existing lead');
select extensions.is((select lead_id from public.business_assessments where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc5'), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'::uuid, 'existing lead is linked to assessment');
select extensions.is((select converted_lead_id from public.website_enquiries where assessment_id='cccccccc-cccc-4ccc-8ccc-ccccccccccc5'), 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'::uuid, 'existing lead is linked to enquiry');
select extensions.is((select jsonb_build_object('business_name',business_name,'contact_name',contact_name,'email',email,'phone',phone,'source',source,'status',status,'notes',notes) from public.leads where id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'), '{"business_name":"Existing Match Co","contact_name":"Existing Contact","email":"match@example.test","phone":"0823333333","source":"Manual CRM","status":"qualified","notes":"Preserve this note"}'::jsonb, 'linking an existing lead preserves populated CRM fields');

insert into conversion_results select 'corrected_name', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc6', 'create_new', null, 'Corrected Name Ltd', true, array[]::uuid[]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='corrected_name'), 'created', 'administrator correction is accepted when creating a new lead');
select extensions.is((select l.business_name from public.leads l join conversion_results r on l.id=(r.result ->> 'lead_id')::uuid where r.case_name='corrected_name'), 'Corrected Name Ltd', 'verified corrected name takes precedence in the CRM');
select extensions.ok((select position('Respondent Typo Name' in l.notes) > 0 from public.leads l join conversion_results r on l.id=(r.result ->> 'lead_id')::uuid where r.case_name='corrected_name'), 'original respondent-provided name is retained in lead notes');


-- A match created after preview invalidates the administrator's empty match snapshot.
create temporary table stale_preview (result jsonb);
insert into stale_preview select public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc7', 'preview'
);
insert into public.leads (id, business_name, contact_name, email, phone, source, status, notes)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5', 'Late Match Co', 'Late Match Contact', 'late-match@example.test', '0827777777', 'Manual', 'new', 'Created after preview');
insert into conversion_results select 'stale_snapshot', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc7', 'create_new', null, null, true,
 (select array(select jsonb_array_elements_text(result -> 'match_ids')::uuid) from stale_preview)
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='stale_snapshot'), 'review_required', 'a newly appeared match invalidates the stale preview');
select extensions.is((select lead_id from public.business_assessments where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc7'), null::uuid, 'stale review cannot create or link a lead');
select extensions.ok((select (result -> 'match_ids') @> jsonb_build_array('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5'::uuid) from conversion_results where case_name='stale_snapshot'), 'stale-review response returns the refreshed match identifiers');
insert into conversion_results select 'reviewed_separate', public.convert_business_assessment_to_lead(
 'cccccccc-cccc-4ccc-8ccc-ccccccccccc7', 'create_new', null, null, true,
 array['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5'::uuid]
);
select extensions.is((select result ->> 'status' from conversion_results where case_name='reviewed_separate'), 'created', 'a separately reviewed and explicitly confirmed match set permits creation');


-- Inject a failure after the CRM lead and assessment update to verify transaction atomicity.
create or replace function public.bof_test_fail_enquiry_conversion()
returns trigger
language plpgsql
as $$
begin
    raise exception 'forced BOF enquiry update failure';
end;
$$;
create trigger bof_test_fail_enquiry_conversion
before update of converted_lead_id on public.website_enquiries
for each row
when (old.converted_lead_id is null and new.converted_lead_id is not null)
execute function public.bof_test_fail_enquiry_conversion();

create temporary table rollback_probe (caught boolean not null);
do $$
begin
    perform public.convert_business_assessment_to_lead(
        'cccccccc-cccc-4ccc-8ccc-ccccccccccc8', 'create_new', null, null, true, array[]::uuid[]
    );
    insert into rollback_probe values (false);
exception when others then
    insert into rollback_probe values (sqlerrm = 'forced BOF enquiry update failure');
end;
$$;
select extensions.is((select caught from rollback_probe), true, 'injected downstream failure is raised and caught');
select extensions.is((select count(*) from public.leads where email='rollback@example.test'), 0::bigint, 'failed conversion rolls back the newly inserted CRM lead');
select extensions.is((select lead_id from public.business_assessments where id='cccccccc-cccc-4ccc-8ccc-ccccccccccc8'), null::uuid, 'failed conversion rolls back the assessment relationship');
select extensions.is((select converted_lead_id from public.website_enquiries where assessment_id='cccccccc-cccc-4ccc-8ccc-ccccccccccc8'), null::uuid, 'failed conversion rolls back the enquiry relationship');

drop trigger bof_test_fail_enquiry_conversion on public.website_enquiries;
drop function public.bof_test_fail_enquiry_conversion();

-- Verify the candidate RPC has one unambiguous, least-privilege signature.
select extensions.ok(
    has_function_privilege(
        'authenticated',
        'public.convert_business_assessment_to_lead(uuid, text, uuid, text, boolean, uuid[])',
        'EXECUTE'
    ),
    'authenticated administrators can execute the conversion RPC'
);
select extensions.ok(
    not has_function_privilege(
        'anon',
        'public.convert_business_assessment_to_lead(uuid, text, uuid, text, boolean, uuid[])',
        'EXECUTE'
    ),
    'anonymous users cannot execute the conversion RPC'
);
select extensions.is(
    (select count(*)::integer from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'convert_business_assessment_to_lead'),
    1,
    'the old RPC overload is removed and only one signature remains'
);
select extensions.ok(
    (select p.prosecdef
       and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
       from pg_catalog.pg_proc p
       join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'convert_business_assessment_to_lead'),
    'the conversion RPC is SECURITY DEFINER with an empty search_path'
);


-- Verify the production administrator allowlist semantics in the disposable fixture.
select extensions.ok(public.is_swayphics_admin(), 'active owner is recognized as an administrator');
select extensions.ok(public.is_swayphics_owner(), 'active owner is recognized as the owner');
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', 'aal', 'aal2')::text, true);
select extensions.ok(public.is_swayphics_admin(), 'active team member is recognized as an administrator');
select extensions.ok(not public.is_swayphics_owner(), 'active team member is not recognized as the owner');
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaac', 'aal', 'aal2')::text, true);
select extensions.ok(not public.is_swayphics_admin(), 'inactive owner is denied administrator status');
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aal', 'aal1')::text, true);
select extensions.ok(not public.is_swayphics_admin(), 'an AAL1 owner session is not an administrator');
select extensions.ok(not public.is_swayphics_owner(), 'an AAL1 owner session is not an owner');
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aal', 'aal2')::text, true);

select extensions.ok(
 (select p.prosecdef
    and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='is_swayphics_admin'),
 'administrator allowlist helper is SECURITY DEFINER with an empty search_path'
);

select extensions.ok(
 (select p.prosecdef
    and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='is_swayphics_owner'),
 'owner allowlist helper is SECURITY DEFINER with an empty search_path'
);

-- Verify admin_users RLS separates administrator visibility from owner management.
select extensions.ok(
 exists (select 1 from pg_catalog.pg_policies
  where schemaname='public' and tablename='admin_users'
    and policyname='Swayphics admins can view admin users'
    and cmd='SELECT' and qual like '%is_swayphics_admin%'),
 'admin_users SELECT policy is limited to active administrators'
);
select extensions.ok(
 exists (select 1 from pg_catalog.pg_policies
  where schemaname='public' and tablename='admin_users'
    and policyname='Swayphics owners can create admin users'
    and cmd='INSERT' and with_check like '%is_swayphics_owner%'),
 'admin_users INSERT policy is owner-only'
);
select extensions.ok(
 exists (select 1 from pg_catalog.pg_policies
  where schemaname='public' and tablename='admin_users'
    and policyname='Swayphics owners can update admin users'
    and cmd='UPDATE' and qual like '%is_swayphics_owner%'
    and with_check like '%is_swayphics_owner%'),
 'admin_users UPDATE policy is owner-only for existing and new row values'
);
select extensions.ok(
 exists (select 1 from pg_catalog.pg_policies
  where schemaname='public' and tablename='admin_users'
    and policyname='Swayphics owners can delete admin users'
    and cmd='DELETE' and qual like '%is_swayphics_owner%'),
 'admin_users DELETE policy is owner-only'
);


-- Exercise the admin_users RLS boundary as real authenticated sessions.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aal', 'aal2')::text, true);
select extensions.lives_ok(
 $bof$ insert into public.admin_users (user_id, full_name, role, active)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaad', 'Owner-created QA Admin', 'team_member', true) $bof$,
 'an active owner can create an administrator allowlist row'
);
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaab', 'aal', 'aal2')::text, true);
select extensions.is(
 (select count(*)::integer from public.admin_users),
 4,
 'an active team administrator can read the admin allowlist'
);
select extensions.throws_ok(
 $bof$ insert into public.admin_users (user_id, full_name, role, active)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaae', 'Unauthorized QA Admin', 'owner', true) $bof$,
 '42501',
 'new row violates row-level security policy for table "admin_users"',
 'an active team administrator cannot create or promote administrator accounts'
);
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', jsonb_build_object('sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aal', 'aal1')::text, true);
select extensions.is(
 (select count(*)::integer from public.admin_users),
 0,
 'an AAL1 owner session cannot read the administrator allowlist'
);
select extensions.throws_ok(
 $bof$ insert into public.admin_users (user_id, full_name, role, active)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaf', 'AAL1 QA Admin', 'team_member', true) $bof$,
 '42501',
 'new row violates row-level security policy for table "admin_users"',
 'an AAL1 owner session cannot create administrator accounts'
);
reset role;

-- The public assessment endpoint's rate-limit state is server-only and its
-- bucket increment must reject malformed arguments before touching the table.
select extensions.ok(
    (select relrowsecurity
       from pg_catalog.pg_class
      where oid = 'public.business_assessment_rate_limits'::regclass),
    'the rate-limit bucket table has row-level security enabled'
);

select extensions.ok(
    not has_table_privilege('anon', 'public.business_assessment_rate_limits', 'SELECT')
    and not has_table_privilege('anon', 'public.business_assessment_rate_limits', 'INSERT')
    and not has_table_privilege('authenticated', 'public.business_assessment_rate_limits', 'SELECT')
    and not has_table_privilege('authenticated', 'public.business_assessment_rate_limits', 'INSERT'),
    'anonymous and authenticated browser roles cannot inspect or write rate-limit buckets'
);

select extensions.ok(
    has_table_privilege('service_role', 'public.business_assessment_rate_limits', 'SELECT')
    and has_table_privilege('service_role', 'public.business_assessment_rate_limits', 'INSERT')
    and has_table_privilege('service_role', 'public.business_assessment_rate_limits', 'UPDATE')
    and has_table_privilege('service_role', 'public.business_assessment_rate_limits', 'DELETE'),
    'the server-side service role has the bucket privileges required by the rate-limit RPC'
);

select extensions.ok(
    has_function_privilege(
        'service_role',
        'public.take_business_assessment_rate_limit(text,text,integer,integer)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'anon',
        'public.take_business_assessment_rate_limit(text,text,integer,integer)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'authenticated',
        'public.take_business_assessment_rate_limit(text,text,integer,integer)',
        'EXECUTE'
    ),
    'only service_role can execute the rate-limit RPC'
);

select extensions.ok(
    (select not p.prosecdef
        and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
       from pg_catalog.pg_proc as p
      where p.oid = 'public.take_business_assessment_rate_limit(text,text,integer,integer)'::regprocedure),
    'the rate-limit RPC remains SECURITY INVOKER with an empty search_path'
);

set local role service_role;

select extensions.throws_ok(
    $bof_rate_null_scope$ select * from public.take_business_assessment_rate_limit(
        null, repeat('a', 64), 10, 3600
    ) $bof_rate_null_scope$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects a NULL scope'
);

select extensions.throws_ok(
    $bof_rate_null_hash$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', null, 10, 3600
    ) $bof_rate_null_hash$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects a NULL identifier hash'
);

select extensions.throws_ok(
    $bof_rate_null_attempts$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', repeat('a', 64), null, 3600
    ) $bof_rate_null_attempts$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects NULL max-attempt values'
);

select extensions.throws_ok(
    $bof_rate_null_window$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', repeat('a', 64), 10, null
    ) $bof_rate_null_window$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects NULL rate-limit windows'
);

select extensions.throws_ok(
    $bof_rate_bad_scope$ select * from public.take_business_assessment_rate_limit(
        'unknown_scope', repeat('a', 64), 10, 3600
    ) $bof_rate_bad_scope$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects an unsupported scope'
);

select extensions.throws_ok(
    $bof_rate_bad_hash$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', 'not-a-valid-hash', 10, 3600
    ) $bof_rate_bad_hash$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects malformed HMAC identifier hashes'
);

select extensions.throws_ok(
    $bof_rate_bad_attempts$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', repeat('a', 64), 0, 3600
    ) $bof_rate_bad_attempts$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects max-attempt values outside 1–100'
);

select extensions.throws_ok(
    $bof_rate_short_window$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', repeat('a', 64), 10, 59
    ) $bof_rate_short_window$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects windows shorter than 60 seconds'
);

select extensions.throws_ok(
    $bof_rate_long_window$ select * from public.take_business_assessment_rate_limit(
        'assessment_ip', repeat('a', 64), 10, 604801
    ) $bof_rate_long_window$,
    '22023', 'Invalid rate limit parameters.',
    'the rate-limit RPC rejects windows longer than seven days'
);

-- A bucket is still active at day three for the maximum supported seven-day
-- window. Housekeeping must not delete it and reset its attempt counter.
insert into public.business_assessment_rate_limits
    (scope, identifier_hash, attempts, window_started_at)
values
    ('assessment_ip', repeat('b', 64), 2, pg_catalog.now() - interval '3 days'),
    ('assessment_ip', repeat('c', 64), 4, pg_catalog.now() - interval '9 days');

select * from public.take_business_assessment_rate_limit(
    'assessment_ip', repeat('b', 64), 10, 604800
);

select extensions.is(
    (select attempts from public.business_assessment_rate_limits
      where scope = 'assessment_ip' and identifier_hash = repeat('b', 64)),
    3,
    'a three-day-old seven-day bucket is preserved and incremented instead of reset'
);

select extensions.is(
    (select count(*)::integer from public.business_assessment_rate_limits
      where scope = 'assessment_ip' and identifier_hash = repeat('c', 64)),
    0,
    'housekeeping removes buckets only after the maximum supported window has expired'
);

reset role;

select * from extensions.finish();
rollback;
