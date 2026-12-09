-- Phase 4: auditable privacy-request register. This records requests only;
-- it does not automatically disclose, correct or delete assessment/evidence data.

create table public.business_assessment_privacy_requests (
    id uuid primary key default gen_random_uuid(),
    assessment_id uuid not null
        references public.business_assessments(id) on delete cascade,
    request_type text not null
        check (request_type in ('access', 'correction', 'deletion')),
    request_channel text not null
        check (request_channel in ('email', 'whatsapp', 'phone', 'in_person', 'other')),
    verification_method text
        check (verification_method is null or verification_method in (
            'reply_to_assessment_email',
            'callback_to_assessment_number',
            'verified_existing_client_channel',
            'other'
        )),
    identity_verified boolean not null default false
        check (identity_verified = (verified_at is not null)),
    verified_at timestamptz,
    status text not null default 'verification_pending'
        check (status in (
            'verification_pending', 'verified', 'in_progress', 'completed', 'rejected'
        )),
    case_reference text
        check (case_reference is null or char_length(case_reference) <= 120),
    request_summary text
        check (request_summary is null or char_length(request_summary) <= 1000),
    admin_notes text
        check (admin_notes is null or char_length(admin_notes) <= 2000),
    recorded_by uuid not null references auth.users(id) on delete restrict,
    assigned_to uuid references auth.users(id) on delete set null,
    received_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    completed_at timestamptz,
    constraint business_assessment_privacy_requests_verified_status_check
        check (status not in ('verified', 'in_progress', 'completed') or identity_verified),
    constraint business_assessment_privacy_requests_completed_at_check
        check ((status = 'completed') = (completed_at is not null))
);

create index business_assessment_privacy_requests_assessment_idx
    on public.business_assessment_privacy_requests (assessment_id, received_at desc);

create table public.business_assessment_privacy_request_events (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null
        references public.business_assessment_privacy_requests(id) on delete cascade,
    assessment_id uuid not null
        references public.business_assessments(id) on delete cascade,
    event_type text not null
        check (event_type in ('request_recorded', 'identity_verified', 'status_changed')),
    previous_status text,
    new_status text,
    reason text not null
        check (char_length(btrim(reason)) between 20 and 500),
    performed_by uuid not null references auth.users(id) on delete restrict,
    performed_at timestamptz not null default statement_timestamp()
);

create index business_assessment_privacy_request_events_request_idx
    on public.business_assessment_privacy_request_events (request_id, performed_at desc);

alter table public.business_assessment_privacy_requests enable row level security;
alter table public.business_assessment_privacy_request_events enable row level security;

revoke all on table public.business_assessment_privacy_requests
    from public, anon, authenticated;
revoke all on table public.business_assessment_privacy_request_events
    from public, anon, authenticated;
grant select on table public.business_assessment_privacy_requests to authenticated;
grant select on table public.business_assessment_privacy_request_events to authenticated;
grant all on table public.business_assessment_privacy_requests to service_role;
grant all on table public.business_assessment_privacy_request_events to service_role;

create policy "Swayphics admins can view privacy requests"
    on public.business_assessment_privacy_requests
    for select to authenticated
    using (public.is_swayphics_admin());

create policy "Swayphics admins can view privacy request events"
    on public.business_assessment_privacy_request_events
    for select to authenticated
    using (public.is_swayphics_admin());

create or replace function public.record_business_assessment_privacy_request(
    p_assessment_id uuid,
    p_request_type text,
    p_request_channel text,
    p_case_reference text default null,
    p_request_summary text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_user_id uuid := auth.uid();
    v_request_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.' using errcode = '42501';
    end if;
    if p_request_type not in ('access', 'correction', 'deletion') then
        raise exception 'Choose an access, correction or deletion request.' using errcode = '22023';
    end if;
    if p_request_channel not in ('email', 'whatsapp', 'phone', 'in_person', 'other') then
        raise exception 'Choose a valid request channel.' using errcode = '22023';
    end if;
    if p_case_reference is not null and char_length(p_case_reference) > 120 then
        raise exception 'Case reference cannot exceed 120 characters.' using errcode = '22023';
    end if;
    if p_request_summary is not null and char_length(p_request_summary) > 1000 then
        raise exception 'Request summary cannot exceed 1000 characters.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.business_assessments where id = p_assessment_id) then
        raise exception 'Assessment not found.' using errcode = 'P0002';
    end if;

    insert into public.business_assessment_privacy_requests
        (assessment_id, request_type, request_channel, case_reference,
         request_summary, recorded_by, assigned_to)
    values
        (p_assessment_id, p_request_type, p_request_channel,
         nullif(btrim(p_case_reference), ''), nullif(btrim(p_request_summary), ''),
         v_user_id, v_user_id)
    returning id into v_request_id;

    insert into public.business_assessment_privacy_request_events
        (request_id, assessment_id, event_type, previous_status, new_status, reason, performed_by)
    values
        (v_request_id, p_assessment_id, 'request_recorded', null,
         'verification_pending', 'Request recorded; identity and authority verification is pending.', v_user_id);

    return v_request_id;
end;
$function$;

create or replace function public.verify_business_assessment_privacy_request(
    p_request_id uuid,
    p_verification_method text,
    p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_user_id uuid := auth.uid();
    v_request public.business_assessment_privacy_requests%rowtype;
    v_event_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.' using errcode = '42501';
    end if;
    if p_verification_method not in (
        'reply_to_assessment_email', 'callback_to_assessment_number',
        'verified_existing_client_channel', 'other'
    ) then
        raise exception 'Choose a valid identity verification method.' using errcode = '22023';
    end if;
    if p_reason is null or char_length(btrim(p_reason)) not between 20 and 500 then
        raise exception 'A verification note between 20 and 500 characters is required.' using errcode = '22023';
    end if;

    select * into v_request
      from public.business_assessment_privacy_requests
     where id = p_request_id for update;
    if not found then
        raise exception 'Privacy request not found.' using errcode = 'P0002';
    end if;
    if v_request.identity_verified then
        raise exception 'Identity and authority have already been verified.' using errcode = 'P0001';
    end if;
    if v_request.status = 'rejected' then
        raise exception 'A rejected request cannot be verified.' using errcode = 'P0001';
    end if;

    update public.business_assessment_privacy_requests
       set identity_verified = true,
           verified_at = pg_catalog.statement_timestamp(),
           verification_method = p_verification_method,
           status = 'verified',
           updated_at = pg_catalog.statement_timestamp()
     where id = p_request_id;

    insert into public.business_assessment_privacy_request_events
        (request_id, assessment_id, event_type, previous_status, new_status, reason, performed_by)
    values
        (v_request.id, v_request.assessment_id, 'identity_verified',
         v_request.status, 'verified', btrim(p_reason), v_user_id)
    returning id into v_event_id;
    return v_event_id;
end;
$function$;

create or replace function public.update_business_assessment_privacy_request_status(
    p_request_id uuid,
    p_new_status text,
    p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_user_id uuid := auth.uid();
    v_request public.business_assessment_privacy_requests%rowtype;
    v_event_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.' using errcode = '42501';
    end if;
    if p_new_status not in ('in_progress', 'completed', 'rejected') then
        raise exception 'Choose an allowed request status.' using errcode = '22023';
    end if;
    if p_reason is null or char_length(btrim(p_reason)) not between 20 and 500 then
        raise exception 'A status-change reason between 20 and 500 characters is required.' using errcode = '22023';
    end if;

    select * into v_request
      from public.business_assessment_privacy_requests
     where id = p_request_id for update;
    if not found then
        raise exception 'Privacy request not found.' using errcode = 'P0002';
    end if;
    if v_request.status in ('completed', 'rejected') then
        raise exception 'Completed or rejected requests cannot be changed.' using errcode = 'P0001';
    end if;
    if p_new_status in ('in_progress', 'completed') and not v_request.identity_verified then
        raise exception 'Verify identity and authority before processing or completing this request.' using errcode = '42501';
    end if;
    if p_new_status = 'completed' and v_request.status <> 'in_progress' then
        raise exception 'Move a verified request to in progress before completing it.' using errcode = 'P0001';
    end if;
    if p_new_status = v_request.status then
        raise exception 'The request is already in that status.' using errcode = 'P0001';
    end if;

    update public.business_assessment_privacy_requests
       set status = p_new_status,
           updated_at = pg_catalog.statement_timestamp(),
           completed_at = case when p_new_status = 'completed'
                               then pg_catalog.statement_timestamp() else null end
     where id = p_request_id;

    insert into public.business_assessment_privacy_request_events
        (request_id, assessment_id, event_type, previous_status, new_status, reason, performed_by)
    values
        (v_request.id, v_request.assessment_id, 'status_changed',
         v_request.status, p_new_status, btrim(p_reason), v_user_id)
    returning id into v_event_id;
    return v_event_id;
end;
$function$;

revoke all on function public.record_business_assessment_privacy_request(uuid, text, text, text, text)
    from public, anon;
revoke all on function public.verify_business_assessment_privacy_request(uuid, text, text)
    from public, anon;
revoke all on function public.update_business_assessment_privacy_request_status(uuid, text, text)
    from public, anon;

grant execute on function public.record_business_assessment_privacy_request(uuid, text, text, text, text)
    to authenticated;
grant execute on function public.verify_business_assessment_privacy_request(uuid, text, text)
    to authenticated;
grant execute on function public.update_business_assessment_privacy_request_status(uuid, text, text)
    to authenticated;

comment on table public.business_assessment_privacy_requests is
    'Admin-recorded access, correction and deletion requests. Recording a request does not itself disclose, correct or delete any data.';
comment on table public.business_assessment_privacy_request_events is
    'Append-only administrator audit trail for privacy request recording, identity verification and status changes.';
