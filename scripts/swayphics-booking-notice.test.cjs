"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

const page = read("book/index.html");
const browser = read("book/booking.js");
const api = read("supabase/functions/swayphics-bookings/index.ts");
const migration = read("supabase/migrations/20261217150000_swayphics_booking_24_hour_notice.sql");

test("booking page hero remains readable with top and bottom fades only", () => {
  assert.doesNotMatch(page, /Swayphics\s*·\s*Client appointments/i);
  assert.doesNotMatch(page, /Photo by/i);
  assert.match(page, /booking-hero__eyebrow">Client appointments<\/p>/);
  assert.match(page, /booking-hero__copy[\s\S]*?color: #14213b;/);
  assert.match(page, /background: rgba\(255,255,255,\.91\)/);
  assert.match(page, /font-weight: 600;/);
  assert.doesNotMatch(page, /linear-gradient\(to right/);
  assert.match(page, /linear-gradient\(to bottom/);
  assert.match(page, /booking-duotone/);
  assert.match(page, /linear-gradient\(100deg, #002096 0%, #0031C5 48%, #2C91FC 100%\)/);
  assert.match(page, /@keyframes booking-hero-drift/);
  assert.match(page, /prefers-reduced-motion/);
});

test("appointment steps have no numeric badges and the selected type is explicit", () => {
  assert.doesNotMatch(page, /step-number/);
  assert.equal((page.match(/class="appointment-option__selection">Selected<\/span>/g) || []).length, 4);
  assert.match(page, /aria-pressed="true"/);
  assert.match(page, /selected-summary__label">Selected appointment<\/span>/);
  assert.match(page, /\.appointment-option \.appointment-option__heading/);
  assert.match(page, /appointment-option\[aria-pressed="true"\] \.appointment-option__selection/);
  assert.match(page, /appointment-option\[aria-pressed="true"\] strong::before/);
});

test("browser date selection and submission require a full 24 hours of notice", () => {
  assert.match(browser, /MINIMUM_NOTICE_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(browser, /nextWeekday\(sastDateAt\(Date\.now\(\) \+ MINIMUM_NOTICE_MS\)\)/);
  assert.match(browser, /selectedStartsAt < Date\.now\(\) \+ MINIMUM_NOTICE_MS/);
  assert.match(browser, /Bookings must be made at least 24 hours before the appointment/);
});

test("availability and booking API reject slots with less than 24 hours of notice", () => {
  assert.match(api, /MINIMUM_BOOKING_NOTICE_MS = 24 \* 60 \* 60 \* 1000/);
  assert.match(api, /start\.getTime\(\) >= Date\.now\(\) \+ MINIMUM_BOOKING_NOTICE_MS/);
  assert.match(api, /slotStart\.getTime\(\) < Date\.now\(\) \+ MINIMUM_BOOKING_NOTICE_MS/);
  assert.match(api, /BOOKING_MINIMUM_NOTICE_NOT_MET/);
});

test("database trigger guards new and rescheduled confirmed bookings", () => {
  assert.match(migration, /new\.starts_at < pg_catalog\.now\(\) \+ interval '24 hours'/);
  assert.match(migration, /before insert on public\.swayphics_bookings/i);
  assert.match(migration, /before update of starts_at, status on public\.swayphics_bookings/i);
});
