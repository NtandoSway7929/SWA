-- Make privacy-request RPC input validation explicit for NULL enum-like values.
-- Without an IS NULL guard, PL/pgSQL's "value NOT IN (...)" yields NULL and skips
-- the IF branch. The table constraints eventually reject the write, but with a
-- lower-level constraint error instead of the intended validation SQLSTATE.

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
as $privacy_record$
declare
    v_user_id uuid := auth.uid();
    v_request_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.' using errcode = '42501';
    end if;
    if p_request_type is null or p_request_type not in ('access', 'correction', 'deletion') then
        raise exception 'Choose an access, correction or deletion request.' using errcode = '22023';
    end if;
    if p_request_channel is null
       or p_request_channel not in ('email', 'whatsapp', 'phone', 'in_person', 'other') then
        raise exception 'Choose a valid request channel.' using errcode = '22023';
    end if;
    if p_case_reference is not null and char_length(p_case_reference) > 120 then
        raise exception 'Case reference cannot exceed 120 characters.' using errcode = '22023';
    end if;
    if p_request_summary is not null and char_length(p_request_summary) > 1000 then
        raise exception 'Request summary cannot exceed 1000 characters.' using errcode = '22023';
    end if;
    if not exists (
        select 1
          from public.business_assessments
         where id = p_assessment_id
    ) then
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
$privacy_record$;

create or replace function public.update_business_assessment_privacy_request_status(
    p_request_id uuid,
    p_new_status text,
    p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $privacy_status$
declare
    v_user_id uuid := auth.uid();
    v_request public.business_assessment_privacy_requests%rowtype;
    v_event_id uuid;
begin
    if v_user_id is null or not public.is_swayphics_admin() then
        raise exception 'Active Swayphics administrator access is required.' using errcode = '42501';
    end if;
    if p_new_status is null
       or p_new_status not in ('in_progress', 'completed', 'rejected') then
        raise exception 'Choose an allowed request status.' using errcode = '22023';
    end if;
    if p_reason is null or char_length(btrim(p_reason)) not between 20 and 500 then
        raise exception 'A status-change reason between 20 and 500 characters is required.' using errcode = '22023';
    end if;

    select *
      into v_request
      from public.business_assessment_privacy_requests
     where id = p_request_id
       for update;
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
           completed_at = case
               when p_new_status = 'completed' then pg_catalog.statement_timestamp()
               else null
           end
     where id = p_request_id;

    insert into public.business_assessment_privacy_request_events
        (request_id, assessment_id, event_type, previous_status, new_status, reason, performed_by)
    values
        (v_request.id, v_request.assessment_id, 'status_changed',
         v_request.status, p_new_status, btrim(p_reason), v_user_id)
    returning id into v_event_id;

    return v_event_id;
end;
$privacy_status$;

revoke all on function public.record_business_assessment_privacy_request(uuid, text, text, text, text)
    from public, anon;
grant execute on function public.record_business_assessment_privacy_request(uuid, text, text, text, text)
    to authenticated;

revoke all on function public.update_business_assessment_privacy_request_status(uuid, text, text)
    from public, anon;
grant execute on function public.update_business_assessment_privacy_request_status(uuid, text, text)
    to authenticated;
