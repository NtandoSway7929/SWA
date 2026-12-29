import {
  createClient,
  type SupabaseClient,
} from "npm:@supabase/supabase-js@2.120.1";
type BookingServiceClient = SupabaseClient<any>;

import {
  cancelGoogleCalendarEvent,
  createOrGetGoogleCalendarEvent,
  getGoogleCalendarConfiguration,
  listGoogleCalendarBusyIntervals,
  updateGoogleCalendarEvent,
} from "../_shared/google-calendar.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function createAdminUserClient(accessToken: string) {
  const legacyKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  let publishableKey = legacyKey;
  if (!publishableKey) {
    try {
      const parsed = JSON.parse(
        Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}",
      );
      publishableKey = typeof parsed.default === "string" ? parsed.default : "";
    } catch {
      publishableKey = "";
    }
  }
  if (!SUPABASE_URL || !publishableKey) {
    throw new Error("ADMIN_AUTH_CONFIGURATION_MISSING");
  }
  return createClient<any>(SUPABASE_URL, publishableKey, {
    global: { headers: { Authorization: "Bearer " + accessToken } },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

async function authorizeBookingAdministrator(request: Request) {
  const accessToken = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!accessToken) {
    return {
      ok: false as const,
      status: 401,
      error: "Administrator session required.",
    };
  }

  let userClient: any;
  try {
    userClient = createAdminUserClient(accessToken);
  } catch {
    return {
      ok: false as const,
      status: 503,
      error: "Administrator access could not be verified.",
    };
  }

  const { data, error } = await userClient.auth.getUser(accessToken);
  const userId = String(data?.user?.id ?? "");
  if (error || !userId) {
    return {
      ok: false as const,
      status: 401,
      error: "Administrator session expired. Sign in again.",
    };
  }

  const { data: allowed, error: adminError } = await userClient.rpc(
    "is_swayphics_admin",
  );
  if (adminError) {
    console.error(
      "Swayphics appointment administrator verification failed:",
      adminError.message,
    );
    return {
      ok: false as const,
      status: 503,
      error: "Administrator access could not be verified.",
    };
  }
  if (allowed !== true) {
    return {
      ok: false as const,
      status: 403,
      error: "Active Swayphics administrator access required.",
    };
  }

  return { ok: true as const, userId };
}

function sanitiseNotificationDiagnostic(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  return value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(
      /\b(?:Bearer\s+)?(?:re|rk|sk|whsec)_[A-Z0-9_-]{12,}\b/gi,
      "[redacted credential]",
    )
    .replace(
      /\b(authorization|api[_-]?key|token)\s*[:=]\s*[^,\s]+/gi,
      "$1=[redacted]",
    )
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "[phone]")
    .slice(0, 360);
}

async function countBookingNotifications(
  service: BookingServiceClient,
  column: "status" | "provider_delivery_status",
  value: string,
  sinceColumn?: "created_at" | "provider_event_at" | "sent_at",
  cutoff?: string,
) {
  let query: any = service
    .from("swayphics_booking_notifications")
    .select("id", { count: "exact", head: true })
    .eq(column, value);

  if (sinceColumn && cutoff) query = query.gte(sinceColumn, cutoff);

  const { count, error } = await query;
  if (error) throw new Error("BOOKING_NOTIFICATION_COUNT_FAILED");
  return Number(count || 0);
}

async function getAdministratorBookingNotificationHealth(
  service: BookingServiceClient,
  origin: string,
) {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const countDefinitions: Array<{
    key: string;
    column: "status" | "provider_delivery_status";
    value: string;
    sinceColumn?: "created_at" | "provider_event_at" | "sent_at";
  }> = [
    { key: "queuePending", column: "status", value: "pending" },
    { key: "queueProcessing", column: "status", value: "processing" },
    {
      key: "queueFailed30d",
      column: "status",
      value: "failed",
      sinceColumn: "created_at",
    },
    {
      key: "queueSent30d",
      column: "status",
      value: "sent",
      sinceColumn: "created_at",
    },
    {
      key: "queueSkipped30d",
      column: "status",
      value: "skipped",
      sinceColumn: "created_at",
    },
    {
      key: "providerDelivered30d",
      column: "provider_delivery_status",
      value: "delivered",
      sinceColumn: "provider_event_at",
    },
    {
      key: "providerDelayed30d",
      column: "provider_delivery_status",
      value: "delayed",
      sinceColumn: "provider_event_at",
    },
    {
      key: "providerBounced30d",
      column: "provider_delivery_status",
      value: "bounced",
      sinceColumn: "provider_event_at",
    },
    {
      key: "providerComplained30d",
      column: "provider_delivery_status",
      value: "complained",
      sinceColumn: "provider_event_at",
    },
    {
      key: "providerFailed30d",
      column: "provider_delivery_status",
      value: "failed",
      sinceColumn: "provider_event_at",
    },
  ];

  try {
    const countEntries = await Promise.all(
      countDefinitions.map(async (definition) => {
        const count = await countBookingNotifications(
          service,
          definition.column,
          definition.value,
          definition.sinceColumn,
          cutoff,
        );
        return [definition.key, count] as const;
      }),
    );

    let unreportedQuery: any = service
      .from("swayphics_booking_notifications")
      .select("id", { count: "exact", head: true })
      .eq("status", "sent")
      .is("provider_delivery_status", null)
      .not("provider_message_id", "is", null)
      .gte("sent_at", cutoff);
    const { count: providerUnreported30d, error: unreportedError } =
      await unreportedQuery;
    if (unreportedError) {
      throw new Error("BOOKING_NOTIFICATION_UNREPORTED_COUNT_FAILED");
    }

    const { data: notifications, error: notificationError } = await service
      .from("swayphics_booking_notifications")
      .select(
        "id,booking_id,notification_type,notification_key,status,scheduled_for,attempt_count,last_attempt_at,sent_at,provider_delivery_status,provider_event_at,provider_delivered_at,last_error,created_at,updated_at",
      )
      .order("created_at", { ascending: false })
      .limit(100);

    if (notificationError) throw new Error("BOOKING_NOTIFICATION_LIST_FAILED");

    const rows = Array.isArray(notifications) ? notifications : [];
    const bookingIds = [
      ...new Set(
        rows.map((item: any) => String(item.booking_id || "")).filter(Boolean),
      ),
    ];
    const notificationIds = rows.map((item: any) => String(item.id || ""))
      .filter(Boolean);

    let bookings: any[] = [];
    if (bookingIds.length) {
      const { data, error } = await service
        .from("swayphics_bookings")
        .select("id,booking_reference,appointment_type,starts_at")
        .in("id", bookingIds);
      if (error) throw new Error("BOOKING_NOTIFICATION_BOOKING_LOOKUP_FAILED");
      bookings = Array.isArray(data) ? data : [];
    }

    let events: any[] = [];
    if (notificationIds.length) {
      const { data, error } = await service
        .from("swayphics_booking_notification_provider_events")
        .select("notification_id,event_type,event_created_at")
        .in("notification_id", notificationIds)
        .order("event_created_at", { ascending: false })
        .limit(500);
      if (error) throw new Error("BOOKING_NOTIFICATION_EVENT_LOOKUP_FAILED");
      events = Array.isArray(data) ? data : [];
    }

    const bookingById = new Map(
      bookings.map((booking) => [String(booking.id), booking]),
    );
    const latestEventByNotification = new Map<string, any>();
    for (const event of events) {
      const notificationId = String(event.notification_id || "");
      if (notificationId && !latestEventByNotification.has(notificationId)) {
        latestEventByNotification.set(notificationId, event);
      }
    }

    const summary: Record<string, number> = Object.fromEntries(countEntries);
    summary.providerUnreported30d = Number(providerUnreported30d || 0);

    const notificationRows = rows.map((notification: any) => {
      const booking = bookingById.get(String(notification.booking_id || "")) ||
        null;
      const latestEvent =
        latestEventByNotification.get(String(notification.id || "")) || null;
      return {
        id: notification.id,
        booking_reference: booking?.booking_reference || null,
        appointment_type: booking?.appointment_type || null,
        appointment_starts_at: booking?.starts_at || null,
        notification_type: notification.notification_type,
        notification_key: notification.notification_key,
        queue_status: notification.status,
        scheduled_for: notification.scheduled_for,
        attempt_count: Number(notification.attempt_count || 0),
        last_attempt_at: notification.last_attempt_at,
        sent_at: notification.sent_at,
        provider_delivery_status: notification.provider_delivery_status,
        provider_event_type: latestEvent?.event_type || null,
        provider_event_at: latestEvent?.event_created_at ||
          notification.provider_event_at,
        provider_delivered_at: notification.provider_delivered_at,
        diagnostic: sanitiseNotificationDiagnostic(notification.last_error),
        created_at: notification.created_at,
        updated_at: notification.updated_at,
      };
    });

    return jsonResponse(
      {
        ok: true,
        generated_at: new Date().toISOString(),
        window_days: 30,
        latest_limit: 100,
        summary,
        notifications: notificationRows,
      },
      200,
      origin,
    );
  } catch (error) {
    console.error(
      "Swayphics administrator booking notification report failed:",
      error instanceof Error ? error.message : "UNKNOWN_ERROR",
    );
    return jsonResponse(
      {
        ok: false,
        error:
          "Booking email health could not be loaded. Try refreshing the report.",
      },
      503,
      origin,
    );
  }
}

async function manageAdministratorBooking(
  requestBody: Record<string, unknown>,
  adminUserId: string,
  service: BookingServiceClient,
  origin: string,
) {
  const bookingId = cleanText(requestBody.bookingId, 36);
  const operation = cleanText(requestBody.operation, 24);
  const expectedChangeVersion = Number(requestBody.expectedChangeVersion);
  const reason = cleanText(requestBody.reason, 500);

  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(bookingId)
  ) {
    return jsonResponse(
      { ok: false, error: "Choose a valid appointment." },
      400,
      origin,
    );
  }
  if (!["cancel", "reschedule"].includes(operation)) {
    return jsonResponse(
      { ok: false, error: "Choose a valid administrator action." },
      400,
      origin,
    );
  }
  if (
    !Number.isSafeInteger(expectedChangeVersion) || expectedChangeVersion < 0
  ) {
    return jsonResponse(
      { ok: false, error: "Refresh the appointment before changing it." },
      400,
      origin,
    );
  }

  const { data: current, error: loadError } = await service
    .from("swayphics_bookings")
    .select(
      "id,booking_reference,status,starts_at,ends_at,calendar_event_id,change_version",
    )
    .eq("id", bookingId)
    .maybeSingle();

  if (loadError) {
    console.error(
      "Swayphics administrator booking lookup failed:",
      loadError.message,
    );
    return jsonResponse(
      { ok: false, error: "The appointment could not be loaded." },
      503,
      origin,
    );
  }
  if (!current) {
    return jsonResponse(
      { ok: false, error: "Appointment not found." },
      404,
      origin,
    );
  }
  if (Number(current.change_version) !== expectedChangeVersion) {
    return jsonResponse(
      {
        ok: false,
        error: "This appointment has changed. Refresh and try again.",
      },
      409,
      origin,
    );
  }
  if (current.status !== "confirmed") {
    return jsonResponse(
      { ok: false, error: "Only confirmed appointments can be changed." },
      409,
      origin,
    );
  }

  if (operation === "cancel") {
    const { data, error } = await service.rpc(
      "admin_cancel_swayphics_booking",
      {
        p_booking_id: bookingId,
        p_expected_change_version: expectedChangeVersion,
        p_admin_user_id: adminUserId,
        p_reason: reason || null,
      },
    );
    if (error) {
      const message = String(error.message ?? "");
      if (
        message.includes("BOOKING_CHANGED_REFRESH_REQUIRED") ||
        message.includes("BOOKING_NOT_ACTIVE")
      ) {
        return jsonResponse(
          {
            ok: false,
            error: "This appointment has changed. Refresh and try again.",
          },
          409,
          origin,
        );
      }
      if (message.includes("BOOKING_NOT_FOUND")) {
        return jsonResponse(
          { ok: false, error: "Appointment not found." },
          404,
          origin,
        );
      }
      console.error("Swayphics administrator cancellation failed:", message);
      return jsonResponse(
        {
          ok: false,
          error: "The appointment could not be cancelled. Please try again.",
        },
        503,
        origin,
      );
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.booking_id) {
      return jsonResponse(
        {
          ok: false,
          error: "The appointment cancellation could not be confirmed.",
        },
        503,
        origin,
      );
    }

    const calendar = await syncManagedBookingToCalendar(service, bookingId);
    return jsonResponse(
      {
        ok: true,
        operation: "cancel",
        bookingReference: row.booking_reference,
        calendarSyncStatus: calendar.status,
        notificationQueued: true,
        message: calendar.status === "failed"
          ? "The appointment was cancelled and the customer notification was queued. Calendar removal needs attention."
          : "The appointment was cancelled and the customer notification was queued.",
      },
      200,
      origin,
    );
  }

  const dateValue = cleanText(requestBody.date, 10);
  const timeValue = cleanText(requestBody.time, 5);
  if (!validSlot(dateValue, timeValue)) {
    return jsonResponse(
      {
        ok: false,
        error:
          "Choose a weekday slot at least 24 hours ahead, within the next 60 days, between 09:00 and 16:30.",
      },
      400,
      origin,
    );
  }

  const startsAt = new Date(dateValue + "T" + timeValue + ":00+02:00");
  const endsAt = new Date(startsAt.getTime() + DURATION_MINUTES * 60 * 1000);

  if (GOOGLE_CALENDAR_CONFIG.incomplete) {
    return jsonResponse(
      { ok: false, error: "Calendar availability is temporarily unavailable." },
      503,
      origin,
    );
  }
  if (!GOOGLE_CALENDAR_CONFIG.configured && current.calendar_event_id) {
    return jsonResponse(
      {
        ok: false,
        error:
          "This appointment has a linked Calendar event, but the Calendar connection is unavailable. Reconnect Calendar before rescheduling.",
      },
      503,
      origin,
    );
  }
  if (GOOGLE_CALENDAR_CONFIG.configured) {
    try {
      const busy = await listGoogleCalendarBusyIntervals({
        config: GOOGLE_CALENDAR_CONFIG,
        startTime: startsAt.toISOString(),
        endTime: endsAt.toISOString(),
        ignoreEventId: current.calendar_event_id || "",
      });
      if (
        busy.some((interval) =>
          interval.start < endsAt.getTime() && interval.end > startsAt.getTime()
        )
      ) {
        return jsonResponse(
          {
            ok: false,
            error: "That time is no longer available. Choose another slot.",
          },
          409,
          origin,
        );
      }
    } catch (error) {
      console.error(
        "Swayphics administrator reschedule Calendar check failed:",
        googleErrorCode(error, "GOOGLE_CALENDAR_AVAILABILITY_FAILED"),
      );
      return jsonResponse(
        {
          ok: false,
          error: "Calendar availability is temporarily unavailable.",
        },
        503,
        origin,
      );
    }
  }

  const managementToken = createBookingManagementToken();
  const { data, error } = await service.rpc(
    "admin_reschedule_swayphics_booking",
    {
      p_booking_id: bookingId,
      p_expected_change_version: expectedChangeVersion,
      p_new_starts_at: startsAt.toISOString(),
      p_management_token: managementToken,
      p_admin_user_id: adminUserId,
      p_reason: reason || null,
    },
  );
  if (error) {
    const message = String(error.message ?? "");
    if (message.includes("BOOKING_SLOT_TAKEN")) {
      return jsonResponse(
        { ok: false, error: "That time was just booked. Choose another slot." },
        409,
        origin,
      );
    }
    if (
      message.includes("BOOKING_CHANGED_REFRESH_REQUIRED") ||
      message.includes("BOOKING_NOT_ACTIVE")
    ) {
      return jsonResponse(
        {
          ok: false,
          error: "This appointment has changed. Refresh and try again.",
        },
        409,
        origin,
      );
    }
    if (message.includes("BOOKING_NEW_TIME")) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Choose a valid available weekday slot within the next 60 days.",
        },
        400,
        origin,
      );
    }
    if (message.includes("BOOKING_NOT_FOUND")) {
      return jsonResponse(
        { ok: false, error: "Appointment not found." },
        404,
        origin,
      );
    }
    console.error("Swayphics administrator reschedule failed:", message);
    return jsonResponse(
      {
        ok: false,
        error: "The appointment could not be rescheduled. Please try again.",
      },
      503,
      origin,
    );
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.booking_id) {
    return jsonResponse(
      { ok: false, error: "The new appointment time could not be confirmed." },
      503,
      origin,
    );
  }

  const calendar = await syncManagedBookingToCalendar(service, bookingId);
  return jsonResponse(
    {
      ok: true,
      operation: "reschedule",
      bookingReference: row.booking_reference,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      previousStartsAt: row.previous_starts_at,
      calendarSyncStatus: calendar.status,
      notificationQueued: true,
      message: calendar.status === "failed"
        ? "The appointment was rescheduled and the customer notification was queued. Calendar synchronisation needs attention."
        : calendar.status === "not_configured"
        ? "The appointment was rescheduled and the customer notification was queued. Google Calendar is not connected."
        : "The appointment was rescheduled, Calendar was updated, and the customer notification was queued.",
    },
    200,
    origin,
  );
}

const TIME_ZONE = "Africa/Johannesburg";
const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za",
  "https://booking.swayphics.co.za",
  "https://admin.swayphics.co.za",
]);
const APPOINTMENT_TYPES: Record<string, string> = {
  "introductory-consultation": "Introductory Consultation",
  "brand-design-consultation": "Brand & Design Consultation",
  "website-digital-consultation": "Website & Digital Consultation",
  "general-project-consultation": "General Project Consultation",
};
const DISCUSSION_CHANNELS: Record<string, string> = {
  "google-meet": "Google Meet",
  "whatsapp": "WhatsApp",
  "phone-call": "Phone call",
};
const DURATION_MINUTES = 30;
const MINIMUM_BOOKING_NOTICE_MS = 24 * 60 * 60 * 1000;
const MAX_BOOKING_DAYS_AHEAD = 60;
const GOOGLE_CALENDAR_CONFIG = getGoogleCalendarConfiguration({
  clientId: Deno.env.get("GOOGLE_CALENDAR_CLIENT_ID"),
  clientSecret: Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET"),
  refreshToken: Deno.env.get("GOOGLE_CALENDAR_REFRESH_TOKEN"),
  calendarId: Deno.env.get("GOOGLE_CALENDAR_ID"),
});

function corsHeaders(origin = "") {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(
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

function cleanText(value: unknown, maxLength: number) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function validEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isRealDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parts = value.split("-").map(Number);
  const check = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 10, 0, 0));
  return check.getUTCFullYear() === parts[0] &&
    check.getUTCMonth() === parts[1] - 1 &&
    check.getUTCDate() === parts[2];
}

function todaySast() {
  return new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function localDateDay(dateValue: string) {
  return new Date(dateValue + "T12:00:00+02:00").getUTCDay();
}

function dateIsWithinBookingWindow(dateValue: string) {
  if (!isRealDate(dateValue)) return false;
  const today = todaySast();
  const start = Date.parse(today + "T00:00:00+02:00");
  const selected = Date.parse(dateValue + "T00:00:00+02:00");
  return selected >= start &&
    selected <= start + MAX_BOOKING_DAYS_AHEAD * 24 * 60 * 60 * 1000;
}

function validSlot(dateValue: string, timeValue: string) {
  if (!dateIsWithinBookingWindow(dateValue)) return false;
  if (localDateDay(dateValue) === 0 || localDateDay(dateValue) === 6) {
    return false;
  }
  if (!/^(?:09|1[0-6]):(?:00|30)$/.test(timeValue)) return false;

  const start = new Date(dateValue + "T" + timeValue + ":00+02:00");
  const end = new Date(start.getTime() + DURATION_MINUTES * 60 * 1000);
  const localEnd = new Date(end.getTime() + 2 * 60 * 60 * 1000);
  const endHour = localEnd.getUTCHours();
  const endMinute = localEnd.getUTCMinutes();

  return start.getTime() >= Date.now() + MINIMUM_BOOKING_NOTICE_MS &&
    (endHour < 17 || (endHour === 17 && endMinute === 0));
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function createServiceClient(): BookingServiceClient {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    throw new Error("Booking service configuration is unavailable.");
  }
  return createClient<any>(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function googleErrorCode(error: unknown, fallback: string) {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as Record<string, unknown>).code;
    if (typeof code === "string") return code;
  }
  return fallback;
}

function googleErrorDiagnostics(error: unknown, fallback: string) {
  const diagnostics: Record<string, string | number> = {
    code: googleErrorCode(error, fallback),
  };
  if (typeof error !== "object" || error === null) return diagnostics;

  const value = error as Record<string, unknown>;
  const providerErrorCode = value.providerErrorCode;
  if (
    typeof providerErrorCode === "string" &&
    /^[a-z_]{1,48}$/.test(providerErrorCode)
  ) {
    diagnostics.providerErrorCode = providerErrorCode;
  }
  const status = value.status;
  if (
    typeof status === "number" &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
  ) {
    diagnostics.httpStatus = status;
  }
  return diagnostics;
}

async function updateCalendarSyncStatus(
  service: BookingServiceClient,
  bookingId: string,
  status: "not_configured" | "pending" | "synced" | "failed",
  eventId?: string,
  meetUrl?: string,
) {
  try {
    const update: Record<string, unknown> = {
      calendar_sync_status: status,
      updated_at: new Date().toISOString(),
    };
    if (eventId) update.calendar_event_id = eventId;
    if (meetUrl !== undefined) update.google_meet_url = meetUrl || null;

    const { error } = await service
      .from("swayphics_bookings")
      .update(update)
      .eq("id", bookingId);
    if (error) {
      console.error("Swayphics calendar status update failed:", error.message);
      return false;
    }
    return true;
  } catch {
    console.error("Swayphics calendar status update could not be completed.");
    return false;
  }
}

async function syncBookingToGoogleCalendar(
  service: BookingServiceClient,
  booking: {
    id: string;
    bookingReference: string;
    appointmentTitle: string;
    fullName: string;
    businessName?: string | null;
    email: string;
    phone?: string | null;
    notes?: string | null;
    startsAt: string;
    endsAt: string;
    discussionChannel: string;
    changeVersion?: number;
  },
) {
  if (!GOOGLE_CALENDAR_CONFIG.configured) {
    const state = GOOGLE_CALENDAR_CONFIG.incomplete
      ? "failed"
      : "not_configured";
    await updateCalendarSyncStatus(service, booking.id, state);
    if (state === "failed") {
      console.error("Swayphics Google Calendar credentials are incomplete.");
    }
    return { status: state, eventUrl: "", meetUrl: "" };
  }

  try {
    await updateCalendarSyncStatus(service, booking.id, "pending");

    const event = await createOrGetGoogleCalendarEvent({
      config: GOOGLE_CALENDAR_CONFIG,
      booking,
    });

    const meetUrlRequired = booking.discussionChannel === "google-meet";
    if (meetUrlRequired && !event.meetUrl) {
      await updateCalendarSyncStatus(
        service,
        booking.id,
        "failed",
        event.id,
        event.meetUrl,
      );
      return { status: "failed", eventUrl: event.htmlLink, meetUrl: "" };
    }

    const updated = await updateCalendarSyncStatus(
      service,
      booking.id,
      "synced",
      event.id,
      event.meetUrl,
    );
    if (!updated) {
      return {
        status: "failed",
        eventUrl: event.htmlLink,
        meetUrl: event.meetUrl,
      };
    }
    return {
      status: "synced",
      eventUrl: event.htmlLink,
      meetUrl: event.meetUrl,
    };
  } catch (error) {
    const code = googleErrorCode(error, "GOOGLE_CALENDAR_SYNC_FAILED");
    console.error("Swayphics Google Calendar sync failed:", code);
    await updateCalendarSyncStatus(service, booking.id, "failed");
    return { status: "failed", eventUrl: "", meetUrl: "" };
  }
}

function createBookingManagementToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function loadManagedBooking(
  service: BookingServiceClient,
  manageToken: string,
) {
  const tokenHash = await sha256Hex(manageToken);
  const { data, error } = await service
    .from("swayphics_bookings")
    .select(
      "id,booking_reference,appointment_type,full_name,business_name,email,phone,notes,starts_at,ends_at,status,discussion_channel,calendar_sync_status,calendar_event_id,google_meet_url,management_token_expires_at",
    )
    .eq("management_token_hash", tokenHash)
    .gt("management_token_expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) {
    console.error("Swayphics customer booking lookup failed:", error.message);
    return null;
  }
  return data;
}

async function syncManagedBookingToCalendar(
  service: BookingServiceClient,
  bookingId: string,
) {
  const { data: booking, error } = await service
    .from("swayphics_bookings")
    .select(
      "id,booking_reference,appointment_type,full_name,business_name,email,phone,notes,starts_at,ends_at,status,discussion_channel,calendar_event_id,change_version",
    )
    .eq("id", bookingId)
    .maybeSingle();

  if (error || !booking) {
    console.error(
      "Swayphics updated booking could not be reloaded for Calendar sync.",
    );
    return { status: "failed", eventUrl: "", meetUrl: "" };
  }

  if (booking.status === "cancelled") {
    if (!booking.calendar_event_id) {
      await updateCalendarSyncStatus(
        service,
        booking.id,
        "not_configured",
        undefined,
        "",
      );
      return { status: "not_configured", eventUrl: "", meetUrl: "" };
    }
    if (!GOOGLE_CALENDAR_CONFIG.configured) {
      await updateCalendarSyncStatus(
        service,
        booking.id,
        "failed",
        undefined,
        "",
      );
      return { status: "failed", eventUrl: "", meetUrl: "" };
    }
    try {
      await cancelGoogleCalendarEvent({
        config: GOOGLE_CALENDAR_CONFIG,
        eventId: booking.calendar_event_id,
      });
      const updated = await updateCalendarSyncStatus(
        service,
        booking.id,
        "synced",
        booking.calendar_event_id,
        "",
      );
      if (!updated) {
        return { status: "failed", eventUrl: "", meetUrl: "" };
      }
      return { status: "synced", eventUrl: "", meetUrl: "" };
    } catch (error) {
      console.error(
        "Swayphics cancelled booking Calendar event needs attention:",
        googleErrorCode(error, "GOOGLE_CALENDAR_DELETE_FAILED"),
      );
      await updateCalendarSyncStatus(service, booking.id, "failed");
      return { status: "failed", eventUrl: "", meetUrl: "" };
    }
  }

  if (!GOOGLE_CALENDAR_CONFIG.configured) {
    const state = GOOGLE_CALENDAR_CONFIG.incomplete ||
        Boolean(booking.calendar_event_id)
      ? "failed"
      : "not_configured";
    await updateCalendarSyncStatus(service, booking.id, state);
    return { status: state, eventUrl: "", meetUrl: "" };
  }

  const appointmentTitle = APPOINTMENT_TYPES[booking.appointment_type];
  if (!appointmentTitle) {
    await updateCalendarSyncStatus(service, booking.id, "failed");
    return { status: "failed", eventUrl: "", meetUrl: "" };
  }

  const calendarBooking = {
    id: booking.id,
    bookingReference: booking.booking_reference,
    appointmentTitle,
    fullName: booking.full_name,
    businessName: booking.business_name,
    email: booking.email,
    phone: booking.phone,
    notes: booking.notes,
    startsAt: booking.starts_at,
    endsAt: booking.ends_at,
    discussionChannel: booking.discussion_channel,
    changeVersion: booking.change_version,
  };

  try {
    await updateCalendarSyncStatus(service, booking.id, "pending");
    const event = booking.calendar_event_id
      ? await updateGoogleCalendarEvent({
        config: GOOGLE_CALENDAR_CONFIG,
        booking: calendarBooking,
        eventId: booking.calendar_event_id,
      })
      : await createOrGetGoogleCalendarEvent({
        config: GOOGLE_CALENDAR_CONFIG,
        booking: calendarBooking,
      });

    const meetUrlRequired = booking.discussion_channel === "google-meet";
    if (meetUrlRequired && !event.meetUrl) {
      await updateCalendarSyncStatus(
        service,
        booking.id,
        "failed",
        event.id,
        event.meetUrl,
      );
      return { status: "failed", eventUrl: event.htmlLink, meetUrl: "" };
    }

    const updated = await updateCalendarSyncStatus(
      service,
      booking.id,
      "synced",
      event.id,
      event.meetUrl,
    );
    if (!updated) {
      return {
        status: "failed",
        eventUrl: event.htmlLink,
        meetUrl: event.meetUrl,
      };
    }
    return {
      status: "synced",
      eventUrl: event.htmlLink,
      meetUrl: event.meetUrl,
    };
  } catch (error) {
    console.error(
      "Swayphics rescheduled booking Calendar sync failed:",
      googleErrorCode(error, "GOOGLE_CALENDAR_SYNC_FAILED"),
    );
    await updateCalendarSyncStatus(service, booking.id, "failed");
    return { status: "failed", eventUrl: "", meetUrl: "" };
  }
}

async function manageCustomerBooking(
  body: Record<string, unknown>,
  service: BookingServiceClient,
  origin: string,
) {
  const manageToken = cleanText(body.manageToken, 80).toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(manageToken)) {
    return jsonResponse(
      { ok: false, error: "This appointment link is invalid or has expired." },
      401,
      origin,
    );
  }

  const operation = cleanText(body.operation, 24);
  if (!["get", "cancel", "reschedule"].includes(operation)) {
    return jsonResponse(
      { ok: false, error: "Choose a valid appointment action." },
      400,
      origin,
    );
  }

  const booking = await loadManagedBooking(service, manageToken);
  if (!booking) {
    return jsonResponse(
      {
        ok: false,
        error:
          "This appointment link is invalid or has expired. Open the latest booking email or contact Swayphics.",
      },
      404,
      origin,
    );
  }

  if (operation === "get") {
    const changeDeadline = Date.parse(booking.starts_at) -
      MINIMUM_BOOKING_NOTICE_MS;
    return jsonResponse(
      {
        ok: true,
        booking: {
          reference: booking.booking_reference,
          appointmentType: booking.appointment_type,
          appointmentTitle: APPOINTMENT_TYPES[booking.appointment_type],
          startsAt: booking.starts_at,
          endsAt: booking.ends_at,
          status: booking.status,
          discussionChannel: DISCUSSION_CHANNELS[booking.discussion_channel],
          canChange: booking.status === "confirmed" &&
            Date.now() < changeDeadline,
          changeDeadline: new Date(changeDeadline).toISOString(),
        },
      },
      200,
      origin,
    );
  }

  if (booking.status !== "confirmed") {
    return jsonResponse(
      { ok: false, error: "This appointment is no longer active." },
      409,
      origin,
    );
  }

  if (
    Date.parse(booking.starts_at) <=
      Date.now() + MINIMUM_BOOKING_NOTICE_MS
  ) {
    return jsonResponse(
      {
        ok: false,
        error:
          "Appointments can only be cancelled or rescheduled at least 24 hours before the scheduled start. Please contact Swayphics for assistance.",
      },
      409,
      origin,
    );
  }

  if (operation === "cancel") {
    const { data, error } = await service.rpc(
      "cancel_swayphics_customer_booking",
      { p_manage_token: manageToken },
    );
    if (error) {
      const message = String(error.message ?? "");
      if (message.includes("BOOKING_CHANGE_WINDOW_CLOSED")) {
        return jsonResponse(
          {
            ok: false,
            error:
              "The 24-hour change window has closed. Please contact Swayphics for assistance.",
          },
          409,
          origin,
        );
      }
      if (
        message.includes("BOOKING_MANAGEMENT_LINK_INVALID") ||
        error.code === "42501"
      ) {
        return jsonResponse(
          {
            ok: false,
            error: "This appointment link is invalid or has expired.",
          },
          401,
          origin,
        );
      }
      console.error("Swayphics customer cancellation failed:", message);
      return jsonResponse(
        {
          ok: false,
          error:
            "Your appointment could not be cancelled. Please try again or contact Swayphics.",
        },
        503,
        origin,
      );
    }

    const row = Array.isArray(data) ? data[0] : data;
    const calendar = await syncManagedBookingToCalendar(
      service,
      booking.id,
    );
    return jsonResponse(
      {
        ok: true,
        operation: "cancel",
        bookingReference: row?.booking_reference || booking.booking_reference,
        calendarSyncStatus: calendar.status,
        message:
          "Your appointment has been cancelled. A confirmation email will be sent to the email address used when booking.",
        calendarWarning: calendar.status === "failed"
          ? "The appointment was cancelled, but the calendar update needs administrator attention."
          : undefined,
      },
      200,
      origin,
    );
  }

  const dateValue = cleanText(body.date, 10);
  const timeValue = cleanText(body.time, 5);
  if (!validSlot(dateValue, timeValue)) {
    return jsonResponse(
      {
        ok: false,
        error:
          "Choose a weekday time at least 24 hours ahead, within the next 60 days.",
      },
      400,
      origin,
    );
  }

  const startsAt = new Date(
    dateValue + "T" + timeValue + ":00+02:00",
  );
  const endsAt = new Date(
    startsAt.getTime() + DURATION_MINUTES * 60 * 1000,
  );

  if (GOOGLE_CALENDAR_CONFIG.incomplete) {
    return jsonResponse(
      {
        ok: false,
        error:
          "Calendar availability is temporarily unavailable. Please try again later.",
      },
      503,
      origin,
    );
  }

  if (!GOOGLE_CALENDAR_CONFIG.configured && booking.calendar_event_id) {
    return jsonResponse(
      {
        ok: false,
        error:
          "This appointment has a linked calendar event, but the calendar connection is unavailable. Please contact Swayphics to reschedule safely.",
      },
      503,
      origin,
    );
  }

  if (GOOGLE_CALENDAR_CONFIG.configured) {
    try {
      const busy = await listGoogleCalendarBusyIntervals({
        config: GOOGLE_CALENDAR_CONFIG,
        startTime: startsAt.toISOString(),
        endTime: endsAt.toISOString(),
        ignoreEventId: booking.calendar_event_id || "",
      });
      if (
        busy.some((interval) =>
          interval.start < endsAt.getTime() &&
          interval.end > startsAt.getTime()
        )
      ) {
        return jsonResponse(
          {
            ok: false,
            error:
              "That time is no longer available. Please choose another slot.",
          },
          409,
          origin,
        );
      }
    } catch (error) {
      console.error(
        "Swayphics reschedule Calendar availability failed:",
        googleErrorCode(error, "GOOGLE_CALENDAR_AVAILABILITY_FAILED"),
      );
      return jsonResponse(
        {
          ok: false,
          error:
            "Calendar availability is temporarily unavailable. Please try again later.",
        },
        503,
        origin,
      );
    }
  }

  const { data, error } = await service.rpc(
    "reschedule_swayphics_customer_booking",
    {
      p_manage_token: manageToken,
      p_new_starts_at: startsAt.toISOString(),
    },
  );

  if (error) {
    const message = String(error.message ?? "");
    if (message.includes("BOOKING_SLOT_TAKEN")) {
      return jsonResponse(
        {
          ok: false,
          error:
            "That time has just been booked. Please choose another available slot.",
        },
        409,
        origin,
      );
    }
    if (message.includes("BOOKING_CHANGE_WINDOW_CLOSED")) {
      return jsonResponse(
        {
          ok: false,
          error:
            "The 24-hour change window has closed. Please contact Swayphics for assistance.",
        },
        409,
        origin,
      );
    }
    if (
      message.includes("BOOKING_MANAGEMENT_LINK_INVALID") ||
      error.code === "42501"
    ) {
      return jsonResponse(
        {
          ok: false,
          error: "This appointment link is invalid or has expired.",
        },
        401,
        origin,
      );
    }
    if (message.includes("BOOKING_NEW_TIME")) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Choose a valid weekday time within the next 60 days and at least 24 hours ahead.",
        },
        400,
        origin,
      );
    }
    console.error("Swayphics customer reschedule failed:", message);
    return jsonResponse(
      {
        ok: false,
        error:
          "Your appointment could not be rescheduled. Please try again or contact Swayphics.",
      },
      503,
      origin,
    );
  }

  const row = Array.isArray(data) ? data[0] : data;
  const calendar = await syncManagedBookingToCalendar(
    service,
    booking.id,
  );
  const updatedBooking = await loadManagedBooking(service, manageToken);
  return jsonResponse(
    {
      ok: true,
      operation: "reschedule",
      bookingReference: row?.booking_reference || booking.booking_reference,
      startsAt: row?.starts_at || startsAt.toISOString(),
      endsAt: row?.ends_at || endsAt.toISOString(),
      calendarSyncStatus: calendar.status,
      message:
        "Your appointment has been rescheduled. A confirmation email with the updated details will be sent shortly.",
      calendarWarning: calendar.status === "failed"
        ? "Your appointment was moved, but its calendar update needs administrator attention."
        : undefined,
      googleMeetReady: Boolean(updatedBooking?.google_meet_url),
    },
    200,
    origin,
  );
}

async function checkCalendarConnection(
  request: Request,
  service: BookingServiceClient,
  origin: string,
) {
  const token = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!token || token.length < 100) {
    return jsonResponse(
      { ok: false, error: "Administrator authentication is required." },
      401,
      origin,
    );
  }

  const { data: userData, error: userError } = await service.auth.getUser(
    token,
  );
  if (userError || !userData.user) {
    return jsonResponse(
      { ok: false, error: "Administrator authentication is required." },
      401,
      origin,
    );
  }

  const { data: adminUser, error: adminError } = await service
    .from("admin_users")
    .select("user_id,role")
    .eq("user_id", userData.user.id)
    .eq("active", true)
    .in("role", ["owner", "team_member"])
    .maybeSingle();

  if (adminError || !adminUser) {
    return jsonResponse(
      {
        ok: false,
        error: "An active Swayphics administrator account is required.",
      },
      403,
      origin,
    );
  }

  const secretNames = [
    "GOOGLE_CALENDAR_CLIENT_ID",
    "GOOGLE_CALENDAR_CLIENT_SECRET",
    "GOOGLE_CALENDAR_REFRESH_TOKEN",
  ];
  const missingSecrets = secretNames.filter((name) => !Deno.env.get(name));

  if (!GOOGLE_CALENDAR_CONFIG.configured) {
    return jsonResponse(
      {
        ok: true,
        configured: false,
        connected: false,
        status: GOOGLE_CALENDAR_CONFIG.incomplete
          ? "incomplete"
          : "not_configured",
        missingSecrets,
        calendar: "Swayphics | Client Appointments",
        timeZone: TIME_ZONE,
        checkedAt: new Date().toISOString(),
      },
      200,
      origin,
    );
  }

  const startTime = new Date();
  const endTime = new Date(startTime.getTime() + 24 * 60 * 60 * 1000);

  try {
    const busyIntervals = await listGoogleCalendarBusyIntervals({
      config: GOOGLE_CALENDAR_CONFIG,
      startTime: startTime.toISOString(),
      endTime: endTime.toISOString(),
    });

    return jsonResponse(
      {
        ok: true,
        configured: true,
        connected: true,
        status: "connected",
        calendar: "Swayphics | Client Appointments",
        timeZone: TIME_ZONE,
        checkedAt: new Date().toISOString(),
        busyIntervalsChecked: busyIntervals.length,
        checkWindowHours: 24,
        readOnly: true,
      },
      200,
      origin,
    );
  } catch (error) {
    const diagnostics = googleErrorDiagnostics(
      error,
      "GOOGLE_CALENDAR_CONNECTION_CHECK_FAILED",
    );
    console.error(
      "Swayphics Google Calendar connection check failed:",
      diagnostics,
    );
    return jsonResponse(
      {
        ok: true,
        configured: true,
        connected: false,
        status: "error",
        ...diagnostics,
        calendar: "Swayphics | Client Appointments",
        timeZone: TIME_ZONE,
        checkedAt: new Date().toISOString(),
        message:
          "Google OAuth token refresh or calendar access failed. Check the OAuth client, refresh token, requested scope and calendar ownership.",
        readOnly: true,
      },
      200,
      origin,
    );
  }
}

async function retryCalendarSync(
  request: Request,
  body: Record<string, unknown>,
  service: BookingServiceClient,
  origin: string,
) {
  const token = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!token || token.length < 100) {
    return jsonResponse(
      { ok: false, error: "Administrator authentication is required." },
      401,
      origin,
    );
  }

  const { data: userData, error: userError } = await service.auth.getUser(
    token,
  );
  if (userError || !userData.user) {
    return jsonResponse(
      { ok: false, error: "Administrator authentication is required." },
      401,
      origin,
    );
  }

  const { data: adminUser, error: adminError } = await service
    .from("admin_users")
    .select("user_id,role")
    .eq("user_id", userData.user.id)
    .eq("active", true)
    .in("role", ["owner", "team_member"])
    .maybeSingle();

  if (adminError || !adminUser) {
    return jsonResponse(
      {
        ok: false,
        error: "An active Swayphics administrator account is required.",
      },
      403,
      origin,
    );
  }

  const bookingId = cleanText(body.bookingId, 64);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(bookingId)
  ) {
    return jsonResponse(
      { ok: false, error: "Choose a valid booking record." },
      400,
      origin,
    );
  }

  const { data: booking, error: bookingError } = await service
    .from("swayphics_bookings")
    .select("id,status,booking_reference")
    .eq("id", bookingId)
    .maybeSingle();

  if (bookingError || !booking) {
    return jsonResponse(
      { ok: false, error: "The booking record could not be found." },
      404,
      origin,
    );
  }
  if (!["confirmed", "cancelled"].includes(booking.status)) {
    return jsonResponse(
      { ok: false, error: "This booking cannot be synchronised." },
      409,
      origin,
    );
  }
  if (!GOOGLE_CALENDAR_CONFIG.configured) {
    return jsonResponse(
      {
        ok: false,
        error: GOOGLE_CALENDAR_CONFIG.incomplete
          ? "Google Calendar credentials are incomplete."
          : "Google Calendar has not been connected yet.",
      },
      409,
      origin,
    );
  }

  const result = await syncManagedBookingToCalendar(service, bookingId);

  return jsonResponse(
    {
      ok: result.status === "synced" || result.status === "not_configured",
      bookingReference: booking.booking_reference,
      calendarSyncStatus: result.status,
      calendarEventUrl: result.eventUrl || undefined,
      googleMeetUrl: result.meetUrl || undefined,
      error: result.status === "synced" || result.status === "not_configured"
        ? undefined
        : "Google Calendar synchronisation needs attention.",
    },
    result.status === "synced" || result.status === "not_configured"
      ? 200
      : 503,
    origin,
  );
}

async function availabilityResponse(
  requestUrl: URL,
  service: BookingServiceClient,
  origin: string,
) {
  const dateValue = requestUrl.searchParams.get("date") ?? "";
  const appointmentType = requestUrl.searchParams.get("appointmentType") ?? "";

  if (
    !Object.prototype.hasOwnProperty.call(APPOINTMENT_TYPES, appointmentType)
  ) {
    return jsonResponse(
      { ok: false, error: "Choose a valid appointment type." },
      400,
      origin,
    );
  }
  if (!dateIsWithinBookingWindow(dateValue)) {
    return jsonResponse(
      { ok: false, error: "Choose a date within the next 60 days." },
      400,
      origin,
    );
  }
  if (localDateDay(dateValue) === 0 || localDateDay(dateValue) === 6) {
    return jsonResponse(
      {
        ok: true,
        date: dateValue,
        timeZone: TIME_ZONE,
        durationMinutes: DURATION_MINUTES,
        slots: [],
      },
      200,
      origin,
    );
  }

  const dayStart = new Date(dateValue + "T00:00:00+02:00");
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const { data: bookings, error } = await service
    .from("swayphics_bookings")
    .select("starts_at,ends_at")
    .eq("status", "confirmed")
    .lt("starts_at", dayEnd.toISOString())
    .gt("ends_at", dayStart.toISOString());

  if (error) {
    console.error("Swayphics availability query failed:", error.message);
    return jsonResponse(
      { ok: false, error: "Availability is temporarily unavailable." },
      503,
      origin,
    );
  }

  if (GOOGLE_CALENDAR_CONFIG.incomplete) {
    console.error("Swayphics Google Calendar credentials are incomplete.");
    return jsonResponse(
      { ok: false, error: "Calendar availability is temporarily unavailable." },
      503,
      origin,
    );
  }

  let calendarIntervals: Array<{ start: number; end: number }> = [];
  if (GOOGLE_CALENDAR_CONFIG.configured) {
    try {
      calendarIntervals = await listGoogleCalendarBusyIntervals({
        config: GOOGLE_CALENDAR_CONFIG,
        startTime: dayStart.toISOString(),
        endTime: dayEnd.toISOString(),
      });
    } catch (error) {
      const code = googleErrorCode(
        error,
        "GOOGLE_CALENDAR_AVAILABILITY_FAILED",
      );
      console.error("Swayphics Google Calendar availability failed:", code);
      return jsonResponse(
        {
          ok: false,
          error: "Calendar availability is temporarily unavailable.",
        },
        503,
        origin,
      );
    }
  }

  const reserved = (bookings ?? []).map((booking) => ({
    start: Date.parse(booking.starts_at),
    end: Date.parse(booking.ends_at),
  })).concat(calendarIntervals);
  const slots: string[] = [];

  for (
    let minutes = 9 * 60;
    minutes + DURATION_MINUTES <= 17 * 60;
    minutes += 30
  ) {
    const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
    const minute = String(minutes % 60).padStart(2, "0");
    const timeValue = hour + ":" + minute;
    const slotStart = new Date(dateValue + "T" + timeValue + ":00+02:00");
    const slotEnd = new Date(
      slotStart.getTime() + DURATION_MINUTES * 60 * 1000,
    );
    if (slotStart.getTime() < Date.now() + MINIMUM_BOOKING_NOTICE_MS) continue;

    const overlaps = reserved.some((booking) =>
      booking.start < slotEnd.getTime() && booking.end > slotStart.getTime()
    );
    if (!overlaps) slots.push(timeValue);
  }

  return jsonResponse(
    {
      ok: true,
      date: dateValue,
      timeZone: TIME_ZONE,
      durationMinutes: DURATION_MINUTES,
      appointmentTitle: APPOINTMENT_TYPES[appointmentType],
      slots,
    },
    200,
    origin,
  );
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin") ?? "";

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse(
      { ok: false, error: "Request origin is not allowed." },
      403,
      origin,
    );
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return jsonResponse(
      { ok: false, error: "Method not allowed." },
      405,
      origin,
    );
  }

  let service: BookingServiceClient;
  try {
    service = createServiceClient();
  } catch {
    return jsonResponse(
      { ok: false, error: "Booking service is temporarily unavailable." },
      503,
      origin,
    );
  }

  if (request.method === "GET") {
    const url = new URL(request.url);
    if (url.searchParams.get("action") !== "availability") {
      return jsonResponse(
        { ok: false, error: "Unknown booking action." },
        400,
        origin,
      );
    }
    try {
      return await availabilityResponse(url, service, origin);
    } catch (error) {
      console.error("Swayphics availability failed:", error);
      return jsonResponse(
        { ok: false, error: "Availability is temporarily unavailable." },
        503,
        origin,
      );
    }
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 8000) {
    return jsonResponse(
      { ok: false, error: "The booking details are too large." },
      413,
      origin,
    );
  }

  try {
    const rawBody = await request.text();
    if (rawBody.length > 8000) {
      return jsonResponse(
        { ok: false, error: "The booking details are too large." },
        413,
        origin,
      );
    }
    const body = JSON.parse(rawBody);

    if (body?.action === "admin-manage-booking") {
      const administrator = await authorizeBookingAdministrator(request);
      if (!administrator.ok) {
        return jsonResponse(
          { ok: false, error: administrator.error },
          administrator.status,
          origin,
        );
      }
      return await manageAdministratorBooking(
        body,
        administrator.userId,
        service,
        origin,
      );
    }

    if (body?.action === "admin-notification-health") {
      const administrator = await authorizeBookingAdministrator(request);
      if (!administrator.ok) {
        return jsonResponse(
          { ok: false, error: administrator.error },
          administrator.status,
          origin,
        );
      }
      return await getAdministratorBookingNotificationHealth(service, origin);
    }

    if (body?.action === "check-calendar-connection") {
      return await checkCalendarConnection(request, service, origin);
    }
    if (body?.action === "retry-calendar-sync") {
      return await retryCalendarSync(request, body, service, origin);
    }
    if (body?.action === "manage-booking") {
      return await manageCustomerBooking(body, service, origin);
    }
    if (body?.action) {
      return jsonResponse(
        { ok: false, error: "Unknown booking action." },
        400,
        origin,
      );
    }

    const honeypot = cleanText(body?.website, 160);
    if (honeypot) {
      return jsonResponse(
        { ok: true, message: "Thank you. Your appointment has been received." },
        201,
        origin,
      );
    }

    const appointmentType = cleanText(body?.appointmentType, 80);
    const appointmentTitle = APPOINTMENT_TYPES[appointmentType];
    const discussionChannel = cleanText(body?.discussionChannel, 40);
    const discussionChannelTitle = DISCUSSION_CHANNELS[discussionChannel];
    const fullName = cleanText(body?.fullName, 80);
    const businessName = cleanText(body?.businessName, 120);
    const email = cleanText(body?.email, 150).toLowerCase();
    const phone = cleanText(body?.phone, 32);
    const notes = cleanText(body?.notes, 1000);
    const dateValue = cleanText(body?.date, 10);
    const timeValue = cleanText(body?.time, 5);
    const privacyAcknowledged = body?.privacyAcknowledged === true;

    if (!appointmentTitle) {
      return jsonResponse(
        { ok: false, error: "Choose a valid appointment type." },
        400,
        origin,
      );
    }
    if (!discussionChannelTitle) {
      return jsonResponse(
        { ok: false, error: "Choose a valid discussion channel." },
        400,
        origin,
      );
    }
    if (
      (discussionChannel === "whatsapp" ||
        discussionChannel === "phone-call") && !phone
    ) {
      return jsonResponse(
        {
          ok: false,
          error: "Enter a phone number for WhatsApp or a phone call.",
        },
        400,
        origin,
      );
    }
    if (fullName.length < 2) {
      return jsonResponse(
        { ok: false, error: "Enter your full name." },
        400,
        origin,
      );
    }
    if (!validEmail(email)) {
      return jsonResponse(
        { ok: false, error: "Enter a valid email address." },
        400,
        origin,
      );
    }
    if (phone && !/^[0-9+().\-\s]{7,32}$/.test(phone)) {
      return jsonResponse(
        { ok: false, error: "Enter a valid phone number or leave it blank." },
        400,
        origin,
      );
    }
    if (!privacyAcknowledged) {
      return jsonResponse(
        {
          ok: false,
          error: "Please acknowledge the appointment privacy notice.",
        },
        400,
        origin,
      );
    }
    const requestedStart = new Date(dateValue + "T" + timeValue + ":00+02:00")
      .getTime();
    if (
      Number.isFinite(requestedStart) &&
      requestedStart < Date.now() + MINIMUM_BOOKING_NOTICE_MS
    ) {
      return jsonResponse(
        {
          ok: false,
          error:
            "Bookings must be made at least 24 hours before the appointment. Please choose a later time.",
        },
        409,
        origin,
      );
    }
    if (!validSlot(dateValue, timeValue)) {
      return jsonResponse(
        {
          ok: false,
          error:
            "That date or time is not available. Please select another slot.",
        },
        409,
        origin,
      );
    }

    const forwardedFor = request.headers.get("x-forwarded-for") ?? "";
    const clientIp = request.headers.get("cf-connecting-ip")?.trim() ||
      forwardedFor.split(",")[0]?.trim() ||
      "unknown";
    const rateHashes = await Promise.all([
      sha256Hex("ip|" + clientIp),
      sha256Hex("email|" + email),
    ]);
    for (const rateHash of rateHashes) {
      const { data: permitted, error: rateError } = await service.rpc(
        "consume_swayphics_booking_rate_limit",
        { p_identifier_hash: rateHash },
      );
      if (rateError) {
        console.error(
          "Swayphics booking rate limit failed:",
          rateError.message,
        );
        return jsonResponse(
          { ok: false, error: "Booking is temporarily unavailable." },
          503,
          origin,
        );
      }
      if (permitted !== true) {
        return jsonResponse(
          {
            ok: false,
            error: "Too many booking attempts. Please try again later.",
          },
          429,
          origin,
        );
      }
    }

    const startsAt = new Date(dateValue + "T" + timeValue + ":00+02:00");
    const managementToken = createBookingManagementToken();
    if (GOOGLE_CALENDAR_CONFIG.incomplete) {
      return jsonResponse(
        {
          ok: false,
          error: "Calendar availability is temporarily unavailable.",
        },
        503,
        origin,
      );
    }
    if (GOOGLE_CALENDAR_CONFIG.configured) {
      try {
        const calendarBusy = await listGoogleCalendarBusyIntervals({
          config: GOOGLE_CALENDAR_CONFIG,
          startTime: startsAt.toISOString(),
          endTime: new Date(startsAt.getTime() + DURATION_MINUTES * 60 * 1000)
            .toISOString(),
        });
        const requestedEnd = startsAt.getTime() + DURATION_MINUTES * 60 * 1000;
        const overlapsCalendarEvent = calendarBusy.some((interval) =>
          interval.start < requestedEnd && interval.end > startsAt.getTime()
        );
        if (overlapsCalendarEvent) {
          return jsonResponse(
            {
              ok: false,
              error:
                "That time is no longer available. Please choose another slot.",
            },
            409,
            origin,
          );
        }
      } catch (error) {
        const code = googleErrorCode(
          error,
          "GOOGLE_CALENDAR_AVAILABILITY_FAILED",
        );
        console.error(
          "Swayphics Google Calendar pre-booking check failed:",
          code,
        );
        return jsonResponse(
          {
            ok: false,
            error: "Calendar availability is temporarily unavailable.",
          },
          503,
          origin,
        );
      }
    }

    const { data, error } = await service.rpc(
      "create_swayphics_prospect_booking",
      {
        p_appointment_type: appointmentType,
        p_full_name: fullName,
        p_business_name: businessName || null,
        p_email: email,
        p_phone: phone || null,
        p_notes: notes || null,
        p_discussion_channel: discussionChannel,
        p_starts_at: startsAt.toISOString(),
        p_privacy_acknowledged: privacyAcknowledged,
      },
    );

    if (error) {
      if (
        String(error.message ?? "").includes("BOOKING_MINIMUM_NOTICE_NOT_MET")
      ) {
        return jsonResponse(
          {
            ok: false,
            error:
              "Bookings must be made at least 24 hours before the appointment. Please choose a later time.",
          },
          409,
          origin,
        );
      }
      if (String(error.message ?? "").includes("BOOKING_SLOT_TAKEN")) {
        return jsonResponse(
          {
            ok: false,
            error:
              "That time has just been booked. Please choose another available slot.",
          },
          409,
          origin,
        );
      }
      if (String(error.message ?? "").includes("no longer available")) {
        return jsonResponse(
          {
            ok: false,
            error:
              "That time is no longer available. Please choose another slot.",
          },
          409,
          origin,
        );
      }
      console.error("Swayphics booking insert failed:", error.message);
      return jsonResponse(
        {
          ok: false,
          error: "We could not save your booking. Please try again.",
        },
        503,
        origin,
      );
    }

    const booking = Array.isArray(data) ? data[0] : data;
    if (!booking?.booking_reference || !booking?.booking_id) {
      console.error(
        "Swayphics booking RPC returned no booking reference or id.",
      );
      return jsonResponse(
        {
          ok: false,
          error: "We could not confirm your booking. Please contact Swayphics.",
        },
        503,
        origin,
      );
    }

    const { error: managementError } = await service.rpc(
      "prepare_swayphics_booking_management",
      {
        p_booking_id: booking.booking_id,
        p_manage_token: managementToken,
      },
    );
    if (managementError) {
      console.error(
        "Swayphics booking was saved but its customer management link could not be prepared:",
        managementError.message,
      );
    }

    try {
      await syncBookingToGoogleCalendar(service, {
        id: booking.booking_id,
        bookingReference: booking.booking_reference,
        appointmentTitle,
        fullName,
        businessName,
        email,
        phone,
        notes,
        startsAt: startsAt.toISOString(),
        endsAt: new Date(startsAt.getTime() + DURATION_MINUTES * 60 * 1000)
          .toISOString(),
        discussionChannel,
        changeVersion: 0,
      });
    } catch (error) {
      console.error(
        "Swayphics booking was saved but its calendar sync needs attention:",
        googleErrorCode(error, "GOOGLE_CALENDAR_SYNC_FAILED"),
      );
    }

    return jsonResponse(
      {
        ok: true,
        bookingReference: booking.booking_reference,
        appointmentTitle,
        discussionChannel: discussionChannelTitle,
        date: dateValue,
        time: timeValue,
        durationMinutes: DURATION_MINUTES,
        timeZone: TIME_ZONE,
      },
      201,
      origin,
    );
  } catch (error) {
    console.error("Swayphics booking request failed:", error);
    return jsonResponse(
      {
        ok: false,
        error: "We could not process your booking. Please try again.",
      },
      400,
      origin,
    );
  }
});
