begin;

create or replace function public.begin_swayphics_lead_consent_request(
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
  where id = p_lead_id
    and email_consent_required = true
  for update;

  if not found then
    raise exception 'This lead is not part of the Standard Lead consent workflow.';
  end if;

  if v_lead.email_consent_status = 'not_requested' then
    if nullif(trim(coalesce(v_lead.email, '')), '') is null
       and nullif(trim(coalesce(v_lead.phone, '')), '') is null then
      raise exception 'A valid email address or WhatsApp number is required to request consent.';
    end if;
  elsif v_lead.email_consent_status <> 'sending'
     or v_lead.email_consent_channel is not null then
    raise exception 'This lead already has a consent request in progress or resolved.';
  end if;

  update public.leads
  set email_consent_status = 'sending',
      email_consent_channel = null,
      email_consent_evidence = case
        when v_lead.email_consent_status = 'not_requested'
          then 'One-time consent request started; awaiting channel selection.'
        else email_consent_evidence
      end,
      status = case
        when lower(trim(coalesce(status, ''))) = 'new' then 'contacted'
        else status
      end,
      updated_at = v_now
  where id = p_lead_id;

  return jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'email_consent_status', 'sending',
    'lead_status', case
      when lower(trim(coalesce(v_lead.status, ''))) = 'new' then 'contacted'
      else v_lead.status
    end,
    'awaiting_channel_selection', true,
    'recorded_at', v_now
  );
end;
$$;

revoke all on function public.begin_swayphics_lead_consent_request(uuid) from public, anon;
grant execute on function public.begin_swayphics_lead_consent_request(uuid) to authenticated;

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
  where id = p_lead_id
    and email_consent_required = true
  for update;

  if not found then
    raise exception 'This lead is not part of the Standard Lead consent workflow.';
  end if;

  if nullif(trim(coalesce(v_lead.phone, '')), '') is null then
    raise exception 'A WhatsApp number is required to send the one-time consent request.';
  end if;

  if not (
    v_lead.email_consent_status = 'not_requested'
    or (
      v_lead.email_consent_status = 'sending'
      and v_lead.email_consent_channel is null
    )
  ) then
    raise exception 'A consent request has already been claimed, sent, or resolved for this lead.';
  end if;

  update public.leads
  set email_consent_status = 'sending',
      email_consent_channel = 'WhatsApp',
      email_consent_evidence = 'One-time initial-outreach consent request preparation started; awaiting manual send confirmation.',
      status = case
        when lower(trim(coalesce(status, ''))) = 'new' then 'contacted'
        else status
      end,
      updated_at = v_now
  where id = p_lead_id;

  return jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'email_consent_status', 'sending',
    'channel', 'WhatsApp',
    'lead_status', case
      when lower(trim(coalesce(v_lead.status, ''))) = 'new' then 'contacted'
      else v_lead.status
    end
  );
end;
$$;

revoke all on function public.claim_swayphics_lead_whatsapp_consent_request(uuid) from public, anon;
grant execute on function public.claim_swayphics_lead_whatsapp_consent_request(uuid) to authenticated;

-- Existing claimed, sent, or resolved consent workflows have already contacted
-- the business. Align their lead stage; the existing stage-history trigger
-- records each transition and the contact clock trigger updates follow-up dates.
update public.leads
set status = 'contacted',
    updated_at = now()
where email_consent_required is true
  and status = 'new'
  and email_consent_status in (
    'sending', 'requested', 'granted', 'declined', 'revoked', 'outreach_sent'
  );

commit;