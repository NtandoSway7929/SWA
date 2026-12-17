-- Secure customer self-service cancellation and rescheduling.
-- No existing booking is backfilled and no customer notification is sent by this migration.

alter table public.swayphics_bookings
    add column if not exists management_token_hash text,
    add column if not exists management_token_expires_at timestamptz,
    add column if not exists change_version integer not null default 0;

do $$
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.swayphics_bookings'::regclass
          and conname = 'swayphics_bookings_management_token_hash_check'
    ) then
        alter table public.swayphics_bookings
            add constraint swayphics_bookings_management_token_hash_check
            check (
                management_token_hash is null
                or management_token_hash ~ '^[a-f0-9]{64}$'
            );
    end if;

    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.swayphics_bookings'::regclass
          and conname = 'swayphics_bookings_change_version_check'
    ) then
        alter table public.swayphics_bookings
            add constraint swayphics_bookings_change_version_check
            check (change_version >= 0);
    end if;
end;
$$;

create unique index if not exists swayphics_bookings_management_token_hash_uidx
    on public.swayphics_bookings (management_token_hash)
    where management_token_hash is not null;

alter table public.swayphics_booking_notifications
    add column if not exists notification_key text not null default 'initial',
    add column if not exists management_token text,
    add column if not exists previous_starts_at timestamptz,
    add column if not exists previous_ends_at timestamptz;

do $
begin
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.swayphics_booking_notifications'::regclass
          and conname = 'swayphics_booking_notifications_management_token_check'
    ) then
        alter table public.swayphics_booking_notifications
            add constraint swayphics_booking_notifications_management_token_check
            check (
                management_token is null
                or management_token ~ '^[a-f0-9]{64} if exists swayphics_booking_notifications_booking_type_unique;

alter table public.swayphics_booking_notifications
    drop constraint if exists swayphics_booking_notifications_notification_type_check;

alter table public.swayphics_booking_notifications
    add constraint swayphics_booking_notifications_notification_type_check
    check (
        notification_type in (
            'confirmation',
            'reminder_24h',
            'reminder_1h',
            'reschedule_confirmation',
            'cancellation'
        )
    );

alter table public.swayphics_booking_notifications
    add constraint swayphics_booking_notifications_booking_type_key_unique
    unique (booking_id, notification_type, notification_key);

create index if not exists swayphics_booking_notifications_manage_token_idx
    on public.swayphics_booking_notifications (booking_id)
    where management_token is not null;

comment on column public.swayphics_bookings.management_token_hash is
    'SHA-256 hash of the customer self-service bearer token. The raw token is never stored on the booking.';
comment on column public.swayphics_booking_notifications.management_token is
    'Short-lived delivery payload. Contains the raw management token only until the confirmation email is accepted by Resend, then is cleared.';
comment on table public.swayphics_booking_notifications is
    'Private idempotent delivery queue for booking confirmations, reminders, cancellations and reschedules.';

create or replace function public.enqueue_swayphics_booking_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $
declare
    v_now timestamptz := clock_timestamp();
begin
    if new.status <> 'confirmed' then
        return new;
    end if;

    insert into public.swayphics_booking_notifications (
        booking_id,
        notification_type,
        notification_key,
        status,
        scheduled_for
    )
    values (
        new.id,
        'confirmation',
        'initial',
        'pending',
        v_now + interval '5 minutes'
    )
    on conflict (booking_id, notification_type, notification_key) do nothing;

    if new.starts_at > v_now + interval '25 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            notification_key,
            status,
            scheduled_for
        )
        values (
            new.id,
            'reminder_24h',
            'initial',
            'pending',
            new.starts_at - interval '24 hours'
        )
        on conflict (booking_id, notification_type, notification_key) do nothing;
    end if;

    if new.starts_at > v_now + interval '2 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            notification_key,
            status,
            scheduled_for
        )
        values (
            new.id,
            'reminder_1h',
            'initial',
            'pending',
            new.starts_at - interval '1 hour'
        )
        on conflict (booking_id, notification_type, notification_key) do nothing;
    end if;

    return new;
end;
$;

revoke all on function public.enqueue_swayphics_booking_notifications()
    from public, anon, authenticated;

create or replace function public.prepare_swayphics_booking_management(
    p_booking_id uuid,
    p_manage_token text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_starts_at timestamptz;
begin
    if p_booking_id is null
        or p_manage_token is null
        or p_manage_token !~ '^[a-f0-9]{64}$'
    then
        raise exception using
            errcode = '22023',
            message = 'BOOKING_MANAGEMENT_INPUT_INVALID';
    end if;

    update public.swayphics_bookings
       set management_token_hash = pg_catalog.encode(
               extensions.digest(p_manage_token, 'sha256'),
               'hex'
           ),
           management_token_expires_at = starts_at,
           updated_at = clock_timestamp()
     where id = p_booking_id
       and status = 'confirmed'
    returning starts_at into v_starts_at;

    if v_starts_at is null then
        raise exception using
            errcode = 'P0002',
            message = 'BOOKING_MANAGEMENT_BOOKING_NOT_FOUND';
    end if;

    insert into public.swayphics_booking_notifications (
        booking_id,
        notification_type,
        notification_key,
        status,
        scheduled_for,
        management_token
    )
    values (
        p_booking_id,
        'confirmation',
        'initial',
        'pending',
        clock_timestamp() + interval '1 minute',
        p_manage_token
    )
    on conflict (booking_id, notification_type, notification_key)
    do update set
        management_token = excluded.management_token,
        scheduled_for = excluded.scheduled_for,
        status = case
            when swayphics_booking_notifications.status = 'sent'
                then 'sent'
            else 'pending'
        end,
        updated_at = clock_timestamp();

    return true;
end;
$$;

revoke all on function public.prepare_swayphics_booking_management(uuid, text)
    from public, anon, authenticated;
grant execute on function public.prepare_swayphics_booking_management(uuid, text)
    to service_role;

create or replace function public.cancel_swayphics_customer_booking(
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
    starts_at timestamptz,
    ends_at timestamptz,
    calendar_event_id text,
    change_version integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_booking public.swayphics_bookings%rowtype;
    v_now timestamptz := clock_timestamp();
    v_version integer;
begin
    if p_manage_token is null or p_manage_token !~ '^[a-f0-9]{64}$' then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    select b.*
      into v_booking
      from public.swayphics_bookings b
     where b.management_token_hash = pg_catalog.encode(
         extensions.digest(p_manage_token, 'sha256'),
         'hex'
     )
       and b.management_token_expires_at > v_now
     for update;

    if not found then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    v_now := clock_timestamp();

    if v_booking.status <> 'confirmed' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_NOT_ACTIVE';
    end if;

    if v_booking.starts_at <= v_now + interval '24 hours' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_CHANGE_WINDOW_CLOSED';
    end if;

    v_version := v_booking.change_version + 1;

    update public.swayphics_bookings
       set status = 'cancelled',
           change_version = v_version,
           management_token_hash = null,
           management_token_expires_at = null,
           updated_at = v_now
     where id = v_booking.id;

    update public.swayphics_booking_notifications
       set status = 'skipped',
           last_error = 'Appointment cancelled by the customer.',
           management_token = null,
           updated_at = v_now
     where booking_id = v_booking.id
       and notification_type in (
           'confirmation',
           'reminder_24h',
           'reminder_1h',
           'reschedule_confirmation'
       )
       and status in ('pending', 'processing');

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
    on conflict (booking_id, notification_type, notification_key)
    do nothing;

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
$$;

revoke all on function public.cancel_swayphics_customer_booking(text)
    from public, anon, authenticated;
grant execute on function public.cancel_swayphics_customer_booking(text)
    to service_role;

create or replace function public.reschedule_swayphics_customer_booking(
    p_manage_token text,
    p_new_starts_at timestamptz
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
security definer
set search_path = ''
as $$
declare
    v_booking public.swayphics_bookings%rowtype;
    v_now timestamptz := clock_timestamp();
    v_local_start timestamp without time zone;
    v_new_end timestamptz;
    v_version integer;
begin
    if p_manage_token is null or p_manage_token !~ '^[a-f0-9]{64}$' then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    select b.*
      into v_booking
      from public.swayphics_bookings b
     where b.management_token_hash = pg_catalog.encode(
         extensions.digest(p_manage_token, 'sha256'),
         'hex'
     )
       and b.management_token_expires_at > v_now
     for update;

    if not found then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    v_now := clock_timestamp();

    if v_booking.status <> 'confirmed' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_NOT_ACTIVE';
    end if;

    if v_booking.starts_at <= v_now + interval '24 hours' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_CHANGE_WINDOW_CLOSED';
    end if;

    if p_new_starts_at is null
        or p_new_starts_at <= v_now + interval '24 hours'
        or p_new_starts_at > v_now + interval '60 days'
    then
        raise exception using
            errcode = '22023',
            message = 'BOOKING_NEW_TIME_OUTSIDE_ALLOWED_WINDOW';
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
        raise exception using
            errcode = '22023',
            message = 'BOOKING_NEW_TIME_INVALID';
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
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_SLOT_TAKEN';
    end if;

    v_version := v_booking.change_version + 1;

    update public.swayphics_booking_notifications
       set status = 'skipped',
           last_error = 'Appointment time changed by the customer.',
           management_token = null,
           updated_at = v_now
     where booking_id = v_booking.id
       and notification_type in (
           'confirmation',
           'reminder_24h',
           'reminder_1h',
           'reschedule_confirmation'
       )
       and status in ('pending', 'processing');

    update public.swayphics_bookings
       set starts_at = p_new_starts_at,
           ends_at = v_new_end,
           change_version = v_version,
           management_token_expires_at = p_new_starts_at,
           google_meet_url = case
               when discussion_channel = 'google-meet' then null
               else google_meet_url
           end,
           calendar_sync_status = case
               when calendar_event_id is null then 'not_configured'
               else 'pending'
           end,
           updated_at = v_now
     where id = v_booking.id;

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
        v_now + interval '1 minute',
        p_manage_token,
        v_booking.starts_at,
        v_booking.ends_at
    )
    on conflict (booking_id, notification_type, notification_key)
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
        on conflict (booking_id, notification_type, notification_key)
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
        on conflict (booking_id, notification_type, notification_key)
        do nothing;
    end if;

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
$$;

revoke all on function public.reschedule_swayphics_customer_booking(text, timestamptz)
    from public, anon, authenticated;
grant execute on function public.reschedule_swayphics_customer_booking(text, timestamptz)
    to service_role;

drop function public.claim_swayphics_booking_notifications(text, integer);

create function public.claim_swayphics_booking_notifications(
    p_token text,
    p_limit integer default 10
)
returns table (
    notification_id uuid,
    booking_id uuid,
    notification_type text,
    notification_key text,
    attempt_count integer,
    booking_reference text,
    appointment_type text,
    full_name text,
    business_name text,
    email text,
    starts_at timestamptz,
    ends_at timestamptz,
    discussion_channel text,
    google_meet_url text,
    booking_status text,
    management_token text,
    previous_starts_at timestamptz,
    previous_ends_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_now timestamptz := clock_timestamp();
begin
    if p_token is null or not exists (
        select 1
        from innerme_private.swayphics_booking_notification_token_hashes
        where token_hash = extensions.digest(p_token, 'sha256')
    ) then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_NOTIFICATION_UNAUTHORIZED';
    end if;

    update public.swayphics_booking_notifications n
       set status = 'skipped',
           last_error = 'Booking is no longer eligible for this notification.',
           management_token = null,
           updated_at = v_now
      from public.swayphics_bookings b
     where b.id = n.booking_id
       and n.status = 'pending'
       and (
           (
               n.notification_type in (
                   'confirmation',
                   'reminder_24h',
                   'reminder_1h',
                   'reschedule_confirmation'
               )
               and (b.status <> 'confirmed' or b.starts_at <= v_now)
           )
           or (
               n.notification_type = 'cancellation'
               and b.status <> 'cancelled'
           )
       );

    update public.swayphics_booking_notifications n
       set status = 'failed',
           last_error = 'Delivery attempts were exhausted after an interrupted worker run.',
           management_token = null,
           updated_at = v_now
     where n.status = 'processing'
       and n.attempt_count >= 5
       and n.last_attempt_at < v_now - interval '10 minutes';

    return query
    with candidates as (
        select n.id
          from public.swayphics_booking_notifications n
          join public.swayphics_bookings b on b.id = n.booking_id
         where n.scheduled_for <= v_now
           and n.attempt_count < 5
           and (
               n.notification_type not in (
                   'confirmation',
                   'reschedule_confirmation'
               )
               or n.management_token is not null
           )
           and (
               (
                   b.status = 'confirmed'
                   and b.starts_at > v_now
                   and n.notification_type in (
                       'confirmation',
                       'reminder_24h',
                       'reminder_1h',
                       'reschedule_confirmation'
                   )
               )
               or (
                   b.status = 'cancelled'
                   and n.notification_type = 'cancellation'
               )
           )
           and (
               n.status = 'pending'
               or (
                   n.status = 'processing'
                   and n.last_attempt_at < v_now - interval '10 minutes'
               )
           )
         order by n.scheduled_for, n.created_at
         limit greatest(1, least(coalesce(p_limit, 10), 25))
         for update of n skip locked
    ),
    claimed as (
        update public.swayphics_booking_notifications n
           set status = 'processing',
               attempt_count = n.attempt_count + 1,
               last_attempt_at = v_now,
               updated_at = v_now
          from candidates c
         where n.id = c.id
        returning
            n.id,
            n.booking_id,
            n.notification_type,
            n.notification_key,
            n.attempt_count,
            n.management_token,
            n.previous_starts_at,
            n.previous_ends_at
    )
    select
        c.id,
        c.booking_id,
        c.notification_type,
        c.notification_key,
        c.attempt_count,
        b.booking_reference,
        b.appointment_type,
        b.full_name,
        b.business_name,
        b.email,
        b.starts_at,
        b.ends_at,
        b.discussion_channel,
        b.google_meet_url,
        b.status,
        c.management_token,
        c.previous_starts_at,
        c.previous_ends_at
    from claimed c
    join public.swayphics_bookings b on b.id = c.booking_id;
end;
$$;

revoke all on function public.claim_swayphics_booking_notifications(text, integer)
    from public, anon, authenticated;
grant execute on function public.claim_swayphics_booking_notifications(text, integer)
    to service_role;

            );
    end if;
end;
$;

alter table public.swayphics_booking_notifications
    drop constraint if exists swayphics_booking_notifications_booking_type_unique;

alter table public.swayphics_booking_notifications
    drop constraint if exists swayphics_booking_notifications_notification_type_check;

alter table public.swayphics_booking_notifications
    add constraint swayphics_booking_notifications_notification_type_check
    check (
        notification_type in (
            'confirmation',
            'reminder_24h',
            'reminder_1h',
            'reschedule_confirmation',
            'cancellation'
        )
    );

alter table public.swayphics_booking_notifications
    add constraint swayphics_booking_notifications_booking_type_key_unique
    unique (booking_id, notification_type, notification_key);

create index if not exists swayphics_booking_notifications_manage_token_idx
    on public.swayphics_booking_notifications (booking_id)
    where management_token is not null;

comment on column public.swayphics_bookings.management_token_hash is
    'SHA-256 hash of the customer self-service bearer token. The raw token is never stored on the booking.';
comment on column public.swayphics_booking_notifications.management_token is
    'Short-lived delivery payload. Contains the raw management token only until the confirmation email is accepted by Resend, then is cleared.';
comment on table public.swayphics_booking_notifications is
    'Private idempotent delivery queue for booking confirmations, reminders, cancellations and reschedules.';

create or replace function public.enqueue_swayphics_booking_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $
declare
    v_now timestamptz := clock_timestamp();
begin
    if new.status <> 'confirmed' then
        return new;
    end if;

    insert into public.swayphics_booking_notifications (
        booking_id,
        notification_type,
        notification_key,
        status,
        scheduled_for
    )
    values (
        new.id,
        'confirmation',
        'initial',
        'pending',
        v_now + interval '5 minutes'
    )
    on conflict (booking_id, notification_type, notification_key) do nothing;

    if new.starts_at > v_now + interval '25 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            notification_key,
            status,
            scheduled_for
        )
        values (
            new.id,
            'reminder_24h',
            'initial',
            'pending',
            new.starts_at - interval '24 hours'
        )
        on conflict (booking_id, notification_type, notification_key) do nothing;
    end if;

    if new.starts_at > v_now + interval '2 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            notification_key,
            status,
            scheduled_for
        )
        values (
            new.id,
            'reminder_1h',
            'initial',
            'pending',
            new.starts_at - interval '1 hour'
        )
        on conflict (booking_id, notification_type, notification_key) do nothing;
    end if;

    return new;
end;
$;

revoke all on function public.enqueue_swayphics_booking_notifications()
    from public, anon, authenticated;

create or replace function public.prepare_swayphics_booking_management(
    p_booking_id uuid,
    p_manage_token text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_starts_at timestamptz;
begin
    if p_booking_id is null
        or p_manage_token is null
        or p_manage_token !~ '^[a-f0-9]{64}$'
    then
        raise exception using
            errcode = '22023',
            message = 'BOOKING_MANAGEMENT_INPUT_INVALID';
    end if;

    update public.swayphics_bookings
       set management_token_hash = pg_catalog.encode(
               extensions.digest(p_manage_token, 'sha256'),
               'hex'
           ),
           management_token_expires_at = starts_at,
           updated_at = clock_timestamp()
     where id = p_booking_id
       and status = 'confirmed'
    returning starts_at into v_starts_at;

    if v_starts_at is null then
        raise exception using
            errcode = 'P0002',
            message = 'BOOKING_MANAGEMENT_BOOKING_NOT_FOUND';
    end if;

    insert into public.swayphics_booking_notifications (
        booking_id,
        notification_type,
        notification_key,
        status,
        scheduled_for,
        management_token
    )
    values (
        p_booking_id,
        'confirmation',
        'initial',
        'pending',
        clock_timestamp() + interval '1 minute',
        p_manage_token
    )
    on conflict (booking_id, notification_type, notification_key)
    do update set
        management_token = excluded.management_token,
        scheduled_for = excluded.scheduled_for,
        status = case
            when swayphics_booking_notifications.status = 'sent'
                then 'sent'
            else 'pending'
        end,
        updated_at = clock_timestamp();

    return true;
end;
$$;

revoke all on function public.prepare_swayphics_booking_management(uuid, text)
    from public, anon, authenticated;
grant execute on function public.prepare_swayphics_booking_management(uuid, text)
    to service_role;

create or replace function public.cancel_swayphics_customer_booking(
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
    starts_at timestamptz,
    ends_at timestamptz,
    calendar_event_id text,
    change_version integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_booking public.swayphics_bookings%rowtype;
    v_now timestamptz := clock_timestamp();
    v_version integer;
begin
    if p_manage_token is null or p_manage_token !~ '^[a-f0-9]{64}$' then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    select b.*
      into v_booking
      from public.swayphics_bookings b
     where b.management_token_hash = pg_catalog.encode(
         extensions.digest(p_manage_token, 'sha256'),
         'hex'
     )
       and b.management_token_expires_at > v_now
     for update;

    if not found then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    if v_booking.status <> 'confirmed' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_NOT_ACTIVE';
    end if;

    if v_booking.starts_at <= v_now + interval '24 hours' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_CHANGE_WINDOW_CLOSED';
    end if;

    v_version := v_booking.change_version + 1;

    update public.swayphics_bookings
       set status = 'cancelled',
           change_version = v_version,
           management_token_hash = null,
           management_token_expires_at = null,
           updated_at = v_now
     where id = v_booking.id;

    update public.swayphics_booking_notifications
       set status = 'skipped',
           last_error = 'Appointment cancelled by the customer.',
           management_token = null,
           updated_at = v_now
     where booking_id = v_booking.id
       and notification_type in (
           'confirmation',
           'reminder_24h',
           'reminder_1h',
           'reschedule_confirmation'
       )
       and status in ('pending', 'processing');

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
    on conflict (booking_id, notification_type, notification_key)
    do nothing;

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
$$;

revoke all on function public.cancel_swayphics_customer_booking(text)
    from public, anon, authenticated;
grant execute on function public.cancel_swayphics_customer_booking(text)
    to service_role;

create or replace function public.reschedule_swayphics_customer_booking(
    p_manage_token text,
    p_new_starts_at timestamptz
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
security definer
set search_path = ''
as $$
declare
    v_booking public.swayphics_bookings%rowtype;
    v_now timestamptz := clock_timestamp();
    v_local_start timestamp without time zone;
    v_new_end timestamptz;
    v_version integer;
begin
    if p_manage_token is null or p_manage_token !~ '^[a-f0-9]{64}$' then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    select b.*
      into v_booking
      from public.swayphics_bookings b
     where b.management_token_hash = pg_catalog.encode(
         extensions.digest(p_manage_token, 'sha256'),
         'hex'
     )
       and b.management_token_expires_at > v_now
     for update;

    if not found then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_MANAGEMENT_LINK_INVALID';
    end if;

    if v_booking.status <> 'confirmed' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_NOT_ACTIVE';
    end if;

    if v_booking.starts_at <= v_now + interval '24 hours' then
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_CHANGE_WINDOW_CLOSED';
    end if;

    if p_new_starts_at is null
        or p_new_starts_at <= v_now + interval '24 hours'
        or p_new_starts_at > v_now + interval '60 days'
    then
        raise exception using
            errcode = '22023',
            message = 'BOOKING_NEW_TIME_OUTSIDE_ALLOWED_WINDOW';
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
        raise exception using
            errcode = '22023',
            message = 'BOOKING_NEW_TIME_INVALID';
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
        raise exception using
            errcode = 'P0001',
            message = 'BOOKING_SLOT_TAKEN';
    end if;

    v_version := v_booking.change_version + 1;

    update public.swayphics_booking_notifications
       set status = 'skipped',
           last_error = 'Appointment time changed by the customer.',
           management_token = null,
           updated_at = v_now
     where booking_id = v_booking.id
       and notification_type in (
           'confirmation',
           'reminder_24h',
           'reminder_1h',
           'reschedule_confirmation'
       )
       and status in ('pending', 'processing');

    update public.swayphics_bookings
       set starts_at = p_new_starts_at,
           ends_at = v_new_end,
           change_version = v_version,
           management_token_expires_at = p_new_starts_at,
           google_meet_url = case
               when discussion_channel = 'google-meet' then null
               else google_meet_url
           end,
           calendar_sync_status = case
               when calendar_event_id is null then 'not_configured'
               else 'pending'
           end,
           updated_at = v_now
     where id = v_booking.id;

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
        v_now + interval '1 minute',
        p_manage_token,
        v_booking.starts_at,
        v_booking.ends_at
    )
    on conflict (booking_id, notification_type, notification_key)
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
        on conflict (booking_id, notification_type, notification_key)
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
        on conflict (booking_id, notification_type, notification_key)
        do nothing;
    end if;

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
$$;

revoke all on function public.reschedule_swayphics_customer_booking(text, timestamptz)
    from public, anon, authenticated;
grant execute on function public.reschedule_swayphics_customer_booking(text, timestamptz)
    to service_role;

drop function public.claim_swayphics_booking_notifications(text, integer);

create function public.claim_swayphics_booking_notifications(
    p_token text,
    p_limit integer default 10
)
returns table (
    notification_id uuid,
    booking_id uuid,
    notification_type text,
    notification_key text,
    attempt_count integer,
    booking_reference text,
    appointment_type text,
    full_name text,
    business_name text,
    email text,
    starts_at timestamptz,
    ends_at timestamptz,
    discussion_channel text,
    google_meet_url text,
    booking_status text,
    management_token text,
    previous_starts_at timestamptz,
    previous_ends_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_now timestamptz := clock_timestamp();
begin
    if p_token is null or not exists (
        select 1
        from innerme_private.swayphics_booking_notification_token_hashes
        where token_hash = extensions.digest(p_token, 'sha256')
    ) then
        raise exception using
            errcode = '42501',
            message = 'BOOKING_NOTIFICATION_UNAUTHORIZED';
    end if;

    update public.swayphics_booking_notifications n
       set status = 'skipped',
           last_error = 'Booking is no longer eligible for this notification.',
           management_token = null,
           updated_at = v_now
      from public.swayphics_bookings b
     where b.id = n.booking_id
       and n.status = 'pending'
       and (
           (
               n.notification_type in (
                   'confirmation',
                   'reminder_24h',
                   'reminder_1h',
                   'reschedule_confirmation'
               )
               and (b.status <> 'confirmed' or b.starts_at <= v_now)
           )
           or (
               n.notification_type = 'cancellation'
               and b.status <> 'cancelled'
           )
       );

    update public.swayphics_booking_notifications n
       set status = 'failed',
           last_error = 'Delivery attempts were exhausted after an interrupted worker run.',
           management_token = null,
           updated_at = v_now
     where n.status = 'processing'
       and n.attempt_count >= 5
       and n.last_attempt_at < v_now - interval '10 minutes';

    return query
    with candidates as (
        select n.id
          from public.swayphics_booking_notifications n
          join public.swayphics_bookings b on b.id = n.booking_id
         where n.scheduled_for <= v_now
           and n.attempt_count < 5
           and (
               (
                   b.status = 'confirmed'
                   and b.starts_at > v_now
                   and n.notification_type in (
                       'confirmation',
                       'reminder_24h',
                       'reminder_1h',
                       'reschedule_confirmation'
                   )
               )
               or (
                   b.status = 'cancelled'
                   and n.notification_type = 'cancellation'
               )
           )
           and (
               n.status = 'pending'
               or (
                   n.status = 'processing'
                   and n.last_attempt_at < v_now - interval '10 minutes'
               )
           )
         order by n.scheduled_for, n.created_at
         limit greatest(1, least(coalesce(p_limit, 10), 25))
         for update of n skip locked
    ),
    claimed as (
        update public.swayphics_booking_notifications n
           set status = 'processing',
               attempt_count = n.attempt_count + 1,
               last_attempt_at = v_now,
               updated_at = v_now
          from candidates c
         where n.id = c.id
        returning
            n.id,
            n.booking_id,
            n.notification_type,
            n.notification_key,
            n.attempt_count,
            n.management_token,
            n.previous_starts_at,
            n.previous_ends_at
    )
    select
        c.id,
        c.booking_id,
        c.notification_type,
        c.notification_key,
        c.attempt_count,
        b.booking_reference,
        b.appointment_type,
        b.full_name,
        b.business_name,
        b.email,
        b.starts_at,
        b.ends_at,
        b.discussion_channel,
        b.google_meet_url,
        b.status,
        c.management_token,
        c.previous_starts_at,
        c.previous_ends_at
    from claimed c
    join public.swayphics_bookings b on b.id = c.booking_id;
end;
$$;

revoke all on function public.claim_swayphics_booking_notifications(text, integer)
    from public, anon, authenticated;
grant execute on function public.claim_swayphics_booking_notifications(text, integer)
    to service_role;
