-- Enforce a minimum of 24 hours' notice for every confirmed Swayphics booking.
-- The trigger protects all write paths, including server-side service-role writes.

create or replace function public.enforce_swayphics_booking_24_hour_notice()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if new.status = 'confirmed'
    and new.starts_at < pg_catalog.now() + interval '24 hours'
  then
    raise exception 'BOOKING_MINIMUM_NOTICE_NOT_MET'
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

revoke all on function public.enforce_swayphics_booking_24_hour_notice()
  from public, anon, authenticated;

drop trigger if exists swayphics_bookings_minimum_notice_insert
  on public.swayphics_bookings;

create trigger swayphics_bookings_minimum_notice_insert
  before insert on public.swayphics_bookings
  for each row
  execute function public.enforce_swayphics_booking_24_hour_notice();

drop trigger if exists swayphics_bookings_minimum_notice_update
  on public.swayphics_bookings;

create trigger swayphics_bookings_minimum_notice_update
  before update of starts_at, status on public.swayphics_bookings
  for each row
  execute function public.enforce_swayphics_booking_24_hour_notice();

comment on function public.enforce_swayphics_booking_24_hour_notice() is
  'Rejects confirmed Swayphics bookings with less than 24 hours advance notice. Exactly 24 hours or more is permitted.';
