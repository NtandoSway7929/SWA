# Swayphics booking lifecycle management

Customer self-service cancellation and rescheduling is available at:

https://booking.swayphics.co.za/manage/

The page is linked from the booking page footer. New booking confirmation emails also include a personal management link.

## Customer change policy

- Customers may cancel or reschedule online until 24 hours before the currently scheduled appointment start.
- The change window closes at exactly 24 hours before the appointment.
- A replacement appointment must itself be at least 24 hours in the future.
- Replacement slots follow the existing rules: 30 minutes, Monday to Friday, 09:00–17:00 SAST, and no more than 60 days ahead.
- If the 24-hour window has closed, the customer is directed to contact Swayphics rather than changing the booking online.
- Appointments remain free. The lifecycle workflow does not introduce fees or deposits.

## Secure management links

- Each newly created booking receives a random 256-bit management token generated server-side.
- The booking row stores only the token's SHA-256 hash and its expiry time.
- The raw token is temporarily kept in the private notification queue so the confirmation email can include the link. It is cleared after Resend accepts the email or after the delivery attempts are exhausted.
- The management token is never returned to the public booking page or included in a public API response.
- The management page reads the token once, removes it from the visible browser address, and sends it only to the booking Edge Function over HTTPS.
- Cancellation invalidates the token. Rescheduling retains the same token and moves its expiry to the new appointment start.

## Lifecycle notifications

- **Confirmation:** includes the secure management link.
- **Rescheduling:** sends the new appointment details, the previous appointment time and the same secure management link.
- **Cancellation:** confirms the cancellation and invalidates the management link.
- Any pending reminders for the previous time are skipped.
- Rescheduling creates a fresh 24-hour reminder (when there is sufficient notice) and a fresh 1-hour reminder.
- Cancellation prevents pending reminders from being sent.
- Every notification uses a distinct idempotency key per booking lifecycle revision.

## Calendar behaviour

- When Google Calendar is connected, a reschedule updates the existing event instead of creating a duplicate event.
- For Google Meet bookings, rescheduling requests a fresh conference for that booking revision and updates the saved Meet URL.
- Cancellation deletes the matching Calendar event. A repeated delete treats an already-missing event as successfully cancelled.
- Calendar failures do not undo a customer cancellation or reschedule. They are marked for administrator attention and can be retried through the existing authenticated admin calendar-sync action.
- If a booking has a previously synced Calendar event but Calendar credentials are missing, the Calendar status is marked failed rather than silently treating the old event as absent.

## Database and safety controls

- The booking row is locked during cancellation/rescheduling.
- Rescheduling uses the same date-scoped advisory lock as new booking creation, so two customers cannot claim overlapping slots through competing create/reschedule requests.
- Slot overlap is checked again inside the transaction.
- Cancellation changes the booking status to cancelled, which releases that time for future bookings.
- Customer cancellations and rescheduling update the dedicated `swayphics_bookings` record. Calendar sync status remains on that same appointment record; booking lifecycle events are not written into website enquiries.
- Pending/processing notifications for obsolete appointment times are skipped.
- The notification queue and the lifecycle RPCs are service-role-only. Public and authenticated users cannot read the booking table, token hashes or notification queue directly.

## Existing bookings

The migration does not backfill management tokens or send new emails for existing bookings. Existing bookings continue with their current status and schedule. The self-service link is issued for bookings created after this feature is deployed.


## Administrator appointment actions

The Admin workspace exposes cancellation and rescheduling for confirmed appointments. New bookings are already created as confirmed, so there is no separate confirmation step.

- An active Swayphics owner or team member can cancel an appointment, including inside the 24-hour customer self-service cutoff.
- An administrator reschedule must use an available weekday slot at least 24 hours ahead, between 09:00 and 16:30 SAST, and within 60 days.
- Both actions require a reason of at least five characters. The actor, reason, booking revision and before/after appointment times are recorded in the private administrator event log.
- Admin changes use a version check so a stale dashboard cannot overwrite a more recent customer or administrator change.
- Rescheduling rotates the secure customer management link and queues a new confirmation email. Cancellation invalidates the link and queues a cancellation email.
- The Edge Function updates or deletes the linked Google Calendar event after the database transaction. A Calendar failure does not reverse the appointment change; the booking is marked for administrator attention.
- The dashboard does not receive direct booking write permissions. The new mutation procedures are executable only by \`service_role\`, and are called after the Edge Function validates the administrator JWT and active admin record.
