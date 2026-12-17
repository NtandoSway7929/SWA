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
const channelMigration = read("supabase/migrations/20261217154514_swayphics_booking_discussion_channel.sql");

test("booking page uses the approved service-page hero treatment without a redundant brand credit", () => {
  assert.doesNotMatch(page, /Swayphics\s*·\s*Client appointments/i);
  assert.doesNotMatch(page, /Photo by/i);
  assert.match(page, /booking-hero__eyebrow">Client appointments<\/p>/);
  assert.match(page, /Choose the conversation that best fits what you are working on, then select a time that suits you\./);
  assert.match(page, /booking-hero__complimentary">Every appointment is complimentary\.<\/p>/);
  assert.doesNotMatch(page, /step-number|aria-hidden="true">0?[1-3]<\/span>/);
  assert.doesNotMatch(page, /linear-gradient\(to right/i, "side fades must be absent");
  assert.match(page, /linear-gradient\(to bottom/i, "top and bottom fades must remain");
  assert.match(page, /option-status/);
  assert.match(page, /appointment-options[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.equal((page.match(/class="option-card-footer"/g) || []).length, 4);
  assert.equal((page.match(/class="option-image"/g) || []).length, 4);
  assert.doesNotMatch(page, /option-icon|option-status::before/);
  assert.equal((page.match(/class="option-status" aria-hidden="true">Selected<\/span>/g) || []).length, 4);
  assert.match(page, /loading="lazy" decoding="async"/);
  assert.match(page, /appointment-option\[aria-pressed="true"\]/);
  assert.match(page, /booking-duotone/);
  assert.match(page, /linear-gradient\(100deg, #002096 0%, #0031C5 48%, #2C91FC 100%\)/);
  assert.match(page, /@keyframes booking-hero-drift/);
  assert.match(page, /prefers-reduced-motion/);
});

test("browser date selection and submission require a full 24 hours of notice", () => {
  assert.match(browser, /indicator\.textContent = button\.dataset\.appointmentType === selectedType \? "Selected" : ""/);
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

test("booking form offers only the three approved discussion channels", () => {
  assert.match(page, /Choose how we connect/);
  assert.match(page, /YOUR PREFERRED FORMAT/);
  assert.match(page, /Choose the format that feels most comfortable/);
  assert.match(page, /value="google-meet" required/);
  assert.match(page, /value="whatsapp" required/);
  assert.match(page, /value="phone-call" required/);
  assert.doesNotMatch(page, /value="in-person"|In person/i);
  assert.match(page, /selected-channel-summary/);
  assert.equal((page.match(/class="discussion-channel-option booking-reveal"/g) || []).length, 3);
  assert.equal((page.match(/class="discussion-channel-kind"/g) || []).length, 3);
  assert.equal((page.match(/class="discussion-channel-indicator" aria-hidden="true"/g) || []).length, 3);
  assert.match(page, /discussion-channel-option:has\(input:checked\)/);
  assert.match(page, /discussion-channel-option:focus-within/);
  assert.match(page, /discussion-channel-option\.booking-reveal:nth-child\(3\)/);
  assert.match(page, /prefers-reduced-motion: reduce/);
});

test("discussion channel is required and phone requirements follow the selected channel", () => {
  assert.match(browser, /let selectedChannel = ""/);
  assert.match(browser, /submitButton\.disabled = !selectedTime \|\| !selectedChannel/);
  assert.match(browser, /phoneInput\.required = requiresPhone/);
  assert.match(browser, /selectedChannel === "whatsapp" \|\| selectedChannel === "phone-call"/);
  assert.match(browser, /discussionChannel: selectedChannel/);
  assert.match(browser, /CHANNELS\[selectedChannel\]/);
});

test("booking API validates and persists only supported discussion channels", () => {
  assert.match(api, /DISCUSSION_CHANNELS/);
  assert.match(api, /Choose a valid discussion channel/);
  assert.match(api, /Enter a phone number for WhatsApp or a phone call/);
  assert.match(api, /p_discussion_channel: discussionChannel/);
});

test("database stores the channel, enforces phone requirements and surfaces the preference to admins", () => {
  assert.match(channelMigration, /add column discussion_channel text not null default 'google-meet'/i);
  assert.match(channelMigration, /discussion_channel in \('google-meet', 'whatsapp', 'phone-call'\)/i);
  assert.match(channelMigration, /discussion_channel not in \('whatsapp', 'phone-call'\)\s+or\s+nullif\(btrim\(phone\), ''\) is not null/i);
  assert.match(channelMigration, /create or replace function public\.create_swayphics_prospect_booking/i);
  assert.match(channelMigration, /p_discussion_channel text/i);
  assert.match(channelMigration, /Preferred discussion channel:/);
  assert.match(channelMigration, /grant select \(source, email, message\)[\s\S]*to service_role/i);
  assert.match(channelMigration, /grant update \(message\)[\s\S]*to service_role/i);
  assert.match(channelMigration, /E'\\n\\n'/);
  assert.match(channelMigration, /revoke all on function public\.create_swayphics_prospect_booking/i);
  assert.match(channelMigration, /grant execute on function public\.create_swayphics_prospect_booking/i);
});
