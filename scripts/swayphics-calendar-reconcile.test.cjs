"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (relative) => fs.readFileSync(
  path.join(__dirname, relative),
  "utf8",
);

const source = read("../supabase/functions/swayphics-calendar-reconcile/index.ts");
const migration = read("../supabase/migrations/20261222203000_swayphics_calendar_reconciliation.sql");
const config = read("../supabase/config.toml");
const workflow = read("../.github/workflows/validate-booking-backend.yml");
const settings = read("../admin-dashboard/admin-settings-expanded.js");

test("reconciliation preview is administrator-authenticated, bounded and read-only", () => {
  assert.match(source, /service\.auth\.getUser\(token\)/);
  assert.match(source, /from\("admin_users"\)/);
  assert.match(source, /\.eq\("active", true\)/);
  assert.match(source, /\.in\("role", \["owner", "team_member"\]\)/);
  assert.match(source, /MAX_BOOKINGS = 250/);
  assert.match(source, /WINDOW_PAST_DAYS = 30/);
  assert.match(source, /WINDOW_FUTURE_DAYS = 180/);
  assert.match(source, /\.limit\(MAX_BOOKINGS \+ 1\)/);

  const start = source.indexOf("async function previewReconciliation(");
  const end = source.indexOf("async function markItem(", start);
  assert.ok(start >= 0 && end > start);
  const preview = source.slice(start, end);

  assert.match(preview, /getGoogleAccessToken/);
  assert.match(preview, /listManagedEvents/);
  assert.match(preview, /classifyGoogleCalendarBookingEvent/);
  assert.match(preview, /calendarMutationsPerformed: 0/);
  assert.doesNotMatch(preview, /createOrGetGoogleCalendarEvent|updateGoogleCalendarEvent|cancelGoogleCalendarEvent/);
  assert.doesNotMatch(preview, /full_name|business_name|email|phone|notes|google_meet_url/);
  assert.match(preview, /showDeleted", "false"/);
});

test("preview detects booking/event drift and leaves ambiguous records for manual review", () => {
  const helper = read("../supabase/functions/_shared/google-calendar.mjs");
  assert.match(helper, /kind: "missing_event"/);
  assert.match(helper, /kind: "duplicate_events"/) === false;
  assert.match(helper, /kind: "cancelled_booking_has_event"/);
  assert.match(helper, /kind: "event_out_of_sync"/);
  assert.match(helper, /kind: "event_id_conflict"/);
  assert.match(helper, /kind: "identity_conflict"/);
  assert.match(helper, /kind: "confirmed_booking_event_cancelled"/);
  assert.match(helper, /suggestedAction: "manual_review"/);
  assert.match(source, /kind: "duplicate_events"/);
});

test("Calendar changes require a specific, typed approval and a single-use preview item", () => {
  const start = source.indexOf("async function approveAndApply(");
  const end = source.indexOf("Deno.serve(", start);
  assert.ok(start >= 0 && end > start);
  const apply = source.slice(start, end);

  assert.match(apply, /body\.approved !== true/);
  assert.match(apply, /"APPLY " \+ String\(item\.booking_reference\)/);
  assert.match(apply, /eq\("action_status", "approval_required"\)/);
  assert.match(apply, /action_status: "applying"/);
  assert.match(apply, /expected_event_updated_at/);
  assert.match(apply, /BOOKING_CHANGED_AFTER_PREVIEW/);
  assert.match(apply, /CALENDAR_EVENT_CHANGED_AFTER_PREVIEW/);
  assert.match(apply, /createOrGetGoogleCalendarEvent/);
  assert.match(apply, /updateGoogleCalendarEvent/);
  assert.match(apply, /cancelGoogleCalendarEvent/);
  assert.match(apply, /bookingStatusChanged: false/);
  assert.doesNotMatch(apply, /\.update\(\s*\{\s*status:/);
});

test("reconciliation audit is private to active administrators and service role", () => {
  assert.match(migration, /swayphics_calendar_reconciliation_runs/);
  assert.match(migration, /swayphics_calendar_reconciliation_items/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /grant select[\s\S]+to authenticated/i);
  assert.match(migration, /grant all[\s\S]+to service_role/i);
  assert.match(migration, /a\.active = true/);
  assert.match(migration, /a\.role in \('owner', 'team_member'\)/);
  assert.match(migration, /expected_change_version/);
  assert.match(migration, /expected_event_updated_at/);
  assert.match(migration, /approved_by/);
  assert.match(migration, /result_code/);
});

test("new reconciliation function validates user JWT inside the worker and is included in CI", () => {
  assert.match(config, /\[functions\.swayphics-calendar-reconcile\]\s+verify_jwt = false/);
  assert.match(workflow, /swayphics-calendar-reconcile\/index\.ts/);
  assert.match(workflow, /swayphics-calendar-reconcile\.test\.cjs/);
  assert.match(workflow, /swayphics_calendar_reconciliation\.sql/);
});

test("Admin Settings exposes a preview and a separate approval action", () => {
  assert.match(settings, /data-action="scan-calendar-reconciliation"/);
  assert.match(settings, /data-calendar-reconciliation/);
  assert.match(settings, /swayphics-calendar-reconcile/);
  assert.match(settings, /approve-and-apply/);
  assert.match(settings, /window\.prompt/);
  assert.match(settings, /APPLY /);
  assert.match(settings, /calendarMutationsPerformed/);
});
