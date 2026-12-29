# Swayphics booking email notifications

The booking service sends operational booking emails through the existing Resend integration.

## What is sent

- **Booking confirmation:** queued automatically after a new booking is committed. It normally sends within one to two minutes.
- **24-hour reminder:** scheduled for 24 hours before the appointment when the booking was made more than 25 hours in advance. This avoids sending a redundant reminder immediately after a last-minute eligible booking.
- **1-hour reminder:** scheduled for one hour before the appointment.

All appointments remain free. These emails are transactional service messages, not marketing emails. They do not subscribe a prospect to marketing communications.

For Google Meet bookings, the email includes the generated Meet URL when Calendar synchronisation has saved it. If no Meet URL is available yet, the email says that the details will be shared before the consultation. WhatsApp and phone appointments receive the selected channel details instead.

## Delivery and retry behaviour

- A database trigger queues notification records in the same transaction as each new confirmed booking.
- A unique constraint on (booking_id, notification_type) prevents duplicate queue entries.
- A private Edge Function processes due notifications every minute using pg_cron and pg_net.
- The worker uses a dedicated bearer token stored in Supabase Vault. The migration stores only its SHA-256 hash outside Vault. This token is separate from the email-inbox sync token.
- Delivery uses the existing RESEND_API_KEY and optional RESEND_FROM_EMAIL Edge Function secrets. The fallback sender is Swayphics <info@swayphics.co.za>.
- Resend requests use the `booking_id` returned by the private claim RPC to build a distinct, stable idempotency key for each booking and notification version. The worker validates the booking ID before making a provider request.
- The exact provider request payload is snapshotted before the first send and reused unchanged on retries. This prevents changing booking or calendar data from reusing an idempotency key with a different email body.
- Resend error subtypes are retained in the private notification error code. A confirmed `invalid_idempotent_request` conflict is stopped instead of repeatedly retrying a payload conflict; concurrent idempotency conflicts remain retryable.
- Temporary network, rate-limit and provider errors are retried with backoff, up to five attempts. Permanent provider rejections are marked failed.
- Notifications for cancelled or already-started appointments are skipped by the claim function.

## Deployment requirements

1. Confirm the existing booking notification migrations have been applied.
2. Apply `20261229094858_swayphics_booking_notification_payload_snapshot.sql` before deploying the updated worker.
3. Deploy swayphics-booking-notifications. The booking creation function does not change in this fix.
4. Ensure RESEND_API_KEY is present in Supabase Edge Function secrets. RESEND_FROM_EMAIL is optional.
5. Confirm that the swayphics-booking-notifications cron job is active and that its latest HTTP requests return successfully.

The migration creates the dedicated Vault token and cron job automatically. No new credential needs to be copied into the repository or sent in chat.

## Existing bookings and scope

Existing bookings are deliberately not backfilled. The current confirmed booking does not receive a retroactive email, and no notification is sent merely by applying the migration.

This phase covers confirmations and reminders only. A customer-facing cancellation or rescheduling workflow, including its email messages, remains a separate lifecycle phase.
