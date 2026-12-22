import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import {
  getGoogleCalendarConfiguration,
  listGoogleCalendarBusyIntervals,
} from "../_shared/google-calendar.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ??
  "Swayphics <info@swayphics.co.za>";
const CALENDAR_HEALTH_ALERT_EMAIL =
  Deno.env.get("CALENDAR_HEALTH_ALERT_EMAIL") ??
    "swayphics@gmail.com";
const CALENDAR_CONFIG = getGoogleCalendarConfiguration({
  clientId: Deno.env.get("GOOGLE_CALENDAR_CLIENT_ID"),
  clientSecret: Deno.env.get("GOOGLE_CALENDAR_CLIENT_SECRET"),
  refreshToken: Deno.env.get("GOOGLE_CALENDAR_REFRESH_TOKEN"),
  calendarId: Deno.env.get("GOOGLE_CALENDAR_ID"),
});
const TIME_ZONE = "Africa/Johannesburg";
const CHECK_WINDOW_HOURS = 24;

type HealthStatus = "connected" | "error" | "incomplete" | "not_configured";
type AlertKind = "failure" | "recovery";

function response(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function safeDiagnostic(error: unknown) {
  const value = typeof error === "object" && error !== null
    ? error as Record<string, unknown>
    : {};
  const code = typeof value.code === "string" &&
      /^[A-Z0-9_]{1,80}$/.test(value.code)
    ? value.code
    : "GOOGLE_CALENDAR_CONNECTION_CHECK_FAILED";
  const providerErrorCode = typeof value.providerErrorCode === "string" &&
      /^[a-z_]{1,48}$/.test(value.providerErrorCode)
    ? value.providerErrorCode
    : null;
  const status = Number(value.status);
  return {
    diagnosticCode: code,
    providerErrorCode,
    httpStatus: Number.isInteger(status) && status >= 100 && status <= 599
      ? status
      : null,
  };
}

function formatTime(value: string) {
  return new Date(value).toLocaleString("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: TIME_ZONE,
  }) + " SAST";
}

function htmlEscape(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function sendOwnerAlert(
  service: any,
  alert: {
    id: string;
    kind: AlertKind;
    correlationId: string;
    status: HealthStatus;
    diagnosticCode: string | null;
    providerErrorCode: string | null;
    httpStatus: number | null;
    checkedAt: string;
  },
) {
  if (!RESEND_API_KEY) throw new Error("RESEND_NOT_CONFIGURED");

  const { data: owners, error: ownersError } = await service
    .from("admin_users")
    .select("email")
    .eq("active", true)
    .eq("role", "owner");

  if (ownersError) throw new Error("OWNER_EMAIL_LOOKUP_FAILED");

  const recipients = Array.from(
    new Set(
      (Array.isArray(owners) ? owners : [])
        .map((owner: { email?: string | null }) =>
          String(owner.email ?? "").trim()
        )
        .filter((email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)),
    ),
  );

  if (
    !recipients.length &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(CALENDAR_HEALTH_ALERT_EMAIL.trim())
  ) {
    recipients.push(CALENDAR_HEALTH_ALERT_EMAIL.trim());
  }
  if (!recipients.length) throw new Error("OWNER_EMAIL_UNAVAILABLE");

  const failure = alert.kind === "failure";
  const subject = failure
    ? "Action required: Swayphics Google Calendar connection"
    : "Resolved: Swayphics Google Calendar connection restored";
  const lines = failure
    ? [
      "The scheduled Swayphics Google Calendar health check could not verify the appointments calendar.",
      "",
      "Status: " + alert.status,
      "Diagnostic: " + (alert.diagnosticCode ?? "Not available"),
      "Google error: " + (alert.providerErrorCode ?? "Not available"),
      "HTTP status: " +
      (alert.httpStatus === null ? "Not available" : String(alert.httpStatus)),
      "Checked: " + formatTime(alert.checkedAt),
      "",
      "Customer availability checks must continue to fail safely until the connection is restored.",
      "Open Swayphics Admin → Settings → Calendar integration, review the diagnostic and re-authorise Google only if required.",
    ]
    : [
      "The Swayphics Google Calendar health check has succeeded again.",
      "",
      "Status: Connected",
      "Checked: " + formatTime(alert.checkedAt),
      "",
      "Swayphics can refresh its Google OAuth credentials and read the appointments calendar.",
      "No calendar events or bookings were changed by this health check.",
    ];
  const textBody = lines.join("\n");
  const htmlBody =
    '<div style="font-family:Arial,sans-serif;line-height:1.6;color:#172033">' +
    "<h2>" + htmlEscape(subject) +
    '</h2><pre style="white-space:pre-wrap;font:14px/1.6 Arial,sans-serif">' +
    htmlEscape(textBody) + "</pre></div>";

  const result = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": "swayphics-calendar-health-" + alert.correlationId,
    },
    body: JSON.stringify({
      from: RESEND_FROM_EMAIL,
      to: recipients,
      subject,
      text: textBody,
      html: htmlBody,
    }),
    signal: AbortSignal.timeout(12_000),
  });

  if (!result.ok) throw new Error("RESEND_HTTP_" + result.status);
}

function chooseAlert(
  previous: Record<string, unknown> | null,
  status: HealthStatus,
): { kind: AlertKind | null; correlationId: string | null } {
  const previousStatus = String(previous?.status ?? "");
  const previousKind = previous?.alert_kind;
  const previousDelivery = previous?.alert_delivery_status;
  const previousCorrelation = typeof previous?.alert_correlation_id === "string"
    ? previous.alert_correlation_id
    : null;

  if (status !== "connected") {
    const continuingFailure = previousStatus !== "connected" &&
      previousKind === "failure" &&
      (previousDelivery === "pending" || previousDelivery === "failed") &&
      previousCorrelation;
    if (continuingFailure) {
      return { kind: "failure", correlationId: previousCorrelation };
    }
    if (
      !previous || previousStatus === "connected" || previousStatus !== status
    ) {
      return { kind: "failure", correlationId: crypto.randomUUID() };
    }
    return { kind: null, correlationId: null };
  }

  const retryingRecovery = previousStatus === "connected" &&
    previousKind === "recovery" &&
    (previousDelivery === "pending" || previousDelivery === "failed") &&
    previousCorrelation;
  if (retryingRecovery) {
    return { kind: "recovery", correlationId: previousCorrelation };
  }
  if (previous && previousStatus !== "connected") {
    return { kind: "recovery", correlationId: crypto.randomUUID() };
  }
  return { kind: null, correlationId: null };
}

async function runHealthCheck(
  service: any,
  now = new Date(),
) {
  const checkedAt = now.toISOString();
  let status: HealthStatus = "connected";
  let diagnosticCode: string | null = null;
  let providerErrorCode: string | null = null;
  let httpStatus: number | null = null;
  let busyIntervalCount: number | null = null;

  if (!CALENDAR_CONFIG.configured) {
    status = CALENDAR_CONFIG.incomplete ? "incomplete" : "not_configured";
    diagnosticCode = CALENDAR_CONFIG.incomplete
      ? "GOOGLE_CALENDAR_CONFIGURATION_INCOMPLETE"
      : "GOOGLE_CALENDAR_NOT_CONFIGURED";
  } else {
    try {
      const busy = await listGoogleCalendarBusyIntervals({
        config: CALENDAR_CONFIG,
        startTime: checkedAt,
        endTime: new Date(now.getTime() + CHECK_WINDOW_HOURS * 60 * 60 * 1000)
          .toISOString(),
      });
      busyIntervalCount = busy.length;
    } catch (error) {
      status = "error";
      const diagnostics = safeDiagnostic(error);
      diagnosticCode = diagnostics.diagnosticCode;
      providerErrorCode = diagnostics.providerErrorCode;
      httpStatus = diagnostics.httpStatus;
    }
  }

  const { data: previousRows, error: historyError } = await service
    .from("swayphics_calendar_health_checks")
    .select("status,alert_kind,alert_correlation_id,alert_delivery_status")
    .order("checked_at", { ascending: false })
    .limit(1);

  if (historyError) throw new Error("CALENDAR_HEALTH_HISTORY_READ_FAILED");

  const previous = Array.isArray(previousRows) && previousRows.length
    ? previousRows[0] as Record<string, unknown>
    : null;
  const alert = chooseAlert(previous, status);
  const { data: check, error: insertError } = await service
    .from("swayphics_calendar_health_checks")
    .insert({
      checked_at: checkedAt,
      status,
      diagnostic_code: diagnosticCode,
      provider_error_code: providerErrorCode,
      http_status: httpStatus,
      busy_interval_count: busyIntervalCount,
      alert_kind: alert.kind,
      alert_correlation_id: alert.correlationId,
      alert_delivery_status: alert.kind ? "pending" : "not_required",
    })
    .select("id")
    .single();

  if (insertError || !check?.id) {
    throw new Error("CALENDAR_HEALTH_HISTORY_WRITE_FAILED");
  }

  let alertDeliveryStatus = alert.kind ? "pending" : "not_required";
  let alertErrorCode: string | null = null;
  let alertSentAt: string | null = null;

  if (alert.kind && alert.correlationId) {
    try {
      await sendOwnerAlert(service, {
        id: check.id,
        kind: alert.kind,
        correlationId: alert.correlationId,
        status,
        diagnosticCode,
        providerErrorCode,
        httpStatus,
        checkedAt,
      });
      alertDeliveryStatus = "sent";
      alertSentAt = new Date().toISOString();
    } catch (error) {
      alertDeliveryStatus = "failed";
      const message = error instanceof Error ? error.message : "";
      alertErrorCode = /^[A-Z0-9_]{1,80}$/.test(message)
        ? message
        : "CALENDAR_HEALTH_ALERT_DELIVERY_FAILED";
      console.error(
        "Swayphics Calendar health alert delivery failed:",
        alertErrorCode,
      );
    }

    const { error: updateError } = await service
      .from("swayphics_calendar_health_checks")
      .update({
        alert_delivery_status: alertDeliveryStatus,
        alert_sent_at: alertSentAt,
        alert_error_code: alertErrorCode,
      })
      .eq("id", check.id);

    if (updateError) {
      console.error(
        "Swayphics Calendar health alert state could not be updated.",
      );
    }
  }

  return {
    ok: true,
    checkedAt,
    status,
    busyIntervalsChecked: busyIntervalCount,
    alertDeliveryStatus,
  };
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return response({ ok: false, error: "Method not allowed." }, 405);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return response(
      { ok: false, error: "Health monitor is not configured." },
      503,
    );
  }

  const token = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return response({ ok: false, error: "Authentication required." }, 401);
  }

  const service = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authorized, error: authError } = await service.rpc(
    "verify_swayphics_calendar_health_token",
    { p_token: token },
  );

  if (authError || authorized !== true) {
    return response({ ok: false, error: "Authentication required." }, 401);
  }

  try {
    return response(await runHealthCheck(service));
  } catch {
    console.error(
      "Swayphics Calendar scheduled health check could not complete.",
    );
    return response({
      ok: false,
      error: "Calendar health check could not be recorded.",
    }, 503);
  }
});
