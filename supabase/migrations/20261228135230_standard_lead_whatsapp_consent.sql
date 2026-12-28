begin;

alter table public.leads
  add column if not exists whatsapp_contact_permission_status text not null default 'unknown',
  add column if not exists whatsapp_contact_permission_source text,
  add column if not exists whatsapp_contact_permission_evidence text,
  add column if not exists whatsapp_contact_permission_recorded_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'leads_whatsapp_contact_permission_status_check'
      and conrelid = 'public.leads'::regclass
  ) then
    alter table public.leads
      add constraint leads_whatsapp_contact_permission_status_check
      check (whatsapp_contact_permission_status in ('unknown', 'granted', 'declined', 'revoked'));
  end if;
end;
$$;

create table if not exists public.lead_whatsapp_contact_permission_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete set null,
  business_name text not null,
  event_type text not null check (event_type in (
    'permission_granted', 'permission_declined', 'permission_revoked'
  )),
  source text not null,
  evidence text not null,
  actor_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists lead_whatsapp_contact_permission_events_lead_created_idx
  on public.lead_whatsapp_contact_permission_events (lead_id, created_at desc);

alter table public.lead_whatsapp_contact_permission_events enable row level security;
revoke all on table public.lead_whatsapp_contact_permission_events from public, anon, authenticated;
grant select on table public.lead_whatsapp_contact_permission_events to authenticated;

drop policy if exists "Swayphics admins can read WhatsApp contact permission events"
  on public.lead_whatsapp_contact_permission_events;
create policy "Swayphics admins can read WhatsApp contact permission events"
on public.lead_whatsapp_contact_permission_events
for select to authenticated
using (public.is_swayphics_admin());

-- Protect the WhatsApp contact-permission fields as well as the existing
-- marketing-consent state from ordinary browser-side lead updates.
create or replace function public.guard_lead_email_consent_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user not in ('postgres', 'service_role', 'supabase_admin')
     and (
       new.email_consent_required is distinct from old.email_consent_required
       or new.email_consent_status is distinct from old.email_consent_status
       or new.email_consent_requested_at is distinct from old.email_consent_requested_at
       or new.email_consent_granted_at is distinct from old.email_consent_granted_at
       or new.email_consent_declined_at is distinct from old.email_consent_declined_at
       or new.email_consent_revoked_at is distinct from old.email_consent_revoked_at
       or new.email_consent_channel is distinct from old.email_consent_channel
       or new.email_consent_response_name is distinct from old.email_consent_response_name
       or new.email_consent_response_role is distinct from old.email_consent_response_role
       or new.email_consent_evidence is distinct from old.email_consent_evidence
       or new.whatsapp_contact_permission_status is distinct from old.whatsapp_contact_permission_status
       or new.whatsapp_contact_permission_source is distinct from old.whatsapp_contact_permission_source
       or new.whatsapp_contact_permission_evidence is distinct from old.whatsapp_contact_permission_evidence
       or new.whatsapp_contact_permission_recorded_at is distinct from old.whatsapp_contact_permission_recorded_at
     ) then
    raise exception 'Use the Swayphics consent workflow to change consent records.';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_lead_email_consent_fields() from public, anon, authenticated;

-- A WhatsApp number alone is not permission to contact the person. Only an
-- active Swayphics administrator can record explicit evidence of that permission.
create or replace function public.record_swayphics_lead_whatsapp_contact_permission(
  p_lead_id uuid,
  p_decision text,
  p_source text,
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
  v_source text := trim(coalesce(p_source, ''));
  v_evidence text := trim(coalesce(p_evidence, ''));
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

  if length(v_source) < 3 or length(v_source) > 500
     or length(v_evidence) < 8 or length(v_evidence) > 8000 then
    raise exception 'Record the source and exact evidence for WhatsApp contact permission.';
  end if;

  if v_decision = 'grant'
     and (
       v_evidence !~* '\mwhatsapp\M'
       or v_evidence !~* '\m(permission|consent|opt[ -]?in|contact|message|communicat|receive)\w*\M'
     ) then
    raise exception 'Evidence must explicitly show permission to be contacted through WhatsApp.';
  end if;

  select * into v_lead
  from public.leads
  where id = p_lead_id
    and email_consent_required = true
  for update;

  if not found then
    raise exception 'This lead is not part of the Standard Lead consent workflow.';
  end if;

  if v_decision = 'revoke' and v_lead.whatsapp_contact_permission_status <> 'granted' then
    raise exception 'Only previously granted WhatsApp contact permission can be withdrawn.';
  end if;

  if v_decision = 'grant' then
    v_status := 'granted';
    v_event := 'permission_granted';
  elsif v_decision = 'decline' then
    v_status := 'declined';
    v_event := 'permission_declined';
  else
    v_status := 'revoked';
    v_event := 'permission_revoked';
  end if;

  update public.leads
  set whatsapp_contact_permission_status = v_status,
      whatsapp_contact_permission_source = v_source,
      whatsapp_contact_permission_evidence = v_evidence,
      whatsapp_contact_permission_recorded_at = v_now,
      updated_at = v_now
  where id = p_lead_id;

  insert into public.lead_whatsapp_contact_permission_events (
    lead_id, business_name, event_type, source, evidence, actor_id, created_at
  )
  values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'),
    v_event, v_source, v_evidence, auth.uid(), v_now
  );

  return jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'whatsapp_contact_permission_status', v_status,
    'recorded_at', v_now
  );
end;
$$;

revoke all on function public.record_swayphics_lead_whatsapp_contact_permission(uuid, text, text, text)
  from public, anon;
grant execute on function public.record_swayphics_lead_whatsapp_contact_permission(uuid, text, text, text)
  to authenticated;

-- Claim the one-time consent request before launching the external WhatsApp
-- chat. This shares email_consent_status with the email workflow, so a second
-- request through another channel cannot be made.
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

  if v_lead.email_consent_status <> 'not_requested' then
    raise exception 'A consent request has already been claimed, sent, or resolved for this lead.';
  end if;

  if v_lead.whatsapp_contact_permission_status <> 'granted'
     or nullif(trim(coalesce(v_lead.phone, '')), '') is null then
    raise exception 'Verified WhatsApp contact permission and a valid phone number are required.';
  end if;

  update public.leads
  set email_consent_status = 'sending',
      email_consent_channel = 'WhatsApp',
      email_consent_evidence = 'WhatsApp consent-request preparation started; awaiting manual send confirmation.',
      updated_at = v_now
  where id = p_lead_id;

  return jsonb_build_object('success', true, 'lead_id', p_lead_id, 'status', 'sending');
end;
$$;

revoke all on function public.claim_swayphics_lead_whatsapp_consent_request(uuid)
  from public, anon;
grant execute on function public.claim_swayphics_lead_whatsapp_consent_request(uuid)
  to authenticated;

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
     or v_evidence !~* '\mmarketing\M' then
    raise exception 'Paste the exact WhatsApp marketing-consent request that was sent.';
  end if;

  select * into v_lead
  from public.leads
  where id = p_lead_id
    and email_consent_required = true
    and email_consent_status = 'sending'
    and email_consent_channel = 'WhatsApp'
    and whatsapp_contact_permission_status = 'granted'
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
  )
  values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'),
    v_lead.email, 'request_sent', 'WhatsApp', null, null,
    v_evidence, auth.uid(), v_now
  );

  return jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'email_consent_status', 'requested',
    'channel', 'WhatsApp',
    'recorded_at', v_now
  );
end;
$$;

revoke all on function public.record_swayphics_lead_whatsapp_consent_request_sent(uuid, text)
  from public, anon;
grant execute on function public.record_swayphics_lead_whatsapp_consent_request_sent(uuid, text)
  to authenticated;

create or replace function public.cancel_swayphics_lead_whatsapp_consent_request(
  p_lead_id uuid
)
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
  set email_consent_status = 'not_requested',
      email_consent_requested_at = null,
      email_consent_channel = null,
      email_consent_evidence = null,
      updated_at = now()
  where id = p_lead_id;

  return jsonb_build_object('success', true, 'lead_id', p_lead_id, 'status', 'not_requested');
end;
$$;

revoke all on function public.cancel_swayphics_lead_whatsapp_consent_request(uuid)
  from public, anon;
grant execute on function public.cancel_swayphics_lead_whatsapp_consent_request(uuid)
  to authenticated;

-- The same response recorder now records consent for the channel used by the
-- one-time request. A WhatsApp-only grant must never authorise email marketing.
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

  select * into v_lead
  from public.leads
  where id = p_lead_id
  for update;

  if not found or v_lead.email_consent_required is distinct from true then
    raise exception 'This lead is not part of the marketing-consent workflow.';
  end if;

  v_channel := coalesce(nullif(v_lead.email_consent_channel, ''), 'Email');
  if v_channel not in ('Email', 'WhatsApp') then
    raise exception 'Only Email or WhatsApp marketing consent can be recorded here.';
  end if;

  if v_decision in ('grant', 'decline') and v_lead.email_consent_status <> 'requested' then
    raise exception 'A permission request must be recorded before a response can be captured.';
  end if;

  if v_decision = 'revoke' and v_lead.email_consent_status <> 'granted' then
    raise exception 'Only previously granted consent can be withdrawn.';
  end if;

  if v_decision = 'grant' then
    if v_evidence !~* '\m(yes|consent|agree|approve|opt[ -]?in)\M'
       or v_evidence !~* '\mmarketing\M'
       or (v_channel = 'Email' and v_evidence !~* '\memail\M')
       or (v_channel = 'WhatsApp' and v_evidence !~* '\mwhatsapp\M') then
      raise exception 'The evidence must explicitly consent to marketing through the requested channel.';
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
  )
  values (
    p_lead_id, coalesce(v_lead.business_name, 'Unknown business'),
    v_lead.email, v_event, v_channel, v_name, v_role, v_evidence, auth.uid(), v_now
  );

  return jsonb_build_object(
    'success', true,
    'lead_id', p_lead_id,
    'email_consent_status', v_status,
    'channel', v_channel,
    'recorded_at', v_now
  );
end;
$$;

revoke all on function public.record_swayphics_lead_email_consent(uuid, text, text, text, text)
  from public, anon;
grant execute on function public.record_swayphics_lead_email_consent(uuid, text, text, text, text)
  to authenticated;

commit;
