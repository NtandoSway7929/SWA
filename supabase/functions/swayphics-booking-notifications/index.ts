import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import {
  buildBookingNotificationPayload,
  deliverBookingNotification,
} from "../_shared/booking-notification-core.mjs";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ??
  "Swayphics <info@swayphics.co.za>";
const MAX_ATTEMPTS = 5;

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function isRetryable(error: unknown) {
  const status = Number(
    typeof error === "object" && error !== null && "status" in error
      ? (error as Record<string, unknown>).status
      : 0,
  );
  const providerCode = String(
    typeof error === "object" && error !== null && "providerCode" in error
      ? (error as Record<string, unknown>).providerCode
      : "",
  );
  if (status === 409 && providerCode === "invalid_idempotent_request") {
    return false;
  }
  return status === 0 || status === 408 || status === 409 || status === 425 ||
    status === 429 || status >= 500;
}

function safeErrorCode(error: unknown) {
  const status = Number(
    typeof error === "object" && error !== null && "status" in error
      ? (error as Record<string, unknown>).status
      : 0,
  );
  if (status > 0) {
    const providerCode = String(
      typeof error === "object" && error !== null && "providerCode" in error
        ? (error as Record<string, unknown>).providerCode
        : "",
    );
    return "RESEND_HTTP_" + status +
      (providerCode ? "_" + providerCode.toUpperCase() : "");
  }
  if (
    error instanceof Error &&
    error.message === "Booking details are incomplete."
  ) {
    return "BOOKING_DETAILS_INCOMPLETE";
  }
  if (
    error instanceof Error &&
    error.message === "Booking recipient details are invalid."
  ) {
    return "BOOKING_RECIPIENT_INVALID";
  }
  if (
    error instanceof Error &&
    error.message === "Resend email delivery is not configured."
  ) {
    return "RESEND_NOT_CONFIGURED";
  }
  return "BOOKING_EMAIL_DELIVERY_FAILED";
}

async function updateDelivery(
  service: any,
  notificationId: string,
  values: Record<string, unknown>,
) {
  const { data, error } = await service
    .from("swayphics_booking_notifications")
    .update({
      ...values,
      updated_at: new Date().toISOString(),
    })
    .eq("id", notificationId)
    .eq("status", "processing")
    .select("id")
    .maybeSingle();

  if (error || !data) {
    throw new Error("Notification delivery state could not be saved.");
  }
}

async function processNotification(service: any, notification: any) {
  const { data: current, error: currentError } = await service
    .from("swayphics_booking_notifications")
    .select("status,provider_payload")
    .eq("id", notification.notification_id)
    .maybeSingle();

  if (currentError) {
    try {
      await updateDelivery(service, notification.notification_id, {
        status: "pending",
        scheduled_for: new Date(Date.now() + 60_000).toISOString(),
        last_error: "NOTIFICATION_STATE_RECHECK_FAILED",
      });
    } catch {
      console.error(
        "Swayphics booking notification recheck could not be recorded.",
      );
    }
    return "retrying";
  }
  if (!current || current.status !== "processing") return "skipped";

  const { data: currentBooking, error: bookingStateError } = await service
    .from("swayphics_bookings")
    .select("status,starts_at")
    .eq("id", notification.booking_id)
    .maybeSingle();

  if (bookingStateError) {
    try {
      await updateDelivery(service, notification.notification_id, {
        status: "pending",
        scheduled_for: new Date(Date.now() + 60_000).toISOString(),
        last_error: "BOOKING_STATE_RECHECK_FAILED",
      });
    } catch {
      console.error("Swayphics booking state recheck could not be recorded.");
    }
    return "retrying";
  }

  const isCancellation = notification.notification_type === "cancellation";
  const requiresManagementLink =
    notification.notification_type === "confirmation" ||
    notification.notification_type === "reschedule_confirmation";
  if (
    requiresManagementLink &&
    !/^[a-f0-9]{64}$/.test(String(notification.management_token ?? ""))
  ) {
    try {
      await updateDelivery(service, notification.notification_id, {
        status: "failed",
        management_token: null,
        last_error: "MANAGEMENT_LINK_NOT_AVAILABLE",
      });
    } catch {
      console.error(
        "Swayphics confirmation without a management link could not be stopped.",
      );
    }
    return "failed";
  }

  const eligible = isCancellation
    ? currentBooking?.status === "cancelled"
    : currentBooking?.status === "confirmed" &&
      Date.parse(currentBooking.starts_at) > Date.now();

  if (!eligible) {
    try {
      await updateDelivery(service, notification.notification_id, {
        status: "skipped",
        management_token: null,
        last_error: "BOOKING_CHANGED_BEFORE_EMAIL_DELIVERY",
      });
    } catch {
      console.error(
        "Stale Swayphics booking notification could not be skipped.",
      );
    }
    return "skipped";
  }

  try {
    let providerPayload = current.provider_payload;
    if (!providerPayload) {
      const candidatePayload = buildBookingNotificationPayload({
        fromEmail: RESEND_FROM_EMAIL,
        booking: notification,
        notificationType: notification.notification_type,
      });
      const { data: persisted, error: persistError } = await service
        .from("swayphics_booking_notifications")
        .update({
          provider_payload: candidatePayload,
          updated_at: new Date().toISOString(),
        })
        .eq("id", notification.notification_id)
        .eq("status", "processing")
        .is("provider_payload", null)
        .select("provider_payload")
        .maybeSingle();

      if (persistError) {
        throw new Error("Notification payload snapshot could not be saved.");
      }
      if (persisted?.provider_payload) {
        providerPayload = persisted.provider_payload;
      } else {
        const { data: existing, error: existingError } = await service
          .from("swayphics_booking_notifications")
          .select("provider_payload")
          .eq("id", notification.notification_id)
          .maybeSingle();
        if (existingError || !existing?.provider_payload) {
          throw new Error("Notification payload snapshot could not be loaded.");
        }
        providerPayload = existing.provider_payload;
      }
    }

    const providerMessageId = await deliverBookingNotification({
      resendApiKey: RESEND_API_KEY,
      fromEmail: RESEND_FROM_EMAIL,
      booking: notification,
      notificationType: notification.notification_type,
      payload: providerPayload,
    });

    await updateDelivery(service, notification.notification_id, {
      status: "sent",
      provider_message_id: providerMessageId,
      sent_at: new Date().toISOString(),
      last_error: null,
      management_token: null,
      provider_payload: null,
    });
    return "sent";
  } catch (error) {
    const attemptCount = Number(notification.attempt_count ?? 0);
    const retry = isRetryable(error) && attemptCount < MAX_ATTEMPTS;
    const retryMinutes = Math.min(
      60,
      5 * 2 ** Math.max(0, attemptCount - 1),
    );
    const status = retry ? "pending" : "failed";
    const errorCode = safeErrorCode(error);

    try {
      await updateDelivery(service, notification.notification_id, {
        status,
        scheduled_for: retry
          ? new Date(Date.now() + retryMinutes * 60 * 1000).toISOString()
          : notification.scheduled_for,
        last_error: errorCode,
        management_token: retry ? notification.management_token : null,
        provider_payload: retry ? undefined : null,
      });
    } catch {
      console.error("Swayphics booking notification state update failed.");
    }

    return retry ? "retrying" : "failed";
  }
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "Method not allowed." }, 405);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return jsonResponse(
      { ok: false, error: "Notification service is not configured." },
      503,
    );
  }

  if (!RESEND_API_KEY) {
    return jsonResponse(
      { ok: false, error: "Transactional email delivery is not configured." },
      503,
    );
  }

  const token = (request.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (token.length < 32 || token.length > 512) {
    return jsonResponse({ ok: false, error: "Authentication required." }, 401);
  }

  const service: any = createClient<any>(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const { data: notifications, error } = await service.rpc(
    "claim_swayphics_booking_notifications",
    { p_token: token, p_limit: 10 },
  );

  if (error) {
    if (
      error.code === "42501" ||
      String(error.message ?? "").includes("BOOKING_NOTIFICATION_UNAUTHORIZED")
    ) {
      return jsonResponse(
        { ok: false, error: "Authentication required." },
        401,
      );
    }
    console.error("Swayphics booking notification queue could not be claimed.");
    return jsonResponse(
      { ok: false, error: "Notification queue is temporarily unavailable." },
      503,
    );
  }

  const rows = Array.isArray(notifications) ? notifications : [];
  const outcomes = await Promise.all(
    rows.map((notification: any) => processNotification(service, notification)),
  );

  return jsonResponse({
    ok: true,
    processed: rows.length,
    sent: outcomes.filter((result) => result === "sent").length,
    retrying: outcomes.filter((result) => result === "retrying").length,
    failed: outcomes.filter((result) => result === "failed").length,
  });
});
