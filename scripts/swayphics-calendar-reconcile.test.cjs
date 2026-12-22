"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "../supabase/functions/swayphics-calendar-reconcile/index.ts"),
  "utf8",
);

test("Calendar reconciliation is administrator-authenticated and read-only", () => {
  assert.match(source, /service\.auth\.getUser\(token\)/);
  assert.match(source, /from\("admin_users"\)/);
  assert.match(source, /\.eq\("active", true\)/);
  assert.match(source, /\.in\("role", \["owner", "team_member"\]\)/);
  assert.match(source, /getGoogleAccessToken/);
  assert.match(source, /googleCalendarEventId/);
  assert.match(source, /calendarMutationsPerformed: 0/);
  assert.match(source, /approvalRequired: true/);
  assert.doesNotMatch(source, /createOrGetGoogleCalendarEvent|updateGoogleCalendarEvent|cancelGoogleCalendarEvent/);
  assert.doesNotMatch(source, /method:\s*["'](POST|PATCH|DELETE)["']/);
});

test("reconciliation detects missing, duplicate, cancelled and out-of-sync booking events", () => {
  assert.match(source, /kind: "missing_event"/);
  assert.match(source, /kind: "duplicate_events"/);
  assert.match(source, /kind: "cancelled_booking_has_event"/);
  assert.match(source, /kind: "event_out_of_sync"/);
  assert.match(source, /suggestedAction: "retry_calendar_sync"/);
  assert.match(source, /suggestedAction: "manual_review"/);
});

test("reconciliation bounds the scan and never returns customer contact details", () => {
  assert.match(source, /MAX_BOOKINGS = 250/);
  assert.match(source, /WINDOW_PAST_DAYS = 30/);
  assert.match(source, /WINDOW_FUTURE_DAYS = 180/);
  assert.match(source, /\.limit\(MAX_BOOKINGS\)/);
  assert.doesNotMatch(source, /full_name|email|phone|notes|google_meet_url/);
});

test("Admin reconciliation UI requires an explicit confirmation before existing sync recovery", () => {
  const admin = fs.readFileSync(
    path.join(__dirname, "../admin-dashboard/admin-settings-expanded.js"),
    "utf8",
  );
  assert.match(admin, /swayphics-calendar-reconcile/);
  assert.match(admin, /Run read-only Calendar reconciliation/);
  assert.match(admin, /calendarMutationsPerformed/);
  assert.match(admin, /approvalRequired === true/);
  assert.match(admin, /window\.confirm\("Approve Google Calendar recovery/);
  assert.match(admin, /action: "retry-calendar-sync"/);
  assert.match(admin, /Manual review required/);
});
