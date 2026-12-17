begin;

do $$
declare
    v_base_date date;
    v_start timestamptz;
    v_start_two timestamptz;
    v_new_start timestamptz;
    v_first_id uuid := gen_random_uuid();
    v_second_id uuid := gen_random_uuid();
    v_competitor_id uuid := gen_random_uuid();
    v_first_token text := repeat('a', 64);
    v_second_token text := repeat('b', 64);
    v_cron_token text;
    v_hash text;
    v_count integer;
    v_claimed_id uuid;
    v_claimed_token text;
    v_result record;
    v_error text;
begin
    v_base_date := (clock_timestamp() at time zone 'Africa/Johannesburg')::date + 7;
    v_start := (v_base_date + time '10:00') at time zone 'Africa/Johannesburg';
    v_start_two := (v_base_date + 14 + time '10:00') at time zone 'Africa/Johannesburg';
    v_new_start := (v_base_date + 21 + time '10:30') at time zone 'Africa/Johannesburg';

    insert into public.swayphics_bookings (
        id, booking_reference, appointment_type, full_name, business_name,
        email, phone, notes, starts_at, ends_at, status,
        privacy_acknowledged_at, calendar_sync_status, discussion_channel
    )
    values (
        v_first_id, 'SW-TEST-CANCEL-' || left(v_first_id::text, 8),
        'introductory-consultation', 'Lifecycle Test Customer', 'Test Studio',
        'booking-cancel-test@example.invalid', '+27123456789', null,
        v_start, v_start + interval '30 minutes', 'confirmed',
        clock_timestamp(), 'not_configured', 'phone-call'
    );

    if not exists (
        select 1
        from public.swayphics_booking_notifications
        where booking_id = v_first_id
          and notification_type = 'confirmation'
          and notification_key = 'initial'
          and status = 'pending'
    ) then
        raise exception 'BOOKING_TEST_CONFIRMATION_NOT_ENQUEUED';
    end if;

    perform public.prepare_swayphics_booking_management(v_first_id, v_first_token);

    select management_token_hash
      into v_hash
      from public.swayphics_bookings
     where id = v_first_id;

    if v_hash <> pg_catalog.encode(
        extensions.digest(v_first_token, 'sha256'),
        'hex'
    ) then
        raise exception 'BOOKING_TEST_MANAGEMENT_HASH_MISMATCH';
    end if;

    select count(*) into v_count
      from public.swayphics_booking_notifications
     where booking_id = v_first_id
       and notification_type in ('reminder_24h', 'reminder_1h')
       and status = 'pending';

    if v_count <> 2 then
        raise exception 'BOOKING_TEST_INITIAL_REMINDERS_NOT_ENQUEUED';
    end if;

    select decrypted_secret
      into v_cron_token
      from vault.decrypted_secrets
     where name = 'swayphics_booking_notification_cron_token'
     order by created_at desc
     limit 1;

    if v_cron_token is null then
        raise exception 'BOOKING_TEST_VAULT_TOKEN_MISSING';
    end if;

    update public.swayphics_booking_notifications
       set scheduled_for = clock_timestamp() - interval '1 second'
     where booking_id = v_first_id
       and notification_type = 'confirmation'
       and notification_key = 'initial';

    select notification_id, management_token
      into v_claimed_id, v_claimed_token
      from public.claim_swayphics_booking_notifications(v_cron_token, 10)
     where booking_id = v_first_id
       and notification_type = 'confirmation';

    if v_claimed_id is null or v_claimed_token <> v_first_token then
        raise exception 'BOOKING_TEST_CONFIRMATION_CLAIM_DID_NOT_RETURN_TOKEN';
    end if;

    perform * from public.cancel_swayphics_customer_booking(v_first_token);

    if not exists (
        select 1 from public.swayphics_bookings
        where id = v_first_id and status = 'cancelled'
          and management_token_hash is null
          and management_token_expires_at is null
    ) then
        raise exception 'BOOKING_TEST_CANCELLATION_DID_NOT_INVALIDATE_TOKEN';
    end if;

    if exists (
        select 1 from public.swayphics_booking_notifications
        where booking_id = v_first_id
          and notification_type in (
              'confirmation', 'reminder_24h', 'reminder_1h'
          )
          and status in ('pending', 'processing')
    ) then
        raise exception 'BOOKING_TEST_CANCELLATION_LEFT_OLD_NOTIFICATIONS_ACTIVE';
    end if;

    if not exists (
        select 1 from public.swayphics_booking_notifications
        where booking_id = v_first_id
          and notification_type = 'cancellation'
          and status = 'pending'
    ) then
        raise exception 'BOOKING_TEST_CANCELLATION_NOTICE_NOT_QUEUED';
    end if;

    begin
        perform * from public.cancel_swayphics_customer_booking(v_first_token);
        raise exception 'BOOKING_TEST_CANCEL_TOKEN_WAS_REUSABLE';
    exception
        when sqlstate '42501' then
            null;
    end;

    insert into public.swayphics_bookings (
        id, booking_reference, appointment_type, full_name, business_name,
        email, phone, notes, starts_at, ends_at, status,
        privacy_acknowledged_at, calendar_sync_status, discussion_channel
    )
    values (
        v_second_id, 'SW-TEST-RESCHEDULE-' || left(v_second_id::text, 8),
        'introductory-consultation', 'Lifecycle Test Customer Two', 'Test Studio',
        'booking-reschedule-test@example.invalid', '+27123456789', null,
        v_start_two, v_start_two + interval '30 minutes', 'confirmed',
        clock_timestamp(), 'not_configured', 'phone-call'
    );

    perform public.prepare_swayphics_booking_management(v_second_id, v_second_token);

    select * into v_result
      from public.reschedule_swayphics_customer_booking(
          v_second_token,
          v_new_start
      );

    if v_result.previous_starts_at <> v_start_two
        or v_result.starts_at <> v_new_start
        or v_result.change_version <> 1
    then
        raise exception 'BOOKING_TEST_RESCHEDULE_RETURN_VALUES_INVALID';
    end if;

    if not exists (
        select 1 from public.swayphics_bookings
        where id = v_second_id
          and status = 'confirmed'
          and starts_at = v_new_start
          and ends_at = v_new_start + interval '30 minutes'
          and management_token_hash = pg_catalog.encode(
              extensions.digest(v_second_token, 'sha256'),
              'hex'
          )
          and management_token_expires_at = v_new_start
          and change_version = 1
    ) then
        raise exception 'BOOKING_TEST_RESCHEDULE_DID_NOT_UPDATE_BOOKING';
    end if;

    if exists (
        select 1 from public.swayphics_booking_notifications
        where booking_id = v_second_id
          and notification_type in ('reminder_24h', 'reminder_1h')
          and notification_key = 'initial'
          and status in ('pending', 'processing')
    ) then
        raise exception 'BOOKING_TEST_RESCHEDULE_LEFT_OLD_REMINDERS_ACTIVE';
    end if;

    if not exists (
        select 1 from public.swayphics_booking_notifications
        where booking_id = v_second_id
          and notification_type = 'reschedule_confirmation'
          and notification_key = 'change-1'
          and management_token = v_second_token
          and previous_starts_at = v_start_two
          and previous_ends_at = v_start_two + interval '30 minutes'
          and status = 'pending'
    ) then
        raise exception 'BOOKING_TEST_RESCHEDULE_NOTICE_NOT_QUEUED';
    end if;

    select count(*) into v_count
      from public.swayphics_booking_notifications
     where booking_id = v_second_id
       and notification_type in ('reminder_24h', 'reminder_1h')
       and notification_key = 'change-1'
       and status = 'pending';

    if v_count <> 2 then
        raise exception 'BOOKING_TEST_RESCHEDULE_REMINDERS_NOT_REPLACED';
    end if;

    begin
        perform * from public.reschedule_swayphics_customer_booking(
            v_second_token,
            clock_timestamp() + interval '23 hours'
        );
        raise exception 'BOOKING_TEST_NEW_APPOINTMENT_NOTICE_CUTOFF_NOT_ENFORCED';
    exception
        when sqlstate '22023' then
            get stacked diagnostics v_error = message_text;
            if v_error <> 'BOOKING_NEW_TIME_OUTSIDE_ALLOWED_WINDOW' then
                raise;
            end if;
    end;

    insert into public.swayphics_bookings (
        id, booking_reference, appointment_type, full_name, business_name,
        email, phone, notes, starts_at, ends_at, status,
        privacy_acknowledged_at, calendar_sync_status, discussion_channel
    )
    values (
        v_competitor_id, 'SW-TEST-CONFLICT-' || left(v_competitor_id::text, 8),
        'introductory-consultation', 'Competing Test Customer', 'Other Studio',
        'booking-conflict-test@example.invalid', '+27123456789', null,
        v_new_start, v_new_start + interval '30 minutes', 'confirmed',
        clock_timestamp(), 'not_configured', 'phone-call'
    );

    begin
        perform * from public.reschedule_swayphics_customer_booking(
            v_second_token,
            v_new_start
        );
        raise exception 'BOOKING_TEST_OVERLAPPING_SLOT_WAS_ACCEPTED';
    exception
        when sqlstate 'P0001' then
            get stacked diagnostics v_error = message_text;
            if v_error <> 'BOOKING_SLOT_TAKEN' then
                raise;
            end if;
    end;
end;
$$;

rollback;
