-- Track Resend's downstream delivery outcome separately from queue-send state.
-- Store only provider identifiers and event metadata; never persist raw email payloads.

alter table public.swayphics_booking_notifications
  add column if not exists provider_delivery_status text,
  add column if not exists provider_event_at timestamptz,
  add column if not exists provider_delivered_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.swayphics_booking_notifications'::regclass
      and conname = 'swayphics_booking_notifications_provider_delivery_status_check'
  ) then
    alter table public.swayphics_booking_notifications
      add constraint swayphics_booking_notifications_provider_delivery_status_check
      check (
        provider_delivery_status is null
        or provider_delivery_status in ('delivered', 'delayed', 'bounced', 'complained', 'failed')
      );
  end if;
end;
$$;

create unique index if not exists swayphics_booking_notifications_provider_message_id_unique
  on public.swayphics_booking_notifications (provider_message_id)
  where provider_message_id is not null;

create table if not exists public.swayphics_booking_notification_provider_events (
  event_id text primary key,
  notification_id uuid not null
    references public.swayphics_booking_notifications(id) on delete cascade,
  provider_message_id text not null,
  event_type text not null
    check (event_type in (
      'email.delivered',
      'email.delivery_delayed',
      'email.bounced',
      'email.complained',
      'email.failed'
    )),
  event_created_at timestamptz not null,
  received_at timestamptz not null default now(),
  constraint swayphics_booking_notification_provider_event_id_check
    check (length(event_id) between 1 and 256),
  constraint swayphics_booking_notification_provider_message_id_check
    check (length(provider_message_id) between 1 and 256)
);

create index if not exists swayphics_booking_notification_provider_events_notification_time_idx
  on public.swayphics_booking_notification_provider_events (notification_id, event_created_at desc);

alter table public.swayphics_booking_notification_provider_events enable row level security;

revoke all on table public.swayphics_booking_notification_provider_events
  from public, anon, authenticated;
grant select, insert on table public.swayphics_booking_notification_provider_events
  to service_role;

comment on table public.swayphics_booking_notification_provider_events is
  'Minimal, idempotent Resend delivery-event audit trail for Swayphics booking notifications. Raw webhook payloads and recipient addresses are not stored.';

comment on column public.swayphics_booking_notifications.provider_delivery_status is
  'Latest verified Resend downstream delivery outcome; independent of the internal queue status.';
comment on column public.swayphics_booking_notifications.provider_event_at is
  'Provider event timestamp used to reject out-of-order delivery updates.';
comment on column public.swayphics_booking_notifications.provider_delivered_at is
  'Timestamp when Resend confirmed delivery to the recipient mail server.';

create or replace function public.record_swayphics_booking_notification_provider_event(
  p_event_id text,
  p_provider_message_id text,
  p_event_type text,
  p_event_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_notification_id uuid;
  v_current_status text;
  v_current_event_at timestamptz;
  v_inserted_event_id text;
  v_new_status text;
  v_can_update boolean;
begin
  if p_event_id is null or length(p_event_id) not between 1 and 256
     or p_provider_message_id is null
     or length(p_provider_message_id) not between 1 and 256
     or p_event_created_at is null then
    raise exception 'BOOKING_PROVIDER_EVENT_INVALID';
  end if;

  v_new_status := case p_event_type
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delayed'
    when 'email.bounced' then 'bounced'
    when 'email.complained' then 'complained'
    when 'email.failed' then 'failed'
    else null
  end;

  if v_new_status is null then
    raise exception 'BOOKING_PROVIDER_EVENT_TYPE_INVALID';
  end if;

  select n.id, n.provider_delivery_status, n.provider_event_at
    into v_notification_id, v_current_status, v_current_event_at
  from public.swayphics_booking_notifications as n
  where n.provider_message_id = p_provider_message_id
  for update;

  if not found then
    return jsonb_build_object(
      'matched', false,
      'duplicate', false,
      'updated', false
    );
  end if;

  insert into public.swayphics_booking_notification_provider_events (
    event_id,
    notification_id,
    provider_message_id,
    event_type,
    event_created_at
  )
  values (
    p_event_id,
    v_notification_id,
    p_provider_message_id,
    p_event_type,
    p_event_created_at
  )
  on conflict (event_id) do nothing
  returning event_id into v_inserted_event_id;

  if v_inserted_event_id is null then
    return jsonb_build_object(
      'matched', true,
      'duplicate', true,
      'updated', false
    );
  end if;

  v_can_update := v_current_event_at is null
    or p_event_created_at >= v_current_event_at;

  -- A delayed event must never downgrade a terminal outcome. A complaint may
  -- follow a delivery or bounce and is therefore allowed to become the latest state.
  if v_current_status in ('bounced', 'failed', 'complained') and v_new_status <> 'complained' then
    v_can_update := false;
  end if;
  if v_current_status = 'delivered' and v_new_status in ('delayed', 'bounced', 'failed') then
    v_can_update := false;
  end if;
  if v_current_status = 'complained' then
    v_can_update := false;
  end if;

  if v_can_update then
    update public.swayphics_booking_notifications
    set provider_delivery_status = v_new_status,
        provider_event_at = p_event_created_at,
        provider_delivered_at = case
          when v_new_status = 'delivered' then p_event_created_at
          else provider_delivered_at
        end,
        updated_at = now()
    where id = v_notification_id;
  end if;

  return jsonb_build_object(
    'matched', true,
    'duplicate', false,
    'updated', v_can_update
  );
end;
$$;

revoke all on function public.record_swayphics_booking_notification_provider_event(text, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.record_swayphics_booking_notification_provider_event(text, text, text, timestamptz)
  to service_role;

comment on function public.record_swayphics_booking_notification_provider_event(text, text, text, timestamptz) is
  'Atomically records verified Resend booking-email events and applies idempotent, timestamp-ordered delivery status updates. Service-role only.';
