const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const core = () => import("../supabase/functions/_shared/booking-notification-core.mjs");
const booking = {
  id: "9ea73624-7d82-4424-ae39-45a8a7d0c10b",
  booking_reference: "SW-2026-1234",
  appointment_type: "introductory-consultation",
  full_name: "<Customer Name>",
  business_name: "Example Studio",
  email: "customer@example.com",
  starts_at: "2026-12-21T07:00:00.000Z",
  ends_at: "2026-12-21T07:30:00.000Z",
  discussion_channel: "google-meet",
  google_meet_url: "https://meet.google.com/abc-defg-hij",
};

test("confirmation is transactional, free, and timezone-aware", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification(booking, "confirmation");
  assert.match(message.subject, /consultation is confirmed/);
  assert.match(message.text, /The consultation is free/);
  assert.match(message.text, /Monday, 21 December 2026/);
  assert.match(message.text, /09:00–09:30 SAST/);
  assert.match(message.text, /SW-2026-1234/);
  assert.match(message.html, /Your consultation is confirmed/);
});

test("Google Meet link is included only for the Meet channel", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification(booking, "confirmation");
  assert.match(message.html, /https:\/\/meet\.google\.com\/abc-defg-hij/);
  assert.match(message.text, /Google Meet: https:\/\/meet\.google\.com\/abc-defg-hij/);

  const phoneBooking = {
    ...booking,
    discussion_channel: "phone-call",
    google_meet_url: "https://meet.google.com/abc-defg-hij",
  };
  const phoneMessage = buildBookingNotification(phoneBooking, "confirmation");
  assert.doesNotMatch(phoneMessage.html, /meet\.google\.com/);
  assert.match(phoneMessage.text, /We will call the number you provided/);
});

test("invalid meeting links are not rendered as links", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification({
    ...booking,
    google_meet_url: "https://attacker.example/phishing",
  }, "confirmation");
  assert.doesNotMatch(message.html, /attacker\.example/);
  assert.match(message.text, /contact info@swayphics\.co\.za before the consultation/);
});

test("recipient content is HTML-escaped", async () => {
  const { buildBookingNotification } = await core();
  const message = buildBookingNotification(booking, "confirmation");
  assert.doesNotMatch(message.html, /<Customer Name>/);
  assert.match(message.html, /&lt;Customer Name&gt;/);
});

test("24-hour and 1-hour reminders use distinct subjects", async () => {
  const { buildBookingNotification } = await core();
  const dayReminder = buildBookingNotification(booking, "reminder_24h");
  const hourReminder = buildBookingNotification(booking, "reminder_1h");
  assert.match(dayReminder.subject, /tomorrow/);
  assert.match(hourReminder.subject, /Starting soon/);
  assert.match(hourReminder.text, /reminder of your upcoming/);
});

test("Resend idempotency key uses the production claim RPC booking_id", async () => {
  const { deliverBookingNotification } = await core();
  let capturedUrl = "";
  let capturedOptions = null;
  // The production claim RPC returns booking_id, not an id property.
  const claimedNotification = {
    ...booking,
    id: undefined,
    booking_id: booking.id,
    notification_key: "initial",
  };
  const id = await deliverBookingNotification({
    resendApiKey: "re_test_key",
    booking: claimedNotification,
    notificationType: "confirmation",
    fetchImpl: async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return new Response(JSON.stringify({ id: "resend_message_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  assert.equal(id, "resend_message_123");
  assert.equal(capturedUrl, "https://api.resend.com/emails");
  assert.equal(
    capturedOptions.headers["Idempotency-Key"],
    "swayphics-booking-" + booking.id + "-confirmation-initial",
  );
  assert.doesNotMatch(capturedOptions.headers["Idempotency-Key"], /undefined|null/);
  assert.equal(capturedOptions.headers.Authorization, "Bearer re_test_key");
  const body = JSON.parse(capturedOptions.body);
  assert.deepEqual(body.to, ["customer@example.com"]);
  assert.equal(body.reply_to, "info@swayphics.co.za");
  assert.match(body.subject, /consultation is confirmed/);
});

test("Resend refuses to send when the claimed notification has no booking ID", async () => {
  const { deliverBookingNotification } = await core();
  let fetchCalled = false;
  await assert.rejects(
    deliverBookingNotification({
      resendApiKey: "re_test_key",
      booking: { ...booking, id: undefined, booking_id: undefined },
      notificationType: "confirmation",
      fetchImpl: async () => {
        fetchCalled = true;
        return new Response(JSON.stringify({ id: "resend_message_invalid" }), { status: 200 });
      },
    }),
    /Booking identifier is invalid/,
  );
  assert.equal(fetchCalled, false);
});

test("a persisted provider payload is sent byte-for-byte unchanged on retry", async () => {
  const { buildBookingNotificationPayload, deliverBookingNotification } = await core();
  const snapshot = buildBookingNotificationPayload({
    booking: { ...booking, management_token: "a".repeat(64) },
    notificationType: "confirmation",
  });
  const originalBody = JSON.stringify(snapshot);
  let sentBody = "";
  await deliverBookingNotification({
    resendApiKey: "re_test_key",
    booking,
    notificationType: "confirmation",
    payload: snapshot,
    fetchImpl: async (_url, options) => {
      sentBody = options.body;
      return new Response(JSON.stringify({ id: "resend_message_456" }), { status: 200 });
    },
  });
  assert.equal(sentBody, originalBody);
});

test("Resend 409 provider subtype is preserved for safe classification", async () => {
  const { deliverBookingNotification } = await core();
  await assert.rejects(
    deliverBookingNotification({
      resendApiKey: "re_test_key",
      booking,
      notificationType: "confirmation",
      fetchImpl: async () => new Response(JSON.stringify({
        statusCode: 409,
        name: "invalid_idempotent_request",
        message: "The idempotency key was already used with a different payload.",
      }), { status: 409 }),
    }),
    (error) => error.status === 409 &&
      error.providerCode === "invalid_idempotent_request",
  );
});

test("provider rejection retains its HTTP status for retry classification", async () => {
  const { deliverBookingNotification } = await core();
  await assert.rejects(
    deliverBookingNotification({
      resendApiKey: "re_test_key",
      booking,
      notificationType: "confirmation",
      fetchImpl: async () =>
        new Response(JSON.stringify({ message: "rate limited" }), { status: 429 }),
    }),
    (error) => error.status === 429,
  );
});

test("delivery worker uses the private claim RPC and retries", () => {
  const worker = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/swayphics-booking-notifications/index.ts"),
    "utf8",
  );
  assert.match(worker, /claim_swayphics_booking_notifications/);
  assert.match(worker, /RESEND_API_KEY/);
  assert.match(worker, /retryMinutes/);
  assert.match(worker, /provider_payload/);
  assert.match(worker, /invalid_idempotent_request/);
  const helper = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/_shared/booking-notification-core.mjs"),
    "utf8",
  );
  assert.match(helper, /Idempotency-Key/);
  assert.doesNotMatch(worker, /console\.(log|error)\([^)]*notification\.email/);
});

test("migration enqueues only future bookings and schedules the private worker", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "../supabase/migrations/20261217192600_swayphics_booking_email_notifications.sql"),
    "utf8",
  );
  assert.match(migration, /unique \(booking_id, notification_type\)/i);
  assert.match(migration, /after insert on public\.swayphics_bookings/i);
  assert.match(migration, /interval '1 minute'/i);
  assert.match(migration, /interval '24 hours'/i);
  assert.match(migration, /interval '1 hour'/i);
  assert.match(migration, /for update of n skip locked/i);
  assert.match(migration, /vault\.create_secret/);
  assert.match(migration, /cron\.schedule/);
  assert.match(migration, /swayphics_booking_notification_cron_token/);
  const payloadMigration = fs.readFileSync(
    path.join(__dirname, "../supabase/migrations/20261229094858_swayphics_booking_notification_payload_snapshot.sql"),
    "utf8",
  );
  assert.match(payloadMigration, /add column if not exists provider_payload jsonb/i);
  assert.match(payloadMigration, /clear_swayphics_booking_notification_payload/);
  assert.doesNotMatch(migration, /insert into public\.swayphics_booking_notifications\s*\([\s\S]{0,500}\)\s*select/i);
});

test("calendar integration persists the generated meeting link for notification delivery", () => {
  const bookingFunction = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/swayphics-bookings/index.ts"),
    "utf8",
  );
  assert.match(bookingFunction, /update\.google_meet_url = meetUrl \|\| null/);
  assert.match(bookingFunction, /event\.meetUrl/);
});


const providerEvents = () =>
  import("../supabase/functions/_shared/booking-notification-provider-events.mjs");

test("Resend booking delivery events map only to supported provider states", async () => {
  const {
    BOOKING_NOTIFICATION_DELIVERY_EVENTS,
    isBookingNotificationDeliveryEvent,
  } = await providerEvents();

  assert.deepEqual(BOOKING_NOTIFICATION_DELIVERY_EVENTS, {
    "email.delivered": "delivered",
    "email.delivery_delayed": "delayed",
    "email.bounced": "bounced",
    "email.complained": "complained",
    "email.failed": "failed",
  });
  for (const eventType of Object.keys(BOOKING_NOTIFICATION_DELIVERY_EVENTS)) {
    assert.equal(isBookingNotificationDeliveryEvent(eventType), true);
  }
  assert.equal(isBookingNotificationDeliveryEvent("email.sent"), false);
  assert.equal(isBookingNotificationDeliveryEvent("email.opened"), false);
});

test("Resend booking category tag supports webhook object and API array forms", async () => {
  const { getResendWebhookTag } = await providerEvents();
  assert.equal(
    getResendWebhookTag({ category: "booking_notification" }, "category"),
    "booking_notification",
  );
  assert.equal(
    getResendWebhookTag([
      { name: "category", value: "booking_notification" },
      { name: "notification_type", value: "confirmation" },
    ], "category"),
    "booking_notification",
  );
  assert.equal(getResendWebhookTag(null, "category"), "");
  assert.equal(getResendWebhookTag([{ name: "category", value: 7 }], "category"), "");
});

test("Resend webhook verifies raw signatures and sends booking events through the private event RPC", () => {
  const webhook = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/resend-receipt-webhook/index.ts"),
    "utf8",
  );
  assert.match(webhook, /await req\.text\(\)/);
  assert.match(webhook, /verifySignature\(rawBody, req, secret\)/);
  assert.match(webhook, /getResendWebhookTag\(data\.tags, "category"\)/);
  assert.match(webhook, /record_swayphics_booking_notification_provider_event/);
  assert.match(webhook, /p_provider_message_id: providerMessageId/);
  assert.match(webhook, /eventProcessingError/);
  assert.match(webhook, /return response\(\{ ok: true, updated:/);
});

test("Resend email.failed events are isolated to booking notifications", () => {
  const webhook = fs.readFileSync(
    path.join(__dirname, "../supabase/functions/resend-receipt-webhook/index.ts"),
    "utf8",
  );
  const stateMap = webhook.match(/const stateByType:[\\s\\S]*?};/)?.[0] || "";
  assert.doesNotMatch(stateMap, /"email\\.failed"/);
  assert.match(
    webhook,
    /if \(!deliveryStatus && !isBookingDeliveryEvent\)\\s*\\{/,
  );
  assert.match(
    webhook,
    /if \(!deliveryStatus\) return response\(\{ ok: true, ignored: true \}\);\\s*let receiptId/,
  );
});

test("booking provider event migration is private, idempotent and ordered", () => {
  const migration = fs.readFileSync(
    path.join(__dirname, "../supabase/migrations/20261229102325_swayphics_booking_notification_delivery_events.sql"),
    "utf8",
  );
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert on table[\s\S]*to service_role/i);
  assert.match(migration, /on conflict \(event_id\) do nothing/i);
  assert.match(migration, /provider_event_at timestamptz/i);
  assert.match(migration, /p_event_created_at >= v_current_event_at/i);
  assert.match(migration, /revoke all on function[\s\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function[\s\S]*to service_role/i);
  assert.doesNotMatch(migration, /grant .* to anon/i);
});
