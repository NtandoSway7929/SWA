-- Store each prospect's preferred consultation channel without changing the
-- existing booking RPC contract or its availability, locking and notice controls.

alter table public.swayphics_bookings
  add column discussion_channel text not null default 'google-meet';

alter table public.swayphics_bookings
  add constraint swayphics_bookings_discussion_channel_check
  check (discussion_channel in ('google-meet', 'whatsapp', 'phone-call'));

alter table public.swayphics_bookings
  add constraint swayphics_bookings_discussion_channel_phone_check
  check (
    discussion_channel not in ('whatsapp', 'phone-call')
    or nullif(btrim(phone), '') is not null
  );

-- The booking RPC runs as service_role. Grant only the columns needed to
-- locate the matching enquiry and prepend the selected channel to its message.
grant select (source, email, message)
  on table public.website_enquiries to service_role;
grant update (message)
  on table public.website_enquiries to service_role;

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
  v_channel_label text;
  v_booking_id uuid;
  v_booking_reference text;
  v_enquiry_count integer;
begin
  v_channel_label := case p_discussion_channel
    when 'google-meet' then 'Google Meet'
    when 'whatsapp' then 'WhatsApp'
    when 'phone-call' then 'Phone call'
    else null
  end;

  if v_channel_label is null then
    raise exception 'Invalid discussion channel' using errcode = '22023';
  end if;

  if p_discussion_channel in ('whatsapp', 'phone-call')
    and nullif(btrim(coalesce(p_phone, '')), '') is null
  then
    raise exception 'A phone number is required for the selected discussion channel'
      using errcode = '22023';
  end if;

  -- Reuse the existing transaction-safe booking implementation so that
  -- slot locking, validation, duplicate prevention and 24-hour notice remain intact.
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

  -- Website enquiries are the existing admin-facing intake queue. Attach the
  -- chosen channel to the enquiry message so the dashboard displays it at once.
  update public.website_enquiries
  set message = 'Preferred discussion channel: ' || v_channel_label ||
    E'\n\n' || coalesce(message, '')
  where source = 'Website booking'
    and lower(email) = lower(btrim(p_email))
    and message like '%Reference: ' || v_booking_reference || '%';

  get diagnostics v_enquiry_count = row_count;
  if v_enquiry_count <> 1 then
    raise exception 'The admin enquiry record could not be matched to the appointment booking';
  end if;

  return query select v_booking_id, v_booking_reference;
end;
$function$;

revoke all on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, text, timestamptz, boolean
) from public, anon, authenticated;

grant execute on function public.create_swayphics_prospect_booking(
  text, text, text, text, text, text, text, timestamptz, boolean
) to service_role;

comment on column public.swayphics_bookings.discussion_channel is
  'Prospect preferred appointment discussion channel: Google Meet, WhatsApp or phone call.';
