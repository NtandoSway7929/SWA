const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3";
export const DEFAULT_GOOGLE_CALENDAR_ID =
  "fc435112a186c8fdeb781aef7cda6b493c961a8b10b753ee9758653f3cebca63@group.calendar.google.com";
export const SWAYPHICS_TIME_ZONE = "Africa/Johannesburg";

const SAFE_GOOGLE_OAUTH_ERRORS = new Set([
  "invalid_grant",
  "invalid_client",
  "deleted_client",
  "unauthorized_client",
  "unsupported_grant_type",
  "invalid_scope",
  "invalid_request",
  "admin_policy_enforced",
  "org_internal",
]);

export class GoogleCalendarError extends Error {
  constructor(code, status = 0, providerErrorCode = "") {
    super(code);
    this.name = "GoogleCalendarError";
    this.code = code;
    this.status = status;
    this.providerErrorCode = SAFE_GOOGLE_OAUTH_ERRORS.has(providerErrorCode)
      ? providerErrorCode
      : "";
  }
}

export function getGoogleCalendarConfiguration(values = {}) {
  const clientId = String(values.clientId || "").trim();
  const clientSecret = String(values.clientSecret || "").trim();
  const refreshToken = String(values.refreshToken || "").trim();
  const calendarId = String(values.calendarId || DEFAULT_GOOGLE_CALENDAR_ID)
    .trim();

  const supplied =
    [clientId, clientSecret, refreshToken].filter(Boolean).length;
  const configured = supplied === 3;

  return {
    configured,
    incomplete: supplied > 0 && !configured,
    clientId,
    clientSecret,
    refreshToken,
    calendarId,
  };
}

async function parseResponse(response, errorCode, options = {}) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new GoogleCalendarError(errorCode, response.status);
  }

  if (!response.ok) {
    const providerErrorCode = options.includeProviderError &&
        typeof payload?.error === "string"
      ? payload.error
      : "";
    throw new GoogleCalendarError(
      errorCode,
      response.status,
      providerErrorCode,
    );
  }
  return payload;
}

export async function getGoogleAccessToken({
  config,
  fetcher = fetch,
}) {
  if (!config?.configured) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_NOT_CONFIGURED");
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: config.refreshToken,
    grant_type: "refresh_token",
  });

  const response = await fetcher(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await parseResponse(
    response,
    "GOOGLE_CALENDAR_TOKEN_REFRESH_FAILED",
    { includeProviderError: true },
  );

  if (typeof payload.access_token !== "string" || !payload.access_token) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_TOKEN_RESPONSE_INVALID");
  }
  return payload.access_token;
}

function parseCalendarDate(value) {
  if (typeof value !== "string" || !value) return NaN;

  // Calendar all-day event end dates are exclusive. South Africa uses UTC+02:00.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return Date.parse(value + "T00:00:00+02:00");
  }
  return Date.parse(value);
}

function intervalFromEvent(event) {
  const startValue = event?.start?.dateTime || event?.start?.date;
  const endValue = event?.end?.dateTime || event?.end?.date;
  const start = parseCalendarDate(startValue);
  const end = parseCalendarDate(endValue);

  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return null;
  }
  return { start, end };
}

export async function listGoogleCalendarBusyIntervals({
  config,
  startTime,
  endTime,
  ignoreEventId = "",
  fetcher = fetch,
}) {
  if (!config?.configured) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_NOT_CONFIGURED");
  }

  const accessToken = await getGoogleAccessToken({ config, fetcher });
  const intervals = [];
  let pageToken = "";
  let pageCount = 0;

  do {
    const url = new URL(
      GOOGLE_CALENDAR_API + "/calendars/" +
        encodeURIComponent(config.calendarId) + "/events",
    );
    url.searchParams.set("timeMin", startTime);
    url.searchParams.set("timeMax", endTime);
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("showDeleted", "false");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "2500");
    url.searchParams.set(
      "fields",
      "nextPageToken,items(id,start,end,status,transparency)",
    );
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const response = await fetcher(url.toString(), {
      method: "GET",
      headers: { Authorization: "Bearer " + accessToken },
      signal: AbortSignal.timeout(10_000),
    });
    const payload = await parseResponse(
      response,
      "GOOGLE_CALENDAR_AVAILABILITY_FAILED",
    );

    for (const event of Array.isArray(payload.items) ? payload.items : []) {
      if (
        (ignoreEventId && event.id === ignoreEventId) ||
        event.status === "cancelled" || event.transparency === "transparent"
      ) continue;
      const interval = intervalFromEvent(event);
      if (interval) intervals.push(interval);
    }

    pageToken = String(payload.nextPageToken || "");
    pageCount += 1;
    if (pageToken && pageCount >= 5) {
      throw new GoogleCalendarError(
        "GOOGLE_CALENDAR_AVAILABILITY_TOO_MANY_EVENTS",
      );
    }
  } while (pageToken);

  return intervals;
}

async function sha256Hex(value) {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function googleCalendarEventId(bookingId) {
  const digest = await sha256Hex(
    "swayphics-calendar-booking:" + String(bookingId),
  );
  // Google Calendar event IDs permit lowercase letters a-v and digits 0-9.
  return "sv" + digest;
}

function buildEventDescription(booking) {
  const lines = [
    "Swayphics appointment",
    "Booking reference: " + booking.bookingReference,
    "Contact: " + booking.fullName,
    "Email: " + booking.email,
  ];

  if (booking.businessName) lines.push("Business: " + booking.businessName);
  if (booking.phone) lines.push("Phone: " + booking.phone);
  if (booking.discussionChannel) {
    const channelLabels = {
      "google-meet": "Google Meet",
      "whatsapp": "WhatsApp",
      "phone-call": "Phone call",
    };
    lines.push(
      "Preferred discussion channel: " +
        (channelLabels[booking.discussionChannel] || booking.discussionChannel),
    );
  }
  if (booking.notes) lines.push("", "Prospect notes:", booking.notes);
  return lines.join("\n");
}

export async function buildGoogleCalendarEvent(booking) {
  const eventId = await googleCalendarEventId(booking.id);
  const start = new Date(booking.startsAt);
  const end = new Date(booking.endsAt);

  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end.getTime() <= start.getTime()
  ) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_BOOKING_TIME_INVALID");
  }

  const event = {
    id: eventId,
    summary: "Swayphics | " + booking.appointmentTitle + " | " +
      booking.fullName,
    description: buildEventDescription(booking),
    start: {
      dateTime: start.toISOString(),
      timeZone: SWAYPHICS_TIME_ZONE,
    },
    end: {
      dateTime: end.toISOString(),
      timeZone: SWAYPHICS_TIME_ZONE,
    },
    visibility: "private",
    transparency: "opaque",
    reminders: {
      useDefault: false,
      overrides: [{ method: "popup", minutes: 15 }],
    },
    extendedProperties: {
      private: {
        swayphicsBookingId: String(booking.id),
        swayphicsBookingReference: String(booking.bookingReference),
      },
    },
  };

  if (booking.discussionChannel === "google-meet") {
    event.conferenceData = {
      createRequest: {
        requestId: "swayphics-" +
          String(booking.id).replaceAll("-", "") +
          "-v" +
          (Number.isInteger(booking.changeVersion) ? booking.changeVersion : 0),
        conferenceSolutionKey: { type: "hangoutsMeet" },
      },
    };
  }

  return event;
}

function eventResult(event) {
  const videoEntry = Array.isArray(event?.conferenceData?.entryPoints)
    ? event.conferenceData.entryPoints.find((entry) =>
      entry.entryPointType === "video"
    )
    : null;

  return {
    id: event?.id || "",
    htmlLink: event?.htmlLink || "",
    meetUrl: event?.hangoutLink || videoEntry?.uri || "",
    conferenceStatus:
      event?.conferenceData?.createRequest?.status?.statusCode ||
      event?.conferenceData?.createRequest?.status ||
      "",
  };
}

async function readCalendarEvent({
  config,
  accessToken,
  eventId,
  fetcher,
}) {
  const url = GOOGLE_CALENDAR_API + "/calendars/" +
    encodeURIComponent(config.calendarId) + "/events/" +
    encodeURIComponent(eventId);
  const response = await fetcher(url, {
    method: "GET",
    headers: { Authorization: "Bearer " + accessToken },
    signal: AbortSignal.timeout(10_000),
  });
  return parseResponse(response, "GOOGLE_CALENDAR_EVENT_READ_FAILED");
}

export function classifyGoogleCalendarBookingEvent({
  booking,
  event,
  expectedEventId,
}) {
  if (
    booking.calendar_event_id &&
    booking.calendar_event_id !== expectedEventId
  ) {
    return {
      kind: "event_id_conflict",
      suggestedAction: "manual_review",
    };
  }

  if (!event) {
    return booking.status === "confirmed"
      ? {
        kind: "missing_event",
        suggestedAction: "create_missing_confirmed_event",
      }
      : null;
  }

  const privateProperties = event?.extendedProperties?.private || {};
  if (
    event.id !== expectedEventId ||
    privateProperties.swayphicsBookingId !== String(booking.id) ||
    privateProperties.swayphicsBookingReference !==
      String(booking.booking_reference)
  ) {
    return {
      kind: "identity_conflict",
      suggestedAction: "manual_review",
    };
  }

  if (booking.status === "cancelled") {
    return event.status === "cancelled" ? null : {
      kind: "cancelled_booking_has_event",
      suggestedAction: "cancel_cancelled_booking_event",
    };
  }

  if (booking.status !== "confirmed") return null;

  if (event.status === "cancelled") {
    return {
      kind: "confirmed_booking_event_cancelled",
      suggestedAction: "manual_review",
    };
  }

  const actualStart = parseCalendarDate(
    event?.start?.dateTime || event?.start?.date,
  );
  const actualEnd = parseCalendarDate(
    event?.end?.dateTime || event?.end?.date,
  );
  const expectedStart = Date.parse(booking.starts_at);
  const expectedEnd = Date.parse(booking.ends_at);

  if (
    !Number.isFinite(expectedStart) ||
    !Number.isFinite(expectedEnd) ||
    actualStart !== expectedStart ||
    actualEnd !== expectedEnd ||
    event.status !== "confirmed"
  ) {
    return {
      kind: "event_out_of_sync",
      suggestedAction: "update_confirmed_calendar_event",
    };
  }

  if (
    booking.calendar_sync_status !== "synced" ||
    booking.calendar_event_id !== expectedEventId
  ) {
    return {
      kind: "sync_metadata_stale",
      suggestedAction: "repair_booking_sync_metadata",
    };
  }

  return null;
}

export async function createOrGetGoogleCalendarEvent({
  config,
  booking,
  failIfExists = false,
  fetcher = fetch,
  sleep = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
}) {
  if (!config?.configured) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_NOT_CONFIGURED");
  }

  const event = await buildGoogleCalendarEvent(booking);
  const accessToken = await getGoogleAccessToken({ config, fetcher });
  const url = new URL(
    GOOGLE_CALENDAR_API + "/calendars/" +
      encodeURIComponent(config.calendarId) + "/events",
  );
  url.searchParams.set("conferenceDataVersion", "1");

  const response = await fetcher(url.toString(), {
    method: "POST",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(10_000),
  });

  let savedEvent;
  if (response.status === 409 && failIfExists) {
    throw new GoogleCalendarError(
      "GOOGLE_CALENDAR_EVENT_ALREADY_EXISTS",
      response.status,
    );
  }

  if (response.status === 409) {
    savedEvent = await readCalendarEvent({
      config,
      accessToken,
      eventId: event.id,
      fetcher,
    });
  } else {
    savedEvent = await parseResponse(
      response,
      "GOOGLE_CALENDAR_EVENT_CREATE_FAILED",
    );
  }

  let result = eventResult(savedEvent);

  if (
    booking.discussionChannel === "google-meet" &&
    !result.meetUrl &&
    result.conferenceStatus === "failure"
  ) {
    const retryUrl = new URL(
      GOOGLE_CALENDAR_API + "/calendars/" +
        encodeURIComponent(config.calendarId) + "/events/" +
        encodeURIComponent(event.id),
    );
    retryUrl.searchParams.set("conferenceDataVersion", "1");
    const retryResponse = await fetcher(retryUrl.toString(), {
      method: "PATCH",
      headers: {
        Authorization: "Bearer " + accessToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        conferenceData: {
          createRequest: {
            requestId: "swayphics-" + globalThis.crypto.randomUUID(),
            conferenceSolutionKey: { type: "hangoutsMeet" },
          },
        },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    savedEvent = await parseResponse(
      retryResponse,
      "GOOGLE_MEET_RETRY_FAILED",
    );
    result = eventResult(savedEvent);
  }

  if (booking.discussionChannel === "google-meet" && !result.meetUrl) {
    for (let attempt = 0; attempt < 3 && !result.meetUrl; attempt += 1) {
      if (
        result.conferenceStatus !== "pending" &&
        result.conferenceStatus !== "failure"
      ) {
        break;
      }
      await sleep(350 * (attempt + 1));
      savedEvent = await readCalendarEvent({
        config,
        accessToken,
        eventId: event.id,
        fetcher,
      });
      result = eventResult(savedEvent);
    }
  }

  if (!result.id || !result.htmlLink) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_EVENT_RESPONSE_INVALID");
  }
  return result;
}

export async function updateGoogleCalendarEvent({
  config,
  booking,
  eventId,
  expectedEtag = "",
  fetcher = fetch,
  sleep = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
}) {
  if (!config?.configured) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_NOT_CONFIGURED");
  }
  if (!eventId) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_EVENT_ID_REQUIRED");
  }

  const accessToken = await getGoogleAccessToken({ config, fetcher });
  const event = await buildGoogleCalendarEvent(booking);
  delete event.id;

  const url = new URL(
    GOOGLE_CALENDAR_API + "/calendars/" +
      encodeURIComponent(config.calendarId) + "/events/" +
      encodeURIComponent(eventId),
  );
  url.searchParams.set("conferenceDataVersion", "1");

  const response = await fetcher(url.toString(), {
    method: "PATCH",
    headers: {
      Authorization: "Bearer " + accessToken,
      "Content-Type": "application/json",
      ...(expectedEtag ? { "If-Match": expectedEtag } : {}),
    },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(10_000),
  });
  let savedEvent = await parseResponse(
    response,
    "GOOGLE_CALENDAR_EVENT_UPDATE_FAILED",
  );
  let result = eventResult(savedEvent);

  if (
    booking.discussionChannel === "google-meet" &&
    !result.meetUrl
  ) {
    for (let attempt = 0; attempt < 3 && !result.meetUrl; attempt += 1) {
      if (
        result.conferenceStatus !== "pending" &&
        result.conferenceStatus !== "failure"
      ) {
        break;
      }
      await sleep(350 * (attempt + 1));
      savedEvent = await readCalendarEvent({
        config,
        accessToken,
        eventId,
        fetcher,
      });
      result = eventResult(savedEvent);
    }
  }

  if (!result.id || !result.htmlLink) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_EVENT_RESPONSE_INVALID");
  }
  return result;
}

export async function cancelGoogleCalendarEvent({
  config,
  eventId,
  expectedEtag = "",
  fetcher = fetch,
}) {
  if (!config?.configured) {
    throw new GoogleCalendarError("GOOGLE_CALENDAR_NOT_CONFIGURED");
  }
  if (!eventId) return { cancelled: true, alreadyMissing: true };

  const accessToken = await getGoogleAccessToken({ config, fetcher });
  const url = GOOGLE_CALENDAR_API + "/calendars/" +
    encodeURIComponent(config.calendarId) + "/events/" +
    encodeURIComponent(eventId);
  const response = await fetcher(url, {
    method: "DELETE",
    headers: {
      Authorization: "Bearer " + accessToken,
      ...(expectedEtag ? { "If-Match": expectedEtag } : {}),
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 404 || response.status === 410) {
    return { cancelled: true, alreadyMissing: true };
  }
  if (!response.ok) {
    throw new GoogleCalendarError(
      "GOOGLE_CALENDAR_EVENT_DELETE_FAILED",
      response.status,
    );
  }
  return { cancelled: true, alreadyMissing: false };
}
