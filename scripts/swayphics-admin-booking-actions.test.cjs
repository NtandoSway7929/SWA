"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const migration = read("supabase/migrations/20261228132000_swayphics_admin_booking_actions.sql");
const edge = read("supabase/functions/swayphics-bookings/index.ts");
const workspace = read("admin-dashboard/admin-workspace.js");
const css = read("admin-dashboard/admin-appointments.css");
const docs = read("docs/booking-lifecycle-management.md");
const separationTest = read("scripts/swayphics-appointments-separation.test.cjs");

test("administrator cancellation is audited, version-checked and service-role-only", () => {
  assert.match(migration, /create table if not exists public\.swayphics_booking_admin_events/i);
  assert.match(migration, /alter table public\.swayphics_booking_admin_events enable row level security/i);
  assert.match(migration, /revoke all on table public\.swayphics_booking_admin_events\s+from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert on table public\.swayphics_booking_admin_events to service_role/i);
  assert.match(migration, /create or replace function public\.admin_cancel_swayphics_booking/i);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /for update/i);
  assert.match(migration, /BOOKING_VERSION_CONFLICT/);
  assert.match(migration, /set status = 'cancelled'[\s\S]*?management_token_hash = null[\s\S]*?management_token_expires_at = null/i);
  assert.match(migration, /Appointment cancelled by a Swayphics administrator/);
  assert.match(migration, /'cancellation'[\s\S]*?'change-' \|\| v_version::text/);
  assert.match(migration, /insert into public\.swayphics_booking_admin_events[\s\S]*?'cancel'[\s\S]*?v_reason/i);
  assert.match(migration, /grant execute on function public\.admin_cancel_swayphics_booking\(uuid, integer, uuid, text\)\s+to service_role/i);
  assert.doesNotMatch(migration, /security definer/i);
});

test("administrator rescheduling preserves booking, reminder, token and Calendar lifecycle rules", () => {
  assert.match(migration, /create or replace function public\.admin_reschedule_swayphics_booking/i);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /p_new_starts_at <= v_now \+ interval '24 hours'/);
  assert.match(migration, /p_new_starts_at > v_now \+ interval '60 days'/);
  assert.match(migration, /extract\(isodow from v_local_start\)::integer not between 1 and 5/);
  assert.match(migration, /time '09:00'/);
  assert.match(migration, /time '17:00'/);
  assert.match(migration, /BOOKING_SLOT_TAKEN/);
  assert.match(migration, /extensions\.digest\(p_manage_token, 'sha256'\)/);
  assert.match(migration, /management_token_expires_at = p_new_starts_at/);
  assert.match(migration, /'reschedule_confirmation'[\s\S]*?p_manage_token/);
  assert.match(migration, /'reminder_24h'/);
  assert.match(migration, /'reminder_1h'/);
  assert.match(migration, /insert into public\.swayphics_booking_admin_events[\s\S]*?'reschedule'[\s\S]*?v_reason[\s\S]*?p_new_starts_at[\s\S]*?v_new_end/i);
  assert.match(migration, /grant execute on function public\.admin_reschedule_swayphics_booking\(uuid, integer, uuid, text, timestamptz, text\)\s+to service_role/i);
});

test("Edge Function authenticates an active administrator before invoking privileged procedures", () => {
  assert.match(edge, /body\?\.action === "admin-manage-booking"[\s\S]*?manageAdminBooking\(request, body, service, origin\)/);
  const handler = edge.slice(edge.indexOf("async function manageAdminBooking("), edge.indexOf("async function manageCustomerBooking("));
  assert.match(handler, /service\.auth\.getUser\(\s*token\s*,?\s*\)/);
  assert.match(handler, /from\("admin_users"\)/);
  assert.match(handler, /\.eq\("active", true\)/);
  assert.match(handler, /\.in\("role", \["owner", "team_member"\]\)/);
  assert.match(handler, /admin_cancel_swayphics_booking/);
  assert.match(handler, /admin_reschedule_swayphics_booking/);
  assert.match(handler, /p_expected_change_version: expectedChangeVersion/);
  assert.match(handler, /listGoogleCalendarBusyIntervals/);
  assert.match(handler, /ignoreEventId: booking\.calendar_event_id \|\| ""/);
  assert.match(handler, /syncManagedBookingToCalendar\(service, bookingId\)/);
  assert.match(handler, /createBookingManagementToken\(\)/);
});

test("dashboard controls are connected to the authenticated Edge Function, not direct table writes", () => {
  assert.match(workspace, /data-appointment-action="reschedule"/);
  assert.match(workspace, /data-appointment-action="cancel"/);
  assert.match(workspace, /function openAppointmentActionDialog\(booking, operation\)/);
  assert.match(workspace, /Reason for this administrator change/);
  assert.match(workspace, /id="sway-appointment-new-date"/);
  assert.match(workspace, /action=availability/);
  assert.match(workspace, /action: "admin-manage-booking"/);
  assert.match(workspace, /expectedChangeVersion: Number\(booking\.change_version \|\| 0\)/);
  assert.match(workspace, /window\.alert\(notice\)/);
  assert.doesNotMatch(workspace, /\.from\("swayphics_bookings"\)\s*\.update/);
  assert.doesNotMatch(workspace, /\/rest\/v1\/swayphics_bookings[^"]*["'][\s\S]{0,100}(?:PATCH|PUT|DELETE)/i);
  assert.match(css, /sway-appointment-dialog/);
  assert.match(css, /sway-dark-mode/);
  assert.match(docs, /Administrator appointment actions/);
  assert.match(docs, /24-hour customer self-service cutoff/);
});

test("existing appointment separation test follows the Supabase-recorded migration version", () => {
  assert.match(separationTest, /20261228125202_swayphics_admin_appointments_separation\.sql/);
  assert.doesNotMatch(separationTest, /20261228150000_swayphics_admin_appointments_separation\.sql/);
});

test("dashboard source parses as JavaScript", () => {
  assert.doesNotThrow(() => new Function(workspace));
});
