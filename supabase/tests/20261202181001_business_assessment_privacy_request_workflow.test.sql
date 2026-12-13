-- Administrator privacy-request register workflow tests.
-- Run after the disposable assessment baseline and all evidence migrations.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(23);

select extensions.ok(
    (select relrowsecurity from pg_class where oid = 'public.business_assessment_privacy_requests'::regclass),
    'privacy request register has row-level security enabled'
);
select extensions.ok(
    (select relrowsecurity from pg_class where oid = 'public.business_assessment_privacy_request_events'::regclass),
    'privacy request event ledger has row-level security enabled'
);
select extensions.ok(
    has_table_privilege('authenticated','public.business_assessment_privacy_requests','SELECT')
    and not has_table_privilege('authenticated','public.business_assessment_privacy_requests','INSERT')
    and not has_table_privilege('authenticated','public.business_assessment_privacy_requests','UPDATE')
    and not has_table_privilege('authenticated','public.business_assessment_privacy_requests','DELETE'),
    'authenticated users can only select privacy request rows'
);
select extensions.ok(
    has_table_privilege('authenticated','public.business_assessment_privacy_request_events','SELECT')
    and not has_table_privilege('authenticated','public.business_assessment_privacy_request_events','INSERT')
    and not has_table_privilege('authenticated','public.business_assessment_privacy_request_events','UPDATE')
    and not has_table_privilege('authenticated','public.business_assessment_privacy_request_events','DELETE'),
    'authenticated users can only select privacy request audit events'
);
select extensions.ok(
    has_function_privilege('authenticated','public.record_business_assessment_privacy_request(uuid,text,text,text,text)','EXECUTE')
    and has_function_privilege('authenticated','public.verify_business_assessment_privacy_request(uuid,text,text)','EXECUTE')
    and has_function_privilege('authenticated','public.update_business_assessment_privacy_request_status(uuid,text,text)','EXECUTE')
    and not has_function_privilege('anon','public.record_business_assessment_privacy_request(uuid,text,text,text,text)','EXECUTE')
    and not has_function_privilege('anon','public.verify_business_assessment_privacy_request(uuid,text,text)','EXECUTE')
    and not has_function_privilege('anon','public.update_business_assessment_privacy_request_status(uuid,text,text)','EXECUTE'),
    'privacy request RPCs are executable only by authenticated users'
);
select extensions.ok(
    (select count(*) = 3 from pg_proc
      where oid in (
        'public.record_business_assessment_privacy_request(uuid,text,text,text,text)'::regprocedure,
        'public.verify_business_assessment_privacy_request(uuid,text,text)'::regprocedure,
        'public.update_business_assessment_privacy_request_status(uuid,text,text)'::regprocedure
      )
      and prosecdef
      and coalesce(proconfig, array[]::text[]) @> array['search_path=""']),
    'all privacy request RPCs are SECURITY DEFINER with an explicitly empty search_path'
);

insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
(
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'authenticated', 'authenticated', 'bof-privacy-admin@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
),
(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'authenticated', 'authenticated', 'bof-privacy-nonadmin@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    jsonb_build_object('business_name','Synthetic privacy request QA')
);

create temporary table bof_privacy_request_result (request_id uuid);
create temporary table bof_privacy_event_result (event_id uuid, event_type text);
grant all on bof_privacy_request_result, bof_privacy_event_result to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select extensions.throws_ok(
    $$select public.record_business_assessment_privacy_request(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','access','email',null,'Synthetic test request'
    )$$,
    '42501', null,
    'a session without an authenticated user cannot record a privacy request'
);

select set_config('request.jwt.claim.sub', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', true);
select extensions.throws_ok(
    $$select public.record_business_assessment_privacy_request(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','access','email',null,'Synthetic test request'
    )$$,
    '42501', null,
    'an authenticated non-admin cannot record a privacy request'
);

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select extensions.throws_ok(
    $privacy_rpc_null_1$select public.record_business_assessment_privacy_request(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','invalid','email',null,'Synthetic test request'
    )$privacy_rpc_null_1$,
    '22023', null,
    'invalid request types are rejected'
);

select extensions.throws_ok(
    $privacy_rpc_null_2$select public.record_business_assessment_privacy_request(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',null,'email',null,'Synthetic test request'
    )$privacy_rpc_null_2$,
    '22023', null,
    'a NULL privacy request type is rejected as invalid input'
);

select extensions.throws_ok(
    $privacy_rpc_null_3$select public.record_business_assessment_privacy_request(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','access',null,null,'Synthetic test request'
    )$privacy_rpc_null_3$,
    '22023', null,
    'a NULL privacy request channel is rejected as invalid input'
);

insert into bof_privacy_request_result (request_id)
select public.record_business_assessment_privacy_request(
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'access',
    'email',
    'SYNTHETIC-PRIVACY-QA',
    'Synthetic access request for isolated workflow testing.'
);

select extensions.ok(
    exists (
      select 1 from bof_privacy_request_result result
      join public.business_assessment_privacy_requests request on request.id=result.request_id
      join public.business_assessment_privacy_request_events event on event.request_id=request.id
      where request.status='verification_pending'
        and not request.identity_verified
        and request.recorded_by='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        and event.event_type='request_recorded'
        and event.new_status='verification_pending'
        and event.performed_by='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    ),
    'recording a request creates a pending case and an audit event'
);

select extensions.throws_ok(
    $privacy_rpc_null_4$select public.update_business_assessment_privacy_request_status(
      (select request_id from bof_privacy_request_result),'in_progress',
      'Synthetic attempt to process before identity verification.'
    )$privacy_rpc_null_4$,
    '42501', null,
    'a request cannot enter processing before identity and authority are verified'
);

select extensions.throws_ok(
    $privacy_rpc_null_5$select public.update_business_assessment_privacy_request_status(
      (select request_id from bof_privacy_request_result),null,
      'Synthetic status update with a NULL target state.'
    )$privacy_rpc_null_5$,
    '22023', null,
    'a NULL privacy request status is rejected as invalid input'
);

select extensions.throws_ok(
    $$select public.verify_business_assessment_privacy_request(
      (select request_id from bof_privacy_request_result),null,
      'Synthetic verification attempt with no method supplied.'
    )$$,
    '22023', null,
    'identity verification rejects a NULL verification method'
);

select extensions.throws_ok(
    $$select public.verify_business_assessment_privacy_request(
      (select request_id from bof_privacy_request_result),'reply_to_assessment_email','too short'
    )$$,
    '22023', null,
    'identity verification requires a meaningful audit reason'
);

insert into bof_privacy_event_result (event_id, event_type)
select public.verify_business_assessment_privacy_request(
    (select request_id from bof_privacy_request_result),
    'reply_to_assessment_email',
    'Synthetic QA verification using the assessment contact channel.'
), 'identity_verified';

select extensions.ok(
    exists (
      select 1 from bof_privacy_request_result result
      join public.business_assessment_privacy_requests request on request.id=result.request_id
      join public.business_assessment_privacy_request_events event on event.id=(select event_id from bof_privacy_event_result where event_type='identity_verified')
      where request.identity_verified
        and request.verified_at is not null
        and request.verification_method='reply_to_assessment_email'
        and request.status='verified'
        and event.event_type='identity_verified'
        and event.previous_status='verification_pending'
        and event.new_status='verified'
    ),
    'identity verification records method, timestamp and audit event'
);

select extensions.throws_ok(
    $$select public.verify_business_assessment_privacy_request(
      (select request_id from bof_privacy_request_result),'reply_to_assessment_email',
      'Synthetic duplicate verification attempt with a sufficient reason.'
    )$$,
    'P0001', null,
    'a privacy request cannot be verified twice'
);

select extensions.throws_ok(
    $$select public.update_business_assessment_privacy_request_status(
      (select request_id from bof_privacy_request_result),'completed',
      'Synthetic attempt to complete without entering progress.'
    )$$,
    'P0001', null,
    'a verified request must enter progress before completion'
);

insert into bof_privacy_event_result (event_id, event_type)
select public.update_business_assessment_privacy_request_status(
    (select request_id from bof_privacy_request_result),
    'in_progress',
    'Synthetic QA administrator has started processing this verified request.'
), 'status_in_progress';

select extensions.ok(
    exists (
      select 1 from bof_privacy_request_result result
      join public.business_assessment_privacy_requests request on request.id=result.request_id
      join public.business_assessment_privacy_request_events event on event.id=(select event_id from bof_privacy_event_result where event_type='status_in_progress')
      where request.status='in_progress'
        and event.event_type='status_changed'
        and event.previous_status='verified'
        and event.new_status='in_progress'
    ),
    'verified request can move to in progress with an audit event'
);

insert into bof_privacy_event_result (event_id, event_type)
select public.update_business_assessment_privacy_request_status(
    (select request_id from bof_privacy_request_result),
    'completed',
    'Synthetic QA request workflow completed after identity verification.'
), 'status_completed';

select extensions.ok(
    exists (
      select 1 from bof_privacy_request_result result
      join public.business_assessment_privacy_requests request on request.id=result.request_id
      join public.business_assessment_privacy_request_events event on event.id=(select event_id from bof_privacy_event_result where event_type='status_completed')
      where request.status='completed'
        and request.completed_at is not null
        and event.event_type='status_changed'
        and event.previous_status='in_progress'
        and event.new_status='completed'
    ),
    'completed request stores completion time and final audit event'
);

select extensions.throws_ok(
    $$select public.update_business_assessment_privacy_request_status(
      (select request_id from bof_privacy_request_result),'rejected',
      'Synthetic attempt to change a completed request.'
    )$$,
    'P0001', null,
    'a completed privacy request is terminal'
);


-- A privacy event must not be able to pair a valid request with a different
-- valid assessment, even when both independent foreign keys would pass.
reset role;
insert into public.business_assessments (id, business_profile)
values (
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    jsonb_build_object('business_name','Synthetic mismatched assessment QA')
);

select extensions.throws_ok(
$privacy_event_mismatch$
        insert into public.business_assessment_privacy_request_events (
            request_id, assessment_id, event_type, previous_status, new_status,
            reason, performed_by
        )
        values (
            (select request_id from bof_privacy_request_result),
            'ffffffff-ffff-4fff-8fff-ffffffffffff',
            'status_changed', 'verification_pending', 'verified',
            'Synthetic mismatched assessment linkage must be rejected.',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
$privacy_event_mismatch$,
    '23503', null,
    'a privacy audit event cannot reference an assessment different from its parent request'
);

select * from extensions.finish();
rollback;
