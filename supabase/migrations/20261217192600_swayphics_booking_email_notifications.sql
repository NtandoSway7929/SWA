-- Transactional booking confirmation and reminder delivery.
-- Existing bookings are intentionally not backfilled.

alter table public.swayphics_bookings
    add column if not exists google_meet_url text;

do $$
begin
    if not exists (
        select 1
        from pg_constraint
        where conrelid = 'public.swayphics_bookings'::regclass
          and conname = 'swayphics_bookings_google_meet_url_check'
    ) then
        alter table public.swayphics_bookings
            add constraint swayphics_bookings_google_meet_url_check
            check (
                google_meet_url is null
                or google_meet_url ~ '^https://meet\.google\.com/[A-Za-z0-9-]+/?([?][A-Za-z0-9_=&%-]*)?$'
            );
    end if;
end;
$$;

create table if not exists public.swayphics_booking_notifications (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null
        references public.swayphics_bookings(id) on delete cascade,
    notification_type text not null
        check (notification_type in ('confirmation', 'reminder_24h', 'reminder_1h')),
    status text not null default 'pending'
        check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
    scheduled_for timestamptz not null,
    attempt_count integer not null default 0
        check (attempt_count >= 0),
    last_attempt_at timestamptz,
    sent_at timestamptz,
    provider_message_id text,
    last_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint swayphics_booking_notifications_booking_type_unique
        unique (booking_id, notification_type)
);

create index if not exists swayphics_booking_notifications_due_idx
    on public.swayphics_booking_notifications (scheduled_for, created_at)
    where status in ('pending', 'processing');

alter table public.swayphics_booking_notifications enable row level security;

revoke all on table public.swayphics_booking_notifications
    from public, anon, authenticated;

grant all on table public.swayphics_booking_notifications
    to service_role;

comment on table public.swayphics_booking_notifications is
    'Private idempotent delivery queue for transactional Swayphics booking confirmations and reminders.';

create or replace function public.enqueue_swayphics_booking_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_now timestamptz := clock_timestamp();
begin
    if new.status <> 'confirmed' then
        return new;
    end if;

    insert into public.swayphics_booking_notifications (
        booking_id,
        notification_type,
        status,
        scheduled_for
    )
    values (
        new.id,
        'confirmation',
        'pending',
        v_now + interval '1 minute'
    )
    on conflict (booking_id, notification_type) do nothing;

    -- A 24-hour reminder is omitted when the booking is made too close
    -- to its appointment for that reminder to be useful.
    if new.starts_at > v_now + interval '25 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            status,
            scheduled_for
        )
        values (
            new.id,
            'reminder_24h',
            'pending',
            new.starts_at - interval '24 hours'
        )
        on conflict (booking_id, notification_type) do nothing;
    end if;

    if new.starts_at > v_now + interval '2 hours' then
        insert into public.swayphics_booking_notifications (
            booking_id,
            notification_type,
            status,
            scheduled_for
        )
        values (
            new.id,
            'reminder_1h',
            'pending',
            new.starts_at - interval '1 hour'
        )
        on conflict (booking_id, notification_type) do nothing;
    end if;

    return new;
end;
$$;

revoke all on function public.enqueue_swayphics_booking_notifications()
    from public, anon, authenticated;

drop trigger if exists swayphics_bookings_enqueue_notifications
    on public.swayphics_bookings;

create trigger swayphics_bookings_enqueue_notifications
after insert on public.swayphics_bookings
for each row
execute function public.enqueue_swayphics_booking_notifications();

-- A separate Vault token is used for this worker. The inbox-sync bearer token
-- is not reused, and only a SHA-256 hash is stored outside Vault.
create table if not exists innerme_private.swayphics_booking_notification_token_hashes (
    token_hash bytea primary key,
    created_at timestamptz not null default now()
);

alter table innerme_private.swayphics_booking_notification_token_hashes
    enable row level security;

revoke all on table innerme_private.swayphics_booking_notification_token_hashes
    from public, anon, authenticated;

grant usage on schema innerme_private to service_role;
grant select on table innerme_private.swayphics_booking_notification_token_hashes
    to service_role;

create or replace function public.claim_swayphics_booking_notifications(
    p_token text,
    p_limit integer default 10
)
returns table (
    notification_id uuid,
    booking_id uuid,
    notification_type text,
    attempt_count integer,
    booking_reference text,
    appointment_type text,
    full_name text,
    business_name text,
    email text,
    starts_at timestamptz,
    ends_at timestamptz,
    discussion_channel text,
    google_meet_url text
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
           last_error = 'Booking is no longer eligible for customer notifications.',
           updated_at = v_now
      from public.swayphics_bookings b
     where b.id = n.booking_id
       and n.status = 'pending'
       and (b.status <> 'confirmed' or b.starts_at <= v_now);

    update public.swayphics_booking_notifications n
       set status = 'failed',
           last_error = 'Delivery attempts were exhausted after an interrupted worker run.',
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
          and b.status = 'confirmed'
          and b.starts_at > v_now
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
            n.attempt_count
    )
    select
        c.id,
        c.booking_id,
        c.notification_type,
        c.attempt_count,
        b.booking_reference,
        b.appointment_type,
        b.full_name,
        b.business_name,
        b.email,
        b.starts_at,
        b.ends_at,
        b.discussion_channel,
        b.google_meet_url
    from claimed c
    join public.swayphics_bookings b on b.id = c.booking_id;
end;
$$;

revoke all on function public.claim_swayphics_booking_notifications(text, integer)
    from public, anon, authenticated;

grant execute on function public.claim_swayphics_booking_notifications(text, integer)
    to service_role;

do $$
declare
    v_token text;
    v_job_id bigint;
begin
    select decrypted_secret
      into v_token
      from vault.decrypted_secrets
     where name = 'swayphics_booking_notification_cron_token'
     order by created_at desc
     limit 1;

    if v_token is null then
        v_token := encode(extensions.gen_random_bytes(32), 'hex');
        perform vault.create_secret(
            v_token,
            'swayphics_booking_notification_cron_token',
            'Private bearer token used only by the Swayphics booking notification worker.'
        );
    end if;

    insert into innerme_private.swayphics_booking_notification_token_hashes (token_hash)
    values (extensions.digest(v_token, 'sha256'))
    on conflict do nothing;

    for v_job_id in
        select jobid
        from cron.job
        where jobname = 'swayphics-booking-notifications'
    loop
        perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
        'swayphics-booking-notifications',
        '* * * * *',
        $cron$
            select net.http_post(
                url := 'https://sqifhribgsqfaxgtobsa.supabase.co/functions/v1/swayphics-booking-notifications',
                headers := jsonb_build_object(
                    'Content-Type', 'application/json',
                    'apikey', 'sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB',
                    'Authorization',
                        'Bearer ' || (
                            select decrypted_secret
                            from vault.decrypted_secrets
                            where name = 'swayphics_booking_notification_cron_token'
                            order by created_at desc
                            limit 1
                        )
                ),
                body := '{}'::jsonb,
                timeout_milliseconds := 30000
            );
        $cron$
    );
end;
$$;
