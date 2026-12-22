"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const read = (relative) => fs.readFileSync(path.join(__dirname, relative), "utf8");

test("Calendar health migration schedules a private daily worker and protects its history", () => {
  const migration = read("../supabase/migrations/20261222180000_swayphics_calendar_health_monitor.sql");
  assert.match(migration, /create table if not exists public\.swayphics_calendar_health_checks/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /Active Swayphics admins can read Calendar health history/i);
  assert.match(migration, /verify_swayphics_calendar_health_token/i);
  assert.match(migration, /vault\.create_secret/);
  assert.match(migration, /swayphics_calendar_health_cron_token/);
  assert.match(migration, /cron\.schedule\s*\(/i);
  assert.match(migration, /'0 4 \* \* \*'/);
  assert.match(migration, /swayphics-calendar-health-check/);
  assert.match(migration, /apikey.*sb_publishable_/);
  assert.doesNotMatch(migration, /GOOGLE_CALENDAR_REFRESH_TOKEN\s*['",:=]/);
});

test("scheduled worker authenticates with the Vault token hash before using service role", () => {
  const worker = read("../supabase/functions/swayphics-calendar-health/index.ts");
  assert.match(worker, /verify_swayphics_calendar_health_token/);
  assert.match(worker, /Bearer\\s\+/);
  assert.match(worker, /swayphics_calendar_health_checks/);
  assert.match(worker, /listGoogleCalendarBusyIntervals/);
  assert.match(worker, /RESEND_API_KEY/);
  assert.match(worker, /RESEND_FROM_EMAIL/);
  assert.match(worker, /CALENDAR_HEALTH_ALERT_EMAIL/);
  assert.match(worker, /Idempotency-Key/);
  assert.match(worker, /alert_correlation_id/);
  assert.match(worker, /GOOGLE_CALENDAR/);
  assert.doesNotMatch(worker, /createOrGetGoogleCalendarEvent|updateGoogleCalendarEvent|cancelGoogleCalendarEvent/);
  assert.doesNotMatch(worker, /console\.(log|error)\([^)]*(refreshToken|clientSecret|RESEND_API_KEY)/i);
});

test("Calendar health worker is private at the gateway and included in CI", () => {
  const config = read("../supabase/config.toml");
  assert.match(config, /\[functions\.swayphics-calendar-health\]\s+verify_jwt = false/);
  const workflow = read("../.github/workflows/validate-booking-backend.yml");
  assert.match(workflow, /swayphics-calendar-health\/index\.ts/);
  assert.match(workflow, /swayphics-calendar-health\.test\.cjs/);
});

test("Admin Calendar settings expose automatic health status and safe history", () => {
  const settings = read("../admin-dashboard/admin-settings-expanded.js");
  assert.match(settings, /data-calendar-health-history/);
  assert.match(settings, /swayphics_calendar_health_checks/);
  assert.match(settings, /data-calendar-auto-state/);
  assert.match(settings, /data-action="refresh-calendar-health"/);
  assert.match(settings, /provider_error_code/);
  assert.match(settings, /alert_delivery_status/);
  assert.match(settings, /data-calendar-sync-issues/);
  assert.match(settings, /data-retry-calendar-booking/);
  assert.match(settings, /retry-calendar-sync/);
  assert.ok(settings.includes("window.confirm"));
});
