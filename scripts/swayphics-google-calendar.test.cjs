"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const loadCalendar = () => import("../supabase/functions/_shared/google-calendar.mjs");

const config = {
  configured: true,
  incomplete: false,
  clientId: "client-id",
  clientSecret: "client-secret",
  refreshToken: "refresh-token",
  calendarId: "fc435112a186c8fdeb781aef7cda6b493c961a8b10b753ee9758653f3cebca63@group.calendar.google.com",
};

const tokenResponse = () => new Response(JSON.stringify({
  access_token: "test-access-token",
  expires_in: 3600,
  token_type: "Bearer",
}), { status: 200, headers: { "Content-Type": "application/json" } });

test("calendar configuration distinguishes disabled from incomplete credentials", async () => {
  const { DEFAULT_GOOGLE_CALENDAR_ID, getGoogleCalendarConfiguration } = await loadCalendar();
  const disabled = getGoogleCalendarConfiguration({});
  assert.equal(disabled.configured, false);
  assert.equal(disabled.incomplete, false);
  assert.equal(disabled.calendarId, DEFAULT_GOOGLE_CALENDAR_ID);

  const incomplete = getGoogleCalendarConfiguration({
    clientId: "client-id",
    refreshToken: "refresh-token",
  });
  assert.equal(incomplete.configured, false);
  assert.equal(incomplete.incomplete, true);

  assert.equal(config.configured, true);
  assert.equal(config.calendarId, DEFAULT_GOOGLE_CALENDAR_ID);
});

test("Google access token refresh uses server-side OAuth credentials", async () => {
  const { getGoogleAccessToken } = await loadCalendar();
  let requestBody = "";
  const token = await getGoogleAccessToken({
    config,
    fetcher: async (url, init) => {
      assert.equal(url, "https://oauth2.googleapis.com/token");
      assert.equal(init.method, "POST");
      requestBody = init.body;
      return tokenResponse();
    },
  });

  assert.equal(token, "test-access-token");
  const parameters = new URLSearchParams(requestBody);
  assert.equal(parameters.get("grant_type"), "refresh_token");
  assert.equal(parameters.get("client_id"), "client-id");
  assert.equal(parameters.get("client_secret"), "client-secret");
  assert.equal(parameters.get("refresh_token"), "refresh-token");
});

test("calendar availability merges only blocking event intervals", async () => {
  const { listGoogleCalendarBusyIntervals } = await loadCalendar();
  const urls = [];
  const intervals = await listGoogleCalendarBusyIntervals({
    config,
    startTime: "2027-01-04T07:00:00.000Z",
    endTime: "2027-01-05T07:00:00.000Z",
    fetcher: async (url, init) => {
      urls.push({ url: String(url), method: init.method });
      if (String(url).includes("oauth2.googleapis.com")) return tokenResponse();
      return new Response(JSON.stringify({
        items: [
          {
            status: "confirmed",
            start: { dateTime: "2027-01-04T09:00:00+02:00" },
            end: { dateTime: "2027-01-04T09:30:00+02:00" },
          },
          {
            status: "cancelled",
            start: { dateTime: "2027-01-04T10:00:00+02:00" },
            end: { dateTime: "2027-01-04T10:30:00+02:00" },
          },
          {
            status: "confirmed",
            transparency: "transparent",
            start: { dateTime: "2027-01-04T11:00:00+02:00" },
            end: { dateTime: "2027-01-04T11:30:00+02:00" },
          },
          {
            status: "confirmed",
            start: { date: "2027-01-04" },
            end: { date: "2027-01-05" },
          },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  assert.equal(urls.length, 2);
  const listUrl = new URL(urls[1].url);
  assert.equal(listUrl.searchParams.get("singleEvents"), "true");
  assert.equal(listUrl.searchParams.get("orderBy"), "startTime");
  assert.equal(listUrl.searchParams.get("timeMin"), "2027-01-04T07:00:00.000Z");

  assert.equal(intervals.length, 2);
  assert.deepEqual(intervals[0], {
    start: Date.parse("2027-01-04T09:00:00+02:00"),
    end: Date.parse("2027-01-04T09:30:00+02:00"),
  });
  assert.deepEqual(intervals[1], {
    start: Date.parse("2027-01-04T00:00:00+02:00"),
    end: Date.parse("2027-01-05T00:00:00+02:00"),
  });
});

test("calendar event creation is private, idempotent and creates a unique Meet conference", async () => {
  const { buildGoogleCalendarEvent, createOrGetGoogleCalendarEvent, googleCalendarEventId } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000001",
    bookingReference: "SW-12345678",
    appointmentTitle: "Introductory Consultation",
    fullName: "Test Prospect",
    businessName: "Test Business",
    email: "prospect@example.invalid",
    phone: "",
    notes: "Discuss the project scope.",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "google-meet",
  };

  const eventBody = await buildGoogleCalendarEvent(booking);
  assert.match(eventBody.id, /^sv[a-f0-9]{64}$/);
  assert.match(eventBody.id, /^[a-v0-9]{66}$/);
  assert.equal(eventBody.visibility, "private");
  assert.equal(eventBody.start.timeZone, "Africa/Johannesburg");
  assert.equal(eventBody.extendedProperties.private.swayphicsBookingReference, "SW-12345678");
  assert.equal(eventBody.attendees, undefined);
  assert.match(eventBody.conferenceData.createRequest.requestId, /^swayphics-/);
  assert.equal(eventBody.conferenceData.createRequest.conferenceSolutionKey.type, "hangoutsMeet");

  const eventId = await googleCalendarEventId(booking.id);
  assert.equal(eventBody.id, eventId);

  const requests = [];
  const result = await createOrGetGoogleCalendarEvent({
    config,
    booking,
    sleep: async () => {},
    fetcher: async (url, init) => {
      requests.push({ url: String(url), method: init.method, body: init.body });
      if (String(url).includes("oauth2.googleapis.com")) return tokenResponse();
      const payload = JSON.parse(init.body);
      return new Response(JSON.stringify({
        id: payload.id,
        htmlLink: "https://calendar.google.com/calendar/event?eid=test",
        hangoutLink: "https://meet.google.com/abc-defg-hij",
        conferenceData: {
          entryPoints: [{
            entryPointType: "video",
            uri: "https://meet.google.com/abc-defg-hij",
          }],
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  assert.equal(requests.length, 2);
  assert.equal(requests[1].method, "POST");
  assert.match(requests[1].url, /conferenceDataVersion=1/);
  assert.equal(result.id, eventId);
  assert.equal(result.meetUrl, "https://meet.google.com/abc-defg-hij");
});

test("calendar event creation omits conference details for WhatsApp and phone appointments", async () => {
  const { buildGoogleCalendarEvent } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000002",
    bookingReference: "SW-87654321",
    appointmentTitle: "Website & Digital Consultation",
    fullName: "Test Prospect",
    email: "prospect@example.invalid",
    phone: "+27123456789",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "whatsapp",
  };
  const eventBody = await buildGoogleCalendarEvent(booking);
  assert.equal(eventBody.conferenceData, undefined);
  assert.match(eventBody.description, /Preferred discussion channel: WhatsApp/);
});

test("calendar event retries recover an event already created before a previous request failed", async () => {
  const { createOrGetGoogleCalendarEvent, googleCalendarEventId } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000003",
    bookingReference: "SW-11223344",
    appointmentTitle: "Introductory Consultation",
    fullName: "Test Prospect",
    email: "prospect@example.invalid",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "phone-call",
  };

  const requests = [];
  const result = await createOrGetGoogleCalendarEvent({
    config,
    booking,
    fetcher: async (url, init) => {
      requests.push({ url: String(url), method: init.method });
      if (String(url).includes("oauth2.googleapis.com")) return tokenResponse();
      if (init.method === "POST") {
        return new Response(JSON.stringify({ error: { message: "Already exists" } }), { status: 409 });
      }
      return new Response(JSON.stringify({
        id: await googleCalendarEventId(booking.id),
        htmlLink: "https://calendar.google.com/calendar/event?eid=existing",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  assert.deepEqual(requests.map((request) => request.method), ["POST", "POST", "GET"]);
  assert.match(requests[1].url, /conferenceDataVersion=1/);
  assert.equal(result.htmlLink, "https://calendar.google.com/calendar/event?eid=existing");
});

test("calendar token refresh exposes only the safe Google OAuth error code and HTTP status", async () => {
  const { GoogleCalendarError, getGoogleAccessToken } = await loadCalendar();
  let capturedError;
  await assert.rejects(
    getGoogleAccessToken({
      config,
      fetcher: async () => new Response(JSON.stringify({
        error: "invalid_grant",
        error_description: "refresh token is invalid and must not be exposed",
      }), { status: 400 }),
    }),
    (error) => {
      capturedError = error;
      return error instanceof GoogleCalendarError &&
        error.code === "GOOGLE_CALENDAR_TOKEN_REFRESH_FAILED" &&
        !String(error.message).includes("refresh token");
    },
  );
  assert.equal(capturedError.providerErrorCode, "invalid_grant");
  assert.equal(capturedError.status, 400);
  assert.ok(!JSON.stringify(capturedError).includes("must not be exposed"));
});

test("calendar token refresh rejects unknown provider error text from diagnostics", async () => {
  const { getGoogleAccessToken } = await loadCalendar();
  let capturedError;
  await assert.rejects(
    getGoogleAccessToken({
      config,
      fetcher: async () => new Response(JSON.stringify({
        error: "raw provider message with sensitive data",
        error_description: "never expose this",
      }), { status: 400 }),
    }),
    (error) => {
      capturedError = error;
      return error.code === "GOOGLE_CALENDAR_TOKEN_REFRESH_FAILED";
    },
  );
  assert.equal(capturedError.providerErrorCode, "");
  assert.equal(capturedError.status, 400);
});


test("booking Edge Function merges Google Calendar events with database availability", async () => {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const source = readFileSync(
    join(__dirname, "../supabase/functions/swayphics-bookings/index.ts"),
    "utf8",
  );

  assert.ok(source.includes("listGoogleCalendarBusyIntervals"));
  assert.ok(source.includes("const reserved = (bookings ?? [])"));
  assert.ok(source.includes(".concat(calendarIntervals)"));
  assert.ok(source.includes("GOOGLE_CALENDAR_CONFIG.configured"));
  assert.ok(source.includes("overlapsCalendarEvent"));
  assert.ok(source.includes("Calendar availability is temporarily unavailable"));
});

test("calendar retry action requires a valid Supabase user and active administrator", async () => {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const source = readFileSync(
    join(__dirname, "../supabase/functions/swayphics-bookings/index.ts"),
    "utf8",
  );

  assert.match(source, /service\.auth\.getUser\(\s*token,\s*\)/);
  assert.ok(source.includes('from("admin_users")'));
  assert.ok(source.includes('.eq("active", true)'));
  assert.ok(source.includes('body?.action === "retry-calendar-sync"'));
  assert.ok(source.includes('["confirmed", "cancelled"].includes(booking.status)'));
});

test("Google Calendar connection diagnostics are admin-only and read-only", () => {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const source = readFileSync(
    join(__dirname, "../supabase/functions/swayphics-bookings/index.ts"),
    "utf8",
  );

  const start = source.indexOf("async function checkCalendarConnection(");
  const end = source.indexOf("async function retryCalendarSync(", start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);

  assert.ok(handler.includes(String.raw`.replace(/^Bearer\s+/i, "")`));
  assert.match(handler, /service\.auth\.getUser\(\s*token,\s*\)/);
  assert.ok(handler.includes('from("admin_users")'));
  assert.ok(handler.includes('.eq("active", true)'));
  assert.ok(handler.includes('.in("role", ["owner", "team_member"])'));
  assert.ok(handler.includes('"GOOGLE_CALENDAR_CLIENT_ID"'));
  assert.ok(handler.includes('"GOOGLE_CALENDAR_CLIENT_SECRET"'));
  assert.ok(handler.includes('"GOOGLE_CALENDAR_REFRESH_TOKEN"'));
  assert.ok(handler.includes("listGoogleCalendarBusyIntervals"));
  assert.ok(handler.includes("googleErrorDiagnostics"));
  assert.ok(handler.includes("...diagnostics"));
  assert.ok(handler.includes("readOnly: true"));
  assert.ok(!handler.includes("createOrGetGoogleCalendarEvent"));
  assert.ok(!handler.includes("updateGoogleCalendarEvent"));
  assert.ok(!handler.includes("cancelGoogleCalendarEvent"));
  assert.ok(!handler.includes(".rpc("));

  assert.ok(source.includes('body?.action === "check-calendar-connection"'));
});

test("Admin Settings exposes the read-only Calendar connection check without credential inputs", () => {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const settings = readFileSync(
    join(__dirname, "../admin-dashboard/admin-settings-expanded.js"),
    "utf8",
  );

  assert.ok(settings.includes('["calendar", "Calendar integration"]'));
  assert.ok(settings.includes('data-action="check-calendar-connection"'));
  assert.ok(settings.includes('/functions/v1/swayphics-bookings'));
  assert.ok(settings.includes('action: "check-calendar-connection"'));
  assert.ok(settings.includes("booking-google-calendar-setup.md"));
  const dashboardHtml = readFileSync(
    join(__dirname, "../admin-dashboard/index.html"),
    "utf8",
  );
  assert.ok(dashboardHtml.includes("admin-settings-expanded.js?v=20261222-calendar-reconciliation-p2-1"));
  assert.ok(settings.includes("result.providerErrorCode"));
  assert.ok(settings.includes("result.httpStatus"));
  assert.ok(settings.includes("Google OAuth error: "));
  assert.ok(settings.includes("HTTP status: "));
  assert.ok(!settings.includes('name="GOOGLE_CALENDAR_CLIENT_SECRET"'));
  assert.ok(!settings.includes('name="GOOGLE_CALENDAR_REFRESH_TOKEN"'));
});

test("Google Calendar credentials never enter the public booking JavaScript", () => {
  const { readFileSync } = require("node:fs");
  const { join } = require("node:path");
  const browser = readFileSync(join(__dirname, "../book/booking.js"), "utf8");

  assert.ok(!browser.includes("GOOGLE_CALENDAR_CLIENT_ID"));
  assert.ok(!browser.includes("GOOGLE_CALENDAR_CLIENT_SECRET"));
  assert.ok(!browser.includes("GOOGLE_CALENDAR_REFRESH_TOKEN"));
  assert.ok(!browser.includes("googleapis.com/calendar"));
});


test("failed Meet generation is retried with a fresh conference request ID", async () => {
  const { createOrGetGoogleCalendarEvent, googleCalendarEventId } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000004",
    bookingReference: "SW-55667788",
    appointmentTitle: "Introductory Consultation",
    fullName: "Test Prospect",
    email: "prospect@example.invalid",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "google-meet",
  };

  const requests = [];
  const result = await createOrGetGoogleCalendarEvent({
    config,
    booking,
    sleep: async () => {},
    fetcher: async (url, init) => {
      const target = String(url);
      requests.push({ url: target, method: init.method, body: init.body });
      if (target.includes("oauth2.googleapis.com")) return tokenResponse();

      if (init.method === "POST") {
        return new Response(JSON.stringify({ error: { message: "Already exists" } }), { status: 409 });
      }

      if (init.method === "PATCH") {
        return new Response(JSON.stringify({
          id: await googleCalendarEventId(booking.id),
          htmlLink: "https://calendar.google.com/calendar/event?eid=meet-retry",
          conferenceData: {
            createRequest: { status: { statusCode: "pending" } },
          },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }

      const getCount = requests.filter((request) => request.method === "GET").length;
      if (getCount === 1) {
        return new Response(JSON.stringify({
          id: await googleCalendarEventId(booking.id),
          htmlLink: "https://calendar.google.com/calendar/event?eid=meet-retry",
          conferenceData: {
            createRequest: { status: { statusCode: "failure" } },
          },
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }

      return new Response(JSON.stringify({
        id: await googleCalendarEventId(booking.id),
        htmlLink: "https://calendar.google.com/calendar/event?eid=meet-retry",
        conferenceData: {
          createRequest: { status: { statusCode: "success" } },
          entryPoints: [{
            entryPointType: "video",
            uri: "https://meet.google.com/xyz-abcd-efg",
          }],
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });

  assert.deepEqual(
    requests.map((request) => request.method),
    ["POST", "POST", "GET", "PATCH", "GET"],
  );
  const createRequestId = JSON.parse(requests[1].body).conferenceData.createRequest.requestId;
  const retryBody = JSON.parse(requests[3].body);
  const retryRequestId = retryBody.conferenceData.createRequest.requestId;
  assert.notEqual(retryRequestId, createRequestId);
  assert.equal(
    retryBody.conferenceData.createRequest.conferenceSolutionKey.type,
    "hangoutsMeet",
  );
  assert.match(requests[3].url, /conferenceDataVersion=1/);
  assert.equal(result.meetUrl, "https://meet.google.com/xyz-abcd-efg");
});


test("calendar reconciliation classifies drift without making provider changes", async () => {
  const { classifyGoogleCalendarBookingEvent } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000010",
    booking_reference: "SW-12345678",
    status: "confirmed",
    starts_at: "2027-01-04T07:00:00.000Z",
    ends_at: "2027-01-04T07:30:00.000Z",
    calendar_event_id: null,
    calendar_sync_status: "failed",
  };
  const expectedEventId = "sv" + "a".repeat(64);
  const event = {
    id: expectedEventId,
    status: "confirmed",
    start: { dateTime: booking.starts_at },
    end: { dateTime: booking.ends_at },
    extendedProperties: {
      private: {
        swayphicsBookingId: booking.id,
        swayphicsBookingReference: booking.booking_reference,
      },
    },
  };

  assert.deepEqual(
    classifyGoogleCalendarBookingEvent({ booking, event: null, expectedEventId }),
    { kind: "missing_event", suggestedAction: "create_missing_confirmed_event" },
  );

  assert.deepEqual(
    classifyGoogleCalendarBookingEvent({
      booking: { ...booking, calendar_sync_status: "synced" },
      event: { ...event, start: { dateTime: "2027-01-04T08:00:00.000Z" } },
      expectedEventId,
    }),
    { kind: "event_out_of_sync", suggestedAction: "update_confirmed_calendar_event" },
  );

  assert.deepEqual(
    classifyGoogleCalendarBookingEvent({
      booking: { ...booking, status: "cancelled", calendar_event_id: expectedEventId },
      event,
      expectedEventId,
    }),
    { kind: "cancelled_booking_has_event", suggestedAction: "cancel_cancelled_booking_event" },
  );

  assert.deepEqual(
    classifyGoogleCalendarBookingEvent({
      booking: { ...booking, calendar_event_id: "sv" + "b".repeat(64) },
      event,
      expectedEventId,
    }),
    { kind: "event_id_conflict", suggestedAction: "manual_review" },
  );

  assert.deepEqual(
    classifyGoogleCalendarBookingEvent({
      booking,
      event: {
        ...event,
        extendedProperties: {
          private: {
            swayphicsBookingId: booking.id,
            swayphicsBookingReference: "SW-OTHER",
          },
        },
      },
      expectedEventId,
    }),
    { kind: "identity_conflict", suggestedAction: "manual_review" },
  );
});


test("approved Calendar update and deletion use the previewed ETag as an If-Match condition", async () => {
  const { updateGoogleCalendarEvent, cancelGoogleCalendarEvent } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000011",
    bookingReference: "SW-99887766",
    appointmentTitle: "Introductory Consultation",
    fullName: "Calendar Test",
    email: "calendar@example.invalid",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "phone-call",
  };
  const requests = [];
  const fetcher = async (url, init) => {
    if (String(url).includes("oauth2.googleapis.com")) return tokenResponse();
    requests.push({ url: String(url), method: init.method, headers: init.headers });
    if (init.method === "PATCH") {
      return new Response(JSON.stringify({
        id: "calendar-event-id",
        htmlLink: "https://calendar.google.com/calendar/event?eid=etag-test",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(null, { status: 204 });
  };

  await updateGoogleCalendarEvent({
    config,
    booking,
    eventId: "calendar-event-id",
    expectedEtag: '"preview-etag-1"',
    fetcher,
  });
  await cancelGoogleCalendarEvent({
    config,
    eventId: "calendar-event-id",
    expectedEtag: '"preview-etag-2"',
    fetcher,
  });

  assert.deepEqual(requests.map((request) => request.method), ["PATCH", "DELETE"]);
  assert.equal(requests[0].headers["If-Match"], '"preview-etag-1"');
  assert.equal(requests[1].headers["If-Match"], '"preview-etag-2"');
});

test("Calendar update rejects an event changed after the approval read", async () => {
  const { updateGoogleCalendarEvent } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000012",
    bookingReference: "SW-11223344",
    appointmentTitle: "Introductory Consultation",
    fullName: "Calendar Test",
    email: "calendar@example.invalid",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "phone-call",
  };

  await assert.rejects(
    updateGoogleCalendarEvent({
      config,
      booking,
      eventId: "calendar-event-id",
      expectedEtag: '"stale-etag"',
      fetcher: async (url) => {
        if (String(url).includes("oauth2.googleapis.com")) return tokenResponse();
        return new Response(JSON.stringify({
          error: { message: "Precondition Failed" },
        }), { status: 412, headers: { "Content-Type": "application/json" } });
      },
    }),
    (error) => error.status === 412,
  );
});


test("explicit reconciliation create rejects a concurrent normal booking retry", async () => {
  const { createOrGetGoogleCalendarEvent } = await loadCalendar();
  const booking = {
    id: "00000000-0000-4000-8000-000000000013",
    bookingReference: "SW-22334455",
    appointmentTitle: "Introductory Consultation",
    fullName: "Calendar Test",
    email: "calendar@example.invalid",
    startsAt: "2027-01-04T07:00:00.000Z",
    endsAt: "2027-01-04T07:30:00.000Z",
    discussionChannel: "phone-call",
  };
  const requests = [];
  await assert.rejects(
    createOrGetGoogleCalendarEvent({
      config,
      booking,
      failIfExists: true,
      fetcher: async (url, init) => {
        if (String(url).includes("oauth2.googleapis.com")) return tokenResponse();
        requests.push({ url: String(url), method: init.method });
        return new Response(JSON.stringify({
          error: { message: "The event already exists" },
        }), { status: 409, headers: { "Content-Type": "application/json" } });
      },
    }),
    (error) => error.code === "GOOGLE_CALENDAR_EVENT_ALREADY_EXISTS" &&
      error.status === 409,
  );
  assert.deepEqual(requests.map((request) => request.method), ["POST"]);
});
