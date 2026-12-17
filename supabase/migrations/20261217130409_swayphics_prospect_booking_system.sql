-- Swayphics prospect appointment booking system.
-- Public prospects interact only with the Edge Function. Booking rows and rate-limit
-- identifiers are not directly readable or writable through the public Data API.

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
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  privacy_acknowledged_at timestamptz not null,
  calendar_sync_status text not null default 'not_configured'
    check (calendar_sync_status in ('not_configured', 'pending', 'synced', 'failed')),
  calendar_event_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint swayphics_bookings_end_after_start check (ends_at > starts_at),
  constraint swayphics_bookings_weekdays_only check (
    extract(isodow from starts_at at time zone 'Africa/Johannesburg') between 1 and 5
  ),
  constraint swayphics_bookings_business_hours check (
    (starts_at at time zone 'Africa/Johannesburg')::time >= time '09:00'
    and (ends_at at time zone 'Africa/Johannesburg')::time <= time '17:00'
  )
);

create index swayphics_bookings_active_starts_at_idx
  on public.swayphics_bookings (starts_at)
  where status = 'confirmed';

create table public.swayphics_booking_rate_limits (
  identifier_hash text primary key
    check (identifier_hash ~ '^[a-f0-9]{64}$'),
  attempts integer not null default 1 check (attempts >= 1),
  window_started_at timestamptz not null default now()
);

alter table public.swayphics_bookings enable row level security;
alter table public.swayphics_booking_rate_limits enable row level security;

revoke all on table public.swayphics_bookings from public, anon, authenticated;
revoke all on table public.swayphics_booking_rate_limits from public, anon, authenticated;
grant all on table public.swayphics_bookings to service_role;
grant all on table public.swayphics_booking_rate_limits to service_role;

create or replace function public.consume_swayphics_booking_rate_limit(
  p_identifier_hash text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_attempts integer;
begin
  if p_identifier_hash is null or p_identifier_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid rate-limit identifier' using errcode = '22023';
  end if;

  insert into public.swayphics_booking_rate_limits (
    identifier_hash,
    attempts,
    window_started_at
  )
  values (p_identifier_hash, 1, pg_catalog.now())
  on conflict (identifier_hash)
  do update set
    attempts = case
      when public.swayphics_booking_rate_limits.window_started_at
        < pg_catalog.now() - interval '1 hour'
      then 1
      else public.swayphics_booking_rate_limits.attempts + 1
    end,
    window_started_at = case
      when public.swayphics_booking_rate_limits.window_started_at
        < pg_catalog.now() - interval '1 hour'
      then pg_catalog.now()
      else public.swayphics_booking_rate_limits.window_started_at
    end
  returning attempts into v_attempts;

  return v_attempts <= 5;
end;
$function$;

create or replace function public.create_swayphics_prospect_booking(
  p_appointment_type text,
  p_full_name text,
  p_business_name text,
  p_email text,
  p_phone text,
  p_notes text,
  p_starts_at timestamptz,
  p_privacy_acknowledged boolean
)
returns table (
  booking_id uuid,
  booking_reference text
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_title text;
  v_local_start timestamp without time zone;
  v_local_end timestamp without time zone;
  v_end_at timestamptz;
  v_reference text;
  v_booking_id uuid;
  v_message text;
begin
  v_title := case p_appointment_type
    when 'introductory-consultation' then 'Introductory Consultation'
    when 'brand-design-consultation' then 'Brand & Design Consultation'
    when 'website-digital-consultation' then 'Website & Digital Consultation'
    when 'general-project-consultation' then 'General Project Consultation'
    else null
  end;

  if v_title is null then
    raise exception 'Invalid appointment type' using errcode = '22023';
  end if;

  if p_privacy_acknowledged is distinct from true then
    raise exception 'Appointment data processing acknowledgement is required'
      using errcode = '22023';
  end if;

  if p_starts_at is null or p_starts_at <= pg_catalog.now() then
    raise exception 'The selected appointment time is no longer available'
      using errcode = '22023';
  end if;

  v_end_at := p_starts_at + interval '30 minutes';
  v_local_start := p_starts_at at time zone 'Africa/Johannesburg';
  v_local_end := v_end_at at time zone 'Africa/Johannesburg';

  if extract(isodow from v_local_start) not between 1 and 5
    or v_local_start::time < time '09:00'
    or v_local_end::time > time '17:00'
    or extract(minute from v_local_start)::integer % 30 <> 0
    or extract(second from v_local_start) <> 0
  then
    raise exception 'The selected time is outside Swayphics booking hours'
      using errcode = '22023';
  end if;

  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 80
    or p_email is null or char_length(btrim(p_email)) not between 5 and 150
  then
    raise exception 'Valid contact details are required' using errcode = '22023';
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
      and b.starts_at < v_end_at
      and b.ends_at > p_starts_at
  ) then
    raise exception 'BOOKING_SLOT_TAKEN' using errcode = 'P0001';
  end if;

  v_reference := 'SW-' || pg_catalog.upper(
    pg_catalog.substr(
      pg_catalog.replace(gen_random_uuid()::text, '-', ''),
      1,
      8
    )
  );

  insert into public.swayphics_bookings (
    booking_reference,
    appointment_type,
    full_name,
    business_name,
    email,
    phone,
    notes,
    starts_at,
    ends_at,
    privacy_acknowledged_at
  )
  values (
    v_reference,
    p_appointment_type,
    btrim(p_full_name),
    nullif(btrim(coalesce(p_business_name, '')), ''),
    pg_catalog.lower(btrim(p_email)),
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(btrim(coalesce(p_notes, '')), ''),
    p_starts_at,
    v_end_at,
    pg_catalog.now()
  )
  returning id into v_booking_id;

  v_message :=
    'Appointment booking confirmed: ' || v_title || '. ' ||
    pg_catalog.to_char(v_local_start, 'FMDay, DD FMMonth YYYY') ||
    ' at ' || pg_catalog.to_char(v_local_start, 'HH24:MI') ||
    ' SAST. Reference: ' || v_reference ||
    case
      when nullif(btrim(coalesce(p_notes, '')), '') is not null
      then E'\nProspect notes: ' || btrim(p_notes)
      else ''
    end;

  insert into public.website_enquiries (
    name,
    business_name,
    email,
    phone,
    service,
    message,
    status,
    source
  )
  values (
    btrim(p_full_name),
    nullif(btrim(coalesce(p_business_name, '')), ''),
    pg_catalog.lower(btrim(p_email)),
    nullif(btrim(coalesce(p_phone, '')), ''),
    'Appointment: ' || v_title,
    v_message,
    'new',
    'Website booking'
  );

  return query select v_booking_id, v_reference;
end;
$function$;

revoke all on function public.consume_swayphics_booking_rate_limit(text)
  from public, anon, authenticated;
grant execute on function public.consume_swayphics_booking_rate_limit(text)
  to service_role;

revoke all on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, timestamptz, boolean
) from public, anon, authenticated;
grant execute on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, timestamptz, boolean
) to service_role;
