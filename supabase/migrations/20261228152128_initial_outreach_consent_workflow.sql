begin;

-- The consent record is for one initial outreach message, not an ongoing subscription.
alter table public.leads
  drop constraint if exists leads_email_consent_status_check;
alter table public.leads
  add constraint leads_email_consent_status_check
  check (email_consent_status in (
    'not_required', 'not_requested', 'sending', 'requested',
    'granted', 'declined', 'revoked', 'outreach_sent'
  ));

alter table public.lead_email_consent_events
  drop constraint if exists lead_email_consent_events_event_type_check;
alter table public.lead_email_consent_events
  add constraint lead_email_consent_events_event_type_check
  check (event_type in (
    'request_sent', 'consent_granted', 'consent_declined',
    'consent_revoked', 'initial_outreach_sent'
  ));

-- Regulation 6 includes WhatsApp as a permitted way to make the one-time
-- consent request. A separate prior WhatsApp contact-permission record is
-- therefore not required for this one-time request.
create or replace function public.claim_swayphics_lead_whatsapp_consent_request(
  p_lead_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_now timestamptz := now();
begin
  if auth.uid() is null or not public.is_swayphics_admin() then
    raise exception 'Active Swayphics administrator access is required.';
  end if;
  select * into v_lead
  from public.leads
  where id = p_lead_id and email_consent_required = true
  for update;
  if not found then
    raise exception 'This lead is not part of the Standard Lead consent workflow.';
  end if;
  if v_lead.email_consent_status <> 'not_requested' then
    raise exception 'A consent request has already been claimed, sent, or resolved for this lead.';
  end if;
  if nullif(trim(coalesce(v_lead.phone, '')), '') is null then
    raise exception 'A WhatsApp number is required to send the one-time consent request.';
  end if;
  update public.leads
  set email_consent_status = 'sending',
      email_consent_channel = 'WhatsApp',
      email_consent_evidence = 'One-time initial-outreach consent request preparation started; awaiting manual send confirmation.',
      updated_at = v_now
  where id = p_lead_id;
  return jsonb_build_object('success', true, 'lead_id', p_lead_id, 'status', 'sending');
end;
$$;
revoke all on function public.claim_swayphics_lead_whatsapp_consent_request(uuid) from public, anon;
grant execute on function public.claim_swayphics_lead_whatsapp_consent_request(uuid) to authenticated;

create or replace function public.record_swayphics_lead_whatsapp_consent_request_sent(
  p_lead_id uuid,
  p_evidence text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_evidence text := trim(coalesce(p_evidence, ''));
  v_now timestamptz := now();
begin
  if auth.uid() is null or not public.is_swayphics_admin() then
    raise exception 'Active Swayphics administrator access is required.';
  end if;
  if length(v_evidence) < 8 or length(v_evidence) > 8000
     or v_evidence !~* '\mwhatsapp\M'
     or v_evidence !~* '\minitial\s+business\s+outreach\s+message\M' then
    raise exception 'Paste the exact WhatsApp request for consent to one initial outreach message.';
  end if;
  select * into v_lead
  from public.leads
  where id = p_lead_id
    and email_consent_required = true
    and email_consent_status = 'sending'
    and email_consent_channel = 'WhatsApp'
  for update;
  if not found then
    raise exception 'No pending WhatsApp consent request was found for this lead.';
  end if;
  update public.leads
  set email_consent_status = 'requested',
      email_consent_requested_at = v_now,
      email_consent_channel = 'WhatsApp',
      email_consent_evidence = v_evidence,
      updated_at = v_now
  where id = p_lead_id;
  insert into public.lead_email_consent_events (
    lead_id, business_name, email_address, event_type, channel,
    response_name, response_role, evidence, actor_id, created_at
  ) values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'),
    v_lead.email, 'request_sent', 'WhatsApp', null, null,
    v_evidence, auth.uid(), v_now
  );
  return jsonb_build_object('success', true, 'lead_id', p_lead_id,
    'email_consent_status', 'requested', 'channel', 'WhatsApp', 'recorded_at', v_now);
end;
$$;
revoke all on function public.record_swayphics_lead_whatsapp_consent_request_sent(uuid, text) from public, anon;
grant execute on function public.record_swayphics_lead_whatsapp_consent_request_sent(uuid, text) to authenticated;

-- For legacy requests already awaiting a reply, an explicit written marketing
-- grant remains sufficient for this narrower one-off use. New requests ask
-- only for the initial outreach described in the consent request itself.
create or replace function public.record_swayphics_lead_email_consent(
  p_lead_id uuid,
  p_decision text,
  p_response_name text,
  p_response_role text,
  p_evidence text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_decision text := lower(trim(coalesce(p_decision, '')));
  v_name text := nullif(trim(coalesce(p_response_name, '')), '');
  v_role text := nullif(trim(coalesce(p_response_role, '')), '');
  v_evidence text := trim(coalesce(p_evidence, ''));
  v_channel text;
  v_status text;
  v_event text;
  v_now timestamptz := now();
begin
  if auth.uid() is null or not public.is_swayphics_admin() then
    raise exception 'Active Swayphics administrator access is required.';
  end if;
  if v_decision not in ('grant', 'decline', 'revoke') then
    raise exception 'Decision must be grant, decline, or revoke.';
  end if;
  if length(v_evidence) < 8 or length(v_evidence) > 8000 then
    raise exception 'Paste the exact consent or refusal evidence (8 to 8000 characters).';
  end if;
  if v_decision = 'grant' and (v_name is null or v_role is null) then
    raise exception 'A full name and designation are required to record consent.';
  end if;
  select * into v_lead from public.leads where id = p_lead_id for update;
  if not found or v_lead.email_consent_required is distinct from true then
    raise exception 'This lead is not part of the initial-outreach consent workflow.';
  end if;
  v_channel := coalesce(nullif(v_lead.email_consent_channel, ''), 'Email');
  if v_channel not in ('Email', 'WhatsApp') then
    raise exception 'Only Email or WhatsApp consent can be recorded here.';
  end if;
  if v_decision in ('grant', 'decline') and v_lead.email_consent_status <> 'requested' then
    raise exception 'A one-time consent request must be recorded before a response can be captured.';
  end if;
  if v_decision = 'revoke' and v_lead.email_consent_status <> 'granted' then
    raise exception 'Only consent that has been granted and not yet used can be withdrawn.';
  end if;
  if v_decision = 'grant' then
    -- The exact request, chosen channel and recipient reply are separately
    -- recorded in the same lead audit trail. A clear affirmative reply is
    -- therefore evaluated in the context of that specific one-time request.
    if v_evidence !~* '\m(yes|consent|agree|approve|opt[ -]?in)\M' then
      raise exception 'The evidence must show a clear affirmative response to the one-time request.';
    end if;
    v_status := 'granted';
    v_event := 'consent_granted';
  elsif v_decision = 'decline' then
    v_status := 'declined';
    v_event := 'consent_declined';
  else
    v_status := 'revoked';
    v_event := 'consent_revoked';
  end if;
  update public.leads
  set email_consent_status = v_status,
      email_consent_channel = v_channel,
      email_consent_response_name = v_name,
      email_consent_response_role = v_role,
      email_consent_evidence = v_evidence,
      email_consent_granted_at = case when v_decision = 'grant' then v_now else email_consent_granted_at end,
      email_consent_declined_at = case when v_decision = 'decline' then v_now else email_consent_declined_at end,
      email_consent_revoked_at = case when v_decision = 'revoke' then v_now else email_consent_revoked_at end,
      updated_at = v_now
  where id = p_lead_id;
  insert into public.lead_email_consent_events (
    lead_id, business_name, email_address, event_type, channel,
    response_name, response_role, evidence, actor_id, created_at
  ) values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'),
    v_lead.email, v_event, v_channel, v_name, v_role, v_evidence, auth.uid(), v_now
  );
  return jsonb_build_object('success', true, 'lead_id', p_lead_id,
    'email_consent_status', v_status, 'channel', v_channel, 'recorded_at', v_now);
end;
$$;
revoke all on function public.record_swayphics_lead_email_consent(uuid, text, text, text, text) from public, anon;
grant execute on function public.record_swayphics_lead_email_consent(uuid, text, text, text, text) to authenticated;

create or replace function public.claim_swayphics_lead_initial_outreach(p_lead_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
begin
  if auth.uid() is null or not public.is_swayphics_admin() then
    raise exception 'Active Swayphics administrator access is required.';
  end if;
  select * into v_lead from public.leads
  where id = p_lead_id and email_consent_required = true
  for update;
  if not found or v_lead.email_consent_status <> 'granted'
     or v_lead.email_consent_channel <> 'WhatsApp' then
    raise exception 'A recorded WhatsApp consent grant is required for this initial outreach.';
  end if;
  update public.leads set email_consent_status = 'sending', updated_at = now()
  where id = p_lead_id;
  return jsonb_build_object('success', true, 'lead_id', p_lead_id, 'status', 'sending');
end;
$$;
revoke all on function public.claim_swayphics_lead_initial_outreach(uuid) from public, anon;
grant execute on function public.claim_swayphics_lead_initial_outreach(uuid) to authenticated;

create or replace function public.record_swayphics_lead_initial_outreach_sent(
  p_lead_id uuid,
  p_evidence text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_evidence text := trim(coalesce(p_evidence, ''));
  v_now timestamptz := now();
begin
  if auth.uid() is null or not public.is_swayphics_admin() then
    raise exception 'Active Swayphics administrator access is required.';
  end if;
  if length(v_evidence) < 80 or length(v_evidence) > 10000 or v_evidence ~ '\[[^]]+\]' then
    raise exception 'Record the complete initial outreach message with all placeholders replaced.';
  end if;
  select * into v_lead from public.leads
  where id = p_lead_id and email_consent_required = true
    and email_consent_status = 'sending' and email_consent_channel = 'WhatsApp'
  for update;
  if not found then
    raise exception 'No claimed WhatsApp initial outreach was found for this lead.';
  end if;
  update public.leads set email_consent_status = 'outreach_sent', updated_at = v_now
  where id = p_lead_id;
  insert into public.lead_email_consent_events (
    lead_id, business_name, email_address, event_type, channel,
    response_name, response_role, evidence, actor_id, created_at
  ) values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'), v_lead.email,
    'initial_outreach_sent', 'WhatsApp', v_lead.email_consent_response_name,
    v_lead.email_consent_response_role, v_evidence, auth.uid(), v_now
  );
  return jsonb_build_object('success', true, 'lead_id', p_lead_id,
    'email_consent_status', 'outreach_sent', 'channel', 'WhatsApp', 'recorded_at', v_now);
end;
$$;
revoke all on function public.record_swayphics_lead_initial_outreach_sent(uuid, text) from public, anon;
grant execute on function public.record_swayphics_lead_initial_outreach_sent(uuid, text) to authenticated;

create or replace function public.cancel_swayphics_lead_initial_outreach(p_lead_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
begin
  if auth.uid() is null or not public.is_swayphics_admin() then
    raise exception 'Active Swayphics administrator access is required.';
  end if;
  select * into v_lead from public.leads
  where id = p_lead_id and email_consent_required = true
    and email_consent_status = 'sending' and email_consent_channel = 'WhatsApp'
  for update;
  if not found then
    raise exception 'No pending WhatsApp initial outreach was found for this lead.';
  end if;
  update public.leads set email_consent_status = 'granted', updated_at = now()
  where id = p_lead_id;
  return jsonb_build_object('success', true, 'lead_id', p_lead_id, 'status', 'granted');
end;
$$;
revoke all on function public.cancel_swayphics_lead_initial_outreach(uuid) from public, anon;
grant execute on function public.cancel_swayphics_lead_initial_outreach(uuid) to authenticated;


create or replace function public.record_swayphics_lead_initial_outreach_email_sent(
  p_lead_id uuid,
  p_email_address text,
  p_evidence text,
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_evidence text := trim(coalesce(p_evidence, ''));
  v_now timestamptz := now();
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Service-role access is required to record an email delivery.';
  end if;
  if p_actor_id is null or not exists (
    select 1 from public.admin_users
    where user_id = p_actor_id and active = true
  ) then
    raise exception 'An active Swayphics administrator must be associated with the email delivery.';
  end if;
  if length(v_evidence) < 80 or length(v_evidence) > 10000
     or v_evidence ~ '\[[^]]+\]' then
    raise exception 'Record the complete initial outreach message with all placeholders replaced.';
  end if;

  select * into v_lead
  from public.leads
  where id = p_lead_id
    and email_consent_required = true
    and email_consent_status = 'sending'
    and email_consent_channel = 'Email'
    and lower(coalesce(email, '')) = lower(trim(coalesce(p_email_address, '')))
  for update;

  if not found then
    raise exception 'No claimed Email initial outreach was found for this lead and recipient.';
  end if;

  update public.leads
  set email_consent_status = 'outreach_sent',
      updated_at = v_now
  where id = p_lead_id;

  insert into public.lead_email_consent_events (
    lead_id, business_name, email_address, event_type, channel,
    response_name, response_role, evidence, actor_id, created_at
  )
  values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'),
    v_lead.email, 'initial_outreach_sent', 'Email',
    v_lead.email_consent_response_name, v_lead.email_consent_response_role,
    v_evidence, p_actor_id, v_now
  );

  return jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'email_consent_status', 'outreach_sent',
    'channel', 'Email',
    'recorded_at', v_now
  );
end;
$$;

revoke all on function public.record_swayphics_lead_initial_outreach_email_sent(uuid, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.record_swayphics_lead_initial_outreach_email_sent(uuid, text, text, uuid)
  to service_role;

commit;
