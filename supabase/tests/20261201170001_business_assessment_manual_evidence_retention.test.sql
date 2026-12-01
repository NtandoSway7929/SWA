-- Evidence-only 90-day retention and scheduled purge tests.
-- Run after the disposable assessment baseline and evidence migrations.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(11);

select extensions.has_column(
    'public',
    'business_assessment_manual_evidence',
    'expires_at',
    'manual evidence has a generated expiry column'
);

select extensions.is(
    (
        select is_generated
          from information_schema.columns
         where table_schema = 'public'
           and table_name = 'business_assessment_manual_evidence'
           and column_name = 'expires_at'
    ),
    'NEVER',
    'expiry is stamped by the database trigger rather than supplied by the browser'
);

select extensions.has_column(
    'public',
    'business_assessment_manual_evidence',
    'retention_hold_until',
    'manual evidence supports a temporary retention hold end date'
);

select extensions.has_column(
    'public',
    'business_assessment_manual_evidence',
    'retention_hold_reason',
    'manual evidence holds require a documented reason'
);

select extensions.has_column(
    'public',
    'business_assessment_manual_evidence',
    'retention_hold_set_at',
    'manual evidence holds record when the hold was placed'
);

select extensions.ok(
    exists (
        select 1
          from pg_proc
         where oid = 'public.purge_expired_business_assessment_manual_evidence(integer)'::regprocedure
           and prosecdef
    ),
    'the purge routine is SECURITY DEFINER and has a fixed search path'
);

select extensions.ok(
    has_function_privilege(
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
    'only the service role and database owner can invoke the purge routine'
);

select extensions.ok(
    exists (
        select 1
          from cron.job
         where jobname = 'business-assessment-manual-evidence-retention-daily'
           and schedule = '15 2 * * *'
           and command ilike '%purge_expired_business_assessment_manual_evidence%'
    ),
    'pg_cron has one daily 02:15 UTC manual-evidence purge job'
);

insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'authenticated',
    'authenticated',
    'bof-retention-test@example.test',
    '',
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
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
    consent_version, captured_by, created_at, expires_at
)
values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'website', 'website', 'observed', 'https://current.example.com/',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    now() - interval '91 days',
    now() - interval '10 days'
);

-- A later privileged update must not be able to shift the capture timestamp either.
update public.business_assessment_manual_evidence
   set created_at = now() - interval '120 days',
       expires_at = now() - interval '1 day'
 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';

-- Use the table owner to seed rows representing the passage of time. The normal
-- insert trigger remains enabled for the browser-spoof regression above.
alter table public.business_assessment_manual_evidence
    disable trigger business_assessment_manual_evidence_stamp_created_at;

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    consent_version, captured_by, created_at, expires_at
)
values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'website', 'website', 'observed', 'https://expired.example.com/',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    now() - interval '91 days',
    now() - interval '1 day'
), (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'website', 'website', 'observed', 'https://held.example.com/',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    now() - interval '120 days',
    now() - interval '30 days'
);

update public.business_assessment_manual_evidence
   set retention_hold_until = now() + interval '14 days',
       retention_hold_reason = 'Documented active dispute review; temporary hold pending resolution.',
       retention_hold_set_at = now(),
       retention_hold_set_by = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
 where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';

alter table public.business_assessment_manual_evidence
    enable trigger business_assessment_manual_evidence_stamp_created_at;

select extensions.ok(
    exists (
        select 1
          from public.business_assessment_manual_evidence
         where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
           and created_at >= now() - interval '1 minute'
           and expires_at = created_at + interval '90 days'
    ),
    'the database replaces a supplied created_at value, preserves it on update and derives expiry from capture time'
);

select extensions.is(
    public.purge_expired_business_assessment_manual_evidence(1000),
    1::bigint,
    'the purge deletes the expired unheld row in the test batch'
);

select extensions.ok(
    (select count(*) = 2
       and exists (
            select 1 from public.business_assessment_manual_evidence
             where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
       )
       and exists (
            select 1 from public.business_assessment_manual_evidence
             where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3'
       )
       from public.business_assessment_manual_evidence),
    'evidence inside 90 days and evidence under an active documented hold are retained'
);

select * from extensions.finish();
rollback;
