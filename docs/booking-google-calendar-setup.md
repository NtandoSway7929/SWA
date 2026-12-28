# Swayphics Google Calendar connection

The booking service uses the dedicated **Swayphics | Client Appointments** calendar in the `Africa/Johannesburg` time zone.

## What the integration does

- Checks existing events on the dedicated calendar when calculating available booking slots.
- Combines those events with active bookings in Supabase. Cancelled events and events marked as free do not block a slot.
- Creates one private Google Calendar event after a new booking is committed.
- Creates a separate Google Meet conference only when the prospect selects Google Meet.
- Does not add the prospect as a calendar attendee or send a calendar invitation. The booking remains private to the Swayphics calendar. Calendar event identifiers, sync status and any generated Meet link are stored on the separate appointment record and shown in Admin → Appointments.
- Uses a deterministic Google Calendar event ID so a retry can recover an event created before an earlier request failed.
- Stores the sync state in `swayphics_bookings.calendar_sync_status` and the event ID in `calendar_event_id`.

The public booking flow remains successful if a calendar write fails. The booking is retained in Supabase and its calendar state is marked `failed` or `not_configured`.

## One-time Google authorisation

The Google Calendar connection available inside ChatGPT is not a credential that Supabase can use. Supabase needs its own server-side Google OAuth refresh token.

1. In Google Cloud Console, create or select a project and enable the **Google Calendar API**.
2. Configure the OAuth consent screen and create an OAuth 2.0 Client ID for a **Web application**.
3. Add this authorised redirect URI to the OAuth client:

   `https://developers.google.com/oauthplayground`

4. Open [Google OAuth 2.0 Playground](https://developers.google.com/oauthplayground). Open its settings, enable **Use your own OAuth credentials**, and enter the OAuth client ID and client secret created above.
5. Configure the authorisation flow for **offline access** (`access_type=offline`) and request consent so Google issues a refresh token. Offline access is required because Supabase must refresh access tokens while nobody is signed in to the browser.
6. In Step 1, request this scope:

   `https://www.googleapis.com/auth/calendar.events.owned`

   This scope allows the application to view, create, change and delete events on calendars owned by the authorised Google account. The integration uses only the Swayphics appointments calendar ID configured in the Edge Function.
7. Authorise the scope using the Google account that owns the Swayphics appointments calendar. In Step 2, exchange the authorisation code for tokens and copy the **refresh token**. Do not copy the access token.
8. In the Supabase Dashboard for project `sqifhribgsqfaxgtobsa`, open **Edge Functions → Secrets** and add these secrets:

   | Secret name | Value |
   |---|---|
   | `GOOGLE_CALENDAR_CLIENT_ID` | OAuth client ID |
   | `GOOGLE_CALENDAR_CLIENT_SECRET` | OAuth client secret |
   | `GOOGLE_CALENDAR_REFRESH_TOKEN` | Offline refresh token |

   The default calendar ID is already configured in the source. It can be overridden with `GOOGLE_CALENDAR_ID` if the dedicated calendar is replaced.

9. Keep the secrets in Supabase only. Never commit them to Git, place them in the booking page, or send them in chat.

## Important OAuth publishing detail

Google documents that refresh tokens for an external OAuth app left in **Testing** expire after seven days when the app requests scopes such as Calendar access. Before relying on this integration for unattended production use, set the consent screen publishing status to **In production** and complete any verification Google requires for the requested scope. A Testing-mode token is suitable only for a short connection test.

## Automated connection monitoring

The production migration `20261222180000_swayphics_calendar_health_monitor.sql` creates a private Vault-backed cron token, an administrator-readable health history table, and the `swayphics-calendar-health` scheduled worker. The cron job runs daily at 06:00 South African time (04:00 UTC).

The worker refreshes Google OAuth and reads the next 24 hours of events without changing calendar data. It records only safe status and diagnostic fields. On a new outage it emails the active Swayphics owner using the existing Resend configuration; after recovery it sends a recovery notice. Failed alert deliveries are retried on the next scheduled run using the same incident idempotency key. OAuth secrets and the private cron token are never written to the health history.

The worker needs the existing `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REFRESH_TOKEN`, and `RESEND_API_KEY`. It first emails active owner addresses in `admin_users`; if none are recorded, it uses the optional `CALENDAR_HEALTH_ALERT_EMAIL` Edge Function secret, defaulting to the Google Calendar account `swayphics@gmail.com`. Set that optional secret to the preferred monitored inbox before production rollout if the alert destination should differ. The cron token is generated and stored by the migration in Vault; it is not manually copied or committed.

The health history is visible to active Swayphics administrators under **Admin → Settings → Calendar integration**. The same panel lists confirmed or cancelled bookings with failed Calendar synchronisation and provides an explicit, confirmation-gated retry action. Retrying reconciles the associated Google event against the saved booking state; it never changes the booking's confirmed/cancelled status. A failed health check does not make the calendar appear empty; public availability continues to fail closed while Google cannot be verified.

## Verification

After the secrets are saved, sign in to the Swayphics admin dashboard and open **Settings → Calendar integration**. Select **Check connection**.

The check is administrator-only and read-only. It refreshes the OAuth token, reads the next 24 hours of events from the dedicated calendar, and reports whether the connection is working. It does not create, update or delete events, send invitations, change bookings, or expose the credential values. Missing secret names are reported without returning their values.

Then verify the booking workflow:

- The next availability request checks Google Calendar events as well as Supabase bookings.
- The next new booking creates a private calendar event.
- Google Meet appointments request a unique conference.
- If a sync fails, an authenticated active Swayphics administrator can retry by calling `swayphics-bookings` with `{"action":"retry-calendar-sync","bookingId":"..." }` and their Supabase user access token.
- The retry action never changes a booking's confirmed/cancelled state.

Existing bookings are not backfilled automatically. The single pre-existing booking remains unchanged until an administrator explicitly retries its calendar sync after the Google connection is configured.
