"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "../supabase/functions/swayphics-calendar-reconcile/index.ts"),
  "utf8",
);
const helper = fs.readFileSync(
  path.join(__dirname, "../supabase/functions/_shared/google-calendar.mjs"),
  "utf8",
);
const admin = fs.readFileSync(
  path.join(__dirname, "../admin-dashboard/admin-settings-expanded.js"),
  "utf8",
);
const migrationDirectory = path.join(__dirname, "../supabase/migrations");
const migrationFilename = fs.readdirSync(migrationDirectory).find((filename) =>
  /^\d+_swayphics_calendar_reconciliation\.sql$/.test(filename)
);
assert.ok(migrationFilename, "Calendar reconciliation migration must exist");
const migration = fs.readFileSync(
  path.join(migrationDirectory, migrationFilename),
  "utf8",
);
const docs = fs.readFileSync(
  path.join(__dirname, "../docs/swayphics-calendar-reconciliation.md"),
  "utf8",
);

test("reconciliation requires an authenticated active administrator", () => {
  assert.match(source, /service\.auth\.getUser\(\s*token,\s*\)/);
  assert.match(source, /from\("admin_users"\)/);
  assert.match(source, /\.eq\("active", true\)/);
  assert.match(source, /\.in\("role", \["owner", "team_member"\]\)/);
  assert.match(source, /ALLOWED_ORIGINS/);
});

test("preview is bounded, read-only against Google Calendar and excludes customer details from findings", () => {
  const preview = source.slice(
    source.indexOf("async function previewReconciliation"),
    source.indexOf("async function markItem"),
  );
  assert.match(source, /MAX_BOOKINGS = 250/);
  assert.match(source, /WINDOW_PAST_DAYS = 30/);
  assert.match(source, /WINDOW_FUTURE_DAYS = 180/);
  assert.match(source, /\.limit\(MAX_BOOKINGS \+ 1\)/);
  const eventList = source.slice(source.indexOf("async function listManagedEvents"), source.indexOf("async function readManagedEvent"));
  assert.match(eventList, /method: "GET"/);
  assert.match(eventList, /showDeleted", "true"/);
  assert.match(eventList, /items\(id,status,start,end,updated,etag,extendedProperties\(private\)\)/);
  assert.match(preview, /readOnly: true/);
  assert.match(preview, /calendarMutationsPerformed: 0/);
  assert.doesNotMatch(preview, /createOrGetGoogleCalendarEvent|updateGoogleCalendarEvent|cancelGoogleCalendarEvent/);
  const findingsStart = preview.indexOf("const findings = savedItems.map");
  const responseEnd = preview.indexOf("return json(", findingsStart);
  const responseShape = preview.slice(findingsStart, responseEnd);
  assert.doesNotMatch(responseShape, /full_name|business_name|email|phone|notes|google_meet_url/);
  assert.doesNotMatch(migration, /full_name|business_name|email|phone|notes|google_meet_url/);
});

test("classification distinguishes repairable drift from conflicts requiring manual review", () => {
  assert.match(helper, /kind: "missing_event"/);
  assert.match(source, /kind: "duplicate_events"/);
  assert.match(helper, /kind: "cancelled_booking_has_event"/);
  assert.match(helper, /kind: "event_out_of_sync"/);
  assert.match(helper, /kind: "event_id_conflict"/);
  assert.match(helper, /kind: "identity_conflict"/);
  assert.match(helper, /suggestedAction: "manual_review"/);
});

test("Calendar mutation requires item-specific typed approval and fresh-state checks", () => {
  const apply = source.slice(
    source.indexOf("async function approveAndApply"),
    source.indexOf("Deno.serve"),
  );
  assert.match(apply, /body\.approved !== true/);
  assert.match(apply, /"APPLY " \+ String\(item\.booking_reference\)/);
  assert.match(apply, /\.eq\("action_status", "approval_required"\)/);
  assert.match(apply, /BOOKING_CHANGED_AFTER_PREVIEW/);
  assert.match(apply, /CALENDAR_EVENT_CHANGED_AFTER_PREVIEW/);
  assert.match(apply, /CALENDAR_EVENT_ETAG_CHANGED_AFTER_PREVIEW/);
  assert.match(apply, /RECONCILIATION_APPROVAL_EXPIRED/);
  assert.match(apply, /24 \* 60 \* 60 \* 1000/);
  assert.match(apply, /expected_event_etag/);
  assert.match(helper, /"If-Match": expectedEtag/);
  assert.match(apply, /expected_event_etag/);
  assert.match(apply, /expectedEtag: String\(currentEtag\)/);
  assert.match(apply, /RECONCILIATION_APPROVAL_EXPIRED/);
  assert.match(apply, /CALENDAR_EVENT_CHANGED_DURING_APPROVED_APPLY/);
  assert.match(apply, /createOrGetGoogleCalendarEvent/);
  assert.match(apply, /updateGoogleCalendarEvent/);
  assert.match(apply, /cancelGoogleCalendarEvent/);
  assert.match(apply, /bookingStatusChanged: false/);
  assert.match(apply, /from\("swayphics_bookings"\)/);
  assert.doesNotMatch(apply, /writeCalendarDetailsToEnquiry/);
  assert.doesNotMatch(source, /website_enquiries|replaceEnquiryCalendarSection/);
});

test("Admin UI invokes preview and the typed per-finding approval endpoint", () => {
  assert.match(admin, /body: \{ action: "preview" \}/);
  assert.match(admin, /window\.prompt\(/);
  assert.match(admin, /window\.confirm\("Final approval:/);
  assert.match(admin, /"APPLY " \+ reference/);
  assert.match(admin, /action: "approve-and-apply"/);
  assert.match(admin, /confirmationText: typed/);
  assert.match(admin, /data-action="scan-calendar-reconciliation"/);
  assert.match(admin, /runCalendarReconciliation\(root, reconciliationButton\)/);
  const failedSyncStart = admin.indexOf("async function loadFailedCalendarSyncs");
  const failedSyncEnd = admin.indexOf("async function loadCalendarReconciliationHistory", failedSyncStart);
  const failedSyncUi = admin.slice(failedSyncStart, failedSyncEnd);
  assert.doesNotMatch(failedSyncUi, /swayphics-calendar-reconcile|scan-calendar-reconciliation/);
});

test("OAuth recovery is owner-guided and never collects credentials in Admin", () => {
  assert.match(admin, /OAuth recovery/);
  assert.match(admin, /invalid_grant/);
  assert.match(admin, /Supabase Edge Function Secrets/);
  assert.match(admin, /never accepts or stores OAuth credentials/);
  assert.match(docs, /offline access/);
  assert.match(docs, /GOOGLE_CALENDAR_REFRESH_TOKEN/);
  assert.match(docs, /dashboard deliberately has no credential input/);
});

test("reconciliation audit tables are service-write/admin-read only under RLS", () => {
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.swayphics_calendar_reconciliation_runs\s+from public, anon/i);
  assert.match(migration, /revoke all on table public\.swayphics_calendar_reconciliation_items\s+from public, anon/i);
  assert.match(migration, /grant all on table public\.swayphics_calendar_reconciliation_runs\s+to service_role/i);
  assert.match(migration, /grant all on table public\.swayphics_calendar_reconciliation_items\s+to service_role/i);
  assert.match(migration, /Active Swayphics admins can read Calendar reconciliation runs/);
  assert.match(migration, /Active Swayphics admins can read Calendar reconciliation items/);
  assert.match(migration, /expected_event_etag text/);
});
