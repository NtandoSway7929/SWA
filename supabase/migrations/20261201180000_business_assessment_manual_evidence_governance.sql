-- Phase 4 manual evidence governance: consent withdrawal, correction lineage,
-- and server-authored audit timestamps. Candidate branch only until owner approval.

-- Enforce the public URL boundary at the database layer as well as in the admin UI.
-- Authenticated clients cannot bypass the browser checks by posting directly to PostgREST.
alter table public.business_assessment_manual_evidence
    add constraint business_assessment_manual_evidence_public_url_check
    check (
        source_url is null or (
            source_url ~* '^https?://[^/?#]+'
            and source_url !~* '^https?://[^/@]+@'
            and source_url !~* '^https?://([^/?#]*\.)?(localhost|local|lan|internal|test|corp|home|intranet|home\.arpa)\.?([:/?#]|$)'
            and source_url !~* '^https?://([0-9]{1,3}\.){3}[0-9]{1,3}([:/?#]|$)'
            and source_url !~* '^https?://(0x[0-9a-f]+|[0-9]+)(\.(0x[0-9a-f]+|[0-9]+))*([:/?#]|$)'
            and source_url !~* '^https?://\[[0-9a-f:.]+\]([:/?#]|$)'
            and source_url !~* '^https?://[^/?#]*\.([:/?#]|$)'
            and source_url !~ '[?#]'
        )
    );

-- Keep the evidence source group, platform label and destination domain aligned.
-- This is enforced here, not only in the browser, so direct PostgREST writes
-- cannot label a social/Maps destination as a business website or another platform.
alter table public.business_assessment_manual_evidence
    add constraint business_assessment_manual_evidence_source_platform_url_check
    check (
        platform is not null
        and (
            (
                source_type = 'website'
                and platform = 'website'
                and (
                    source_url is null
                    or (
                        source_url !~* '^https?://([^/?#]+\.)?(instagram|facebook|tiktok|linkedin)\.com([:/?#]|$)'
                        and source_url !~* '^https?://(maps\.app\.goo\.gl|g\.page|maps\.google\.(com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2}))(:[0-9]+)?([/?#]|$)'
                        and source_url !~* '^https?://([^/?#]+\.)*google\.(com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})(:[0-9]+)?/maps([/?#]|$)'
                    )
                )
            )
            or (
                source_type = 'google_business_profile'
                and platform = 'google_maps'
                and (
                    source_url is null
                    or source_url ~* '^https?://(maps\.app\.goo\.gl|g\.page|maps\.google\.(com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2}))(:[0-9]+)?([/?#]|$)'
                    or source_url ~* '^https?://([^/?#]+\.)*google\.(com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})(:[0-9]+)?/maps([/?#]|$)'
                )
            )
            or (
                source_type = 'social_profile'
                and (
                    (platform = 'instagram' and (
                        source_url is null
                        or source_url ~* '^https?://([^/?#]+\.)?instagram\.com([:/?#]|$)'
                    ))
                    or (platform = 'facebook' and (
                        source_url is null
                        or source_url ~* '^https?://([^/?#]+\.)?facebook\.com([:/?#]|$)'
                    ))
                    or (platform = 'tiktok' and (
                        source_url is null
                        or source_url ~* '^https?://([^/?#]+\.)?tiktok\.com([:/?#]|$)'
                    ))
                    or (platform = 'linkedin' and (
                        source_url is null
                        or source_url ~* '^https?://([^/?#]+\.)?linkedin\.com([:/?#]|$)'
                    ))
                )
            )
        )
    );

alter table public.business_assessment_manual_evidence
    add column supersedes_evidence_id uuid
        references public.business_assessment_manual_evidence(id)
        on delete set null,
    add column correction_reason text,
    add constraint business_assessment_manual_evidence_correction_reason_check
        check (
            supersedes_evidence_id is null
            or (
                correction_reason is not null
                and char_length(btrim(correction_reason)) between 20 and 500
            )
        );

create unique index business_assessment_manual_evidence_supersedes_unique_idx
    on public.business_assessment_manual_evidence (supersedes_evidence_id)
    where supersedes_evidence_id is not null;

create or replace function public.validate_business_assessment_manual_evidence_correction()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
    v_original_assessment_id uuid;
begin
    if new.supersedes_evidence_id is null then
        if tg_op = 'INSERT' and new.correction_reason is not null then
            raise exception 'A correction reason requires a superseded evidence record.'
                using errcode = 'P0001';
        end if;
        return new;
    end if;

    if new.supersedes_evidence_id = new.id then
        raise exception 'An evidence record cannot correct itself.'
            using errcode = 'P0001';
    end if;

    if new.correction_reason is null
       or char_length(btrim(new.correction_reason)) not between 20 and 500 then
        raise exception 'A correction requires a reason between 20 and 500 characters.'
            using errcode = 'P0001';
    end if;

    select evidence.assessment_id
      into v_original_assessment_id
      from public.business_assessment_manual_evidence as evidence
     where evidence.id = new.supersedes_evidence_id;

    if not found or v_original_assessment_id <> new.assessment_id then
        raise exception 'A correction must reference evidence from the same assessment.'
            using errcode = 'P0001';
    end if;

    return new;
end;
$function$;

revoke all on function public.validate_business_assessment_manual_evidence_correction()
    from public, anon, authenticated;

drop trigger if exists business_assessment_manual_evidence_validate_correction
    on public.business_assessment_manual_evidence;
create trigger business_assessment_manual_evidence_validate_correction
    before insert or update on public.business_assessment_manual_evidence
    for each row
    execute function public.validate_business_assessment_manual_evidence_correction();

comment on column public.business_assessment_manual_evidence.supersedes_evidence_id is
    'Optional link to an earlier evidence row being corrected. The parent must belong to the same assessment.';
comment on column public.business_assessment_manual_evidence.correction_reason is
    'Short administrator-authored explanation of the correction. Do not include new personal information.';

-- A withdrawal is an append-only control record. It blocks all future manual
-- evidence inserts for the assessment. It does not itself delete prior evidence.
create table public.business_assessment_manual_evidence_withdrawals (
    id uuid primary key default gen_random_uuid(),
    assessment_id uuid not null unique
        references public.business_assessments(id) on delete cascade,
    consent_version text not null
        check (consent_version = 'bof-public-presence-manual-v2'),
    request_channel text not null
        check (request_channel in ('email', 'whatsapp', 'phone', 'in_person', 'other')),
    verification_method text not null
        check (verification_method in (
            'reply_to_assessment_email',
            'callback_to_assessment_number',
            'verified_existing_client_channel',
            'other'
        )),
    request_reference text
        check (request_reference is null or char_length(request_reference) <= 120),
    identity_verified boolean not null
        check (identity_verified = true),
    recorded_by uuid not null references auth.users(id) on delete restrict,
    recorded_at timestamptz not null default now()
);

create index business_assessment_manual_evidence_withdrawals_recorded_idx
    on public.business_assessment_manual_evidence_withdrawals (recorded_at desc);

create or replace function public.stamp_bof_manual_evidence_withdrawal_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
    if tg_op = 'INSERT' then
        new.recorded_at := pg_catalog.statement_timestamp();
    else
        new.recorded_at := old.recorded_at;
    end if;
    return new;
end;
$function$;

revoke all on function public.stamp_bof_manual_evidence_withdrawal_at()
    from public, anon, authenticated;

create trigger bof_manual_evidence_withdrawal_stamp
    before insert or update on public.business_assessment_manual_evidence_withdrawals
    for each row
    execute function public.stamp_bof_manual_evidence_withdrawal_at();

alter table public.business_assessment_manual_evidence_withdrawals enable row level security;
revoke all on table public.business_assessment_manual_evidence_withdrawals from public, anon, authenticated;
grant select, insert on table public.business_assessment_manual_evidence_withdrawals to authenticated;
grant all on table public.business_assessment_manual_evidence_withdrawals to service_role;

create policy "Swayphics admins can view manual evidence withdrawal records"
    on public.business_assessment_manual_evidence_withdrawals
    for select
    to authenticated
    using (public.is_swayphics_admin());

create policy "Swayphics admins can record evidence withdrawals"
    on public.business_assessment_manual_evidence_withdrawals
    for insert
    to authenticated
    with check (
        public.is_swayphics_admin()
        and recorded_by = auth.uid()
        and identity_verified = true
        and consent_version = 'bof-public-presence-manual-v2'
        and exists (
            select 1
              from public.business_assessments as assessment
             where assessment.id = assessment_id
               and assessment.business_profile #>> '{public_presence,inspection_consent}' = 'true'
               and assessment.business_profile #>> '{public_presence,inspection_consent_version}' = 'bof-public-presence-manual-v2'
        )
    );

-- The browser cannot append new evidence after a withdrawal has been recorded.
drop policy if exists "Swayphics admins can append manual business assessment evidence"
    on public.business_assessment_manual_evidence;

create policy "Swayphics admins can append manual business assessment evidence"
    on public.business_assessment_manual_evidence
    for insert
    to authenticated
    with check (
        public.is_swayphics_admin()
        and captured_by = auth.uid()
        and consent_version = 'bof-public-presence-manual-v2'
        and exists (
            select 1
              from public.business_assessments as assessment
             where assessment.id = business_assessment_manual_evidence.assessment_id
               and assessment.business_profile #>> '{public_presence,inspection_consent}' = 'true'
               and assessment.business_profile #>> '{public_presence,inspection_consent_version}' = 'bof-public-presence-manual-v2'
        )
        and not exists (
            select 1
              from public.business_assessment_manual_evidence_withdrawals as withdrawal
             where withdrawal.assessment_id = business_assessment_manual_evidence.assessment_id
        )
    );

-- The existing evidence clock trigger now makes both timestamps authoritative.
create or replace function public.stamp_business_assessment_manual_evidence_created_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
    if tg_op = 'INSERT' then
        new.created_at := pg_catalog.statement_timestamp();
        new.observed_at := new.created_at;
        new.expires_at := new.created_at + interval '90 days';
    else
        new.created_at := old.created_at;
        new.observed_at := old.observed_at;
        new.expires_at := old.expires_at;
    end if;
    return new;
end;
$function$;

comment on function public.stamp_business_assessment_manual_evidence_created_at() is
    'Stamps observed_at, created_at and expires_at using database time on insert and preserves them on update.';

comment on table public.business_assessment_manual_evidence_withdrawals is
    'Append-only record that a verified respondent withdrew permission for manual public-presence review. Blocks further evidence inserts; it does not automatically delete historical evidence.';
comment on column public.business_assessment_manual_evidence_withdrawals.identity_verified is
    'Must be true before a withdrawal is recorded. Do not collect or store identity-document copies or sensitive verification details.';
comment on column public.business_assessment_manual_evidence_withdrawals.request_reference is
    'Optional internal case reference only. Do not paste the respondent message, email address, phone number or identity documents.';
