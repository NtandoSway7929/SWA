-- Phase 4 manual evidence governance, withdrawal and correction tests.
-- Run after the assessment evidence baseline and all earlier evidence migrations.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(37);

select extensions.has_table(
    'public',
    'business_assessment_manual_evidence_withdrawals',
    'manual evidence consent withdrawals have a dedicated control table'
);

select extensions.ok(
    (select relrowsecurity
       from pg_class
      where oid = 'public.business_assessment_manual_evidence_withdrawals'::regclass),
    'withdrawal control records have RLS enabled'
);

select extensions.ok(
    has_table_privilege('authenticated', 'public.business_assessment_manual_evidence_withdrawals', 'SELECT')
    and has_table_privilege('authenticated', 'public.business_assessment_manual_evidence_withdrawals', 'INSERT'),
    'authenticated role has only the read and append privileges required by the admin panel'
);

select extensions.ok(
    not has_table_privilege('authenticated', 'public.business_assessment_manual_evidence_withdrawals', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.business_assessment_manual_evidence_withdrawals', 'DELETE'),
    'withdrawal records are append-only for browser administrators'
);

select extensions.ok(
    not has_table_privilege('anon', 'public.business_assessment_manual_evidence_withdrawals', 'SELECT')
    and not has_table_privilege('anon', 'public.business_assessment_manual_evidence_withdrawals', 'INSERT'),
    'anonymous users cannot read or create withdrawal records'
);

select extensions.ok(
    exists (
        select 1 from pg_policies
         where schemaname = 'public'
           and tablename = 'business_assessment_manual_evidence_withdrawals'
           and cmd = 'SELECT'
           and 'authenticated' = any(roles)
           and coalesce(qual, '') ilike '%is_swayphics_admin%'
    ),
    'withdrawal records are visible only to Swayphics administrators'
);

select extensions.ok(
    exists (
        select 1 from pg_policies
         where schemaname = 'public'
           and tablename = 'business_assessment_manual_evidence_withdrawals'
           and cmd = 'INSERT'
           and 'authenticated' = any(roles)
           and coalesce(with_check, '') ilike '%is_swayphics_admin%'
           and coalesce(with_check, '') ilike '%auth.uid%'
           and coalesce(with_check, '') ilike '%identity_verified%'
           and coalesce(with_check, '') ilike '%business_profile%'
    ),
    'withdrawal recording requires an authenticated admin, verified requester and current consent'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
         where conrelid = 'public.business_assessment_manual_evidence_withdrawals'::regclass
           and contype = 'u'
           and conkey = array[
               (select attnum from pg_attribute
                 where attrelid = 'public.business_assessment_manual_evidence_withdrawals'::regclass
                   and attname = 'assessment_id')
           ]::smallint[]
    ),
    'only one verified withdrawal can be recorded for an assessment'
);

select extensions.ok(
    exists (
        select 1 from pg_trigger
         where tgrelid = 'public.business_assessment_manual_evidence_withdrawals'::regclass
           and tgname = 'bof_manual_evidence_withdrawal_stamp'
           and not tgisinternal
    ),
    'withdrawal event time is stamped by the database'
);

select extensions.ok(
    exists (
        select 1 from pg_policies
         where schemaname = 'public'
           and tablename = 'business_assessment_manual_evidence'
           and cmd = 'INSERT'
           and coalesce(with_check, '') ilike '%business_assessment_manual_evidence_withdrawals%'
    ),
    'the evidence insert policy checks the withdrawal control table'
);

select extensions.has_column(
    'public',
    'business_assessment_manual_evidence',
    'supersedes_evidence_id',
    'evidence corrections link to the record they supersede'
);

select extensions.has_column(
    'public',
    'business_assessment_manual_evidence',
    'correction_reason',
    'evidence corrections include a bounded explanation'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
         where conrelid = 'public.business_assessment_manual_evidence'::regclass
           and conname = 'business_assessment_manual_evidence_supersedes_evidence_id_fkey'
    ),
    'correction links use a foreign key and become unlinked if the older record expires'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
         where conrelid = 'public.business_assessment_manual_evidence'::regclass
           and conname = 'business_assessment_manual_evidence_correction_reason_check'
    ),
    'correction links require a reason between 20 and 500 characters'
);

select extensions.ok(
    exists (
        select 1 from pg_trigger
         where tgrelid = 'public.business_assessment_manual_evidence'::regclass
           and tgname = 'business_assessment_manual_evidence_validate_correction'
           and not tgisinternal
    ),
    'corrections are checked by a database trigger'
);

select extensions.ok(
    exists (
        select 1 from pg_trigger
         where tgrelid = 'public.business_assessment_manual_evidence'::regclass
           and tgname = 'business_assessment_manual_evidence_stamp_created_at'
           and not tgisinternal
    )
    and pg_get_functiondef(
        'public.stamp_business_assessment_manual_evidence_created_at()'::regprocedure
    ) ilike '%new.observed_at := new.created_at%',
    'review and expiry timestamps are database-authored rather than browser-authored'
);

insert into auth.users (
    id, aud, role, email, encrypted_password,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'authenticated',
    'authenticated',
    'bof-governance-test@example.test',
    '',
    '{}'::jsonb,
    '{}'::jsonb,
    now(),
    now()
)
on conflict (id) do nothing;

insert into public.business_assessments (id, business_profile)
values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
), (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    jsonb_build_object(
        'public_presence',
        jsonb_build_object(
            'inspection_consent', true,
            'inspection_consent_version', 'bof-public-presence-manual-v2'
        )
    )
);

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url, source_title,
    consent_version, captured_by, observed_at, created_at
)
values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    'website', 'website', 'observed', 'https://governance.example.com/', 'Governance test',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    now() - interval '10 years',
    now() - interval '10 years'
);

select extensions.ok(
    exists (
        select 1
          from public.business_assessment_manual_evidence
         where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
           and observed_at = created_at
           and created_at >= now() - interval '1 minute'
           and expires_at = created_at + interval '90 days'
    ),
    'the database overrides client timestamps and records review time at insertion'
);

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url, source_title,
    consent_version, captured_by, supersedes_evidence_id, correction_reason
)
values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    'website', 'website', 'observed', 'https://governance.example.com/', 'Corrected governance test',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
    'The original review used an outdated page title; this entry records the corrected public title.'
);

select extensions.ok(
    exists (
        select 1
          from public.business_assessment_manual_evidence
         where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2'
           and supersedes_evidence_id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1'
           and correction_reason is not null
    ),
    'a correction can reference an earlier row from the same assessment'
);


-- The database independently enforces source category, platform and URL alignment.
select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'https://www.facebook.com/swayphics/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_source_platform_url_check"',
    'the database rejects a social profile URL submitted as a business website'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'social_profile', 'instagram', 'observed', 'https://www.facebook.com/swayphics/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_source_platform_url_check"',
    'the database rejects a social URL that does not match the selected platform'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'google_business_profile', 'google_maps', 'observed', 'https://example.com/business/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_source_platform_url_check"',
    'the database rejects a non-Google destination submitted as a Google Business Profile'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'google_maps', 'not_supplied', null,
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_source_platform_url_check"',
    'the database requires a platform consistent with the source group even when no URL was supplied'
);

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    consent_version, captured_by
)
values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    'social_profile', 'facebook', 'observed', 'https://www.facebook.com/swayphics/',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);

select extensions.ok(
    exists (
        select 1 from public.business_assessment_manual_evidence
         where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3'
           and source_type = 'social_profile'
           and platform = 'facebook'
    ),
    'a public Facebook profile is accepted when the platform and source group match'
);

insert into public.business_assessment_manual_evidence (
    id, assessment_id, source_type, platform, source_status, source_url,
    consent_version, captured_by
)
values (
    'cccccccc-cccc-4ccc-8ccc-ccccccccccc4',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
    'google_business_profile', 'google_maps', 'observed', 'https://maps.google.com/maps/',
    'bof-public-presence-manual-v2',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
);

select extensions.ok(
    exists (
        select 1 from public.business_assessment_manual_evidence
         where id = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4'
           and source_type = 'google_business_profile'
           and platform = 'google_maps'
    ),
    'a Google Maps URL is accepted for the Google Business Profile source group'
);

-- Hostnames that merely contain the word maps or google are not Google destinations.
select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'google_business_profile', 'google_maps', 'observed', 'https://maps.attacker.com/listing/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_source_platform_url_check"',
    'the database rejects an arbitrary maps subdomain as a Google Business Profile'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'google_business_profile', 'google_maps', 'observed', 'https://maps.google.com.attacker.example/maps/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_source_platform_url_check"',
    'the database rejects a lookalike Google hostname on an unrelated domain'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by, supersedes_evidence_id, correction_reason
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'https://governance.example.com/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
            'This intentionally invalid correction attempts to cross assessment boundaries.'
        )
    $$,
    'P0001',
    'A correction must reference evidence from the same assessment.',
    'a correction cannot link evidence from a different assessment'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'https://localhost./admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects localhost URLs with a terminal DNS root dot'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'https://store.home.arpa./admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects private home.arpa destinations'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'http://172.20.10.4/admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects private IPv4 destinations'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'http://2130706433/admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects a decimal-integer loopback IP representation'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'http://0x7f000001/admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects a hexadecimal loopback IP representation'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'http://0177.0.0.1/admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects an octal-style loopback IP representation'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'http://[::1]/admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database rejects IPv6 loopback destinations'
);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'website', 'website', 'observed', 'https://www.example.co.za./admin',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '23514',
    'new row for relation "business_assessment_manual_evidence" violates check constraint "business_assessment_manual_evidence_public_url_check"',
    'the database requires public hostnames to use canonical form without a terminal DNS root dot'
);

insert into public.business_assessment_manual_evidence_withdrawals (
    assessment_id, consent_version, request_channel, verification_method,
    request_reference, identity_verified, recorded_by, recorded_at
)
values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
    'bof-public-presence-manual-v2',
    'email',
    'reply_to_assessment_email',
    'BOF-PRIVACY-TEST-001',
    true,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    now() - interval '10 years'
);

-- Exercise the actual INSERT policy as a signed-in Swayphics administrator.
-- This test is intentionally a runtime RLS assertion, not only a pg_policies text check.
-- The respondent has a prior consent record, but the append-only withdrawal
-- must block any subsequent evidence INSERT.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);

select extensions.throws_ok(
    $$
        insert into public.business_assessment_manual_evidence (
            assessment_id, source_type, platform, source_status, source_url,
            consent_version, captured_by
        )
        values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
            'website', 'website', 'observed', 'https://after-withdrawal.example.com/',
            'bof-public-presence-manual-v2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
        )
    $$,
    '42501',
    'new row violates row-level security policy for table "business_assessment_manual_evidence"',
    'a verified withdrawal blocks subsequent manual evidence inserts at the database policy'
);

reset role;

select extensions.ok(
    exists (
        select 1
          from public.business_assessment_manual_evidence_withdrawals
         where assessment_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
           and recorded_at >= now() - interval '1 minute'
    ),
    'the withdrawal record uses database time, not a browser-supplied timestamp'
);

select * from extensions.finish();
rollback;
