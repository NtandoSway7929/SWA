-- Swayphics Business Opportunity Finder (BOF) production foundation,
-- internal proactive discovery, append-only manual evidence ledger,
-- POPIA privacy-request register, 6-argument CRM conversion integrity,
-- and 8-day rate-limit hardening.
-- Forward-only and idempotent against both production (where 20261126162735
-- and 20261126181839 are already applied) and fresh disposable databases.

begin;

create table if not exists public.business_assessments (
    id uuid primary key default gen_random_uuid(),
    assessment_version text not null check (length(btrim(assessment_version)) between 1 and 64),
    status text not null default 'completed'
        check (status in ('completed', 'contact_requested', 'converted', 'archived')),
    business_name text,
    industry text not null check (length(btrim(industry)) between 1 and 80),
    business_profile jsonb not null default '{}'::jsonb,
    responses jsonb not null default '[]'::jsonb,
    findings jsonb not null default '[]'::jsonb,
    report jsonb not null default '{}'::jsonb,
    contact_requested boolean not null default false,
    contact_requested_at timestamptz,
    contact_notice_version text,
    submission_key uuid not null unique,
    lead_id uuid references public.leads(id) on delete set null,
    submitted_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint business_assessments_profile_object check (jsonb_typeof(business_profile) = 'object'),
    constraint business_assessments_responses_array check (jsonb_typeof(responses) = 'array'),
    constraint business_assessments_findings_array check (jsonb_typeof(findings) = 'array'),
    constraint business_assessments_report_object check (jsonb_typeof(report) = 'object')
);

alter table public.business_assessments
    add column if not exists discovery_origin text not null default 'public_diagnostic',
    add column if not exists qualification_status text not null default 'unreviewed',
    add column if not exists qualification_notes text,
    add column if not exists qualified_by uuid references public.admin_users(user_id) on delete set null,
    add column if not exists qualified_at timestamptz,
    add column if not exists created_by_admin uuid references public.admin_users(user_id) on delete set null,
    add column if not exists public_presence_urls jsonb not null default '{}'::jsonb,
    add column if not exists inspection_consent_granted boolean not null default false,
    add column if not exists inspection_consent_version text,
    add column if not exists report_access_token_hash text,
    add column if not exists report_access_expires_at timestamptz;

do $block$
begin
    if not exists (
        select 1 from pg_catalog.pg_constraint
        where conrelid = 'public.business_assessments'::regclass
          and conname = 'business_assessments_discovery_origin_check'
    ) then
        alter table public.business_assessments
            add constraint business_assessments_discovery_origin_check
            check (discovery_origin in ('public_diagnostic', 'internal_research'));
    end if;

    if not exists (
        select 1 from pg_catalog.pg_constraint
        where conrelid = 'public.business_assessments'::regclass
          and conname = 'business_assessments_qualification_status_check'
    ) then
        alter table public.business_assessments
            add constraint business_assessments_qualification_status_check
            check (qualification_status in (
                'unreviewed', 'researching', 'qualified_for_outreach',
                'nurture', 'disqualified', 'converted'
            ));
    end if;

    if not exists (
        select 1 from pg_catalog.pg_constraint
        where conrelid = 'public.business_assessments'::regclass
          and conname = 'business_assessments_public_presence_urls_object'
    ) then
        alter table public.business_assessments
            add constraint business_assessments_public_presence_urls_object
            check (jsonb_typeof(public_presence_urls) = 'object');
    end if;
end;
$block$;

create index if not exists business_assessments_submitted_at_idx
    on public.business_assessments (submitted_at desc);
create index if not exists business_assessments_status_submitted_at_idx
    on public.business_assessments (status, submitted_at desc);
create index if not exists business_assessments_origin_qual_idx
    on public.business_assessments (discovery_origin, qualification_status, submitted_at desc);
create index if not exists business_assessments_lead_id_idx
    on public.business_assessments (lead_id)
    where lead_id is not null;
create unique index if not exists business_assessments_report_token_hash_uidx
    on public.business_assessments (report_access_token_hash)
    where report_access_token_hash is not null;

alter table public.website_enquiries
    add column if not exists source text not null default 'Website',
    add column if not exists assessment_id uuid references public.business_assessments(id) on delete set null;

create unique index if not exists website_enquiries_assessment_id_unique
    on public.website_enquiries (assessment_id)
    where assessment_id is not null;

alter table public.business_assessments enable row level security;

revoke all on table public.business_assessments from public, anon, authenticated;
grant select on table public.business_assessments to authenticated;
grant select, insert, update on table public.business_assessments to service_role;

drop policy if exists "Swayphics admins can view business assessments" on public.business_assessments;
create policy "Swayphics admins can view business assessments"
    on public.business_assessments
    for select
    to authenticated
    using ((select public.is_swayphics_admin()));

-- Rate limiting table and hardened 8-day retention RPC
create table if not exists public.business_assessment_rate_limits (
    scope text not null,
    identifier_hash text not null,
    attempts integer not null default 1 check (attempts > 0),
    window_started_at timestamptz not null default now(),
    primary key (scope, identifier_hash)
);

alter table public.business_assessment_rate_limits enable row level security;
revoke all on table public.business_assessment_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.business_assessment_rate_limits to service_role;

create or replace function public.take_business_assessment_rate_limit(
    p_scope text,
    p_identifier_hash text,
    p_max_attempts integer,
    p_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
    v_attempts integer;
    v_window_started_at timestamptz;
    v_retry_after integer;
begin
    if p_scope is null or p_scope not in (
        'assessment_ip',
        'contact_ip',
        'contact_email',
        'testimonial_ip',
        'newsletter_ip',
        'newsletter_email',
        'report_lookup_ip'
    )
       or p_identifier_hash is null or p_identifier_hash !~ '^[a-f0-9]{64}$'
       or p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 100
       or p_window_seconds is null or p_window_seconds < 60 or p_window_seconds > 604800 then
        raise exception 'Invalid rate limit parameters.' using errcode = '22023';
    end if;

    -- Retain rate-limit buckets for 8 days (exceeding the 7-day max window).
    delete from public.business_assessment_rate_limits
     where window_started_at < now() - interval '8 days';

    insert into public.business_assessment_rate_limits as current_limit
        (scope, identifier_hash, attempts, window_started_at)
    values
        (p_scope, p_identifier_hash, 1, now())
    on conflict (scope, identifier_hash) do update
        set attempts = case
                when current_limit.window_started_at <= now() - make_interval(secs => p_window_seconds)
                    then 1
                else current_limit.attempts + 1
            end,
            window_started_at = case
                when current_limit.window_started_at <= now() - make_interval(secs => p_window_seconds)
                    then now()
                else current_limit.window_started_at
            end
    returning current_limit.attempts, current_limit.window_started_at
        into v_attempts, v_window_started_at;

    v_retry_after := greatest(
        1,
        ceil(extract(epoch from (
            v_window_started_at + make_interval(secs => p_window_seconds) - now()
        )))::integer
    );

    return query
        select
            v_attempts <= p_max_attempts,
            case when v_attempts <= p_max_attempts then 0 else v_retry_after end;
end;
$function$;

revoke all on function public.take_business_assessment_rate_limit(text, text, integer, integer)
    from public, anon, authenticated;
grant execute on function public.take_business_assessment_rate_limit(text, text, integer, integer)
    to service_role;

-- Append-only manual evidence ledger (RLS: admins can SELECT and INSERT only)
create table if not exists public.business_assessment_manual_evidence (
    id uuid primary key default gen_random_uuid(),
    assessment_id uuid not null references public.business_assessments(id) on delete cascade,
    source_category text not null check (source_category in (
        'website', 'google_business_profile', 'social_profile',
        'directory_or_tender', 'respondent_answers', 'other_public_source'
    )),
    source_url text,
    evidence_classification text not null check (evidence_classification in (
        'observed', 'self_reported', 'inferred', 'not_checked', 'blocked', 'ambiguous'
    )),
    identity_match_status text not null default 'not_checked' check (identity_match_status in (
        'confirmed', 'ambiguous', 'rejected', 'not_checked'
    )),
    identity_match_basis text,
    opportunity_category text check (opportunity_category is null or opportunity_category in (
        'customer_acquisition', 'conversion_architecture', 'operations_and_response',
        'brand_and_credibility', 'retention_and_reputation', 'competitive_advantage'
    )),
    finding_assessment text check (finding_assessment is null or finding_assessment in (
        'opportunity_signal', 'strength_signal', 'context', 'validation_needed'
    )),
    observation text not null check (length(btrim(observation)) between 4 and 600),
    confidence_basis text not null check (length(btrim(confidence_basis)) between 4 and 400),
    supporting_excerpt text check (supporting_excerpt is null or length(supporting_excerpt) <= 500),
    collection_method text not null default 'manual_analyst_review' check (collection_method in (
        'manual_analyst_review', 'respondent_submission', 'native_research_daemon'
    )),
    observed_at timestamptz not null default now(),
    captured_by uuid not null references public.admin_users(user_id) on delete restrict,
    retention_expires_at timestamptz not null default (now() + interval '180 days'),
    retention_hold boolean not null default false,
    created_at timestamptz not null default now()
);

create index if not exists business_assessment_manual_evidence_assessment_idx
    on public.business_assessment_manual_evidence (assessment_id, created_at desc);

alter table public.business_assessment_manual_evidence enable row level security;
revoke all on table public.business_assessment_manual_evidence from public, anon, authenticated;
grant select, insert on table public.business_assessment_manual_evidence to authenticated;
grant select, insert on table public.business_assessment_manual_evidence to service_role;

drop policy if exists "Swayphics admins can read BOF manual evidence" on public.business_assessment_manual_evidence;
create policy "Swayphics admins can read BOF manual evidence"
    on public.business_assessment_manual_evidence
    for select
    to authenticated
    using ((select public.is_swayphics_admin()));

drop policy if exists "Swayphics admins can append BOF manual evidence" on public.business_assessment_manual_evidence;
create policy "Swayphics admins can append BOF manual evidence"
    on public.business_assessment_manual_evidence
    for insert
    to authenticated
    with check (
        (select public.is_swayphics_admin())
        and captured_by = auth.uid()
    );

-- POPIA privacy-request register
create table if not exists public.business_assessment_privacy_requests (
    id uuid primary key default gen_random_uuid(),
    assessment_id uuid not null references public.business_assessments(id) on delete cascade,
    request_type text not null check (request_type in ('access', 'correction', 'withdrawal', 'deletion')),
    status text not null default 'received' check (status in ('received', 'verified', 'completed', 'declined')),
    requester_notes text,
    verification_method text,
    handled_by uuid references public.admin_users(user_id) on delete set null,
    resolved_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists business_assessment_privacy_requests_assessment_idx
    on public.business_assessment_privacy_requests (assessment_id, created_at desc);

alter table public.business_assessment_privacy_requests enable row level security;
revoke all on table public.business_assessment_privacy_requests from public, anon, authenticated;
grant select, insert, update on table public.business_assessment_privacy_requests to authenticated;

drop policy if exists "Swayphics admins manage BOF privacy requests" on public.business_assessment_privacy_requests;
create policy "Swayphics admins manage BOF privacy requests"
    on public.business_assessment_privacy_requests
    for all
    to authenticated
    using ((select public.is_swayphics_admin()))
    with check ((select public.is_swayphics_admin()));

-- Atomic contact request RPC (first-write-wins idempotency)
create or replace function public.request_business_assessment_contact(
    p_assessment_id uuid,
    p_submission_key uuid,
    p_contact_name text,
    p_email text,
    p_phone text,
    p_preferred_contact_method text,
    p_message text,
    p_notice_version text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_assessment public.business_assessments%rowtype;
    v_existing_enquiry_id uuid;
    v_enquiry_id uuid;
    v_summary text;
begin
    if p_assessment_id is null or p_submission_key is null then
        raise exception 'Assessment reference is required.' using errcode = '22023';
    end if;

    select *
      into v_assessment
      from public.business_assessments ba
     where ba.id = p_assessment_id
       and ba.submission_key = p_submission_key
     for update;

    if not found then
        raise exception 'Assessment not found.' using errcode = 'P0002';
    end if;

    select we.id
      into v_existing_enquiry_id
      from public.website_enquiries we
     where we.assessment_id = v_assessment.id
     limit 1;

    if v_existing_enquiry_id is not null then
        return v_existing_enquiry_id;
    end if;

    v_summary := coalesce(nullif(btrim(p_message), ''), 'Requested follow-up from Business Opportunity Finder report.')
        || E'\nPreferred channel: ' || coalesce(nullif(btrim(p_preferred_contact_method), ''), 'email');

    insert into public.website_enquiries (
        name, business_name, email, phone, service, message, status, source, assessment_id
    ) values (
        btrim(p_contact_name),
        nullif(btrim(coalesce(v_assessment.business_name, '')), ''),
        nullif(btrim(coalesce(p_email, '')), ''),
        nullif(btrim(coalesce(p_phone, '')), ''),
        'Business Opportunity Finder',
        v_summary,
        'new',
        'Business Opportunity Finder',
        v_assessment.id
    )
    returning id into v_enquiry_id;

    update public.business_assessments
       set contact_requested = true,
           contact_requested_at = now(),
           contact_notice_version = coalesce(nullif(btrim(p_notice_version), ''), 'bof-contact-v1'),
           status = case when status = 'completed' then 'contact_requested' else status end,
           updated_at = now()
     where id = v_assessment.id;

    return v_enquiry_id;
end;
$function$;

revoke all on function public.request_business_assessment_contact(uuid, uuid, text, text, text, text, text, text)
    from public, anon, authenticated;
grant execute on function public.request_business_assessment_contact(uuid, uuid, text, text, text, text, text, text)
    to service_role;

-- Admin RPC: create proactive internal business discovery dossier
create or replace function public.admin_create_internal_business_discovery(
    p_business_name text,
    p_industry text,
    p_business_profile jsonb,
    p_public_presence_urls jsonb,
    p_findings jsonb,
    p_report jsonb,
    p_qualification_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_admin_id uuid := auth.uid();
    v_id uuid;
begin
    if not (select public.is_swayphics_admin()) then
        raise exception 'Administrator access is required.' using errcode = '42501';
    end if;

    if p_business_name is null or length(btrim(p_business_name)) < 2 then
        raise exception 'Business trading name is required.' using errcode = '22023';
    end if;

    insert into public.business_assessments (
        assessment_version,
        status,
        discovery_origin,
        qualification_status,
        qualification_notes,
        business_name,
        industry,
        business_profile,
        public_presence_urls,
        responses,
        findings,
        report,
        contact_requested,
        submission_key,
        created_by_admin,
        submitted_at
    ) values (
        'bof-internal-v2',
        'completed',
        'internal_research',
        'researching',
        nullif(btrim(coalesce(p_qualification_notes, '')), ''),
        btrim(p_business_name),
        coalesce(nullif(btrim(p_industry), ''), 'other'),
        coalesce(p_business_profile, '{}'::jsonb),
        coalesce(p_public_presence_urls, '{}'::jsonb),
        '[]'::jsonb,
        coalesce(p_findings, '[]'::jsonb),
        coalesce(p_report, '{}'::jsonb),
        false,
        gen_random_uuid(),
        v_admin_id,
        now()
    )
    returning id into v_id;

    return v_id;
end;
$function$;

revoke all on function public.admin_create_internal_business_discovery(text, text, jsonb, jsonb, jsonb, jsonb, text)
    from public, anon, authenticated;
grant execute on function public.admin_create_internal_business_discovery(text, text, jsonb, jsonb, jsonb, jsonb, text)
    to authenticated;

-- Admin RPC: update prospect qualification state
create or replace function public.admin_update_business_assessment_qualification(
    p_assessment_id uuid,
    p_qualification_status text,
    p_qualification_notes text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
    if not (select public.is_swayphics_admin()) then
        raise exception 'Administrator access is required.' using errcode = '42501';
    end if;

    if p_qualification_status is null or p_qualification_status not in (
        'unreviewed', 'researching', 'qualified_for_outreach', 'nurture', 'disqualified'
    ) then
        raise exception 'Invalid qualification status.' using errcode = '22023';
    end if;

    update public.business_assessments
       set qualification_status = p_qualification_status,
           qualification_notes = coalesce(nullif(btrim(p_qualification_notes), ''), qualification_notes),
           qualified_by = auth.uid(),
           qualified_at = now(),
           updated_at = now()
     where id = p_assessment_id;

    return found;
end;
$function$;

revoke all on function public.admin_update_business_assessment_qualification(uuid, text, text)
    from public, anon, authenticated;
grant execute on function public.admin_update_business_assessment_qualification(uuid, text, text)
    to authenticated;

-- Drop legacy 5-argument overload so PostgREST resolves the canonical 6-argument RPC unambiguously
drop function if exists public.convert_business_assessment_to_lead(uuid, text, uuid, text, boolean);

-- Hardened 6-argument CRM lead conversion RPC (backward compatible defaults)
create or replace function public.convert_business_assessment_to_lead(
    p_assessment_id uuid,
    p_action text,
    p_target_lead_id uuid default null,
    p_notes text default null,
    p_confirmed_match_ids uuid[] default null,
    p_allow_internal_promotion boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_assessment public.business_assessments%rowtype;
    v_enquiry public.website_enquiries%rowtype;
    v_lead_id uuid;
    v_lead_name text;
    v_business_name text;
    v_email text;
    v_phone text;
    v_notes text;
begin
    if not (select public.is_swayphics_admin()) then
        raise exception 'Administrator access is required.' using errcode = '42501';
    end if;

    if p_assessment_id is null or p_action is null or p_action not in ('create_new', 'link_existing') then
        raise exception 'Choose create_new or link_existing.' using errcode = '22023';
    end if;

    select *
      into v_assessment
      from public.business_assessments ba
     where ba.id = p_assessment_id
     for update;

    if not found then
        raise exception 'Business assessment not found.' using errcode = 'P0002';
    end if;

    if v_assessment.lead_id is not null then
        return v_assessment.lead_id;
    end if;

    select *
      into v_enquiry
      from public.website_enquiries we
     where we.assessment_id = v_assessment.id
     for update;

    if not found and not p_allow_internal_promotion then
        raise exception 'Only contact-requested assessments or explicitly qualified internal dossiers may be promoted to CRM leads.'
            using errcode = '22023';
    end if;

    if p_action = 'link_existing' then
        if p_target_lead_id is null then
            raise exception 'Select an existing lead to link.' using errcode = '22023';
        end if;

        select l.id
          into v_lead_id
          from public.leads l
         where l.id = p_target_lead_id
         for update;

        if not found then
            raise exception 'Selected lead does not exist.' using errcode = 'P0002';
        end if;
    else
        v_business_name := coalesce(
            nullif(btrim(v_assessment.business_name), ''),
            nullif(btrim(v_enquiry.business_name), ''),
            'Business Opportunity Assessment'
        );
        v_lead_name := coalesce(
            nullif(btrim(v_enquiry.name), ''),
            v_business_name
        );
        v_email := nullif(btrim(coalesce(v_enquiry.email, v_assessment.business_profile ->> 'contact_email', '')), '');
        v_phone := nullif(btrim(coalesce(v_enquiry.phone, v_assessment.business_profile ->> 'contact_phone', '')), '');
        v_notes := coalesce(nullif(btrim(p_notes), ''), 'Converted from Business Opportunity Finder dossier ' || v_assessment.id::text);

        insert into public.leads (
            name,
            business_name,
            email,
            phone,
            source,
            status,
            notes,
            last_contacted_at
        ) values (
            v_lead_name,
            v_business_name,
            v_email,
            v_phone,
            'Business Opportunity Finder',
            'new',
            v_notes,
            null
        )
        returning id into v_lead_id;
    end if;

    update public.business_assessments
       set lead_id = v_lead_id,
           status = 'converted',
           qualification_status = 'converted',
           qualified_by = auth.uid(),
           qualified_at = coalesce(qualified_at, now()),
           updated_at = now()
     where id = v_assessment.id;

    if v_enquiry.id is not null then
        update public.website_enquiries
           set converted_lead_id = v_lead_id
         where id = v_enquiry.id
           and converted_lead_id is null;
    end if;

    return v_lead_id;
end;
$function$;

revoke all on function public.convert_business_assessment_to_lead(uuid, text, uuid, text, uuid[], boolean)
    from public, anon, authenticated;
grant execute on function public.convert_business_assessment_to_lead(uuid, text, uuid, text, uuid[], boolean)
    to authenticated;

-- Service-role-only lookup for signed 7-day public report revisit
create or replace function public.get_business_assessment_by_token(
    p_token_hash text
)
returns table (
    id uuid,
    assessment_version text,
    business_name text,
    industry text,
    report jsonb,
    contact_requested boolean,
    submitted_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
    if p_token_hash is null or length(btrim(p_token_hash)) <> 64 then
        return;
    end if;

    return query
    select
        ba.id,
        ba.assessment_version,
        ba.business_name,
        ba.industry,
        ba.report,
        ba.contact_requested,
        ba.submitted_at
    from public.business_assessments ba
    where ba.report_access_token_hash = btrim(p_token_hash)
      and (ba.report_access_expires_at is null or ba.report_access_expires_at > now())
    limit 1;
end;
$function$;

revoke all on function public.get_business_assessment_by_token(text)
    from public, anon, authenticated;
grant execute on function public.get_business_assessment_by_token(text)
    to service_role;

notify pgrst, 'reload schema';

commit;
