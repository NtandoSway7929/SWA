# Swayphics Google Calendar reconciliation (P2)

## Scope

P2 adds an administrator-triggered reconciliation preview and a separate, item-specific approval workflow. It compares confirmed/cancelled Swayphics bookings with managed Google Calendar events identified by the private `swayphicsBookingId` and `swayphicsBookingReference` extended properties.

The scan is bounded to 250 bookings in a window from 30 days in the past through 180 days in the future. Calendar event pagination is also bounded; if the scan cannot cover the requested window within that bound, it fails closed rather than returning a partial inventory as complete. Deleted/cancelled events are included in the read-only inventory so a cancelled event for a still-confirmed booking is not misclassified as simply missing.

## Detection

The preview can identify:
- A confirmed booking with no managed Calendar event.
- Duplicate managed events for one booking.
- An active Calendar event associated with a cancelled booking.
- A confirmed event whose time/status differs from the saved booking.
- Event identity conflicts, legacy stored event-ID conflicts, and stale booking sync metadata.

Duplicate and identity-conflict cases are manual-review-only. The preview does not choose an event to delete or overwrite.

## Approval and application

The preview uses Google Calendar read operations only. It records a reconciliation run and per-finding audit item in:
- `swayphics_calendar_reconciliation_runs`
- `swayphics_calendar_reconciliation_items`

The Admin interface presents each finding separately. For an actionable finding, an administrator must enter the exact phrase `APPLY <booking-reference>`. The server verifies:
1. The caller has a valid Supabase session and an active Swayphics owner/team-member administrator record.
2. The finding belongs to the specified run and is still awaiting approval.
3. The typed phrase exactly matches the booking reference.
4. The booking status, change version and stored event ID have not changed since preview.
5. The Calendar event's update timestamp and discrepancy classification still match the preview.
6. The finding is in a supported action class.
7. The preview is no more than 24 hours old.
8. For updates/deletions, the event's ETag still matches the preview and Google accepts the same ETag through the HTTP `If-Match` precondition.

The server claims each approval with a conditional state transition, preventing two concurrent approvals of the same finding. Google Calendar update and delete requests carry the previewed ETag using `If-Match`; if another editor changes the event between the final read and write, Google rejects the operation with `412 Precondition Failed` and the finding is marked stale. Creating a missing event uses the deterministic booking event ID with a strict conflict rule: if the normal booking workflow creates that event after the preview, the approved create is rejected rather than adopting or patching the newly created event. After every approved operation, the worker reads the Calendar event back and verifies the final state before marking the booking's Calendar-sync metadata as healthy. Supported actions are limited to creating a missing confirmed event, updating a confirmed event, cancelling an event for a cancelled booking, and repairing booking Calendar-sync metadata. The booking lifecycle status is never changed by reconciliation. Every mutation is tied to a separately approved finding; there is no unattended or scheduled repair.

## Data protection and access

- The Edge Function requires an authenticated active administrator and validates allowed browser origins.
- Google OAuth credentials remain server-side.
- The preview response and audit tables do not persist customer contact details or event descriptions.
- Reconciliation tables have RLS enabled; authenticated access is read-only and restricted to active administrators. Writes are performed by the service role from the Edge Function.
- The public booking flow and availability logic are not changed.


## OAuth recovery

If the connection diagnostics report Google's `invalid_grant` response, the refresh token can no longer be used. The owner of the dedicated Swayphics appointments calendar must repeat the Google OAuth authorisation using offline access and consent, then replace `GOOGLE_CALENDAR_REFRESH_TOKEN` in Supabase **Edge Function Secrets**. Re-run **Admin → Settings → Calendar connection → Check connection** to verify the new credential.

The dashboard deliberately has no credential input. Do not paste the refresh token into Admin, browser storage, GitHub, logs or chat. The full one-time authorisation procedure in `docs/booking-google-calendar-setup.md` is the approved reconnection guide. No function silently rotates or requests a new refresh token.

## Invocation

The Admin Settings interface sends `{ action: "preview" }` to `/functions/v1/swayphics-calendar-reconcile`. Approval sends `{ action: "approve-and-apply", runId, itemId, approved: true, confirmationText }` for one item only. Do not expose the function to public booking clients.

## Release gates

1. Review the migration, Edge Function, shared Calendar classifier and Admin approval UX.
2. Run the booking-backend and site CI workflows and inspect every required check.
3. After a separate release approval, apply migration `20261222203000_swayphics_calendar_reconciliation.sql` to the intended Supabase project.
4. Deploy `swayphics-calendar-reconcile` and verify its authenticated read-only preview.
5. Only then merge/deploy the Admin UI and documentation so the dashboard does not call an unavailable function or query missing tables.
6. Exercise create/update/cancel approval cases in an isolated test calendar before considering production event changes. Production event mutations still require a separate typed approval for each finding.

This PR is draft-only. No migration has been applied, no Edge Function deployed, and no production Calendar event changed as part of this implementation.
