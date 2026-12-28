-- Keep prospect appointments in their dedicated booking workflow.
-- New bookings no longer create mirrored website_enquiries records.
-- Active Swayphics administrators receive read-only Data API access to bookings.

alter table public.swayphics_bookings enable row level security;

revoke all on table public.swayphics_bookings
  from public, anon, authenticated;

grant select on table public.swayphics_bookings to authenticated;

drop policy if exists "Swayphics admins can view appointments"
  on public.swayphics_bookings;

create policy "Swayphics admins can view appointments"
on public.swayphics_bookings
for select
to authenticated
using ((select public.is_swayphics_admin()));

-- Retain the existing transaction-safe booking implementation, validation,
-- collision lock, 24-hour rule, booking reference and booking-row insert.
-- The former website_enquiries insert is deliberately removed.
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

  return query select v_booking_id, v_reference;
end;
$function$;

-- Keep the selected discussion channel on swayphics_bookings, without
-- updating or requiring a matching website enquiry.
create or replace function public.create_swayphics_prospect_booking(
  p_appointment_type text,
  p_full_name text,
  p_business_name text,
  p_email text,
  p_phone text,
  p_notes text,
  p_discussion_channel text,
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
  v_booking_id uuid;
  v_booking_reference text;
begin
  if p_discussion_channel is null or p_discussion_channel not in ('google-meet', 'whatsapp', 'phone-call') then
    raise exception 'Invalid discussion channel' using errcode = '22023';
  end if;

  if p_discussion_channel in ('whatsapp', 'phone-call')
    and nullif(btrim(coalesce(p_phone, '')), '') is null
  then
    raise exception 'A phone number is required for the selected discussion channel'
      using errcode = '22023';
  end if;

  select created.booking_id, created.booking_reference
    into v_booking_id, v_booking_reference
  from public.create_swayphics_prospect_booking(
    p_appointment_type => p_appointment_type,
    p_full_name => p_full_name,
    p_business_name => p_business_name,
    p_email => p_email,
    p_phone => p_phone,
    p_notes => p_notes,
    p_starts_at => p_starts_at,
    p_privacy_acknowledged => p_privacy_acknowledged
  ) as created;

  if v_booking_id is null or v_booking_reference is null then
    raise exception 'The appointment booking could not be confirmed';
  end if;

  update public.swayphics_bookings
  set discussion_channel = p_discussion_channel
  where id = v_booking_id;

  if not found then
    raise exception 'The appointment booking could not be updated with its discussion channel';
  end if;

  return query select v_booking_id, v_booking_reference;
end;
$function$;

revoke all on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, timestamptz, boolean
) from public, anon, authenticated;

grant execute on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, timestamptz, boolean
) to service_role;

revoke all on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, text, timestamptz, boolean
) from public, anon, authenticated;

grant execute on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, text, timestamptz, boolean
) to service_role;

-- Include appointment rows in authenticated admin Realtime subscriptions.
do $publication$
begin
  if exists (
    select 1
    from pg_publication
    where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'swayphics_bookings'
  ) then
    alter publication supabase_realtime add table public.swayphics_bookings;
  end if;
end
$publication$;

comment on table public.swayphics_bookings is
  'Private Swayphics prospect appointments. Active Swayphics administrators have read-only dashboard access; booking writes remain server-side.';
