-- Minimal isolated baseline for the Swayphics booking lifecycle migration.
-- This is a test database only. Vault, cron and net interfaces are reduced mocks.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin;

create schema extensions;
create extension pgcrypto with schema extensions;

create schema innerme_private;
create schema vault;
create table vault.secrets (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    decrypted_secret text not null,
    description text,
    created_at timestamptz not null default now()
);
create view vault.decrypted_secrets as
select name, decrypted_secret, description, created_at
from vault.secrets;

create function vault.create_secret(
    new_secret text,
    new_name text,
    new_description text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $
declare
    secret_id uuid;
begin
    insert into vault.secrets (name, decrypted_secret, description)
    values (new_name, new_secret, new_description)
    returning id into secret_id;
    return secret_id;
end;
$;

create table innerme_private.swayphics_booking_notification_token_hashes (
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

insert into vault.secrets (name, decrypted_secret, description)
values (
    'swayphics_booking_notification_cron_token',
    repeat('c', 64),
    'Test-only Vault token for the booking notification scheduler.'
);
insert into innerme_private.swayphics_booking_notification_token_hashes (token_hash)
values (extensions.digest(repeat('c', 64), 'sha256'));

create schema cron;
create table cron.job (
    jobid bigint generated always as identity primary key,
    jobname text unique,
    schedule text not null,
    command text not null,
    active boolean not null default true
);
create function cron.schedule(job_name text, job_schedule text, job_command text)
returns bigint
language plpgsql
as $$
declare
    result_id bigint;
begin
    insert into cron.job (jobname, schedule, command)
    values (job_name, job_schedule, job_command)
    returning jobid into result_id;
    return result_id;
end;
$$;
create function cron.unschedule(job_id bigint)
returns boolean
language sql
as $$
    with deleted as (
        delete from cron.job where jobid = job_id returning true
    )
    select coalesce((select true from deleted), false);
$$;

create schema net;
create function net.http_post(
    url text,
    headers jsonb,
    body jsonb,
    timeout_milliseconds integer default 30000
)
returns bigint
language sql
as $$
    select 1::bigint;
$$;

create table public.swayphics_bookings (
    id uuid primary key default gen_random_uuid(),
    booking_reference text not null unique,
    appointment_type text not null check (appointment_type in (
        'introductory-consultation',
        'brand-design-consultation',
        'website-digital-consultation',
        'general-project-consultation'
    )),
    full_name text not null check (char_length(btrim(full_name)) between 2 and 80),
    business_name text,
    email text not null,
    phone text,
    notes text,
    starts_at timestamptz not null,
    ends_at timestamptz not null,
    status text not null default 'confirmed'
        check (status in ('confirmed', 'cancelled')),
    privacy_acknowledged_at timestamptz not null,
    calendar_sync_status text not null default 'not_configured'
        check (calendar_sync_status in ('not_configured', 'pending', 'synced', 'failed')),
    calendar_event_id text,
    google_meet_url text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    discussion_channel text not null default 'google-meet'
        check (discussion_channel in ('google-meet', 'whatsapp', 'phone-call')),
    constraint swayphics_bookings_end_after_start check (ends_at > starts_at),
    constraint swayphics_bookings_weekdays_only check (
        extract(isodow from starts_at at time zone 'Africa/Johannesburg') between 1 and 5
    ),
    constraint swayphics_bookings_business_hours check (
        (starts_at at time zone 'Africa/Johannesburg')::time >= time '09:00'
        and (ends_at at time zone 'Africa/Johannesburg')::time <= time '17:00'
    ),
    constraint swayphics_bookings_discussion_channel_phone_check check (
        discussion_channel not in ('whatsapp', 'phone-call')
        or nullif(btrim(phone), '') is not null
    ),
    constraint swayphics_bookings_google_meet_url_check check (
        google_meet_url is null
        or google_meet_url ~ '^https://meet\\.google\\.com/[A-Za-z0-9-]+/?([?][A-Za-z0-9_=&%-]*)?

create index swayphics_bookings_active_starts_at_idx
    on public.swayphics_bookings (starts_at)
    where status = 'confirmed';

create table public.swayphics_booking_notifications (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null
        references public.swayphics_bookings(id) on delete cascade,
    notification_type text not null
        check (notification_type in ('confirmation', 'reminder_24h', 'reminder_1h')),
    status text not null default 'pending'
        check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
    scheduled_for timestamptz not null,
    attempt_count integer not null default 0 check (attempt_count >= 0),
    last_attempt_at timestamptz,
    sent_at timestamptz,
    provider_message_id text,
    last_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint swayphics_booking_notifications_booking_type_unique
        unique (booking_id, notification_type)
);

create index swayphics_booking_notifications_due_idx
    on public.swayphics_booking_notifications (scheduled_for, created_at)
    where status in ('pending', 'processing');

alter table public.swayphics_booking_notifications enable row level security;
revoke all on table public.swayphics_booking_notifications
    from public, anon, authenticated;
grant all on table public.swayphics_booking_notifications to service_role;

create table innerme_private.swayphics_booking_notification_token_hashes (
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

insert into vault.secrets (name, decrypted_secret, description)
values (
    'swayphics_booking_notification_cron_token',
    repeat('c', 64),
    'Test-only booking notification worker token.'
);
insert into innerme_private.swayphics_booking_notification_token_hashes (token_hash)
values (extensions.digest(repeat('c', 64), 'sha256'));

select cron.schedule(
    'swayphics-booking-notifications',
    '* * * * *',
    'select 1;'
);

-- The prior email-notification migration created this RPC. The lifecycle
-- migration replaces its signature with the expanded result contract.
create function public.claim_swayphics_booking_notifications(
    p_token text,
    p_limit integer default 10
)
returns integer
language sql
security definer
set search_path = ''
as $fn$
    select 0;
$fn$;


    )
);

create index swayphics_bookings_active_starts_at_idx
    on public.swayphics_bookings (starts_at)
    where status = 'confirmed';

create table public.swayphics_booking_notifications (
    id uuid primary key default gen_random_uuid(),
    booking_id uuid not null
        references public.swayphics_bookings(id) on delete cascade,
    notification_type text not null
        check (notification_type in ('confirmation', 'reminder_24h', 'reminder_1h')),
    status text not null default 'pending'
        check (status in ('pending', 'processing', 'sent', 'failed', 'skipped')),
    scheduled_for timestamptz not null,
    attempt_count integer not null default 0 check (attempt_count >= 0),
    last_attempt_at timestamptz,
    sent_at timestamptz,
    provider_message_id text,
    last_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint swayphics_booking_notifications_booking_type_unique
        unique (booking_id, notification_type)
);

create index swayphics_booking_notifications_due_idx
    on public.swayphics_booking_notifications (scheduled_for, created_at)
    where status in ('pending', 'processing');

alter table public.swayphics_booking_notifications enable row level security;
revoke all on table public.swayphics_booking_notifications
    from public, anon, authenticated;
grant all on table public.swayphics_booking_notifications to service_role;
