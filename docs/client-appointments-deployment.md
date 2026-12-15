# Swayphics Client Appointments — deployment runbook

This feature is not live until the database migration, Edge Functions, Google Calendar credentials, and reminder schedule are configured.

## 1. Create the dedicated Google Calendar

In the Google account that owns the Swayphics primary calendar, create a separate calendar named **Swayphics | Client Appointments**. Keep the primary calendar private. Copy the new calendar ID from its settings.

## 2. Configure Google Calendar API access

In Google Cloud Console, enable the Google Calendar API, configure OAuth consent and create an OAuth 2.0 client. Obtain a refresh token with the scope https://www.googleapis.com/auth/calendar. The integration uses FreeBusy to check the primary calendar and writes events only to the dedicated appointment calendar. Store all credentials as Supabase Edge Function secrets, never in website JavaScript or Git.

## 3. Apply the migration and deploy functions

Apply supabase/migrations/20261215120000_client_appointments.sql to the linked Supabase project, then deploy client-booking and send-appointment-reminders.

The public function validates allowed website origins. Administrative actions additionally validate the user's Supabase session and the is_swayphics_admin RPC. The database table has RLS enabled and denies direct client access.

## 4. Configure Edge Function secrets

Required: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, GOOGLE_PRIMARY_CALENDAR_ID (normally primary), GOOGLE_BOOKING_CALENDAR_ID (the dedicated calendar ID), RESEND_API_KEY, RESEND_FROM_EMAIL (verified sender; expected default Swayphics <info@swayphics.co.za>), BOOKING_ADMIN_EMAIL (default info@swayphics.co.za), and APPOINTMENT_CRON_SECRET (long random secret for the reminder caller).

The project already uses Resend for other email workflows, but sender verification and delivery must be checked for this function.

## 5. Schedule 24-hour reminder delivery

Enable pg_cron and pg_net in Supabase. Create a Vault secret named appointment_cron_secret with the same value as APPOINTMENT_CRON_SECRET, then schedule hourly delivery using the project URL and Vault secret:

```sql
select cron.schedule(
  'swayphics-client-appointment-reminders',
  '0 * * * *',
  $$
  select net.http_post(
    url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/send-appointment-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-appointment-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'appointment_cron_secret' limit 1)
    ),
    body := '{}'::jsonb
  );
  $$
);
```

## 6. Verify before public launch

- Confirm Google FreeBusy returns busy intervals for the primary calendar without exposing event titles or details.
- Confirm a booking creates an event only in the dedicated calendar.
- Confirm overlapping bookings are rejected by the database exclusion constraint.
- Confirm client and admin confirmation emails arrive.
- Confirm the reminder function sends one email per booking and does not send duplicates.
- Confirm cancellation removes the dedicated-calendar event and updates booking status.
- Confirm the admin appointments page rejects unauthenticated and non-admin users.
- Verify mobile layout and text/background contrast on public and admin pages.

## Scheduling policy

Africa/Johannesburg (SAST, UTC+2); Monday–Friday, 09:00–17:00; no weekends; 24-hour minimum notice; 30-day maximum advance booking; 15-minute buffer; 12-hour cancellation notice. All five appointment types are complimentary.