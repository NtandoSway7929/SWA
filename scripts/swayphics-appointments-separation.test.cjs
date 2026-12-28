"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const migration = read("supabase/migrations/20261228125202_swayphics_admin_appointments_separation.sql");
const workspace = read("admin-dashboard/admin-workspace.js");
const dashboard = read("admin-dashboard/index.html");
const appointmentsCss = read("admin-dashboard/admin-appointments.css");
const bookingApi = read("supabase/functions/swayphics-bookings/index.ts");
const calendarReconcile = read("supabase/functions/swayphics-calendar-reconcile/index.ts");

test("new booking RPCs persist appointments without mirroring them into website enquiries", () => {
  const definitions = migration.match(/create or replace function public\.create_swayphics_prospect_booking\(/g) || [];
  assert.equal(definitions.length, 2, "both booking RPC overloads must be replaced");

  assert.match(migration, /insert into public\.swayphics_bookings/i);
  assert.match(migration, /set discussion_channel = p_discussion_channel/i);
  assert.doesNotMatch(migration, /website_enquiries/i);
  assert.doesNotMatch(migration, /delete from public\.website_enquiries/i);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /BOOKING_SLOT_TAKEN/);
  assert.match(migration, /Africa\/Johannesburg/);
});

test("booking records are read-only to active Swayphics admins through the Data API", () => {
  assert.match(migration, /alter table public\.swayphics_bookings enable row level security/i);
  assert.match(migration, /revoke all on table public\.swayphics_bookings\s+from public, anon, authenticated/i);
  assert.match(migration, /grant select on table public\.swayphics_bookings to authenticated/i);
  assert.match(migration, /create policy "Swayphics admins can view appointments"[\s\S]*?for select[\s\S]*?to authenticated[\s\S]*?public\.is_swayphics_admin\(\)/i);
  assert.doesNotMatch(migration, /grant (?:insert|update|delete|all)[\s\S]{0,120}to authenticated/i);
  assert.match(migration, /alter publication supabase_realtime add table public\.swayphics_bookings/i);
});

test("dashboard has a dedicated Appointments destination backed by swayphics_bookings", () => {
  assert.match(workspace, /\["appointments", "Appointments"\]/);
  assert.match(workspace, /\/rest\/v1\/swayphics_bookings\?select=id,booking_reference,appointment_type,full_name,business_name,email,phone,notes,starts_at,ends_at,status,privacy_acknowledged_at,calendar_sync_status,calendar_event_id,created_at,updated_at,discussion_channel,google_meet_url,change_version&order=starts_at\.asc/);
  assert.doesNotMatch(workspace.match(/"\/rest\/v1\/swayphics_bookings\?[^"]+"/)?.[0] || "", /management_token_hash|management_token_expires_at/);
  assert.match(workspace, /function renderAppointments\(\)/);
  assert.match(workspace, /state\.currentView === "appointments"[\s\S]*?renderAppointments\(\)/);
  assert.match(workspace, /appointmentsLoading/);
  assert.match(workspace, /function refreshAppointmentData\(\)/);
  assert.match(workspace, /querySelector\(\x27\[data-view="appointments"\]\x27\)[\s\S]*?sway-workspace-count/);
  assert.match(workspace, /async function refreshData\(options\)[\s\S]*?refreshAppointmentData\(\);/);
  const startupRefresh = workspace.match(/async function refreshData\(options\)[\s\S]*?(?=\n    (?:async )?function )/)?.[0] || "";
  assert.match(startupRefresh, /refreshAppointmentData\(\);/);
  assert.doesNotMatch(startupRefresh, /await refreshAppointmentData\(/);
  assert.match(workspace, /Upcoming confirmed/);
  assert.match(workspace, /Calendar sync needs attention/);
  assert.match(workspace, /swayphics_bookings/);
});

test("legacy booking mirrors are excluded from the website enquiry queue and summaries", () => {
  assert.match(workspace, /source !== "website booking"/);
  assert.match(workspace, /!service\.startsWith\("appointment:"\)/);
  assert.match(workspace, /function renderEnquiries\(\)[\s\S]*?source !== "website booking"/);
  assert.match(workspace, /if \(view === "appointments"\)[\s\S]*?state\.bookings\.filter/);
});

test("appointment search, status filters and contact/meeting links are functional and escaped", () => {
  assert.match(workspace, /id="sway-appointments-search"/);
  assert.match(workspace, /id="sway-appointments-filter"/);
  assert.match(workspace, /function bindAppointmentFilters\(\)/);
  assert.match(workspace, /addEventListener\("input", apply\)/);
  assert.match(workspace, /addEventListener\("change", apply\)/);
  assert.match(workspace, /mailto:' \+ esc\(item\.email\)/);
  assert.match(workspace, /tel:' \+ esc\(item\.phone\)/);
  assert.match(workspace, /esc\(item\.google_meet_url\)/);
  assert.match(workspace, /rel="noopener noreferrer"/);
});

test("booking and calendar edge functions do not read or write the website enquiry table", () => {
  assert.doesNotMatch(bookingApi, /website_enquiries|writeBookingLifecycleToEnquiry|writeCalendarDetailsToEnquiry/);
  assert.doesNotMatch(calendarReconcile, /website_enquiries|writeCalendarDetailsToEnquiry|replaceEnquiryCalendarSection/);
  assert.match(bookingApi, /from\("swayphics_bookings"\)/);
  assert.match(calendarReconcile, /from\("swayphics_bookings"\)/);
});

test("dashboard loads the appointments stylesheet with responsive and dark-theme treatments", () => {
  assert.match(dashboard, /admin-appointments\.css\?v=20261228-appointments-1/);
  assert.match(appointmentsCss, /@media \(max-width: 760px\)/);
  assert.match(appointmentsCss, /@media \(max-width: 520px\)/);
  assert.match(appointmentsCss, /body\.sway-dark-mode/);
  assert.match(appointmentsCss, /\.sway-appointment-card\[hidden\]/);
});
