-- Retention audit events must identify the assessment that owns their evidence.
-- Run after 20261213170000_enforce_retention_event_assessment_consistency.sql.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(3);

select extensions.ok(
    exists (
        select 1
          from pg_constraint
         where conrelid = 'public.business_assessment_manual_evidence_retention_events'::regclass
           and conname = 'bamer_evidence_assessment_fkey'
           and contype = 'f'
           and convalidated
    ),
    'retention audit events have a validated composite evidence/assessment foreign key'
);

insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
    '12121212-1212-4121-8121-121212121212',
    'authenticated', 'authenticated',
    'bof-retention-linkage@example.test', '',
    '{}'::jsonb, '{}'::jsonb, now(), now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values
(
    '23232323-2323-4232-8232-232323232323',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
),
(
    '34343434-3434-4343-8343-343434343434',
    jsonb_build_object('business_name', 'Synthetic unrelated assessment')
);

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    consent_version, captured_by
)
values (
    '45454545-4545-4454-8454-454545454545',
    '23232323-2323-4232-8232-232323232323',
    'website', 'website', 'observed', 'https://retention-linkage.example.com/',
    'bof-public-presence-manual-v2',
    '12121212-1212-4121-8121-121212121212'
);

insert into public.business_assessment_manual_evidence_retention_events (
    evidence_id, assessment_id, action, hold_until, reason, performed_by
)
values (
    '45454545-4545-4454-8454-454545454545',
    '23232323-2323-4232-8232-232323232323',
    'hold_set', now() + interval '7 days',
    'Synthetic valid retention event linkage test reason.',
    '12121212-1212-4121-8121-121212121212'
);

select extensions.ok(
    exists (
        select 1
          from public.business_assessment_manual_evidence_retention_events
         where evidence_id = '45454545-4545-4454-8454-454545454545'
           and assessment_id = '23232323-2323-4232-8232-232323232323'
           and action = 'hold_set'
    ),
    'a retention event can reference evidence and its actual owning assessment'
);

select extensions.throws_ok(
    $retention_event_mismatch$
        insert into public.business_assessment_manual_evidence_retention_events (
            evidence_id, assessment_id, action, hold_until, reason, performed_by
        )
        values (
            '45454545-4545-4454-8454-454545454545',
            '34343434-3434-4343-8343-343434343434',
            'hold_set', now() + interval '7 days',
            'Synthetic mismatched retention event linkage must be rejected.',
            '12121212-1212-4121-8121-121212121212'
        )
$retention_event_mismatch$,
    '23503', null,
    'a retention event cannot pair evidence with a different valid assessment'
);

select * from extensions.finish();
rollback;
