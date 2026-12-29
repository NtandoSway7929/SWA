"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

const migration = read("supabase/migrations/20261228131230_swayphics_admin_appointment_lifecycle.sql");
const workspace = read("admin-dashboard/admin-workspace.js");
const css = read("admin-dashboard/admin-appointments.css");
const bookingApi = read("supabase/functions/swayphics-bookings/index.ts");

test("admin cancellation RPC is revision-checked, transactional and service-role only", () => {
  assert.match(migration, /create table if not exists public\.swayphics_booking_admin_audit/i);
  assert.match(migration, /alter table public\.swayphics_booking_admin_audit enable row level security/i);
  assert.match(migration, /revoke all on table public\.swayphics_booking_admin_audit from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert on table public\.swayphics_booking_admin_audit to service_role/i);
  assert.match(migration, /create or replace function public\.admin_cancel_swayphics_booking/i);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /for update/i);
  assert.match(migration, /BOOKING_CHANGED_REFRESH_REQUIRED/i);
  assert.match(migration, /set status = 'cancelled'/i);
  assert.match(migration, /management_token_hash = null/i);
  assert.match(migration, /notification_type in \([\s\S]*'reminder_24h'[\s\S]*'reminder_1h'/i);
  assert.match(migration, /'cancellation'[\s\S]*'change-' \|\| v_version/i);
  assert.match(migration, /revoke all on function public\.admin_cancel_swayphics_booking[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.admin_cancel_swayphics_booking[\s\S]*to service_role/i);
});

test("admin reschedule RPC uses a locked date slot and preserves customer self-service", () => {
  assert.match(migration, /create or replace function public\.admin_reschedule_swayphics_booking/i);
  assert.match(migration, /p_management_token text/i);
  assert.match(migration, /extensions\.digest\(p_management_token, 'sha256'\)/i);
  assert.match(migration, /management_token_expires_at = p_new_starts_at/i);
  assert.match(migration, /pg_advisory_xact_lock/i);
  assert.match(migration, /BOOKING_SLOT_TAKEN/i);
  assert.match(migration, /Africa\/Johannesburg/i);
  assert.match(migration, /v_local_start::time < time '09:00'/i);
  assert.match(migration, /time '17:00'/i);
  assert.match(migration, /interval '24 hours'/i);
  assert.match(migration, /interval '60 days'/i);
  assert.match(migration, /'reschedule_confirmation'/i);
  assert.match(migration, /p_management_token,\s*v_booking\.starts_at/i);
  assert.match(migration, /'reminder_24h'/i);
  assert.match(migration, /'reminder_1h'/i);
  assert.match(migration, /insert into public\.swayphics_booking_admin_audit/i);
  assert.match(migration, /revoke all on function public\.admin_reschedule_swayphics_booking[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.admin_reschedule_swayphics_booking[\s\S]*to service_role/i);
});

test("administrator Edge Function actions require a verified JWT and active admin status", () => {
  assert.match(bookingApi, /async function authorizeBookingAdministrator/);
  assert.match(bookingApi, /auth\.getUser\(accessToken\)/);
  assert.match(bookingApi, /userClient\.rpc\([\s\S]*?"is_swayphics_admin"/);
  assert.match(bookingApi, /body\?\.action === "admin-manage-booking"/);
  assert.match(bookingApi, /manageAdministratorBooking\([\s\S]*?administrator\.userId[\s\S]*?service[\s\S]*?origin[\s\S]*?\)/);
  assert.match(bookingApi, /service\.rpc\([\s\S]*?"admin_cancel_swayphics_booking"/);
  assert.match(bookingApi, /service\.rpc\([\s\S]*?"admin_reschedule_swayphics_booking"/);
  assert.match(bookingApi, /syncManagedBookingToCalendar\(service, bookingId\)/);
  assert.match(bookingApi, /ignoreEventId: current\.calendar_event_id/);
  assert.match(bookingApi, /notificationQueued: true/);
  assert.match(bookingApi, /management_token_hash/);
  assert.match(workspace, /data-appointment-version/);
  assert.doesNotMatch(workspace.match(/swayphics_bookings\?select=[^"]+/)?.[0] || "", /management_token_hash|management_token_expires_at/);
});

test("Appointments page provides guarded cancel and availability-first reschedule controls", () => {
  assert.match(workspace, /data-appointment-action="cancel"/);
  assert.match(workspace, /data-appointment-action="open-reschedule"/);
  assert.match(workspace, /data-appointment-action="check-slots"/);
  assert.match(workspace, /data-appointment-action="save-reschedule"/);
  assert.match(workspace, /function bindAppointmentActions\(\)/);
  assert.match(workspace, /bindAppointmentActions\(\);/);
  assert.match(workspace, /admin-manage-booking/);
  assert.match(workspace, /action: "admin-manage-booking"/);
  assert.match(workspace, /window\.confirm\("Cancel this appointment/);
  assert.match(workspace, /window\.confirm\("Reschedule this appointment/);
  assert.match(workspace, /refreshAppointmentData\(\)/);
  assert.match(workspace, /Check available times/);
  assert.match(workspace, /Select a date and check availability/);
  assert.doesNotMatch(workspace.match(/swayphics_bookings\?select=[^"]+/)?.[0] || "", /management_token_hash|management_token_expires_at/);
});

test("appointment action controls retain responsive and dark-theme contrast styling", () => {
  assert.match(css, /sway-appointment-actions/);
  assert.match(css, /sway-appointment-reschedule/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /body\.sway-dark-mode/);
  assert.match(css, /@media \(max-width: 520px\)/);
});


test("booking email health report requires an active administrator session", () => {
  const actionStart = bookingApi.indexOf('if (body?.action === "admin-notification-health")');
  const actionEnd = bookingApi.indexOf('if (body?.action === "check-calendar-connection")', actionStart);
  assert.ok(actionStart >= 0, "the booking API must expose the admin-only health action");
  assert.ok(actionEnd > actionStart, "the health action must be a separate handler");
  const action = bookingApi.slice(actionStart, actionEnd);
  assert.match(action, /authorizeBookingAdministrator\(request\)/);
  assert.match(action, /if \(!administrator\.ok\)/);
  assert.match(action, /getAdministratorBookingNotificationHealth\(service, origin\)/);
});

test("booking email health report reads private queue and provider events without exposing secrets or customer contact data", () => {
  const start = bookingApi.indexOf("async function getAdministratorBookingNotificationHealth(");
  const end = bookingApi.indexOf("async function manageAdministratorBooking(", start);
  assert.ok(start >= 0 && end > start, "the health report function must exist");
  const report = bookingApi.slice(start, end);
  assert.match(report, /from\("swayphics_booking_notifications"\)/);
  assert.match(report, /from\("swayphics_booking_notification_provider_events"\)/);
  assert.match(report, /providerUnreported30d/);
  assert.match(report, /sanitiseNotificationDiagnostic/);
  assert.match(report, /\.limit\(100\)/);
  assert.doesNotMatch(report, /management_token|provider_payload|\.select\([^)]*email|\.select\([^)]*phone|\.select\([^)]*notes/i);
});

test("booking email health is an Appointments subview and keeps queue state separate from provider delivery state", () => {
  assert.match(workspace, /data-open-booking-email-health/);
  assert.match(workspace, /data-return-to-appointments/);
  assert.match(workspace, /bookingEmailHealthViewActive/);
  assert.match(workspace, /"booking-email-health": \[/);
  assert.match(workspace, /function renderBookingNotificationHealth\(\)/);
  assert.match(workspace, /function bindBookingNotificationHealthActions\(\)/);
  assert.match(workspace, /action: "admin-notification-health"/);
  assert.match(workspace, /provider_delivery_status/);
  assert.match(workspace, /Awaiting provider event/);
  assert.match(workspace, /queuePending/);
  assert.match(workspace, /providerDelivered30d/);
  assert.match(workspace, /providerUnreported30d/);
});

test("booking email health presentation supports responsive layout, keyboard focus and dark mode", () => {
  assert.match(css, /sway-booking-health-metrics/);
  assert.match(css, /sway-booking-health-table-wrap/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /body\.sway-dark-mode #sway-admin-workspace \.sway-booking-health-table/);
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /@media \(max-width: 420px\)/);
});
