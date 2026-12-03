-- Reject NULL identity-verification methods in the privacy-request RPC.
-- The request table allows NULL while verification is pending; verification must not.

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

    if p_verification_method is null or p_verification_method not in (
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

revoke all on function public.verify_business_assessment_privacy_request(uuid, text, text)
    from public, anon;
grant execute on function public.verify_business_assessment_privacy_request(uuid, text, text)
    to authenticated;
