-- Secure prospect workspace: pre-conversion access, service onboarding and proposal review.
-- Prospect records remain leads until the existing conversion workflow is used.
begin;

create table if not exists public.swayphics_lead_portal_tokens (
    id uuid primary key default gen_random_uuid(),
    lead_id uuid not null references public.leads(id) on delete cascade,
    token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
    active boolean not null default true,
    expires_at timestamptz not null,
    created_by uuid references public.admin_users(user_id) on delete set null,
    last_used_at timestamptz,
    request_count integer not null default 0 check (request_count >= 0),
    request_window_started_at timestamptz,
    created_at timestamptz not null default now()
);

create index if not exists swayphics_lead_portal_tokens_lead_created_idx
    on public.swayphics_lead_portal_tokens (lead_id, created_at desc);

create index if not exists swayphics_lead_portal_tokens_active_expiry_idx
    on public.swayphics_lead_portal_tokens (expires_at)
    where active = true;

create table if not exists public.swayphics_lead_portal_onboarding (
    id uuid primary key default gen_random_uuid(),
    lead_id uuid not null unique references public.leads(id) on delete cascade,
    data jsonb not null default '{}'::jsonb,
    status text not null default 'draft' check (status in ('draft','submitted')),
    submitted_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint swayphics_lead_portal_onboarding_data_object_check
        check (jsonb_typeof(data) = 'object')
);

alter table public.swayphics_lead_portal_tokens enable row level security;
alter table public.swayphics_lead_portal_onboarding enable row level security;

drop policy if exists "Swayphics admins can view prospect portal tokens"
    on public.swayphics_lead_portal_tokens;
create policy "Swayphics admins can view prospect portal tokens"
    on public.swayphics_lead_portal_tokens
    for select to authenticated
    using (public.is_swayphics_admin());

drop policy if exists "Swayphics admins can view prospect onboarding"
    on public.swayphics_lead_portal_onboarding;
create policy "Swayphics admins can view prospect onboarding"
    on public.swayphics_lead_portal_onboarding
    for select to authenticated
    using (public.is_swayphics_admin());

revoke all on table public.swayphics_lead_portal_tokens
    from public, anon, authenticated, service_role;
revoke all on table public.swayphics_lead_portal_onboarding
    from public, anon, authenticated, service_role;
grant select on table public.swayphics_lead_portal_tokens to authenticated;
grant select on table public.swayphics_lead_portal_onboarding to authenticated;

create or replace function public.admin_issue_swayphics_lead_portal(
    p_lead_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_lead public.leads%rowtype;
    v_token text;
    v_expires_at timestamptz;
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Only an authenticated Swayphics administrator can issue prospect portal access.'
            using errcode = '42501';
    end if;

    select *
      into v_lead
      from public.leads l
     where l.id = p_lead_id
     for update;

    if not found then
        raise exception 'The prospect record could not be found.'
            using errcode = 'P0002';
    end if;

    if v_lead.converted_client_id is not null
       or lower(coalesce(v_lead.status, '')) in ('won', 'lost', 'not interested') then
        raise exception 'This prospect has already been converted. Use the client portal instead.'
            using errcode = '55000';
    end if;

    if coalesce(v_lead.email_consent_required, false)
       and coalesce(v_lead.email_consent_status, '') <> 'granted' then
        raise exception 'Recorded email consent is required before sending a prospect portal invitation.'
            using errcode = '42501';
    end if;

    if nullif(trim(coalesce(v_lead.email, '')), '') is null
       or lower(trim(v_lead.email)) !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then
        raise exception 'Add a valid email address to the prospect before issuing portal access.'
            using errcode = '22023';
    end if;

    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_expires_at := now() + interval '30 days';

    update public.swayphics_lead_portal_tokens
       set active = false
     where lead_id = p_lead_id
       and active = true;

    insert into public.swayphics_lead_portal_tokens (
        lead_id, token_hash, expires_at, created_by
    ) values (
        p_lead_id,
        encode(extensions.digest(v_token, 'sha256'), 'hex'),
        v_expires_at,
        auth.uid()
    );

    return jsonb_build_object(
        'ok', true,
        'token', v_token,
        'lead_id', v_lead.id,
        'business_name', v_lead.business_name,
        'contact_name', coalesce(v_lead.contact_name, ''),
        'recipient_email', lower(trim(v_lead.email)),
        'service_interest', coalesce(v_lead.service_interest, ''),
        'expires_at', v_expires_at
    );
end;
$function$;

create or replace function public.get_swayphics_lead_portal(
    p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_token public.swayphics_lead_portal_tokens%rowtype;
    v_lead public.leads%rowtype;
    v_proposal jsonb;
    v_quote jsonb;
begin
    if p_token is null or length(btrim(p_token)) < 32 or length(btrim(p_token)) > 512 then
        return jsonb_build_object('ok', false, 'error', 'This prospect portal link is invalid or has expired.');
    end if;

    select *
      into v_token
      from public.swayphics_lead_portal_tokens t
     where t.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex')
       and t.active = true
       and t.expires_at > now()
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'error', 'This prospect portal link is invalid or has expired.');
    end if;

    if v_token.request_window_started_at is null
       or v_token.request_window_started_at < now() - interval '1 day' then
        update public.swayphics_lead_portal_tokens
           set request_count = 1,
               request_window_started_at = now(),
               last_used_at = now()
         where id = v_token.id;
    else
        if v_token.request_count >= 300 then
            return jsonb_build_object('ok', false, 'error', 'This portal has reached its daily request limit. Please contact Swayphics.');
        end if;
        update public.swayphics_lead_portal_tokens
           set request_count = request_count + 1,
               last_used_at = now()
         where id = v_token.id;
    end if;

    select *
      into v_lead
      from public.leads l
     where l.id = v_token.lead_id
       and l.converted_client_id is null
       and lower(coalesce(l.status, '')) not in ('won', 'lost', 'not interested')
       and (
           not coalesce(l.email_consent_required, false)
           or l.email_consent_status = 'granted'
       );

    if not found then
        return jsonb_build_object('ok', false, 'error', 'This prospect workspace is no longer available. Contact Swayphics for the correct access link.');
    end if;

    select jsonb_build_object(
        'id', p.id,
        'title', pv.title,
        'subject', pv.subject,
        'content', pv.content,
        'version', pv.version_number,
        'updated_at', pv.created_at,
        'sections', coalesce(pv.structured_content->'sections', '{}'::jsonb)
    )
      into v_proposal
      from public.lead_proposals p
      join public.lead_proposal_versions pv
        on pv.proposal_id = p.id
       and pv.version_number = p.current_version
     where p.lead_id = v_lead.id
       and p.status = 'approved'
       and pv.status = 'approved'
     order by p.updated_at desc
     limit 1;

    select jsonb_build_object(
        'id', q.id,
        'quote_number', q.quote_number,
        'title', q.title,
        'status', q.status,
        'valid_until', q.valid_until,
        'notes', q.notes,
        'once_off_subtotal', q.once_off_subtotal,
        'monthly_recurring_subtotal', q.monthly_recurring_subtotal,
        'yearly_recurring_subtotal', q.yearly_recurring_subtotal,
        'initial_subtotal', q.initial_subtotal,
        'discount', q.discount,
        'vat_rate', q.vat_rate,
        'vat_amount', q.vat_amount,
        'amount', q.amount,
        'items', coalesce((
            select jsonb_agg(
                jsonb_build_object(
                    'service_name', qi.service_name_snapshot,
                    'description', qi.description,
                    'quantity', qi.quantity,
                    'unit_price', qi.unit_price,
                    'line_total', qi.line_total,
                    'billing_interval', qi.billing_interval
                )
                order by qi.position, qi.created_at
            )
            from public.quote_items qi
            where qi.quote_id = q.id
        ), '[]'::jsonb),
        'response', (
            select jsonb_build_object(
                'decision', r.decision,
                'respondent_name', r.respondent_name,
                'message', r.message,
                'submitted_at', r.submitted_at,
                'terms_accepted', r.terms_accepted,
                'terms_url', r.terms_url
            )
            from public.quote_review_responses r
            where r.quote_id = q.id
            order by r.submitted_at desc
            limit 1
        )
    )
      into v_quote
      from public.quotes q
     where q.lead_id = v_lead.id
       and q.proposal_id = (v_proposal->>'id')::uuid
       and q.proposal_version_id = (
           select pv.id
           from public.lead_proposals p
           join public.lead_proposal_versions pv
             on pv.proposal_id = p.id
            and pv.version_number = p.current_version
           where p.id = (v_proposal->>'id')::uuid
             and p.lead_id = v_lead.id
             and p.status = 'approved'
             and pv.status = 'approved'
           limit 1
       )
       and q.status in ('sent', 'accepted', 'rejected')
     order by q.created_at desc
     limit 1;

    return jsonb_build_object(
        'ok', true,
        'prospect', true,
        'client', jsonb_build_object(
            'id', v_lead.id,
            'business_name', v_lead.business_name,
            'contact_name', coalesce(v_lead.contact_name, ''),
            'email', coalesce(v_lead.email, ''),
            'phone', coalesce(v_lead.phone, ''),
            'service_interest', coalesce(v_lead.service_interest, ''),
            'status', v_lead.status
        ),
        'proposal', v_proposal,
        'quote', v_quote
    );
end;
$function$;

create or replace function public.get_swayphics_lead_onboarding(
    p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_token public.swayphics_lead_portal_tokens%rowtype;
    v_row public.swayphics_lead_portal_onboarding%rowtype;
    v_onboarding jsonb;
begin
    select *
      into v_token
      from public.swayphics_lead_portal_tokens t
     where p_token is not null
       and length(btrim(p_token)) between 32 and 512
       and t.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex')
       and t.active = true
       and t.expires_at > now()
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'error', 'This prospect portal link is invalid or has expired.');
    end if;

    if exists (
        select 1 from public.leads l
        where l.id = v_token.lead_id
          and (
              l.converted_client_id is not null
              or lower(coalesce(l.status, '')) in ('won', 'lost', 'not interested')
              or (
                  coalesce(l.email_consent_required, false)
                  and l.email_consent_status <> 'granted'
              )
          )
    ) then
        return jsonb_build_object('ok', false, 'error', 'This prospect workspace is no longer available.');
    end if;

    select *
      into v_row
      from public.swayphics_lead_portal_onboarding o
     where o.lead_id = v_token.lead_id;

    if not found then
        v_onboarding := jsonb_build_object(
            'status', 'draft',
            'services', '[]'::jsonb,
            'service_context', jsonb_build_object(
                'version', 1,
                'selected_services', '[]'::jsonb,
                'answers', '{}'::jsonb
            )
        );
    else
        v_onboarding := v_row.data || jsonb_build_object(
            'status', v_row.status,
            'submitted_at', v_row.submitted_at
        );
    end if;

    return jsonb_build_object('ok', true, 'onboarding', v_onboarding);
end;
$function$;

create or replace function public.save_swayphics_lead_onboarding(
    p_token text,
    p_data jsonb,
    p_submit boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_token public.swayphics_lead_portal_tokens%rowtype;
    v_existing public.swayphics_lead_portal_onboarding%rowtype;
    v_saved public.swayphics_lead_portal_onboarding%rowtype;
    v_context jsonb;
    v_selected jsonb;
    v_answers jsonb;
    v_id text;
    v_status text := case when p_submit then 'submitted' else 'draft' end;
    v_saved public.swayphics_lead_portal_onboarding%rowtype;
begin
    if p_data is null or jsonb_typeof(p_data) <> 'object' then
        return jsonb_build_object('ok', false, 'error', 'The onboarding information is invalid.');
    end if;
    if octet_length(p_data::text) > 65536 then
        return jsonb_build_object('ok', false, 'error', 'The onboarding information is too large.');
    end if;

    select *
      into v_token
      from public.swayphics_lead_portal_tokens t
     where p_token is not null
       and length(btrim(p_token)) between 32 and 512
       and t.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex')
       and t.active = true
       and t.expires_at > now()
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'error', 'This prospect portal link is invalid or has expired.');
    end if;

    if v_token.request_window_started_at is not null
       and v_token.request_window_started_at >= now() - interval '1 day'
       and v_token.request_count >= 300 then
        return jsonb_build_object('ok', false, 'error', 'This portal has reached its daily request limit.');
    end if;

    update public.swayphics_lead_portal_tokens
       set request_count = case
               when request_window_started_at is null
                 or request_window_started_at < now() - interval '1 day' then 1
               else request_count + 1
           end,
           request_window_started_at = case
               when request_window_started_at is null
                 or request_window_started_at < now() - interval '1 day' then now()
               else request_window_started_at
           end,
           last_used_at = now()
     where id = v_token.id;

    if exists (
        select 1 from public.leads l
        where l.id = v_token.lead_id
          and (
              l.converted_client_id is not null
              or lower(coalesce(l.status, '')) in ('won', 'lost', 'not interested')
              or (
                  coalesce(l.email_consent_required, false)
                  and l.email_consent_status <> 'granted'
              )
          )
    ) then
        return jsonb_build_object('ok', false, 'error', 'This prospect workspace is no longer available.');
    end if;

    select * into v_existing
      from public.swayphics_lead_portal_onboarding o
     where o.lead_id = v_token.lead_id
     for update;
    if found and v_existing.status = 'submitted' then
        return jsonb_build_object(
            'ok', true,
            'onboarding', v_existing.data || jsonb_build_object(
                'status', v_existing.status,
                'submitted_at', v_existing.submitted_at
            )
        );
    end if;

    v_context := p_data->'service_context';
    if jsonb_typeof(v_context) <> 'object' then
        return jsonb_build_object('ok', false, 'error', 'Select the service or services you would like to discuss.');
    end if;

    v_selected := coalesce(v_context->'selected_services', '[]'::jsonb);
    v_answers := coalesce(v_context->'answers', '{}'::jsonb);
    if jsonb_typeof(v_selected) <> 'array' or jsonb_typeof(v_answers) <> 'object' then
        return jsonb_build_object('ok', false, 'error', 'The selected services or their answers are invalid.');
    end if;

    if exists (
        select 1
        from jsonb_array_elements_text(v_selected) as s(service_id)
        where s.service_id not in (
            'google_business_profile', 'website', 'brand_identity', 'social_media',
            'graphic_design', 'content_creation', 'digital_marketing', 'other'
        )
    ) then
        return jsonb_build_object('ok', false, 'error', 'A selected service is not recognised.');
    end if;

    if p_submit then
        if length(trim(coalesce(p_data->>'business_name', ''))) < 2 then
            return jsonb_build_object('ok', false, 'error', 'Please provide the business name.');
        end if;
        if jsonb_array_length(v_selected) < 1 then
            return jsonb_build_object('ok', false, 'error', 'Please select at least one service.');
        end if;

        for v_id in select jsonb_array_elements_text(v_selected) loop
            if v_id = 'google_business_profile' and (
                length(trim(coalesce(v_answers->v_id->>'profile_status', ''))) < 2
                or length(trim(coalesce(v_answers->v_id->>'primary_goal', ''))) < 2
                or length(trim(coalesce(v_answers->v_id->>'service_areas', ''))) < 2
            ) then
                return jsonb_build_object('ok', false, 'error', 'Complete the Google Business Profile status, objective and service areas.');
            elsif v_id = 'website' and (
                length(trim(coalesce(v_answers->v_id->>'website_status', ''))) < 2
                or length(trim(coalesce(v_answers->v_id->>'website_goal', ''))) < 2
            ) then
                return jsonb_build_object('ok', false, 'error', 'Complete the website status and primary objective.');
            elsif v_id = 'brand_identity' and (
                length(trim(coalesce(v_answers->v_id->>'brand_stage', ''))) < 2
                or length(trim(coalesce(v_answers->v_id->>'target_audience', ''))) < 2
                or length(trim(coalesce(v_answers->v_id->>'brand_outcome', ''))) < 2
            ) then
                return jsonb_build_object('ok', false, 'error', 'Complete the brand stage, audience and desired brand outcome.');
            elsif v_id = 'social_media' and (
                length(trim(coalesce(v_answers->v_id->>'platforms', ''))) < 2
                or length(trim(coalesce(v_answers->v_id->>'social_goals', ''))) < 2
            ) then
                return jsonb_build_object('ok', false, 'error', 'Complete the social platforms and objectives.');
            elsif v_id = 'graphic_design'
               and length(trim(coalesce(v_answers->v_id->>'design_requirements', ''))) < 2 then
                return jsonb_build_object('ok', false, 'error', 'Describe the graphic design requirements.');
            elsif v_id = 'content_creation'
               and length(trim(coalesce(v_answers->v_id->>'content_goal', ''))) < 2 then
                return jsonb_build_object('ok', false, 'error', 'Describe what the content should achieve.');
            elsif v_id = 'digital_marketing'
               and length(trim(coalesce(v_answers->v_id->>'campaign_goal', ''))) < 2 then
                return jsonb_build_object('ok', false, 'error', 'Describe the digital marketing objective.');
            elsif v_id = 'other'
               and length(trim(coalesce(v_answers->v_id->>'service_brief', ''))) < 2 then
                return jsonb_build_object('ok', false, 'error', 'Describe the service you need.');
            end if;
        end loop;
    end if;

    insert into public.swayphics_lead_portal_onboarding (lead_id, data, status, submitted_at)
    values (
        v_token.lead_id,
        p_data,
        v_status,
        case when p_submit then now() else null end
    )
    on conflict (lead_id) do update
       set data = excluded.data,
           status = excluded.status,
           submitted_at = case
               when p_submit then now()
               else public.swayphics_lead_portal_onboarding.submitted_at
           end,
           updated_at = now()
    returning * into v_saved;

    return jsonb_build_object(
        'ok', true,
        'onboarding', v_saved.data || jsonb_build_object(
            'status', v_saved.status,
            'submitted_at', v_saved.submitted_at
        )
    );
end;
$function$;

create or replace function public.respond_swayphics_lead_portal_proposal(
    p_token text,
    p_quote_id uuid,
    p_decision text,
    p_respondent_name text,
    p_message text default null,
    p_confirmed boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_token public.swayphics_lead_portal_tokens%rowtype;
    v_lead public.leads%rowtype;
    v_quote public.quotes%rowtype;
    v_link public.quote_review_links%rowtype;
    v_existing public.quote_review_responses%rowtype;
    v_name text;
    v_message text;
    v_response_id uuid;
    v_submitted_at timestamptz;
    v_terms_url text := 'https://swayphics.co.za/terms-and-conditions/revisions/fa302aec3ab9fd2e8e6458f53726f48cae765e5e/';
    v_terms_sha text := 'e56d3f2fd1e4247dcff5bd40c9340542b1e414fc';
    v_acceptance_statement text :=
        'I confirm that I am authorised to accept this proposal on behalf of the business and agree to the proposal, commercial quotation and Swayphics Terms & Conditions.';
begin
    if p_token is null or length(btrim(p_token)) < 32 or length(btrim(p_token)) > 512 then
        raise exception 'This prospect portal link is invalid or has expired.' using errcode = '22023';
    end if;
    if p_decision is null or p_decision not in ('accepted', 'rejected') then
        raise exception 'Choose either accept or decline.' using errcode = '22023';
    end if;
    v_name := nullif(btrim(coalesce(p_respondent_name, '')), '');
    if v_name is null or length(v_name) < 2 or length(v_name) > 120 then
        raise exception 'Enter your full name (2 to 120 characters).' using errcode = '22023';
    end if;
    v_message := nullif(btrim(coalesce(p_message, '')), '');
    if length(coalesce(v_message, '')) > 2000 then
        raise exception 'The response note must be 2,000 characters or fewer.' using errcode = '22023';
    end if;
    if p_decision = 'accepted' and p_confirmed is not true then
        raise exception 'Confirm that you are authorised to accept this proposal and agree to the Swayphics Terms & Conditions before continuing.' using errcode = '22023';
    end if;

    select * into v_token
      from public.swayphics_lead_portal_tokens t
     where t.token_hash = encode(extensions.digest(btrim(p_token), 'sha256'), 'hex')
       and t.active = true
       and t.expires_at > now()
     for update;
    if not found then
        raise exception 'This prospect portal link is invalid or has expired.' using errcode = '22023';
    end if;
    if v_token.request_window_started_at is not null
       and v_token.request_window_started_at >= now() - interval '1 day'
       and v_token.request_count >= 300 then
        raise exception 'This portal has reached its daily request limit.' using errcode = '55000';
    end if;

    select * into v_lead
      from public.leads l
     where l.id = v_token.lead_id
       and l.converted_client_id is null
       and lower(coalesce(l.status, '')) not in ('won', 'lost', 'not interested')
       and (
           not coalesce(l.email_consent_required, false)
           or l.email_consent_status = 'granted'
       )
     for update;
    if not found then
        raise exception 'This prospect workspace is no longer available.' using errcode = '55000';
    end if;

    select * into v_quote
      from public.quotes q
     where q.id = p_quote_id
       and q.lead_id = v_token.lead_id
     for update;
    if not found then
        raise exception 'This quotation is no longer available in this prospect workspace.' using errcode = '55000';
    end if;

    -- Make acceptance idempotent when the response commits but the browser
    -- loses the RPC response and retries with the same prospect token.
    select * into v_existing
      from public.quote_review_responses r
     where r.quote_id = v_quote.id
       and r.proposal_version_id = v_quote.proposal_version_id
     order by r.submitted_at desc
     limit 1;
    if found then
        return jsonb_build_object(
            'success', true, 'already_submitted', true,
            'decision', v_existing.decision, 'quote_id', v_existing.quote_id,
            'submitted_at', v_existing.submitted_at,
            'terms_accepted', v_existing.terms_accepted,
            'terms_url', v_existing.terms_url,
            'terms_document_sha', v_existing.terms_document_sha,
            'acceptance_statement', v_existing.acceptance_statement
        );
    end if;

    if not exists (
        select 1
          from public.lead_proposals p
          join public.lead_proposal_versions pv
            on pv.proposal_id = p.id
           and pv.version_number = p.current_version
         where p.id = v_quote.proposal_id
           and p.lead_id = v_token.lead_id
           and p.status = 'approved'
           and pv.status = 'approved'
           and pv.id = v_quote.proposal_version_id
    ) then
        raise exception 'This quotation belongs to an older proposal revision. Contact Swayphics for the current version.'
            using errcode = '55000';
    end if;
    if v_quote.status <> 'sent' then
        raise exception 'This quotation is no longer awaiting a response.' using errcode = '55000';
    end if;
    if v_quote.valid_until is not null
       and v_quote.valid_until < (now() at time zone 'Africa/Johannesburg')::date then
        raise exception 'The quotation validity period has ended. Contact Swayphics for an updated proposal.' using errcode = '55000';
    end if;

    select * into v_link
      from public.quote_review_links l
     where l.quote_id = v_quote.id
       and l.proposal_version_id = v_quote.proposal_version_id
       and l.revoked_at is null
       and l.responded_at is null
       and l.expires_at > now()
     order by l.created_at desc
     limit 1
     for update;
    if not found then
        raise exception 'The proposal response window is closed. Contact Swayphics for an updated review link.' using errcode = '55000';
    end if;

    select * into v_existing
      from public.quote_review_responses r
     where r.review_link_id = v_link.id;
    if found then
        return jsonb_build_object(
            'success', true, 'already_submitted', true,
            'decision', v_existing.decision, 'quote_id', v_existing.quote_id,
            'submitted_at', v_existing.submitted_at,
            'terms_accepted', v_existing.terms_accepted,
            'terms_url', v_existing.terms_url
        );
    end if;

    insert into public.quote_review_responses (
        review_link_id, quote_id, proposal_version_id, decision,
        respondent_name, respondent_email, message,
        terms_accepted, terms_url, terms_document_sha, acceptance_statement
    ) values (
        v_link.id, v_quote.id, v_link.proposal_version_id, p_decision,
        v_name, v_link.recipient_email, v_message,
        p_decision = 'accepted',
        case when p_decision = 'accepted' then v_terms_url else null end,
        case when p_decision = 'accepted' then v_terms_sha else null end,
        case when p_decision = 'accepted' then v_acceptance_statement else null end
    )
    returning id, submitted_at into v_response_id, v_submitted_at;

    update public.quotes
       set status = p_decision, updated_at = now()
     where id = v_quote.id;

    update public.quote_review_links
       set responded_at = v_submitted_at
     where id = v_link.id;

    update public.quote_review_links
       set revoked_at = now(),
           revoke_reason = 'The prospect portal recorded a response for this quote.'
     where quote_id = v_quote.id
       and id <> v_link.id
       and revoked_at is null
       and responded_at is null;

    update public.swayphics_lead_portal_tokens
       set request_count = request_count + 1,
           last_used_at = now()
     where id = v_token.id;

    return jsonb_build_object(
        'success', true, 'already_submitted', false,
        'response_id', v_response_id, 'decision', p_decision,
        'quote_number', v_quote.quote_number, 'submitted_at', v_submitted_at,
        'terms_accepted', p_decision = 'accepted',
        'terms_url', case when p_decision = 'accepted' then v_terms_url else null end,
        'terms_document_sha', case when p_decision = 'accepted' then v_terms_sha else null end,
        'acceptance_statement', case when p_decision = 'accepted' then v_acceptance_statement else null end
    );
end;
$function$;

create or replace function public.transfer_swayphics_lead_portal_onboarding_to_client()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_data jsonb;
    v_status text;
    v_submitted_at timestamptz;
begin
    if new.converted_client_id is null
       or old.converted_client_id is not null
       or new.converted_client_id = old.converted_client_id then
        return new;
    end if;

    select o.data, o.status, o.submitted_at
      into v_data, v_status, v_submitted_at
      from public.swayphics_lead_portal_onboarding o
     where o.lead_id = new.id;

    if v_data is not null and not exists (
        select 1 from public.client_onboarding c
        where c.client_id = new.converted_client_id
    ) then
        insert into public.client_onboarding (
            client_id, business_name, contact_name, email, phone, address,
            operating_hours, social_links, services, daddy_deals_vouchers,
            daddy_deals_terms, voucher_redemption_process, booking_system,
            booking_process, booking_rules, booking_whatsapp, about_business,
            branding_notes, asset_notes, service_context, status, submitted_at
        ) values (
            new.converted_client_id,
            nullif(trim(v_data->>'business_name'), ''),
            nullif(trim(v_data->>'contact_name'), ''),
            nullif(trim(v_data->>'email'), ''),
            nullif(trim(v_data->>'phone'), ''),
            nullif(trim(v_data->>'address'), ''),
            nullif(trim(v_data->>'operating_hours'), ''),
            nullif(trim(v_data->>'social_links'), ''),
            coalesce(v_data->'services', '[]'::jsonb),
            nullif(trim(v_data->>'daddy_deals_vouchers'), ''),
            nullif(trim(v_data->>'daddy_deals_terms'), ''),
            nullif(trim(v_data->>'voucher_redemption_process'), ''),
            nullif(trim(v_data->>'booking_system'), ''),
            nullif(trim(v_data->>'booking_process'), ''),
            nullif(trim(v_data->>'booking_rules'), ''),
            nullif(trim(v_data->>'booking_whatsapp'), ''),
            nullif(trim(v_data->>'about_business'), ''),
            nullif(trim(v_data->>'branding_notes'), ''),
            nullif(trim(v_data->>'asset_notes'), ''),
            coalesce(v_data->'service_context', '{"version":1,"selected_services":[],"answers":{}}'::jsonb),
            coalesce(v_status, 'draft'),
            v_submitted_at
        );
    end if;

    update public.swayphics_lead_portal_tokens
       set active = false
     where lead_id = new.id
       and active = true;

    return new;
end;
$function$;

drop trigger if exists trg_transfer_swayphics_lead_portal_onboarding
    on public.leads;
create trigger trg_transfer_swayphics_lead_portal_onboarding
after update of converted_client_id on public.leads
for each row
when (new.converted_client_id is not null and old.converted_client_id is null)
execute function public.transfer_swayphics_lead_portal_onboarding_to_client();

create or replace function public.admin_revoke_swayphics_lead_portal(
    p_lead_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_revoked integer := 0;
begin
    if auth.uid() is null or not public.is_swayphics_admin() then
        raise exception 'Only an authenticated Swayphics administrator can revoke prospect portal access.'
            using errcode = '42501';
    end if;
    if not exists (select 1 from public.leads where id = p_lead_id) then
        raise exception 'The prospect record could not be found.'
            using errcode = 'P0002';
    end if;

    update public.swayphics_lead_portal_tokens
       set active = false
     where lead_id = p_lead_id
       and active = true;
    get diagnostics v_revoked = row_count;

    return jsonb_build_object('ok', true, 'revoked_count', v_revoked);
end;
$function$;

revoke all on function public.admin_revoke_swayphics_lead_portal(uuid)
    from public, anon;
grant execute on function public.admin_revoke_swayphics_lead_portal(uuid)
    to authenticated;

revoke all on function public.admin_issue_swayphics_lead_portal(uuid)
    from public, anon;
grant execute on function public.admin_issue_swayphics_lead_portal(uuid)
    to authenticated;
revoke all on function public.get_swayphics_lead_portal(text)
    from public, authenticated;
grant execute on function public.get_swayphics_lead_portal(text)
    to anon, authenticated;
revoke all on function public.get_swayphics_lead_onboarding(text)
    from public, authenticated;
grant execute on function public.get_swayphics_lead_onboarding(text)
    to anon, authenticated;
revoke all on function public.save_swayphics_lead_onboarding(text, jsonb, boolean)
    from public, authenticated;
grant execute on function public.save_swayphics_lead_onboarding(text, jsonb, boolean)
    to anon, authenticated;
revoke all on function public.respond_swayphics_lead_portal_proposal(text, uuid, text, text, text, boolean)
    from public, authenticated;
grant execute on function public.respond_swayphics_lead_portal_proposal(text, uuid, text, text, text, boolean)
    to anon, authenticated;
revoke all on function public.transfer_swayphics_lead_portal_onboarding_to_client()
    from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
