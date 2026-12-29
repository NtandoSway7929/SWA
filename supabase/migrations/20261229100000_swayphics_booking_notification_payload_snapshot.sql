-- Preserve the exact Resend request body across retries.
-- The payload is private operational data and is cleared after terminal delivery.
alter table public.swayphics_booking_notifications
    add column if not exists provider_payload jsonb;

alter table public.swayphics_booking_notifications
    add constraint swayphics_booking_notifications_provider_payload_object_check
    check (
        provider_payload is null
        or jsonb_typeof(provider_payload) = 'object'
    );

comment on column public.swayphics_booking_notifications.provider_payload is
    'Private immutable Resend request snapshot reused for retries; cleared after sent or terminal failure.';

-- Remove snapshots containing customer data and management links when delivery
-- reaches a terminal state, including cancellation/reschedule race paths.
create or replace function public.clear_swayphics_booking_notification_payload()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if new.status in ('sent', 'failed', 'skipped') then
        new.provider_payload := null;
    end if;
    return new;
end;
$$;

revoke all on function public.clear_swayphics_booking_notification_payload()
    from public, anon, authenticated;

drop trigger if exists swayphics_booking_notification_clear_payload
    on public.swayphics_booking_notifications;

create trigger swayphics_booking_notification_clear_payload
before update of status on public.swayphics_booking_notifications
for each row
execute function public.clear_swayphics_booking_notification_payload();
