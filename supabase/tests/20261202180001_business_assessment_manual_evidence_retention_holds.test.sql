-- Administrator-controlled manual-evidence retention hold RPC tests.
-- Run after the disposable assessment baseline and all evidence migrations.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(19);

select extensions.ok(
    has_function_privilege(
        'authenticated',
        'public.set_business_assessment_manual_evidence_retention_hold(uuid,timestamp with time zone,text)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'anon',
        'public.set_business_assessment_manual_evidence_retention_hold(uuid,timestamp with time zone,text)',
        'EXECUTE'
    ),
    'only authenticated users receive execute permission for setting a hold'
);

select extensions.ok(
    has_function_privilege(
        'authenticated',
        'public.release_business_assessment_manual_evidence_retention_hold(uuid,text)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'anon',
        'public.release_business_assessment_manual_evidence_retention_hold(uuid,text)',
        'EXECUTE'
    ),
    'only authenticated users receive execute permission for releasing a hold'
);

select extensions.ok(
    (
        select count(*) = 2
          from pg_proc
         where oid in (
             'public.set_business_assessment_manual_evidence_retention_hold(uuid,timestamp with time zone,text)'::regprocedure,
             'public.release_business_assessment_manual_evidence_retention_hold(uuid,text)'::regprocedure
         )
           and prosecdef
           and coalesce(proconfig, array[]::text[]) @> array['search_path=""']
    ),
    'both retention RPCs are SECURITY DEFINER functions with explicitly empty search_path values'
);

select extensions.ok(
    (select p.prosecdef
        and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']
       from pg_proc as p
      where p.oid = 'public.purge_expired_business_assessment_manual_evidence(integer)'::regprocedure)
    and has_function_privilege(
        'service_role',
        'public.purge_expired_business_assessment_manual_evidence(integer)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'authenticated',
        'public.purge_expired_business_assessment_manual_evidence(integer)',
        'EXECUTE'
    )
    and not has_function_privilege(
        'anon',
        'public.purge_expired_business_assessment_manual_evidence(integer)',
        'EXECUTE'
    ),
    'the purge function is SECURITY DEFINER with an empty search_path and is executable only by service_role'
);

select extensions.ok(
    pg_get_functiondef(
        'public.set_business_assessment_manual_evidence_retention_hold(uuid,timestamp with time zone,text)'::regprocedure
    ) ilike '%for update%',
    'setting a retention hold locks the evidence row before updating its retention state'
);

select extensions.ok(
    pg_get_functiondef(
        'public.purge_expired_business_assessment_manual_evidence(integer)'::regprocedure
    ) ilike '%for update skip locked%',
    'the batch purge skips evidence rows that are locked by a concurrent retention-hold operation'
);

insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'authenticated', 'authenticated', 'bof-retention-admin@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
),
(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'authenticated', 'authenticated', 'bof-retention-nonadmin@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
);

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    consent_version, captured_by
)
values (
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'website', 'website', 'observed', 'https://retention-rpc.example.com/',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);

create temporary table bof_hold_test_result (event_id uuid);
create temporary table bof_release_test_result (event_id uuid);
grant all on bof_hold_test_result, bof_release_test_result to authenticated;

set local role authenticated;

-- An authenticated session without a subject is not an administrator session.
select set_config('request.jwt.claim.sub', '', true);
select extensions.throws_ok(
    $$select public.set_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        now() + interval '7 days',
        'Synthetic QA hold reason with sufficient detail.'
    )$$,
    '42501', null,
    'setting a hold without an authenticated user is rejected'
);

select extensions.throws_ok(
    $$select public.release_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        'Synthetic QA release reason with sufficient detail.'
    )$$,
    '42501', null,
    'releasing a hold without an authenticated user is rejected'
);

-- The baseline predicate recognizes only the fixed synthetic administrator UUID.
select set_config('request.jwt.claim.sub', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', true);
select extensions.throws_ok(
    $$select public.set_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        now() + interval '7 days',
        'Synthetic QA hold reason with sufficient detail.'
    )$$,
    '42501', null,
    'an authenticated non-admin cannot set a hold'
);

select extensions.throws_ok(
    $$select public.release_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        'Synthetic QA release reason with sufficient detail.'
    )$$,
    '42501', null,
    'an authenticated non-admin cannot release a hold'
);

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);

select extensions.throws_ok(
    $$select public.set_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        now() + interval '7 days',
        'too short'
    )$$,
    '22023', null,
    'a hold requires a reason of at least 20 characters'
);

select extensions.throws_ok(
    $$select public.set_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        now() - interval '1 day',
        'Synthetic QA hold reason with sufficient detail.'
    )$$,
    '22023', null,
    'a hold expiry in the past is rejected'
);

select extensions.throws_ok(
    $$select public.set_business_assessment_manual_evidence_retention_hold(
        '11111111-1111-4111-8111-111111111111',
        now() + interval '7 days',
        'Synthetic QA hold reason with sufficient detail.'
    )$$,
    'P0002', null,
    'setting a hold for missing evidence is rejected'
);

insert into bof_hold_test_result (event_id)
select public.set_business_assessment_manual_evidence_retention_hold(
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    now() + interval '7 days',
    'Synthetic QA retention hold for RPC integration testing.'
);

select extensions.ok(
    exists (
        select 1
          from bof_hold_test_result result
          join public.business_assessment_manual_evidence_retention_events event
            on event.id = result.event_id
          join public.business_assessment_manual_evidence evidence
            on evidence.id = event.evidence_id
         where event.action = 'hold_set'
           and event.assessment_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
           and event.performed_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
           and event.performed_at is not null
           and event.reason = 'Synthetic QA retention hold for RPC integration testing.'
           and evidence.retention_hold_until = event.hold_until
           and evidence.retention_hold_reason = event.reason
           and evidence.retention_hold_set_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
           and evidence.retention_hold_set_at is not null
    ),
    'setting a hold updates evidence and atomically records its actor, reason and database timestamp'
);

select extensions.throws_ok(
    $$select public.set_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        now() + interval '14 days',
        'Synthetic QA duplicate hold reason with sufficient detail.'
    )$$,
    'P0001', null,
    'a second active hold cannot be set'
);

select extensions.throws_ok(
    $$select public.release_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        'too short'
    )$$,
    '22023', null,
    'a release requires a reason of at least 20 characters'
);

insert into bof_release_test_result (event_id)
select public.release_business_assessment_manual_evidence_retention_hold(
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    'Synthetic QA release after successful retention RPC integration test.'
);

select extensions.ok(
    exists (
        select 1
          from bof_release_test_result result
          join public.business_assessment_manual_evidence_retention_events event
            on event.id = result.event_id
          join public.business_assessment_manual_evidence evidence
            on evidence.id = event.evidence_id
         where event.action = 'hold_released'
           and event.assessment_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
           and event.performed_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
           and event.performed_at is not null
           and event.reason = 'Synthetic QA release after successful retention RPC integration test.'
           and event.hold_until is not null
           and evidence.retention_hold_until is null
           and evidence.retention_hold_reason is null
           and evidence.retention_hold_set_by is null
           and evidence.retention_hold_set_at is null
    ),
    'releasing a hold clears its metadata and atomically records the release actor, reason and timestamp'
);

select extensions.throws_ok(
    $$select public.release_business_assessment_manual_evidence_retention_hold(
        'ffffffff-ffff-4fff-8fff-ffffffffffff',
        'Synthetic QA second release attempt with sufficient detail.'
    )$$,
    'P0001', null,
    'a hold that has already been released cannot be released again'
);

select extensions.ok(
    not has_table_privilege(
        'authenticated',
        'public.business_assessment_manual_evidence_retention_events',
        'INSERT'
    )
    and not has_table_privilege(
        'authenticated',
        'public.business_assessment_manual_evidence_retention_events',
        'UPDATE'
    )
    and not has_table_privilege(
        'authenticated',
        'public.business_assessment_manual_evidence_retention_events',
        'DELETE'
    ),
    'authenticated users cannot directly insert, update or delete retention audit events'
);

reset role;

select * from extensions.finish();
rollback;
