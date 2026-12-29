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
