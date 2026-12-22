# Swayphics Google Calendar reconciliation (P2)

## Safety model

P2 introduces a read-only reconciliation scan. It compares confirmed/cancelled Swayphics bookings with Google Calendar events carrying the private `swayphicsBookingId` extended property.

The scan is bounded to 250 bookings in a window from 30 days in the past through 180 days in the future. It reports missing events, duplicate managed events, active events associated with cancelled bookings, and event IDs/times that differ from the booking record.

The scan:
- Requires a valid Supabase user JWT and an active Swayphics owner/team-member administrator record.
- Uses server-side Google OAuth credentials.
- Returns only booking identifiers/references, booking status, discrepancy type and proposed action; it does not return customer contact details or event descriptions.
- Does not create, update, patch or delete Google Calendar events.
- Does not modify booking rows or booking status.
- Returns proposals with `approvalRequired: true`.

## Approval-gated recovery

For a single missing or out-of-sync booking event, an administrator must review the finding and explicitly approve the existing `retry-calendar-sync` action. That existing action re-reads the saved booking state and reconciles the linked event to that state; it does not change the booking state.

Duplicate events are classified as `manual_review`. P2 must not choose a duplicate to delete automatically. Any future duplicate-removal workflow must be a separate reviewed operation with a per-event confirmation.

## Invocation

POST to `/functions/v1/swayphics-calendar-reconcile` with the administrator's Supabase access token and an empty JSON object. The function is intended for the authenticated Admin recovery interface; do not expose it to public booking clients.

## Operational limitations

This first P2 slice is a bounded scan, not a continuously running repair service. It does not schedule itself, persist reconciliation findings, or mutate Calendar events. A scan that exceeds the configured event pagination bound fails closed. Review findings before using the existing manual retry control.

## Release gates

- Review the function's authentication and bounded query.
- Run the booking backend CI workflow and inspect all checks.
- Deploy the function only after PR approval.
- No automatic Calendar mutation is permitted by this P2 scope.
