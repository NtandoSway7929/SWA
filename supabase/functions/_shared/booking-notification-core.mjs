export const BOOKING_NOTIFICATION_TYPES = Object.freeze([
  "confirmation",
  "reminder_24h",
  "reminder_1h",
  "reschedule_confirmation",
  "cancellation",
]);

const APPOINTMENT_TITLES = Object.freeze({
  "introductory-consultation": "Introductory Consultation",
  "brand-design-consultation": "Brand & Design Consultation",
  "website-digital-consultation": "Website & Digital Consultation",
  "general-project-consultation": "General Project Consultation",
});

const CHANNEL_TITLES = Object.freeze({
  "google-meet": "Google Meet",
  whatsapp: "WhatsApp",
  "phone-call": "Phone call",
});

const TIME_ZONE = "Africa/Johannesburg";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function validMeetUrl(value) {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" &&
        url.hostname === "meet.google.com" &&
        /^\/[a-z0-9-]+\/?$/i.test(url.pathname)
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function appointmentSchedule(startsAt, endsAt) {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (
    Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start
  ) {
    throw new Error("Booking schedule is invalid.");
  }

  const date = new Intl.DateTimeFormat("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(start);
  const timeFormatter = new Intl.DateTimeFormat("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: TIME_ZONE,
  });

  return {
    date,
    startTime: timeFormatter.format(start),
    endTime: timeFormatter.format(end),
    durationMinutes: Math.round((end.getTime() - start.getTime()) / 60000),
  };
}

export function buildBookingNotification(booking, notificationType) {
  if (!BOOKING_NOTIFICATION_TYPES.includes(notificationType)) {
    throw new Error("Booking notification type is invalid.");
  }

  const fullName = String(booking?.full_name ?? "").trim();
  const recipient = String(booking?.email ?? "").trim().toLowerCase();
  const bookingReference = String(booking?.booking_reference ?? "").trim();
  const appointmentTitle = APPOINTMENT_TITLES[booking?.appointment_type];
  const channelTitle = CHANNEL_TITLES[booking?.discussion_channel];
  if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error("Booking recipient details are invalid.");
  }
  if (!bookingReference || !appointmentTitle || !channelTitle) {
    throw new Error("Booking details are incomplete.");
  }

  const schedule = appointmentSchedule(booking.starts_at, booking.ends_at);
  const previousSchedule =
    booking.previous_starts_at && booking.previous_ends_at
      ? appointmentSchedule(
        booking.previous_starts_at,
        booking.previous_ends_at,
      )
      : null;
  const isConfirmation = notificationType === "confirmation";
  const isDayReminder = notificationType === "reminder_24h";
  const isCancellation = notificationType === "cancellation";
  const isReschedule = notificationType === "reschedule_confirmation";
  const isReminder = notificationType === "reminder_24h" ||
    notificationType === "reminder_1h";

  const heading = isConfirmation
    ? "Your consultation is confirmed."
    : isCancellation
    ? "Your consultation has been cancelled."
    : isReschedule
    ? "Your consultation has been rescheduled."
    : isDayReminder
    ? "Your consultation is tomorrow."
    : "Your consultation starts in about an hour.";

  const subject = isConfirmation
    ? "Your Swayphics consultation is confirmed | " + bookingReference
    : isCancellation
    ? "Cancellation confirmed | Swayphics " + bookingReference
    : isReschedule
    ? "Your Swayphics consultation has been rescheduled | " + bookingReference
    : isDayReminder
    ? "Reminder: your Swayphics consultation is tomorrow"
    : "Starting soon: your Swayphics consultation";

  const safeMeetUrl =
    !isCancellation && booking.discussion_channel === "google-meet"
      ? validMeetUrl(booking.google_meet_url)
      : "";

  let connectionText = "";
  if (!isCancellation && booking.discussion_channel === "google-meet") {
    connectionText = safeMeetUrl
      ? "Join your consultation using the Google Meet link below."
      : "Your Google Meet joining link is not included in this email. Please contact info@swayphics.co.za before the consultation to confirm the joining details.";
  } else if (!isCancellation && booking.discussion_channel === "whatsapp") {
    connectionText =
      "We will connect with you on WhatsApp using the number you provided.";
  } else if (!isCancellation) {
    connectionText = "We will call the number you provided.";
  }

  const manageToken = String(booking?.management_token ?? "");
  const managementUrl = (isConfirmation || isReschedule) &&
      /^[a-f0-9]{64}$/.test(manageToken)
    ? "https://booking.swayphics.co.za/manage/#token=" + manageToken
    : "";

  const introText = isConfirmation
    ? "Your Swayphics consultation has been booked. The consultation is free."
    : isCancellation
    ? "Your cancellation has been recorded. No further appointment reminders will be sent."
    : isReschedule
    ? "Your Swayphics consultation has been moved to the new time shown below. Your booking reference remains the same."
    : "This is a reminder of your upcoming Swayphics consultation.";

  const greeting = "Hello " + fullName + ",";
  const scheduleText = [
    "Appointment: " + appointmentTitle,
    "Date: " + schedule.date,
    "Time: " + schedule.startTime + "–" + schedule.endTime + " SAST",
    "Duration: " + schedule.durationMinutes + " minutes",
    "Discussion channel: " + channelTitle,
    "Booking reference: " + bookingReference,
  ].join("\n");

  const previousText = isReschedule && previousSchedule
    ? [
      "Previous appointment:",
      previousSchedule.date + " · " + previousSchedule.startTime +
      "–" + previousSchedule.endTime + " SAST",
      "",
    ].join("\n")
    : "";

  const manageText = managementUrl
    ? "\nManage your appointment: " + managementUrl +
      "\nYou may cancel or reschedule up to 24 hours before your appointment."
    : "";
  const meetText = safeMeetUrl ? "\nGoogle Meet: " + safeMeetUrl : "";

  const plainText = [
    heading,
    "",
    greeting,
    "",
    introText,
    "",
    previousText + scheduleText,
    connectionText,
    "",
    managementUrl
      ? "You may cancel or reschedule up to 24 hours before your appointment using the secure link below."
      : "Need help? Reply to this email or contact info@swayphics.co.za.",
    "",
    "Kind regards,",
    "Lesego Gumede",
    "Swayphics | Creative & Design Lab",
    "https://swayphics.co.za",
  ].join("\n") + meetText + manageText;

  const details = [
    ["Appointment", appointmentTitle],
    ["Date", schedule.date],
    ["Time", schedule.startTime + "–" + schedule.endTime + " SAST"],
    ["Duration", schedule.durationMinutes + " minutes"],
    ["Discussion channel", channelTitle],
    ["Booking reference", bookingReference],
  ];
  const rows = details.map((entry) =>
    '<tr><td style="padding:10px 12px;color:#65738A;font-size:13px;border-bottom:1px solid #E8EDF5;">' +
    escapeHtml(entry[0]) +
    '</td><td style="padding:10px 12px;color:#081533;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #E8EDF5;">' +
    escapeHtml(entry[1]) +
    "</td></tr>"
  ).join("");

  const previousMarkup = isReschedule && previousSchedule
    ? '<p style="font-size:12px;line-height:1.7;color:#7B8799;margin:0 0 18px;">Previous appointment: ' +
      escapeHtml(
        previousSchedule.date + " · " + previousSchedule.startTime + "–" +
          previousSchedule.endTime + " SAST",
      ) +
      "</p>"
    : "";

  const meetMarkup = safeMeetUrl
    ? '<p style="margin:22px 0 0;"><a href="' + escapeHtml(safeMeetUrl) +
      '" style="display:inline-block;background:#0152F4;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:13px;padding:13px 18px;border-radius:8px;">Join Google Meet</a></p>'
    : "";

  const manageMarkup = managementUrl
    ? '<p style="margin:22px 0 0;"><a href="' + escapeHtml(managementUrl) +
      '" style="display:inline-block;background:#0152F4;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:13px;padding:13px 18px;border-radius:8px;">Manage appointment</a></p>' +
      '<p style="font-size:11px;line-height:1.7;color:#7B8799;margin:12px 0 0;">For security, this link is personal to your booking. You may cancel or reschedule up to 24 hours before the appointment.</p>'
    : "";

  const supportText = isCancellation
    ? "Need help? Reply to this email or contact "
    : "Need to make a change? Reply to this email or contact ";

  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:28px 12px;background:#F4F7FC;font-family:Arial,Helvetica,sans-serif;color:#081533;">' +
    '<div style="max-width:620px;margin:0 auto;background:#FFFFFF;border:1px solid #E1E7F0;border-radius:16px;overflow:hidden;">' +
    '<div style="height:5px;background:#0152F4;"></div>' +
    '<div style="padding:26px 28px 20px;border-bottom:1px solid #E7ECF4;"><div style="font-size:18px;font-weight:800;letter-spacing:1px;color:#002096;">SWAYPHICS</div><div style="margin-top:4px;font-size:10px;letter-spacing:1.4px;font-weight:700;color:#74839A;">CREATIVE &amp; DESIGN LAB</div></div>' +
    '<div style="padding:30px 28px 32px;"><h1 style="font-size:23px;line-height:1.3;margin:0 0 20px;color:#081533;">' +
    escapeHtml(heading) +
    '</h1><p style="font-size:14px;line-height:1.7;color:#56627A;margin:0 0 12px;">' +
    escapeHtml(greeting) +
    '</p><p style="font-size:14px;line-height:1.7;color:#56627A;margin:0 0 22px;">' +
    escapeHtml(introText) +
    "</p>" + previousMarkup +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #E7ECF4;border-radius:10px;border-collapse:separate;border-spacing:0;overflow:hidden;">' +
    rows +
    "</table>" +
    (connectionText
      ? '<p style="font-size:13px;line-height:1.7;color:#56627A;margin:22px 0 0;">' +
        escapeHtml(connectionText) + "</p>"
      : "") +
    meetMarkup + manageMarkup +
    '<p style="font-size:12px;line-height:1.7;color:#7B8799;margin:22px 0 0;">' +
    supportText +
    '<a href="mailto:info@swayphics.co.za" style="color:#0152F4;">info@swayphics.co.za</a>.</p>' +
    '<p style="font-size:13px;line-height:1.7;color:#56627A;margin:26px 0 0;">Kind regards,<br><strong style="color:#081533;">Lesego Gumede</strong><br>Swayphics</p></div>' +
    '<div style="padding:17px 28px;background:#F7FAFF;border-top:1px solid #E7ECF4;font-size:10px;line-height:1.6;color:#7B8799;">' +
    '<strong style="color:#081533;">SWAYPHICS</strong> · Empowering through design.<br><a href="https://swayphics.co.za" style="color:#0152F4;">swayphics.co.za</a> · <a href="https://swayphics.co.za/privacy-policy/" style="color:#56627A;">Privacy Policy</a><br>© 2026 Swayphics. This is a transactional booking message, not a marketing email.</div>' +
    "</div></body></html>";

  return { subject, text: plainText, html };
}

export function buildBookingNotificationPayload({
  fromEmail = "Swayphics <info@swayphics.co.za>",
  booking,
  notificationType,
}) {
  const email = String(booking?.email ?? "").trim().toLowerCase();
  const message = buildBookingNotification(booking, notificationType);
  return {
    from: fromEmail,
    to: [email],
    reply_to: "info@swayphics.co.za",
    subject: message.subject,
    text: message.text,
    html: message.html,
    tags: [
      { name: "category", value: "booking_notification" },
      { name: "notification_type", value: notificationType },
    ],
  };
}

export async function deliverBookingNotification({
  resendApiKey,
  fromEmail = "Swayphics <info@swayphics.co.za>",
  booking,
  notificationType,
  payload = null,
  fetchImpl = fetch,
}) {
  if (!resendApiKey) {
    throw new Error("Resend email delivery is not configured.");
  }
  const bookingId = String(booking?.booking_id ?? booking?.id ?? "").trim();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(bookingId)
  ) {
    throw new Error("Booking identifier is invalid.");
  }
  const requestPayload = payload ??
    buildBookingNotificationPayload({ fromEmail, booking, notificationType });
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + resendApiKey,
      "Content-Type": "application/json",
      "Idempotency-Key": "swayphics-booking-" + bookingId + "-" +
        notificationType + "-" + (booking.notification_key || "initial"),
    },
    body: JSON.stringify(requestPayload),
    signal: AbortSignal.timeout(10000),
  });

  const responseText = await response.text();
  let result = {};
  try {
    result = responseText ? JSON.parse(responseText) : {};
  } catch {
    result = {};
  }
  if (!response.ok) {
    const error = new Error("Resend rejected the booking notification.");
    error.status = response.status;
    const providerCode = String(result?.name ?? result?.code ?? "").trim();
    if (/^[a-z0-9_]{1,64}$/i.test(providerCode)) {
      error.providerCode = providerCode;
    }
    throw error;
  }
  if (!result.id) throw new Error("Resend did not return a message ID.");
  return String(result.id);
}
