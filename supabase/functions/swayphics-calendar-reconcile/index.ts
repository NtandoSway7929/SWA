import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import {
  getGoogleAccessToken,
  getGoogleCalendarConfiguration,
  googleCalendarEventId,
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
const MAX_BOOKINGS = 250;
const WINDOW_PAST_DAYS = 30;
const WINDOW_FUTURE_DAYS = 180;

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" },
  });
}

function safeText(value: unknown, max = 120) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

async function listManagedEvents(accessToken: string, start: string, end: string) {
  const events: Record<string, any>[] = [];
  let pageToken = "";
  let pages = 0;
  do {
    const url = new URL(GOOGLE_API + "/calendars/" + encodeURIComponent(CALENDAR_CONFIG.calendarId) + "/events");
    url.searchParams.set("timeMin", start);
    url.searchParams.set("timeMax", end);
    url.searchParams.set("singleEvents", "true");
    url.searchParams.set("showDeleted", "false");
    url.searchParams.set("maxResults", "2500");
    url.searchParams.set("fields", "nextPageToken,items(id,status,start,end,htmlLink,extendedProperties)");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, {
      headers: { Authorization: "Bearer " + accessToken },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error("GOOGLE_CALENDAR_EVENT_LIST_FAILED");
    const payload = await response.json();
    if (Array.isArray(payload.items)) events.push(...payload.items);
    pageToken = String(payload.nextPageToken ?? "");
    pages += 1;
    if (pageToken && pages >= 5) throw new Error("GOOGLE_CALENDAR_RECONCILIATION_WINDOW_TOO_LARGE");
  } while (pageToken);
  return events;
}

function timeValue(value: any) {
  const raw = value?.dateTime ?? (value?.date ? value.date + "T00:00:00+02:00" : "");
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ ok: false, error: "POST is required." }, 405);
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !SUPABASE_URL || !SERVICE_ROLE_KEY) return json({ ok: false, error: "Administrator authentication is required." }, 401);

  const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await service.auth.getUser(token);
  if (userError || !userData.user) return json({ ok: false, error: "Administrator authentication is required." }, 401);
  const { data: admin, error: adminError } = await service
    .from("admin_users").select("user_id,role").eq("user_id", userData.user.id)
    .eq("active", true).in("role", ["owner", "team_member"]).maybeSingle();
  if (adminError || !admin) return json({ ok: false, error: "An active Swayphics administrator account is required." }, 403);
  if (!CALENDAR_CONFIG.configured) return json({ ok: false, error: "Google Calendar is not configured." }, 409);

  const now = new Date();
  const start = new Date(now.getTime() - WINDOW_PAST_DAYS * 86400000).toISOString();
  const end = new Date(now.getTime() + WINDOW_FUTURE_DAYS * 86400000).toISOString();
  const { data: bookings, error: bookingError } = await service
    .from("swayphics_bookings")
    .select("id,booking_reference,appointment_type,starts_at,ends_at,status,calendar_sync_status,calendar_event_id")
    .in("status", ["confirmed", "cancelled"])
    .gte("starts_at", start).lte("starts_at", end)
    .order("starts_at", { ascending: true }).limit(MAX_BOOKINGS + 1);
  if (bookingError) return json({ ok: false, error: "Booking reconciliation inventory could not be loaded." }, 503);\n  if ((bookings ?? []).length > MAX_BOOKINGS) {\n    return json({ ok: false, error: "The reconciliation window contains more bookings than the safe scan limit. Narrow the window before retrying." }, 413);\n  }

  try {
    const accessToken = await getGoogleAccessToken({ config: CALENDAR_CONFIG });
    const events = await listManagedEvents(accessToken, start, end);
    const byBooking = new Map<string, Record<string, any>[]>();
    for (const event of events) {
      const bookingId = safeText(event?.extendedProperties?.private?.swayphicsBookingId, 64);
      if (!bookingId) continue;
      const rows = byBooking.get(bookingId) ?? [];
      rows.push(event);
      byBooking.set(bookingId, rows);
    }

    const findings: Record<string, unknown>[] = [];
    for (const booking of bookings ?? []) {
      const matches = byBooking.get(String(booking.id)) ?? [];
      const expectedId = await googleCalendarEventId(booking.id);
      if (matches.length > 1) {
        findings.push({
          bookingId: booking.id,
          bookingReference: booking.booking_reference,
          bookingStatus: booking.status,
          kind: "duplicate_events",
          eventCount: matches.length,
          suggestedAction: "manual_review",
          approvalRequired: true,
        });
        continue;
      }
      if (booking.status === "confirmed" && matches.length === 0) {
        findings.push({
          bookingId: booking.id,
          bookingReference: booking.booking_reference,
          bookingStatus: booking.status,
          kind: "missing_event",
          suggestedAction: "retry_calendar_sync",
          approvalRequired: true,
        });
        continue;
      }
      if (booking.status === "cancelled" && matches.length === 1) {
        findings.push({
          bookingId: booking.id,
          bookingReference: booking.booking_reference,
          bookingStatus: booking.status,
          kind: "cancelled_booking_has_event",
          suggestedAction: "retry_calendar_sync",
          approvalRequired: true,
        });
        continue;
      }
      if (matches.length === 1) {
        const event = matches[0];
        const starts = timeValue(event.start);
        const ends = timeValue(event.end);
        const expectedStart = Date.parse(booking.starts_at);
        const expectedEnd = Date.parse(booking.ends_at);
        if (event.id !== expectedId || starts !== expectedStart || ends !== expectedEnd) {
          findings.push({
            bookingId: booking.id,
            bookingReference: booking.booking_reference,
            bookingStatus: booking.status,
            kind: "event_out_of_sync",
            suggestedAction: "retry_calendar_sync",
            approvalRequired: true,
          });
        }
      }
    }

    return json({
      ok: true,
      readOnly: true,
      calendarMutationsPerformed: 0,
      scannedBookingCount: (bookings ?? []).length,
      scannedManagedEventCount: events.length,
      window: { start, end },
      findings,
      note: "Findings are proposals only. Calendar event creation, updates and deletion require a separate explicit administrator approval through the existing recovery workflow.",
    });
  } catch {
    return json({ ok: false, error: "Google Calendar reconciliation scan failed. No Calendar events were changed." }, 503);
  }
});
