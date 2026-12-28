-- Administrator-controlled cancellation and rescheduling for Swayphics appointments.
-- The browser remains read-only. Only the booking Edge Function, after validating
-- an active administrator JWT, can invoke the service-role-only procedures.

create table if not exists public.swayphics_booking_admin_events (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null references public.swayphics_bookings(id) on delete restrict,
    actor_id uuid not null,
    action text not null check (action in ('cancel', 'reschedule')),
    reason text not null check (char_length(btrim(reason)) between 5 and 1000),
    change_version integer not null check (change_version > 0),
    previous_starts_at timestamptz not null,
    previous_ends_at timestamptz not null,
    new_starts_at timestamptz,
    new_ends_at timestamptz,
    created_at timestamptz not null default now(),
    constraint swayphics_booking_admin_events_time_pair_check
        check (
            (new_starts_at is null and new_ends_at is null)
            or
            (new_starts_at is not null and new_ends_at is not null and new_ends_at > new_starts_at)
        )
);

create index if not exists swayphics_booking_admin_events_booking_created_idx
    on public.swayphics_booking_admin_events (booking_id, created_at desc);

alter table public.swayphics_booking_admin_events enable row level security;
revoke all on table public.swayphics_booking_admin_events
    from public, anon, authenticated;
grant select, insert on table public.swayphics_booking_admin_events to service_role;

comment on table public.swayphics_booking_admin_events is
    'Immutable audit trail for administrator-initiated appointment cancellations and reschedules.';

create or replace function public.admin_cancel_swayphics_booking(
    p_booking_id uuid,
    p_expected_change_version integer,
    p_admin_user_id uuid,
    p_reason text
)
returns table (
    booking_id uuid,
    booking_reference text,
    appointment_type text,
    full_name text,
    business_name text,
    email text,
    phone text,
    discussion_channel text,
    starts_at timestamptz,
    ends_at timestamptz,
    calendar_event_id text,
    change_version integer
)
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
    v_booking public.swayphics_bookings%rowtype;
    v_now timestamptz := pg_catalog.clock_timestamp();
    v_version integer;
    v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
    if p_admin_user_id is null
        or not exists (
            select 1
              from public.admin_users a
             where a.user_id = p_admin_user_id
               and a.active = true
               and a.role in ('owner', 'team_member')
        )
    then
        raise exception using errcode = '42501', message = 'ADMIN_REQUIRED';
    end if;

    if pg_catalog.char_length(v_reason) < 5
        or pg_catalog.char_length(v_reason) > 1000
    then
        raise exception using errcode = '22023', message = 'BOOKING_ADMIN_REASON_REQUIRED';
    end if;

    select b.*
      into v_booking
      from public.swayphics_bookings b
     where b.id = p_booking_id
     for update;

    if not found then
        raise exception using errcode = 'P0002', message = 'BOOKING_NOT_FOUND';
    end if;

    if v_booking.status <> 'confirmed' then
        raise exception using errcode = 'P0001', message = 'BOOKING_NOT_ACTIVE';
    end if;

    if p_expected_change_version is null
        or v_booking.change_version <> p_expected_change_version
    then
        raise exception using errcode = 'P0001', message = 'BOOKING_VERSION_CONFLICT';
    end if;

    v_version := v_booking.change_version + 1;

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

    update public.swayphics_bookings as b
       set status = 'cancelled',
           change_version = v_version,
           management_token_hash = null,
           management_token_expires_at = null,
           updated_at = v_now
     where b.id = v_booking.id;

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

    insert into public.swayphics_booking_admin_events (
        booking_id,
        actor_id,
        action,
        reason,
        change_version,
        previous_starts_at,
        previous_ends_at
    )
    values (
        v_booking.id,
        p_admin_user_id,
        'cancel',
        v_reason,
        v_version,
        v_booking.starts_at,
        v_booking.ends_at
    );

    return query
    select
        v_booking.id,
        v_booking.booking_reference,
        v_booking.appointment_type,
        v_booking.full_name,
        v_booking.business_name,
        v_booking.email,
        v_booking.phone,
        v_booking.discussion_channel,
        v_booking.starts_at,
        v_booking.ends_at,
        v_booking.calendar_event_id,
        v_version;
end;
$fn$;

revoke all on function public.admin_cancel_swayphics_booking(uuid, integer, uuid, text)
    from public, anon, authenticated;
grant execute on function public.admin_cancel_swayphics_booking(uuid, integer, uuid, text)
    to service_role;

create or replace function public.admin_reschedule_swayphics_booking(
    p_booking_id uuid,
    p_expected_change_version integer,
    p_admin_user_id uuid,
    p_reason text,
    p_new_starts_at timestamptz,
    p_manage_token text
)
returns table (
    booking_id uuid,
    booking_reference text,
    appointment_type text,
    full_name text,
    business_name text,
    email text,
    phone text,
    discussion_channel text,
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
as $fn$
declare
    v_booking public.swayphics_bookings%rowtype;
    v_now timestamptz := pg_catalog.clock_timestamp();
    v_local_start timestamp without time zone;
    v_new_end timestamptz;
    v_version integer;
    v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
    if p_admin_user_id is null
        or not exists (
            select 1
              from public.admin_users a
             where a.user_id = p_admin_user_id
               and a.active = true
               and a.role in ('owner', 'team_member')
        )
    then
        raise exception using errcode = '42501', message = 'ADMIN_REQUIRED';
    end if;

    if pg_catalog.char_length(v_reason) < 5
        or pg_catalog.char_length(v_reason) > 1000
    then
        raise exception using errcode = '22023', message = 'BOOKING_ADMIN_REASON_REQUIRED';
    end if;

    if p_manage_token is null or p_manage_token !~ '^[a-f0-9]{64}$' then
        raise exception using errcode = '22023', message = 'BOOKING_MANAGEMENT_TOKEN_INVALID';
    end if;

    select b.*
      into v_booking
      from public.swayphics_bookings b
     where b.id = p_booking_id
     for update;

    if not found then
        raise exception using errcode = 'P0002', message = 'BOOKING_NOT_FOUND';
    end if;

    if v_booking.status <> 'confirmed' then
        raise exception using errcode = 'P0001', message = 'BOOKING_NOT_ACTIVE';
    end if;

    if p_expected_change_version is null
        or v_booking.change_version <> p_expected_change_version
    then
        raise exception using errcode = 'P0001', message = 'BOOKING_VERSION_CONFLICT';
    end if;

    if p_new_starts_at is null
        or p_new_starts_at <= v_now + interval '24 hours'
        or p_new_starts_at > v_now + interval '60 days'
    then
        raise exception using errcode = '22023', message = 'BOOKING_NEW_TIME_OUTSIDE_ALLOWED_WINDOW';
    end if;

    v_new_end := p_new_starts_at + interval '30 minutes';
    v_local_start := p_new_starts_at at time zone 'Africa/Johannesburg';

    if extract(isodow from v_local_start)::integer not between 1 and 5
        or v_local_start::time < time '09:00'
        or v_local_start::time >= time '17:00'
        or (v_local_start::time + interval '30 minutes')::time > time '17:00'
        or extract(minute from v_local_start)::integer % 30 <> 0
        or extract(second from v_local_start) <> 0
    then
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

    update public.swayphics_bookings as b
       set starts_at = p_new_starts_at,
           ends_at = v_new_end,
           change_version = v_version,
           management_token_hash = pg_catalog.encode(
               extensions.digest(p_manage_token, 'sha256'),
               'hex'
           ),
           management_token_expires_at = p_new_starts_at,
           google_meet_url = case
               when b.discussion_channel = 'google-meet' then null
               else b.google_meet_url
           end,
           calendar_sync_status = case
               when b.calendar_event_id is null then 'not_configured'
               else 'pending'
           end,
           updated_at = v_now
     where b.id = v_booking.id;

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
        p_manage_token,
        v_booking.starts_at,
        v_booking.ends_at
    )
    on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
    do nothing;

    if p_new_starts_at > v_now + interval '25 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            notification_key,
            status,
            scheduled_for
        )
        values (
            v_booking.id,
            'reminder_24h',
            'change-' || v_version::text,
            'pending',
            p_new_starts_at - interval '24 hours'
        )
        on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
        do nothing;
    end if;

    if p_new_starts_at > v_now + interval '2 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            notification_key,
            status,
            scheduled_for
        )
        values (
            v_booking.id,
            'reminder_1h',
            'change-' || v_version::text,
            'pending',
            p_new_starts_at - interval '1 hour'
        )
        on conflict on constraint swayphics_booking_notifications_booking_type_key_unique
        do nothing;
    end if;

    insert into public.swayphics_booking_admin_events (
        booking_id,
        actor_id,
        action,
        reason,
        change_version,
        previous_starts_at,
        previous_ends_at,
        new_starts_at,
        new_ends_at
    )
    values (
        v_booking.id,
        p_admin_user_id,
        'reschedule',
        v_reason,
        v_version,
        v_booking.starts_at,
        v_booking.ends_at,
        p_new_starts_at,
        v_new_end
    );

    return query
    select
        v_booking.id,
        v_booking.booking_reference,
        v_booking.appointment_type,
        v_booking.full_name,
        v_booking.business_name,
        v_booking.email,
        v_booking.phone,
        v_booking.discussion_channel,
        v_booking.starts_at,
        v_booking.ends_at,
        p_new_starts_at,
        v_new_end,
        v_booking.calendar_event_id,
        v_version;
end;
$fn$;

revoke all on function public.admin_reschedule_swayphics_booking(uuid, integer, uuid, text, timestamptz, text)
    from public, anon, authenticated;
grant execute on function public.admin_reschedule_swayphics_booking(uuid, integer, uuid, text, timestamptz, text)
    to service_role;
