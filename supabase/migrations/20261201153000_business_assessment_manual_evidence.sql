-- Admin-entered public evidence. This table deliberately has no provider,
-- crawl, search, extraction or automated-inspection request fields.
create table public.business_assessment_manual_evidence (
    id uuid primary key default gen_random_uuid(),
    assessment_id uuid not null
        references public.business_assessments(id) on delete cascade,
    source_type text not null
        check (source_type in ('website', 'google_business_profile', 'social_profile')),
    platform text
        check (platform is null or platform in ('instagram', 'facebook', 'tiktok', 'linkedin', 'google_maps', 'website')),
    source_status text not null
        check (source_status in ('observed', 'needs_admin_review', 'unavailable', 'not_supplied')),
    source_url text,
    source_title text
        check (source_title is null or char_length(source_title) <= 250),
    observations jsonb not null default '{}'::jsonb,
    evidence_notes text
        check (evidence_notes is null or char_length(evidence_notes) <= 1000),
    identity_match_status text not null default 'not_checked'
        check (identity_match_status in ('confirmed', 'ambiguous', 'rejected', 'not_checked')),
    identity_match_basis jsonb not null default '[]'::jsonb,
    consent_version text not null
        check (consent_version = 'bof-public-presence-manual-v1'),
    captured_by uuid not null references auth.users(id) on delete restrict,
    observed_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    constraint business_assessment_manual_evidence_observations_object
        check (jsonb_typeof(observations) = 'object'),
    constraint business_assessment_manual_evidence_match_basis_array
        check (jsonb_typeof(identity_match_basis) = 'array'),
    constraint business_assessment_manual_evidence_url_shape
        check (
            source_url is null or (
                source_url ~* '^https?://[^/?#]+'
                and source_url !~* '^https?://[^/@]+@'
                and source_url !~* '^https?://(localhost|[^/]+\\.localhost|[^/]+\\.local|[^/]+\\.internal|[^/]+\\.test)([:/]|$)'
                and source_url !~* '^https?://(10\\.|127\\.|169\\.254\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.)'
                and source_url !~ '[?#]'
            )
        ),
    constraint business_assessment_manual_evidence_status_url
        check (
            (source_status = 'not_supplied' and source_url is null)
            or (source_status <> 'not_supplied' and source_url is not null)
        ),
    constraint business_assessment_manual_evidence_confirmed_status
        check (identity_match_status <> 'confirmed' or source_status = 'observed'),
    constraint business_assessment_manual_evidence_not_supplied_match
        check (source_status <> 'not_supplied' or identity_match_status = 'not_checked')
);

create index business_assessment_manual_evidence_assessment_created_idx
    on public.business_assessment_manual_evidence (assessment_id, created_at desc);
create index business_assessment_manual_evidence_source_status_idx
    on public.business_assessment_manual_evidence (source_type, source_status);

alter table public.business_assessment_manual_evidence enable row level security;
revoke all on table public.business_assessment_manual_evidence from public, anon, authenticated;
grant select, insert on table public.business_assessment_manual_evidence to authenticated;
grant all on table public.business_assessment_manual_evidence to service_role;

create policy "Swayphics admins can view manual business assessment evidence"
    on public.business_assessment_manual_evidence
    for select
    to authenticated
    using (public.is_swayphics_admin());

create policy "Swayphics admins can append manual business assessment evidence"
    on public.business_assessment_manual_evidence
    for insert
    to authenticated
    with check (
        public.is_swayphics_admin()
        and captured_by = auth.uid()
        and consent_version = 'bof-public-presence-manual-v1'
        and exists (
            select 1
            from public.business_assessments as assessment
            where assessment.id = assessment_id
              and assessment.business_profile #>> '{public_presence,inspection_consent}' = 'true'
              and assessment.business_profile #>> '{public_presence,inspection_consent_version}' = 'bof-public-presence-manual-v1'
        )
    );

comment on table public.business_assessment_manual_evidence is
    'Append-only evidence notes entered by an authenticated Swayphics administrator after direct browser review of a public business page. No automated search, crawl, scrape or AI provider is used.';
comment on column public.business_assessment_manual_evidence.source_url is
    'Canonical public page URL opened directly by the reviewing administrator in their browser. Never forwarded to an automated provider.';
comment on column public.business_assessment_manual_evidence.evidence_notes is
    'Short administrator-authored observations. Do not paste full page content, private information or third-party personal data.';
