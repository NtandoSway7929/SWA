-- Add privileged administrator cancellation and rescheduling for Swayphics appointments.
-- The Edge Function authenticates the admin JWT and calls these RPCs with service_role.
-- Every action locks the booking row, checks its expected revision, and writes an audit record.

create table if not exists public.swayphics_booking_admin_audit (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.swayphics_bookings(id) on delete restrict,
  admin_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('cancel', 'reschedule')),
  old_status text not null,
  new_status text not null,
  old_starts_at timestamptz not null,
  old_ends_at timestamptz not null,
  new_starts_at timestamptz,
  new_ends_at timestamptz,
  reason text,
  created_at timestamptz not null default clock_timestamp()
);

alter table public.swayphics_booking_admin_audit enable row level security;
revoke all on table public.swayphics_booking_admin_audit from public, anon, authenticated;
grant select, insert on table public.swayphics_booking_admin_audit to service_role;

comment on table public.swayphics_booking_admin_audit is
  'Private audit trail for administrator cancellation and rescheduling of Swayphics appointments.';

create or replace function public.admin_cancel_swayphics_booking(
  p_booking_id uuid,
  p_expected_change_version integer,
  p_admin_user_id uuid,
  p_reason text default null
)
returns table (
  booking_id uuid,
  booking_reference text,
  starts_at timestamptz,
  ends_at timestamptz,
  calendar_event_id text,
  change_version integer
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_booking public.swayphics_bookings%rowtype;
  v_now timestamptz := clock_timestamp();
  v_version integer;
begin
  if p_booking_id is null or p_admin_user_id is null
      or p_expected_change_version is null or p_expected_change_version < 0 then
    raise exception using errcode = '22023', message = 'BOOKING_ADMIN_INPUT_INVALID';
  end if;

  select b.*
    into v_booking
    from public.swayphics_bookings b
   where b.id = p_booking_id
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'BOOKING_NOT_FOUND';
  end if;

  if v_booking.change_version <> p_expected_change_version then
    raise exception using errcode = '40001', message = 'BOOKING_CHANGED_REFRESH_REQUIRED';
  end if;

  if v_booking.status <> 'confirmed' then
    raise exception using errcode = 'P0001', message = 'BOOKING_NOT_ACTIVE';
  end if;

  v_version := v_booking.change_version + 1;

  update public.swayphics_bookings
     set status = 'cancelled',
         change_version = v_version,
         management_token_hash = null,
         management_token_expires_at = null,
         updated_at = v_now
   where id = v_booking.id;

  update public.swayphics_booking_notifications as n
     set status = 'skipped',
         last_error = 'Appointment cancelled by a Swayphics administrator.',
         management_token = null,
         updated_at = v_now
   where n.booking_id = v_booking.id
     and n.notification_type in (
       'confirmation',
       'reminder_24h',
       'reminder_1h',
       'reschedule_confirmation'
     )
     and n.status in ('pending', 'processing');

  insert into public.swayphics_booking_notifications (
    booking_id,
    notification_type,
    notification_key,
    status,
    scheduled_for,
    previous_starts_at,
    previous_ends_at
  )
  values (
    v_booking.id,
    'cancellation',
    'change-' || v_version::text,
    'pending',
    v_now + interval '1 minute',
    v_booking.starts_at,
    v_booking.ends_at
  )
  on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
  do nothing;

  insert into public.swayphics_booking_admin_audit (
    booking_id, admin_user_id, action, old_status, new_status,
    old_starts_at, old_ends_at, new_starts_at, new_ends_at, reason
  )
  values (
    v_booking.id, p_admin_user_id, 'cancel', v_booking.status, 'cancelled',
    v_booking.starts_at, v_booking.ends_at, null, null,
    nullif(left(btrim(coalesce(p_reason, '')), 500), '')
  );

  return query
  select v_booking.id, v_booking.booking_reference, v_booking.starts_at,
         v_booking.ends_at, v_booking.calendar_event_id, v_version;
end;
$function$;

revoke all on function public.admin_cancel_swayphics_booking(uuid, integer, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_cancel_swayphics_booking(uuid, integer, uuid, text)
  to service_role;

create or replace function public.admin_reschedule_swayphics_booking(
  p_booking_id uuid,
  p_expected_change_version integer,
  p_new_starts_at timestamptz,
  p_management_token text,
  p_admin_user_id uuid,
  p_reason text default null
)
returns table (
  booking_id uuid,
  booking_reference text,
  previous_starts_at timestamptz,
  previous_ends_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  calendar_event_id text,
  change_version integer
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_booking public.swayphics_bookings%rowtype;
  v_now timestamptz := clock_timestamp();
  v_local_start timestamp without time zone;
  v_new_end timestamptz;
  v_version integer;
begin
  if p_booking_id is null or p_admin_user_id is null
      or p_expected_change_version is null or p_expected_change_version < 0
      or p_management_token is null or p_management_token !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'BOOKING_ADMIN_INPUT_INVALID';
  end if;

  select b.*
    into v_booking
    from public.swayphics_bookings b
   where b.id = p_booking_id
   for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'BOOKING_NOT_FOUND';
  end if;

  if v_booking.change_version <> p_expected_change_version then
    raise exception using errcode = '40001', message = 'BOOKING_CHANGED_REFRESH_REQUIRED';
  end if;

  if v_booking.status <> 'confirmed' then
    raise exception using errcode = 'P0001', message = 'BOOKING_NOT_ACTIVE';
  end if;

  if p_new_starts_at is null
      or p_new_starts_at <= v_now + interval '24 hours'
      or p_new_starts_at > v_now + interval '60 days' then
    raise exception using errcode = '22023', message = 'BOOKING_NEW_TIME_OUTSIDE_ALLOWED_WINDOW';
  end if;

  v_new_end := p_new_starts_at + interval '30 minutes';
  v_local_start := p_new_starts_at at time zone 'Africa/Johannesburg';

  if extract(isodow from v_local_start)::integer not between 1 and 5
      or v_local_start::time < time '09:00'
      or (v_local_start + interval '30 minutes')::time > time '17:00'
      or extract(minute from v_local_start)::integer % 30 <> 0
      or extract(second from v_local_start) <> 0 then
    raise exception using errcode = '22023', message = 'BOOKING_NEW_TIME_INVALID';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'swayphics-booking:' || v_local_start::date::text,
      0::bigint
    )
  );

  if exists (
    select 1
      from public.swayphics_bookings b
     where b.status = 'confirmed'
       and b.id <> v_booking.id
       and b.starts_at < v_new_end
       and b.ends_at > p_new_starts_at
  ) then
    raise exception using errcode = 'P0001', message = 'BOOKING_SLOT_TAKEN';
  end if;

  v_version := v_booking.change_version + 1;

  update public.swayphics_booking_notifications as n
     set status = 'skipped',
         last_error = 'Appointment time changed by a Swayphics administrator.',
         management_token = null,
         updated_at = v_now
   where n.booking_id = v_booking.id
     and n.notification_type in (
       'confirmation',
       'reminder_24h',
       'reminder_1h',
       'reschedule_confirmation'
     )
     and n.status in ('pending', 'processing');

  update public.swayphics_bookings as booking
     set starts_at = p_new_starts_at,
         ends_at = v_new_end,
         change_version = v_version,
         management_token_hash = pg_catalog.encode(
           extensions.digest(p_management_token, 'sha256'),
           'hex'
         ),
         management_token_expires_at = p_new_starts_at,
         google_meet_url = case
           when booking.discussion_channel = 'google-meet' then null
           else booking.google_meet_url
         end,
         calendar_sync_status = case
           when booking.calendar_event_id is null then 'not_configured'
           else 'pending'
         end,
         updated_at = v_now
   where booking.id = v_booking.id;

  insert into public.swayphics_booking_notifications (
    booking_id,
    notification_type,
    notification_key,
    status,
    scheduled_for,
    management_token,
    previous_starts_at,
    previous_ends_at
  )
  values (
    v_booking.id,
    'reschedule_confirmation',
    'change-' || v_version::text,
    'pending',
    v_now + interval '3 minutes',
    p_management_token,
    v_booking.starts_at,
    v_booking.ends_at
  )
  on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
  do nothing;

  if p_new_starts_at > v_now + interval '25 hours' then
    insert into public.swayphics_booking_notifications (
      booking_id, notification_type, notification_key, status, scheduled_for
    )
    values (
      v_booking.id, 'reminder_24h', 'change-' || v_version::text,
      'pending', p_new_starts_at - interval '24 hours'
    )
    on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
    do nothing;
  end if;

  if p_new_starts_at > v_now + interval '2 hours' then
    insert into public.swayphics_booking_notifications (
      booking_id, notification_type, notification_key, status, scheduled_for
    )
    values (
      v_booking.id, 'reminder_1h', 'change-' || v_version::text,
      'pending', p_new_starts_at - interval '1 hour'
    )
    on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
    do nothing;
  end if;

  insert into public.swayphics_booking_admin_audit (
    booking_id, admin_user_id, action, old_status, new_status,
    old_starts_at, old_ends_at, new_starts_at, new_ends_at, reason
  )
  values (
    v_booking.id, p_admin_user_id, 'reschedule', v_booking.status, v_booking.status,
    v_booking.starts_at, v_booking.ends_at, p_new_starts_at, v_new_end,
    nullif(left(btrim(coalesce(p_reason, '')), 500), '')
  );

  return query
  select v_booking.id, v_booking.booking_reference, v_booking.starts_at,
         v_booking.ends_at, p_new_starts_at, v_new_end,
         v_booking.calendar_event_id, v_version;
end;
$function$;

revoke all on function public.admin_reschedule_swayphics_booking(uuid, integer, timestamptz, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_reschedule_swayphics_booking(uuid, integer, timestamptz, text, uuid, text)
  to service_role;
