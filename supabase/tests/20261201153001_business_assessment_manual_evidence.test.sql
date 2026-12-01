-- Provider-free, administrator-entered Business Opportunity Finder evidence.
-- Run after the disposable assessment baseline and manual evidence migration.
begin;

create extension if not exists pgtap with schema extensions;
select extensions.plan(17);

select extensions.has_table(
    'public',
    'business_assessment_manual_evidence',
    'manual evidence has a dedicated table separate from provider inspection records'
);

select extensions.ok(
    (select relrowsecurity from pg_class where oid='public.business_assessment_manual_evidence'::regclass),
    'manual evidence has row-level security enabled'
);

select extensions.ok(
    has_table_privilege('authenticated', 'public.business_assessment_manual_evidence', 'SELECT'),
    'authenticated users have SELECT privilege for the admin RLS policy'
);
select extensions.ok(
    has_table_privilege('authenticated', 'public.business_assessment_manual_evidence', 'INSERT'),
    'authenticated users have INSERT privilege subject to the admin and consent RLS policy'
);
select extensions.ok(
    not has_table_privilege('authenticated', 'public.business_assessment_manual_evidence', 'UPDATE'),
    'authenticated users cannot update the append-only evidence ledger'
);
select extensions.ok(
    not has_table_privilege('authenticated', 'public.business_assessment_manual_evidence', 'DELETE'),
    'authenticated users cannot delete the append-only evidence ledger'
);
select extensions.ok(
    not has_table_privilege('anon', 'public.business_assessment_manual_evidence', 'SELECT')
    and not has_table_privilege('anon', 'public.business_assessment_manual_evidence', 'INSERT'),
    'anonymous users cannot read or append manual evidence'
);

select extensions.ok(
    exists (
        select 1 from pg_policies
        where schemaname='public'
          and tablename='business_assessment_manual_evidence'
          and cmd='SELECT'
          and 'authenticated'=any(roles)
          and coalesce(qual, '') ilike '%is_swayphics_admin%'
    ),
    'manual evidence reads are restricted to Swayphics admins'
);

select extensions.ok(
    exists (
        select 1 from pg_policies
        where schemaname='public'
          and tablename='business_assessment_manual_evidence'
          and cmd='INSERT'
          and 'authenticated'=any(roles)
          and coalesce(with_check, '') ilike '%is_swayphics_admin%'
          and coalesce(with_check, '') ilike '%auth.uid%'
          and coalesce(with_check, '') ilike '%bof-public-presence-manual-v1%'
          and coalesce(with_check, '') ilike '%business_profile%'
    ),
    'manual evidence inserts require an admin, the authenticated actor and current consent on the assessment'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_url_shape'
    ),
    'manual source URLs reject non-web, credential-bearing, local and private-network forms'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_status_url'
    ),
    'not_supplied evidence must not carry a URL and other source states require one'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_confirmed_status'
    ),
    'identity confirmation is permitted only for an observed source'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_not_supplied_match'
    ),
    'not_supplied evidence cannot be represented as a checked or confirmed identity'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_observations_object'
    )
    and exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_match_basis_array'
    ),
    'observations and identity basis use the expected JSON shapes'
);

select extensions.ok(
    exists (
        select 1 from pg_constraint
        where conrelid='public.business_assessment_manual_evidence'::regclass
          and conname='business_assessment_manual_evidence_evidence_notes_check'
    ),
    'administrator notes have a bounded length'
);

select extensions.ok(
    to_regclass('public.business_assessment_manual_evidence_assessment_created_idx') is not null
    and to_regclass('public.business_assessment_manual_evidence_source_status_idx') is not null,
    'manual evidence history and source-status lookups have supporting indexes'
);

select extensions.ok(
    exists (
        select 1 from information_schema.columns
        where table_schema='public'
          and table_name='business_assessment_manual_evidence'
          and column_name='captured_by'
          and is_nullable='NO'
    )
    and exists (
        select 1 from information_schema.columns
        where table_schema='public'
          and table_name='business_assessment_manual_evidence'
          and column_name='consent_version'
          and is_nullable='NO'
    ),
    'each manual evidence record is attributed to an admin and current consent version'
);

select * from extensions.finish();
rollback;
