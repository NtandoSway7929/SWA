const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const core = () => import("../supabase/functions/_shared/booking-notification-core.mjs");
const calendarCore = () => import("../supabase/functions/_shared/google-calendar.mjs");

const token = "a".repeat(64);
const booking = {
  id: "9ea73624-7d82-4424-ae39-45a8a7d0c10b",
  booking_reference: "SW-2026-1234",
  appointment_type: "introductory-consultation",
  full_name: "A Customer",
  business_name: "Example Studio",
  email: "customer@example.com",
  starts_at: "2026-12-21T07:00:00.000Z",
  ends_at: "2026-12-21T07:30:00.000Z",
  discussion_channel: "google-meet",
  google_meet_url: "https://meet.google.com/abc-defg-hij",
};

test("confirmation email carries a secure management link without exposing the booking token elsewhere", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification({
    ...booking,
    management_token: token,
  }, "confirmation");
  assert.match(message.text, new RegExp("https://booking\\.swayphics\\.co\\.za/manage/\\#token=" + token));
  assert.match(message.html, new RegExp("https://booking\\.swayphics\\.co\\.za/manage/\\#token=" + token));
  assert.match(message.html, /Manage appointment/);
  assert.match(message.text, /24 hours before your appointment/);
});

test("reschedule email compares previous and new appointment times and retains secure management access", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification({
    ...booking,
    management_token: token,
    notification_key: "change-3",
    previous_starts_at: "2026-12-22T07:00:00.000Z",
    previous_ends_at: "2026-12-22T07:30:00.000Z",
  }, "reschedule_confirmation");
  assert.match(message.subject, /rescheduled/);
  assert.match(message.text, /Previous appointment/);
  assert.match(message.text, /Monday, 21 December 2026/);
  assert.match(message.text, /Tuesday, 22 December 2026/);
  assert.match(message.html, /Manage appointment/);
});

test("cancellation email confirms the cancelled time and does not include a live management link", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification({
    ...booking,
    management_token: token,
    booking_status: "cancelled",
  }, "cancellation");
  assert.match(message.subject, /Cancellation confirmed/);
  assert.match(message.text, /No further appointment reminders will be sent/);
  assert.doesNotMatch(message.html, /manage\/#token=/);
  assert.doesNotMatch(message.text, /manage\/#token=/);
});

test("reschedule and cancellation notification IDs are idempotent per lifecycle event", async () => {
  const { deliverBookingNotification } = await core();
  let options = null;
  await deliverBookingNotification({
    resendApiKey: "re_test_key",
    booking: { ...booking, notification_key: "change-4", management_token: token },
    notificationType: "reschedule_confirmation",
    fetchImpl: async (_url, requestOptions) => {
      options = requestOptions;
      return new Response(JSON.stringify({ id: "resend_message_456" }), { status: 200 });
    },
  });
  assert.equal(
    options.headers["Idempotency-Key"],
    "swayphics-booking-" + booking.id + "-reschedule_confirmation-change-4",
  );
});

test("Calendar busy intervals can exclude the event being rescheduled", async () => {
  const { getGoogleCalendarConfiguration, listGoogleCalendarBusyIntervals } = await calendarCore();
  const config = getGoogleCalendarConfiguration({
    clientId: "client",
    clientSecret: "secret",
    refreshToken: "refresh",
  });
  const calls = [];
  const intervals = await listGoogleCalendarBusyIntervals({
    config,
    startTime: "2026-12-21T07:00:00.000Z",
    endTime: "2026-12-21T07:30:00.000Z",
    ignoreEventId: "own-event",
    fetcher: async (url, options) => {
      calls.push({ url, options });
      if (String(url).includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "access" }), { status: 200 });
      }
      return new Response(JSON.stringify({
        items: [
          { id: "own-event", start: { dateTime: "2026-12-21T07:00:00.000Z" }, end: { dateTime: "2026-12-21T07:30:00.000Z" } },
          { id: "other-event", start: { dateTime: "2026-12-21T07:10:00.000Z" }, end: { dateTime: "2026-12-21T07:40:00.000Z" } },
        ],
      }), { status: 200 });
    },
  });
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].start, Date.parse("2026-12-21T07:10:00.000Z"));
  assert.match(calls[1].url, /fields=.*id/);
});

test("Calendar event update patches the existing event and refreshes Google Meet details", async () => {
  const { getGoogleCalendarConfiguration, updateGoogleCalendarEvent } = await calendarCore();
  const config = getGoogleCalendarConfiguration({
    clientId: "client",
    clientSecret: "secret",
    refreshToken: "refresh",
  });
  let patch = null;
  const event = await updateGoogleCalendarEvent({
    config,
    eventId: "existing-event",
    booking: {
      ...booking,
      appointmentTitle: "Introductory Consultation",
      fullName: "A Customer",
      bookingReference: booking.booking_reference,
      startsAt: "2026-12-22T07:00:00.000Z",
      endsAt: "2026-12-22T07:30:00.000Z",
      discussionChannel: "google-meet",
    },
    fetcher: async (url, options) => {
      if (String(url).includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "access" }), { status: 200 });
      }
      patch = { url: String(url), options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({
        id: "existing-event",
        htmlLink: "https://calendar.google.com/event?eid=existing",
        hangoutLink: "https://meet.google.com/new-room",
        conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/new-room" }] },
      }), { status: 200 });
    },
  });
  assert.equal(patch.options.method, "PATCH");
  assert.match(patch.url, /existing-event/);
  assert.equal(patch.body.start.dateTime, "2026-12-22T07:00:00.000Z");
  assert.ok(patch.body.conferenceData.createRequest);
  assert.equal(event.meetUrl, "https://meet.google.com/new-room");
});

test("Calendar event cancellation treats already-deleted events as successful", async () => {
  const { getGoogleCalendarConfiguration, cancelGoogleCalendarEvent } = await calendarCore();
  const config = getGoogleCalendarConfiguration({
    clientId: "client",
    clientSecret: "secret",
    refreshToken: "refresh",
  });
  const methods = [];
  const result = await cancelGoogleCalendarEvent({
    config,
    eventId: "existing-event",
    fetcher: async (url, options) => {
      methods.push(options.method);
      if (String(url).includes("oauth2.googleapis.com")) {
        return new Response(JSON.stringify({ access_token: "access" }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    },
  });
  assert.deepEqual(methods, ["POST", "DELETE"]);
  assert.deepEqual(result, { cancelled: true, alreadyMissing: true });
});

test("self-service API only accepts hashed, expiring management tokens and uses transaction-safe lifecycle RPCs", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/swayphics-bookings/index.ts"),
    "utf8",
  );
  assert.match(source, /crypto\.getRandomValues\(new Uint8Array\(32\)\)/);
  assert.match(source, /sha256Hex\(manageToken\)/);
  assert.match(source, /management_token_hash/);
  assert.match(source, /management_token_expires_at/);
  assert.match(source, /cancel_swayphics_customer_booking/);
  assert.match(source, /reschedule_swayphics_customer_booking/);
  assert.match(source, /ignoreEventId: booking\.calendar_event_id/);
  assert.doesNotMatch(source, /managementToken:\s*managementToken/);
});

test("database enforces the 24-hour cutoff, slot lock, one-use cancellation and reminder replacement", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "../supabase/migrations/20261217195000_swayphics_booking_self_service_management.sql"),
    "utf8",
  );
  assert.match(migration, /management_token_hash text/);
  assert.match(migration, /extensions\.digest\(p_manage_token, 'sha256'\)/);
  assert.match(migration, /pg_catalog\.encode\(\s*extensions\.digest/);
  assert.doesNotMatch(migration, /extensions\.encode/);
  assert.match(migration, /management_token_expires_at > v_now/);
  assert.match(migration, /v_booking\.starts_at <= v_now \+ interval '24 hours'/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /BOOKING_SLOT_TAKEN/);
  assert.match(migration, /set status = 'cancelled'/);
  assert.match(migration, /notification_type in \([\s\S]*'reminder_24h'[\s\S]*'reminder_1h'/);
  assert.match(migration, /notification_key text not null default 'initial'/);
  assert.match(migration, /unique \(booking_id, notification_type, notification_key\)/i);
  assert.match(migration, /'reschedule_confirmation'/);
  assert.match(migration, /MANAGEMENT_LINK_NOT_AVAILABLE/);
  assert.match(migration, /n\.management_token is null/);
  assert.match(migration, /'cancellation'/);
  assert.match(migration, /v_now \+ interval '5 minutes'/);
  assert.match(migration, /n\.notification_type not in \([\s\S]*'confirmation'[\s\S]*'reschedule_confirmation'[\s\S]*\)\s+or n\.management_token is not null/);
  assert.match(migration, /revoke all on function public\.cancel_swayphics_customer_booking/);
  assert.match(migration, /revoke all on function public\.reschedule_swayphics_customer_booking/);
  assert.match(migration, /drop function if exists public\.claim_swayphics_booking_notifications/);
  assert.match(migration, /pg_catalog\.encode\(/);
  assert.doesNotMatch(migration, /create table innerme_private\.swayphics_booking_notification_token_hashes/);
  assert.doesNotMatch(migration, /vault\.create_secret|cron\.schedule/);

  const baseline = fs.readFileSync(
    path.join(__dirname, "../supabase/tests/swayphics-booking-management-baseline.sql"),
    "utf8",
  );
  assert.match(baseline, /create table innerme_private\.swayphics_booking_notification_token_hashes/);
  assert.match(baseline, /swayphics_booking_notification_cron_token/);
  assert.match(baseline, /create function public\.claim_swayphics_booking_notifications/);
  assert.match(baseline, /create function cron\.schedule/);
  assert.match(baseline, /create function cron\.unschedule/);
});

test("management page protects the bearer link and exposes both self-service actions accessibly", () => {
  const html = fs.readFileSync(
    path.join(__dirname, "../book/manage/index.html"),
    "utf8",
  );
  const script = fs.readFileSync(
    path.join(__dirname, "../book/manage/manage.js"),
    "utf8",
  );
  assert.match(html, /name="referrer" content="no-referrer"/);
  assert.match(html, /name="robots" content="noindex, nofollow, noarchive"/);
  assert.match(html, /id="show-reschedule"/);
  assert.match(html, /id="show-cancel"/);
  assert.match(script, /window\.history\.replaceState/);
  assert.match(script, /window\.location\.hash/);
  assert.doesNotMatch(script, /window\.location\.search/);
  assert.match(script, /operation: "cancel"/);
  assert.match(script, /operation: "reschedule"/);
  assert.match(script, /MINIMUM_NOTICE_MS/);
});

test("booking domain worker maps the manage page and script to the GitHub Pages booking folder", () => {
  const worker = fs.readFileSync(
    path.join(__dirname, "../cloudflare/workers/booking-domain/worker.mjs"),
    "utf8",
  );
  assert.match(worker, /pathname === "\/manage\/"/);
  assert.match(worker, /"\/book\/manage\/"/);
  assert.match(worker, /"\/book\/manage\/manage\.js"/);
  assert.match(worker, /isManagementPage/);
  assert.match(worker, /upstreamUrl\.search = isManagementPage \? "" : incomingUrl\.search/);
  assert.match(worker, /Cache-Control", "no-store, max-age=0"/);
  assert.match(worker, /Referrer-Policy", "no-referrer"/);
  assert.match(worker, /X-Robots-Tag", "noindex, nofollow, noarchive"/);
});


test("customer cancellation and rescheduling are written into the existing admin enquiry without overwriting Calendar status", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/swayphics-bookings/index.ts"),
    "utf8",
  );
  assert.match(source, /writeBookingLifecycleToEnquiry/);
  assert.match(source, /Booking lifecycle: Cancelled by customer/);
  assert.match(source, /Booking lifecycle: Rescheduled by customer/);
  assert.match(source, /replaceEnquiryMessageSection/);
  assert.match(source, /"Google Calendar sync:"/);
  assert.match(source, /"Booking lifecycle:"/);
});
