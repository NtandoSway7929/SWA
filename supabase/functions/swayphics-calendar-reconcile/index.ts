import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import {
  cancelGoogleCalendarEvent,
  classifyGoogleCalendarBookingEvent,
  createOrGetGoogleCalendarEvent,
  getGoogleAccessToken,
  getGoogleCalendarConfiguration,
  googleCalendarEventId,
  updateGoogleCalendarEvent,
} from "../_shared/google-calendar.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CALENDAR_CONFIG = getGoogleCalendarConfiguration({
  clientId: Deno.env.get("GOOGLE_CALENDAR_CLIENT_ID"),
  clientSecret: Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET"),
  refreshToken: Deno.env.get("GOOGLE_CALENDAR_REFRESH_TOKEN"),
  calendarId: Deno.env.get("GOOGLE_CALENDAR_ID"),
});
const GOOGLE_API = "https://www.googleapis.com/calendar/v3";
const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za",
  "https://booking.swayphics.co.za",
  "https://admin.swayphics.co.za",
]);
const MAX_BODY_BYTES = 12 * 1024;
const MAX_BOOKINGS = 250;
const WINDOW_PAST_DAYS = 30;
const WINDOW_FUTURE_DAYS = 180;

type ServiceClient = ReturnType<typeof createServiceClient>;
type BookingRow = Record<string, any>;
type CalendarEvent = Record<string, any>;

function createServiceClient() {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error("CALENDAR_RECONCILIATION_CONFIGURATION_MISSING");
  }
  return createClient<any>(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function corsHeaders(origin = "") {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function json(
  body: Record<string, unknown>,
  status = 200,
  origin = "",
) {
  return Response.json(body, {
    status,
    headers: {
      ...corsHeaders(origin),
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function cleanText(value: unknown, maxLength = 160) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function safeErrorCode(error: unknown, fallback: string) {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as Record<string, unknown>).code;
    if (typeof code === "string" && /^[A-Z0-9_]{1,80}$/.test(code)) {
      return code;
    }
  }
  return fallback;
}

async function requireActiveAdmin(
  request: Request,
  service: ServiceClient,
) {
  const token = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!token || token.length < 100) {
    return {
      userId: "",
      status: 401,
      error: "Administrator authentication is required.",
    };
  }

  const { data: userData, error: userError } = await service.auth.getUser(
    token,
  );
  if (userError || !userData.user) {
    return {
      userId: "",
      status: 401,
      error: "Administrator authentication is required.",
    };
  }

  const { data: admin, error: adminError } = await service
    .from("admin_users")
    .select("user_id,role")
    .eq("user_id", userData.user.id)
    .eq("active", true)
    .in("role", ["owner", "team_member"])
    .maybeSingle();

  if (adminError || !admin) {
    return {
      userId: "",
      status: 403,
      error: "An active Swayphics administrator account is required.",
    };
  }

  return { userId: userData.user.id, status: 200, error: "" };
}

function timeValue(value: unknown) {
  if (typeof value !== "string" || !value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function listManagedEvents(
  accessToken: string,
  start: string,
  end: string,
) {
  const events: CalendarEvent[] = [];
  let pageToken = "";
  let pageCount = 0;

  do {
    const url = new URL(
      GOOGLE_API + "/calendars/" +
        encodeURIComponent(CALENDAR_CONFIG.calendarId) + "/events",
    );
    url.searchParams.set("timeMin", start);
    url.searchParams.set("timeMax", end);
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("showDeleted", "true");
    url.searchParams.set("orderBy", "startTime");
    url.searchParams.set("maxResults", "2500");
    url.searchParams.set(
      "fields",
      "nextPageToken,items(id,status,start,end,updated,etag,extendedProperties(private))",
    );
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: { Authorization: "Bearer " + accessToken },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      throw Object.assign(
        new Error("GOOGLE_CALENDAR_EVENT_LIST_FAILED"),
        { code: "GOOGLE_CALENDAR_EVENT_LIST_FAILED" },
      );
    }

    const payload = await response.json();
    if (Array.isArray(payload.items)) events.push(...payload.items);
    pageToken = String(payload.nextPageToken ?? "");
    pageCount += 1;

    if (pageToken && pageCount >= 5) {
      throw Object.assign(
        new Error("GOOGLE_CALENDAR_RECONCILIATION_WINDOW_TOO_LARGE"),
        { code: "GOOGLE_CALENDAR_RECONCILIATION_WINDOW_TOO_LARGE" },
      );
    }
  } while (pageToken);

  return events;
}

async function readManagedEvent(
  accessToken: string,
  eventId: string,
): Promise<CalendarEvent | null> {
  const url = GOOGLE_API + "/calendars/" +
    encodeURIComponent(CALENDAR_CONFIG.calendarId) + "/events/" +
    encodeURIComponent(eventId);
  const response = await fetch(url, {
    method: "GET",
    headers: { Authorization: "Bearer " + accessToken },
    signal: AbortSignal.timeout(12_000),
  });

  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) {
    throw Object.assign(
      new Error("GOOGLE_CALENDAR_EVENT_READ_FAILED"),
      { code: "GOOGLE_CALENDAR_EVENT_READ_FAILED" },
    );
  }
  return await response.json();
}

function eventMeetUrl(event: CalendarEvent | null) {
  if (!event) return "";
  if (typeof event.hangoutLink === "string") return event.hangoutLink;
  const entryPoints = Array.isArray(event.conferenceData?.entryPoints)
    ? event.conferenceData.entryPoints
    : [];
  const video = entryPoints.find((entry: Record<string, unknown>) =>
    entry.entryPointType === "video" && typeof entry.uri === "string"
  );
  return video?.uri || "";
}

function replaceEnquiryCalendarSection(
  currentMessage: string,
  lines: string[],
) {
  const headings = ["Google Calendar sync:", "Booking lifecycle:"];
  const heading = "Google Calendar sync:";
  const marker = "\\n\\n" + heading;
  const start = currentMessage.indexOf(marker);
  if (start < 0) {
    return currentMessage.trimEnd() + "\\n\\n" + lines.join("\\n");
  }

  let end = currentMessage.length;
  for (const candidate of headings) {
    const next = currentMessage.indexOf(
      "\\n\\n" + candidate,
      start + marker.length,
    );
    if (next >= 0 && next < end) end = next;
  }

  const before = currentMessage.slice(0, start).trimEnd();
  const after = currentMessage.slice(end).replace(/^\\n+/, "");
  return [before, lines.join("\\n"), after].filter(Boolean).join("\\n\\n");
}

async function writeCalendarDetailsToEnquiry(
  service: ServiceClient,
  booking: { bookingReference: string; email: string },
  state: "synced" | "failed",
  eventUrl = "",
  meetUrl = "",
) {
  try {
    const { data: enquiry, error } = await service
      .from("website_enquiries")
      .select("source,email,message")
      .eq("source", "Website booking")
      .eq("email", booking.email)
      .like("message", "%Reference: " + booking.bookingReference + "%")
      .maybeSingle();

    if (error || !enquiry) {
      console.error(
        "Swayphics reconciliation could not find the related admin enquiry.",
      );
      return;
    }

    const currentMessage = String(enquiry.message ?? "");
    const lines = [
      "Google Calendar sync: " +
      (state === "synced"
        ? "Synced"
        : "Needs attention. An administrator can retry the sync."),
    ];
    if (eventUrl) lines.push("Calendar event: " + eventUrl);
    if (meetUrl) lines.push("Google Meet: " + meetUrl);
    const updatedMessage = replaceEnquiryCalendarSection(
      currentMessage,
      lines,
    );

    const { error: updateError } = await service
      .from("website_enquiries")
      .update({ message: updatedMessage })
      .eq("source", "Website booking")
      .eq("email", booking.email)
      .eq("message", currentMessage);

    if (updateError) {
      console.error(
        "Swayphics reconciliation enquiry mirror could not be updated.",
      );
    }
  } catch {
    console.error(
      "Swayphics reconciliation enquiry mirror update could not be completed.",
    );
  }
}

function buildCalendarBooking(booking: BookingRow) {
  const titles: Record<string, string> = {
    "introductory-consultation": "Introductory Consultation",
    "brand-design-consultation": "Brand & Design Consultation",
    "website-digital-consultation": "Website & Digital Consultation",
    "general-project-consultation": "General Project Consultation",
  };
  const appointmentTitle = titles[booking.appointment_type];
  if (!appointmentTitle) {
    throw Object.assign(
      new Error("BOOKING_APPOINTMENT_TYPE_UNSUPPORTED"),
      { code: "BOOKING_APPOINTMENT_TYPE_UNSUPPORTED" },
    );
  }

  return {
    id: String(booking.id),
    bookingReference: String(booking.booking_reference),
    appointmentTitle,
    fullName: String(booking.full_name ?? ""),
    businessName: booking.business_name ?? "",
    email: String(booking.email ?? ""),
    phone: booking.phone ?? "",
    notes: booking.notes ?? "",
    startsAt: String(booking.starts_at),
    endsAt: String(booking.ends_at),
    discussionChannel: String(booking.discussion_channel ?? ""),
    changeVersion: Number.isInteger(booking.change_version)
      ? booking.change_version
      : 0,
  };
}

async function updateRunStatus(
  service: ServiceClient,
  runId: string,
) {
  const { data: items, error } = await service
    .from("swayphics_calendar_reconciliation_items")
    .select("action_status")
    .eq("run_id", runId);

  if (error) return;
  const statuses = (items ?? []).map((item: Record<string, unknown>) =>
    String(item.action_status)
  );
  const hasOpen = statuses.some((status: string) =>
    status === "approval_required" || status === "manual_review" ||
    status === "applying"
  );
  const hasFailure = statuses.some((status: string) =>
    status === "failed" || status === "stale"
  );
  const status = hasFailure
    ? "partial"
    : hasOpen
    ? "review_required"
    : "completed";

  await service
    .from("swayphics_calendar_reconciliation_runs")
    .update({
      status,
      completed_at: hasOpen ? null : new Date().toISOString(),
    })
    .eq("id", runId);
}

async function previewReconciliation(
  service: ServiceClient,
  userId: string,
  origin: string,
) {
  if (!CALENDAR_CONFIG.configured) {
    return json(
      {
        ok: false,
        error: CALENDAR_CONFIG.incomplete
          ? "Google Calendar credentials are incomplete."
          : "Google Calendar is not configured.",
      },
      409,
      origin,
    );
  }

  const now = new Date();
  const start = new Date(
    now.getTime() - WINDOW_PAST_DAYS * 86_400_000,
  ).toISOString();
  const end = new Date(
    now.getTime() + WINDOW_FUTURE_DAYS * 86_400_000,
  ).toISOString();

  const { data: bookings, error: bookingError } = await service
    .from("swayphics_bookings")
    .select(
      "id,booking_reference,appointment_type,starts_at,ends_at,status,discussion_channel,calendar_sync_status,calendar_event_id,change_version",
    )
    .in("status", ["confirmed", "cancelled"])
    .gte("starts_at", start)
    .lte("starts_at", end)
    .order("starts_at", { ascending: true })
    .limit(MAX_BOOKINGS + 1);

  if (bookingError) {
    return json(
      {
        ok: false,
        error: "Booking reconciliation inventory could not be loaded.",
      },
      503,
      origin,
    );
  }

  if ((bookings ?? []).length > MAX_BOOKINGS) {
    return json(
      {
        ok: false,
        error:
          "The reconciliation window exceeds the safe scan limit. No changes were made; narrow the scan window before retrying.",
        scanLimit: MAX_BOOKINGS,
      },
      413,
      origin,
    );
  }

  try {
    const accessToken = await getGoogleAccessToken({
      config: CALENDAR_CONFIG,
    });
    const events = await listManagedEvents(accessToken, start, end);
    const byBooking = new Map<string, CalendarEvent[]>();
    const byEventId = new Map<string, CalendarEvent>();

    for (const event of events) {
      if (typeof event.id === "string") byEventId.set(event.id, event);
      const bookingId = cleanText(
        event?.extendedProperties?.private?.swayphicsBookingId,
        64,
      );
      if (!bookingId) continue;
      const matches = byBooking.get(bookingId) ?? [];
      matches.push(event);
      byBooking.set(bookingId, matches);
    }

    const candidates: Array<Record<string, unknown>> = [];
    for (const booking of bookings ?? []) {
      const matches = byBooking.get(String(booking.id)) ?? [];
      const expectedEventId = await googleCalendarEventId(booking.id);

      if (matches.length > 1) {
        candidates.push({
          booking,
          expectedEventId,
          eventUpdatedAt: null,
          kind: "duplicate_events",
          suggestedAction: "manual_review",
        });
        continue;
      }

      const event = matches[0] ?? byEventId.get(expectedEventId) ?? null;
      const classification = classifyGoogleCalendarBookingEvent({
        booking,
        event,
        expectedEventId,
      });

      if (!classification) continue;
      candidates.push({
        booking,
        expectedEventId,
        eventUpdatedAt: event?.updated ?? null,
        eventEtag: event?.etag ?? null,
        kind: classification.kind,
        suggestedAction: classification.suggestedAction,
      });
    }

    const { data: run, error: runError } = await service
      .from("swayphics_calendar_reconciliation_runs")
      .insert({
        initiated_by: userId,
        status: candidates.length ? "review_required" : "no_drift",
        records_scanned: (bookings ?? []).length,
        findings_count: candidates.length,
        completed_at: candidates.length ? null : new Date().toISOString(),
      })
      .select("id")
      .single();

    if (runError || !run) {
      return json(
        {
          ok: false,
          error: "The reconciliation preview could not be recorded.",
        },
        503,
        origin,
      );
    }

    let savedItems: Record<string, any>[] = [];
    if (candidates.length) {
      const rows = candidates.map((candidate) => {
        const booking = candidate.booking as BookingRow;
        const manual = candidate.suggestedAction === "manual_review";
        return {
          run_id: run.id,
          booking_id: booking.id,
          booking_reference: booking.booking_reference,
          finding_kind: candidate.kind,
          suggested_action: candidate.suggestedAction,
          expected_booking_status: booking.status,
          expected_change_version: booking.change_version ?? 0,
          expected_stored_event_id: booking.calendar_event_id,
          target_event_id: candidate.expectedEventId,
          expected_event_updated_at: candidate.eventUpdatedAt,
          expected_event_etag: candidate.eventEtag,
          action_status: manual ? "manual_review" : "approval_required",
        };
      });

      const { data, error } = await service
        .from("swayphics_calendar_reconciliation_items")
        .insert(rows)
        .select(
          "id,booking_id,booking_reference,finding_kind,suggested_action,expected_booking_status,expected_event_updated_at,action_status",
        );

      if (error) {
        await service
          .from("swayphics_calendar_reconciliation_runs")
          .update({ status: "failed", completed_at: new Date().toISOString() })
          .eq("id", run.id);
        return json(
          {
            ok: false,
            error: "The reconciliation findings could not be recorded.",
          },
          503,
          origin,
        );
      }
      savedItems = data ?? [];
    }

    const findings = savedItems.map((item) => ({
      itemId: item.id,
      bookingId: item.booking_id,
      bookingReference: item.booking_reference,
      bookingStatus: item.expected_booking_status,
      appointmentType: candidates.find((candidate) =>
        (candidate.booking as BookingRow).id === item.booking_id
      )?.booking && (candidates.find((candidate) =>
        (candidate.booking as BookingRow).id === item.booking_id
      )?.booking as BookingRow).appointment_type,
      startsAt: (candidates.find((candidate) =>
        (candidate.booking as BookingRow).id === item.booking_id
      )?.booking as BookingRow | undefined)?.starts_at,
      kind: item.finding_kind,
      suggestedAction: item.suggested_action,
      approvalRequired: item.action_status === "approval_required",
      eventUpdatedAt: item.expected_event_updated_at,
    }));

    return json(
      {
        ok: true,
        runId: run.id,
        readOnly: true,
        calendarMutationsPerformed: 0,
        recordsScanned: (bookings ?? []).length,
        managedEventsScanned: events.length,
        findingsCount: findings.length,
        findings,
        window: { start, end, timeZone: "Africa/Johannesburg" },
        note:
          "This is a preview only. No Calendar events or bookings were changed. Every proposed Calendar change requires a separate typed administrator approval.",
      },
      200,
      origin,
    );
  } catch (error) {
    const code = safeErrorCode(
      error,
      "GOOGLE_CALENDAR_RECONCILIATION_SCAN_FAILED",
    );
    console.error("Swayphics Calendar reconciliation preview failed:", code);
    return json(
      {
        ok: false,
        error:
          "Google Calendar reconciliation could not be completed. No Calendar events were changed.",
        diagnosticCode: code,
      },
      503,
      origin,
    );
  }
}

async function markItem(
  service: ServiceClient,
  itemId: string,
  status: "stale" | "failed",
  resultCode: string,
) {
  await service
    .from("swayphics_calendar_reconciliation_items")
    .update({
      action_status: status,
      result_code: resultCode,
      applied_at: new Date().toISOString(),
    })
    .eq("id", itemId)
    .eq("action_status", "applying");
}

async function approveAndApply(
  request: Request,
  body: Record<string, unknown>,
  service: ServiceClient,
  userId: string,
  origin: string,
) {
  if (!CALENDAR_CONFIG.configured) {
    return json(
      { ok: false, error: "Google Calendar is not configured." },
      409,
      origin,
    );
  }

  const runId = cleanText(body.runId, 64);
  const itemId = cleanText(body.itemId, 64);
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(runId) || !uuidPattern.test(itemId)) {
    return json(
      { ok: false, error: "Choose a valid reconciliation finding." },
      400,
      origin,
    );
  }

  const { data: item, error: itemError } = await service
    .from("swayphics_calendar_reconciliation_items")
    .select("*")
    .eq("id", itemId)
    .eq("run_id", runId)
    .maybeSingle();

  if (itemError || !item) {
    return json(
      { ok: false, error: "The reconciliation finding could not be found." },
      404,
      origin,
    );
  }
  if (item.action_status !== "approval_required") {
    return json(
      {
        ok: false,
        error: item.action_status === "manual_review"
          ? "This finding requires manual investigation and cannot be reconciled automatically."
          : "This finding has already been actioned or is no longer awaiting approval.",
      },
      409,
      origin,
    );
  }

  const itemCreatedAt = Date.parse(String(item.created_at ?? ""));
  if (
    !Number.isFinite(itemCreatedAt) ||
    Date.now() - itemCreatedAt > 24 * 60 * 60 * 1000
  ) {
    await service
      .from("swayphics_calendar_reconciliation_items")
      .update({
        action_status: "stale",
        result_code: "RECONCILIATION_APPROVAL_EXPIRED",
        applied_at: new Date().toISOString(),
      })
      .eq("id", itemId)
      .eq("action_status", "approval_required");
    await updateRunStatus(service, runId);
    return json(
      {
        ok: false,
        error:
          "This approval has expired. Run a fresh reconciliation scan before approving a Calendar change.",
      },
      409,
      origin,
    );
  }

  const requiredPhrase = "APPLY " + String(item.booking_reference);
  if (
    body.approved !== true ||
    cleanText(body.confirmationText, 100) !== requiredPhrase
  ) {
    return json(
      {
        ok: false,
        error:
          "Explicit approval is required. Enter the exact approval phrase shown in the Admin dashboard.",
      },
      400,
      origin,
    );
  }

  const { data: claimed, error: claimError } = await service
    .from("swayphics_calendar_reconciliation_items")
    .update({
      action_status: "applying",
      approved_by: userId,
      approved_at: new Date().toISOString(),
    })
    .eq("id", itemId)
    .eq("action_status", "approval_required")
    .select("*")
    .maybeSingle();

  if (claimError || !claimed) {
    return json(
      {
        ok: false,
        error: "This finding has already been approved or is being processed.",
      },
      409,
      origin,
    );
  }

  const { data: booking, error: bookingError } = await service
    .from("swayphics_bookings")
    .select(
      "id,booking_reference,appointment_type,full_name,business_name,email,phone,notes,starts_at,ends_at,status,discussion_channel,calendar_sync_status,calendar_event_id,google_meet_url,change_version",
    )
    .eq("id", claimed.booking_id)
    .maybeSingle();

  if (
    bookingError || !booking ||
    booking.status !== claimed.expected_booking_status ||
    Number(booking.change_version ?? 0) !==
      Number(claimed.expected_change_version) ||
    (booking.calendar_event_id ?? null) !==
      (claimed.expected_stored_event_id ?? null)
  ) {
    await markItem(service, itemId, "stale", "BOOKING_CHANGED_AFTER_PREVIEW");
    await updateRunStatus(service, runId);
    return json(
      {
        ok: false,
        error:
          "The booking changed after this preview. Run a new reconciliation scan before approving another action.",
      },
      409,
      origin,
    );
  }

  try {
    const accessToken = await getGoogleAccessToken({
      config: CALENDAR_CONFIG,
    });
    const currentEvent = await readManagedEvent(
      accessToken,
      String(claimed.target_event_id),
    );
    const currentUpdatedAt = currentEvent?.updated ?? null;
    const currentEtag = currentEvent?.etag ?? null;
    const previewEtag = claimed.expected_event_etag ?? null;
    if (currentEtag !== previewEtag) {
      await markItem(
        service,
        itemId,
        "stale",
        "CALENDAR_EVENT_ETAG_CHANGED_AFTER_PREVIEW",
      );
      await updateRunStatus(service, runId);
      return json(
        {
          ok: false,
          error:
            "The Calendar event changed after this preview. Run a new reconciliation scan before approving another action.",
        },
        409,
        origin,
      );
    }
    const previewUpdatedAt = claimed.expected_event_updated_at ?? null;
    const timestampsMatch =
      currentUpdatedAt === null || previewUpdatedAt === null
        ? currentUpdatedAt === previewUpdatedAt
        : Date.parse(currentUpdatedAt) === Date.parse(previewUpdatedAt);
    if (!timestampsMatch) {
      await markItem(
        service,
        itemId,
        "stale",
        "CALENDAR_EVENT_CHANGED_AFTER_PREVIEW",
      );
      await updateRunStatus(service, runId);
      return json(
        {
          ok: false,
          error:
            "The Calendar event changed after this preview. Run a new reconciliation scan before approving another action.",
        },
        409,
        origin,
      );
    }

    const currentFinding = classifyGoogleCalendarBookingEvent({
      booking,
      event: currentEvent,
      expectedEventId: String(claimed.target_event_id),
    });
    if (!currentFinding || currentFinding.kind !== claimed.finding_kind) {
      await markItem(
        service,
        itemId,
        "stale",
        "CALENDAR_DRIFT_NO_LONGER_MATCHES_PREVIEW",
      );
      await updateRunStatus(service, runId);
      return json(
        {
          ok: false,
          error:
            "The Calendar state no longer matches this finding. Run a new reconciliation scan.",
        },
        409,
        origin,
      );
    }

    const calendarBooking = buildCalendarBooking(booking);
    let calendarResult: Record<string, any> = {};
    let calendarMutationPerformed = false;

    switch (claimed.suggested_action) {
      case "create_missing_confirmed_event":
        if (booking.status !== "confirmed" || currentEvent) {
          throw Object.assign(
            new Error("RECONCILIATION_ACTION_STATE_INVALID"),
            {
              code: "RECONCILIATION_ACTION_STATE_INVALID",
            },
          );
        }
        calendarResult = await createOrGetGoogleCalendarEvent({
          config: CALENDAR_CONFIG,
          booking: calendarBooking,
          failIfExists: true,
        });
        calendarMutationPerformed = true;
        break;
      case "update_confirmed_calendar_event":
        if (booking.status !== "confirmed" || !currentEvent) {
          throw Object.assign(
            new Error("RECONCILIATION_ACTION_STATE_INVALID"),
            {
              code: "RECONCILIATION_ACTION_STATE_INVALID",
            },
          );
        }
        calendarResult = await updateGoogleCalendarEvent({
          config: CALENDAR_CONFIG,
          booking: calendarBooking,
          eventId: String(claimed.target_event_id),
          expectedEtag: String(currentEtag),
        });
        calendarMutationPerformed = true;
        break;
      case "cancel_cancelled_booking_event":
        if (booking.status !== "cancelled" || !currentEvent) {
          throw Object.assign(
            new Error("RECONCILIATION_ACTION_STATE_INVALID"),
            {
              code: "RECONCILIATION_ACTION_STATE_INVALID",
            },
          );
        }
        calendarResult = await cancelGoogleCalendarEvent({
          config: CALENDAR_CONFIG,
          eventId: String(claimed.target_event_id),
          expectedEtag: String(currentEtag),
        });
        calendarMutationPerformed = true;
        break;
      case "repair_booking_sync_metadata":
        if (!currentEvent || booking.status !== "confirmed") {
          throw Object.assign(
            new Error("RECONCILIATION_ACTION_STATE_INVALID"),
            {
              code: "RECONCILIATION_ACTION_STATE_INVALID",
            },
          );
        }
        calendarResult = {
          id: currentEvent.id,
          htmlLink: currentEvent.htmlLink || "",
          meetUrl: eventMeetUrl(currentEvent),
        };
        break;
      default:
        throw Object.assign(new Error("RECONCILIATION_ACTION_NOT_ALLOWED"), {
          code: "RECONCILIATION_ACTION_NOT_ALLOWED",
        });
    }

    const verifiedEvent = await readManagedEvent(
      accessToken,
      String(claimed.target_event_id),
    );
    if (
      claimed.suggested_action === "create_missing_confirmed_event" ||
      claimed.suggested_action === "update_confirmed_calendar_event"
    ) {
      const verifiedFinding = classifyGoogleCalendarBookingEvent({
        booking,
        event: verifiedEvent,
        expectedEventId: String(claimed.target_event_id),
      });
      if (
        !verifiedEvent ||
        (verifiedFinding && verifiedFinding.kind !== "sync_metadata_stale")
      ) {
        throw Object.assign(
          new Error("CALENDAR_EVENT_POST_WRITE_VERIFICATION_FAILED"),
          { code: "CALENDAR_EVENT_POST_WRITE_VERIFICATION_FAILED" },
        );
      }
      calendarResult = {
        ...calendarResult,
        id: verifiedEvent.id,
        meetUrl: eventMeetUrl(verifiedEvent) || calendarResult.meetUrl,
      };
    } else if (claimed.suggested_action === "cancel_cancelled_booking_event") {
      if (verifiedEvent && verifiedEvent.status !== "cancelled") {
        throw Object.assign(
          new Error("CALENDAR_EVENT_CANCELLATION_VERIFICATION_FAILED"),
          { code: "CALENDAR_EVENT_CANCELLATION_VERIFICATION_FAILED" },
        );
      }
    } else if (claimed.suggested_action === "repair_booking_sync_metadata") {
      const verifiedFinding = classifyGoogleCalendarBookingEvent({
        booking,
        event: verifiedEvent,
        expectedEventId: String(claimed.target_event_id),
      });
      if (
        !verifiedEvent ||
        !verifiedFinding ||
        verifiedFinding.kind !== "sync_metadata_stale"
      ) {
        throw Object.assign(
          new Error("CALENDAR_EVENT_CHANGED_DURING_METADATA_REPAIR"),
          { code: "CALENDAR_EVENT_CHANGED_DURING_METADATA_REPAIR" },
        );
      }
    }

    const meetUrl = booking.status === "cancelled"
      ? ""
      : String(calendarResult.meetUrl || "");
    if (
      booking.status === "confirmed" &&
      booking.discussion_channel === "google-meet" &&
      !meetUrl
    ) {
      throw Object.assign(new Error("GOOGLE_MEET_LINK_NOT_READY"), {
        code: "GOOGLE_MEET_LINK_NOT_READY",
      });
    }

    const { data: updatedBooking, error: updateError } = await service
      .from("swayphics_bookings")
      .update({
        calendar_sync_status: "synced",
        calendar_event_id: String(
          calendarResult.id || claimed.target_event_id,
        ),
        google_meet_url: meetUrl || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", booking.id)
      .eq("status", claimed.expected_booking_status)
      .eq("change_version", claimed.expected_change_version)
      .select("id")
      .maybeSingle();

    if (updateError || !updatedBooking) {
      throw Object.assign(
        new Error("BOOKING_SYNC_METADATA_UPDATE_FAILED"),
        { code: "BOOKING_SYNC_METADATA_UPDATE_FAILED" },
      );
    }

    await writeCalendarDetailsToEnquiry(
      service,
      {
        bookingReference: booking.booking_reference,
        email: booking.email,
      },
      "synced",
      String(calendarResult.htmlLink || ""),
      meetUrl,
    );

    await service
      .from("swayphics_calendar_reconciliation_items")
      .update({
        action_status: "applied",
        result_code: calendarMutationPerformed
          ? "APPROVED_CALENDAR_CHANGE_APPLIED"
          : "APPROVED_SYNC_METADATA_REPAIRED",
        applied_at: new Date().toISOString(),
      })
      .eq("id", itemId)
      .eq("action_status", "applying");

    await updateRunStatus(service, runId);
    return json(
      {
        ok: true,
        bookingReference: booking.booking_reference,
        findingKind: claimed.finding_kind,
        calendarMutationPerformed,
        bookingStatusChanged: false,
        calendarSyncStatus: "synced",
        message: calendarMutationPerformed
          ? "The approved Calendar change was applied. The booking status was not changed."
          : "The booking's Calendar sync metadata was repaired. No Calendar event was changed.",
      },
      200,
      origin,
    );
  } catch (error) {
    const code = safeErrorCode(error, "CALENDAR_RECONCILIATION_APPLY_FAILED");
    const httpStatus = typeof error === "object" && error !== null &&
        "status" in error
      ? Number((error as Record<string, unknown>).status)
      : 0;
    if (httpStatus === 412) {
      await markItem(
        service,
        itemId,
        "stale",
        "CALENDAR_EVENT_CHANGED_DURING_APPROVED_APPLY",
      );
      await updateRunStatus(service, runId);
      return json(
        {
          ok: false,
          error:
            "The Calendar event changed during the approved operation. Nothing was overwritten; run a fresh reconciliation scan.",
          diagnosticCode: "CALENDAR_EVENT_CHANGED_DURING_APPROVED_APPLY",
          bookingStatusChanged: false,
        },
        409,
        origin,
      );
    }
    console.error("Swayphics approved Calendar reconciliation failed:", code);
    await markItem(service, itemId, "failed", code);
    await updateRunStatus(service, runId);
    return json(
      {
        ok: false,
        error:
          "The approved reconciliation could not be completed. Review the audit record and run a fresh scan before retrying.",
        diagnosticCode: code,
        bookingStatusChanged: false,
      },
      503,
      origin,
    );
  }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") ?? "";
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json(
      { ok: false, error: "Request origin is not allowed." },
      403,
      origin,
    );
  }
  if (request.method !== "POST") {
    return json({ ok: false, error: "POST is required." }, 405, origin);
  }

  let service: ServiceClient;
  try {
    service = createServiceClient();
  } catch {
    return json(
      {
        ok: false,
        error: "Calendar reconciliation is temporarily unavailable.",
      },
      503,
      origin,
    );
  }

  const authorization = await requireActiveAdmin(request, service);
  if (authorization.status !== 200) {
    return json(
      { ok: false, error: authorization.error },
      authorization.status,
      origin,
    );
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return json(
      { ok: false, error: "The reconciliation request is too large." },
      413,
      origin,
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("INVALID_BODY");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json(
      { ok: false, error: "A valid JSON request is required." },
      400,
      origin,
    );
  }

  const action = cleanText(body.action, 48);
  if (action === "preview") {
    return await previewReconciliation(service, authorization.userId, origin);
  }
  if (action === "approve-and-apply") {
    return await approveAndApply(
      request,
      body,
      service,
      authorization.userId,
      origin,
    );
  }

  return json(
    { ok: false, error: "Choose a supported reconciliation action." },
    400,
    origin,
  );
});
