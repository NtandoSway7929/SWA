import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const RESEND_FROM_EMAIL = Deno.env.get("RESEND_FROM_EMAIL") ??
  "The Swayphics Edit <info@swayphics.co.za>";
const REPLY_TO = "info@swayphics.co.za";

const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za",
  "https://insights.swayphics.co.za",
]);
const CONSENT_TEXT =
  "I agree to receive The Swayphics Edit by email. I understand that I can unsubscribe at any time.";
const MAX_REQUEST_BYTES = 8 * 1024;
const CONFIRMATION_WINDOW_SECONDS = 24 * 60 * 60;
const RATE_LIMITS = {
  newsletter_ip: { attempts: 5, windowSeconds: 60 * 60 },
  newsletter_email: { attempts: 3, windowSeconds: 24 * 60 * 60 },
} as const;

function corsHeaders(origin: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  origin: string,
  additionalHeaders: Record<string, string> = {},
): Response {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders(origin), ...additionalHeaders },
  });
}

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, maxLength);
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[character] ?? character
  );
}

function createToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacIdentifier(value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SERVICE_ROLE_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function consumeRateLimit(
  db: any,
  scope: keyof typeof RATE_LIMITS,
  identifier: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const identifierHash = await hmacIdentifier(scope + ":" + identifier);
  const limits = RATE_LIMITS[scope];
  const { data, error } = await db.rpc(
    "take_business_assessment_rate_limit",
    {
      p_scope: scope,
      p_identifier_hash: identifierHash,
      p_max_attempts: limits.attempts,
      p_window_seconds: limits.windowSeconds,
    },
  );

  if (error || !Array.isArray(data) || !data[0]) {
    throw new Error("Newsletter rate-limit check is unavailable.");
  }

  return {
    allowed: data[0].allowed === true,
    retryAfterSeconds: Math.max(
      1,
      Number(data[0].retry_after_seconds || 60),
    ),
  };
}

async function sendConfirmationEmail(
  email: string,
  rawToken: string,
): Promise<void> {
  if (!RESEND_API_KEY) {
    throw new Error(
      "Newsletter email delivery is not configured. Add RESEND_API_KEY to Supabase Edge Function secrets.",
    );
  }

  const confirmationUrl =
    "https://insights.swayphics.co.za/#newsletter-confirm=" +
    encodeURIComponent(rawToken);
  const oneClickUnsubscribeUrl = SUPABASE_URL +
    "/functions/v1/swayphics-newsletter?action=unsubscribe&token=" +
    encodeURIComponent(rawToken);
  const unsubscribePageUrl =
    "https://insights.swayphics.co.za/#newsletter-unsubscribe=" +
    encodeURIComponent(rawToken);

  const safeConfirmationUrl = escapeHtml(confirmationUrl);
  const safeUnsubscribeUrl = escapeHtml(unsubscribePageUrl);
  // Email-safe, table-based markup keeps the confirmation readable in
  // Gmail, Outlook and mobile clients. The hidden preheader controls inbox preview text.
  // Swayphics Insights branding: white canvas, editorial typography hierarchy,
  // violet/cyan accents, and a solid accessible-violet primary action.
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>Confirm your subscription</title>
  <style>
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; -webkit-text-size-adjust: 100%; }
    table { border-collapse: collapse; }
    a { text-decoration: none; }
    @media screen and (max-width: 600px) {
      .email-shell { width: 100% !important; }
      .email-pad { padding-left: 24px !important; padding-right: 24px !important; }
      .email-title { font-size: 26px !important; line-height: 1.2 !important; }
      .insights-logo { width: 174px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F7F8FA;font-family:Arial,Helvetica,sans-serif;color:#242630;-webkit-text-size-adjust:100%;">
  <div style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;max-height:0;max-width:0;overflow:hidden;mso-hide:all;">Confirm your email to complete your subscription to The Swayphics Edit.&#8203;&nbsp;&zwnj;&nbsp;&#8203;&nbsp;&zwnj;&nbsp;&#8203;&nbsp;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#F7F8FA;">
    <tr>
      <td align="center" style="padding:32px 14px;">
        <table role="presentation" class="email-shell" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;background-color:#FFFFFF;border:1px solid #E6E8ED;">
          <tr>
            <td class="email-pad" style="padding:38px 42px 18px;">
              <a href="https://insights.swayphics.co.za/" style="display:inline-block;text-decoration:none;">
                <img class="insights-logo" src="https://insights.swayphics.co.za/assets/swayphics-insights-logo.webp" width="194" height="67" alt="Swayphics Insights" style="display:block;width:194px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;">
              </a>
            </td>
          </tr>
          <tr>
            <td class="email-pad" style="padding:15px 42px 38px;">
              <p style="margin:0 0 13px;color:#8550E8;font-size:11px;line-height:1.4;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;">The Swayphics Edit</p>
              <h1 class="email-title" style="margin:0 0 18px;color:#242630;font-family:Arial,Helvetica,sans-serif;font-size:30px;line-height:1.2;font-weight:700;letter-spacing:-0.5px;">One last step, and you're in.</h1>
              <p style="margin:0 0 22px;color:#646A75;font-size:15px;line-height:1.75;">We received a request to subscribe this email address to The Swayphics Edit. Confirm your email address below to complete your subscription.</p>

              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 26px;background-color:#F7F8FA;background-image:linear-gradient(90deg, rgba(140,82,255,.09), rgba(92,225,230,.14));">
                <tr>
                  <td style="padding:17px 19px 18px;border-left:3px solid #8C52FF;">
                    <p style="margin:0 0 7px;color:#8550E8;font-size:10px;line-height:1.4;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">What to expect</p>
                    <p style="margin:0;color:#343944;font-size:13px;line-height:1.7;">One thoughtful email every Monday, bringing together practical business guidance, creative and design insights, digital perspectives and useful resources from Swayphics.</p>
                  </td>
                </tr>
              </table>

              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;">
                <tr>
                  <td align="center" bgcolor="#8550E8" style="background-color:#8550E8;border-radius:5px;">
                    <a href="${safeConfirmationUrl}" style="display:inline-block;padding:15px 25px;border:1px solid #8550E8;border-radius:5px;background-color:#8550E8;color:#FFFFFF;font-size:14px;line-height:1.3;font-weight:700;text-align:center;">Confirm subscription</a>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 20px;color:#646A75;font-size:13px;line-height:1.7;">This confirmation link expires in 24 hours. No newsletter issues will be sent unless you confirm.</p>
              <p style="margin:0;color:#646A75;font-size:13px;line-height:1.7;">Didn't request this email? You can safely ignore it. Your address will not be subscribed. You can also <a href="${safeUnsubscribeUrl}" style="color:#8550E8;text-decoration:underline;font-weight:700;">cancel this request</a>.</p>
            </td>
          </tr>
          <tr>
            <td class="email-pad" style="padding:20px 42px 22px;background-color:#F7F8FA;border-top:1px solid #E6E8ED;">
              <p style="margin:0 0 8px;color:#343944;font-size:11px;line-height:1.5;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;">Swayphics Insights</p>
              <p style="margin:0;color:#646A75;font-size:12px;line-height:1.8;">
                <a href="https://insights.swayphics.co.za/" style="color:#8550E8;text-decoration:underline;">insights.swayphics.co.za</a>
                <span style="color:#A3A8B2;">&nbsp;&nbsp;·&nbsp;&nbsp;</span>
                <a href="mailto:info@swayphics.co.za" style="color:#8550E8;text-decoration:underline;">info@swayphics.co.za</a>
              </p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;color:#646A75;font-size:10px;line-height:1.6;text-align:center;">You are receiving this email because a subscription was requested using this address.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: RESEND_FROM_EMAIL,
      to: [email],
      reply_to: REPLY_TO,
      subject: "Confirm your email for The Swayphics Edit",
      html,
      text: [
        "We received a request to subscribe this email address to The Swayphics Edit.",
        "Confirm your subscription here: " + confirmationUrl,
        "",
        "One thoughtful email every Monday, bringing together practical business guidance, creative and design insights, digital perspectives and useful resources from Swayphics.",
        "",
        "This confirmation link expires in 24 hours. No newsletter issues will be sent unless you confirm.",
        "If you did not request this email, you can safely ignore it. Your address will not be subscribed.",
        "To cancel this request: " + unsubscribePageUrl,
        "",
        "Swayphics Insights | Practical business insight",
        "https://swayphics.co.za",
        "info@swayphics.co.za",
      ].join("\n"),
      headers: {
        "List-Unsubscribe": "<" + oneClickUnsubscribeUrl + ">",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data?.message ||
        "The email provider could not deliver the confirmation email.",
    );
  }
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(origin),
    });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, origin);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    return jsonResponse(
      { error: "Newsletter service is temporarily unavailable." },
      503,
      origin,
    );
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: "Request is too large." }, 413, origin);
  }

  const url = new URL(request.url);
  const contentType = request.headers.get("content-type") || "";
  let body: Record<string, unknown> = {};

  if (contentType.toLowerCase().includes("application/json")) {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_REQUEST_BYTES) {
      return jsonResponse({ error: "Request is too large." }, 413, origin);
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonResponse({ error: "A valid request is required." }, 400, origin);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "A valid request is required." }, 400, origin);
    }
  } else if (url.searchParams.get("action") !== "unsubscribe") {
    return jsonResponse({ error: "A valid request is required." }, 400, origin);
  }

  const action = cleanText(
    body.action || url.searchParams.get("action") || "subscribe",
    30,
  );

  // Browser-originated actions must come from an approved Swayphics host.
  // Email-provider one-click unsubscribe requests are token-authenticated and
  // may not carry a browser Origin header.
  if (action !== "unsubscribe" && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Request origin is not allowed." }, 403, origin);
  }

  const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  try {
    if (action === "unsubscribe") {
      const rawToken = cleanText(
        body.token || url.searchParams.get("token"),
        160,
      );
      if (!rawToken) {
        return jsonResponse(
          { error: "The unsubscribe link is incomplete." },
          400,
          origin,
        );
      }

      const tokenHash = await sha256(rawToken);
      const now = new Date().toISOString();
      const { error } = await db
        .from("newsletter_subscribers")
        .update({
          status: "unsubscribed",
          confirmation_token_hash: null,
          confirmation_expires_at: null,
          unsubscribe_token_hash: null,
          unsubscribed_at: now,
          updated_at: now,
        })
        .eq("unsubscribe_token_hash", tokenHash)
        .in("status", ["pending", "active"]);

      if (error) throw error;

      return jsonResponse({
        success: true,
        message:
          "Your request has been cancelled. You will not receive The Swayphics Edit.",
      }, 200, origin);
    }

    if (action === "confirm") {
      const rawToken = cleanText(body.token, 160);
      if (!rawToken) {
        return jsonResponse(
          { error: "The confirmation link is incomplete." },
          400,
          origin,
        );
      }

      const tokenHash = await sha256(rawToken);
      const now = new Date().toISOString();
      const { data: pending, error: lookupError } = await db
        .from("newsletter_subscribers")
        .select("id")
        .eq("confirmation_token_hash", tokenHash)
        .eq("status", "pending")
        .gt("confirmation_expires_at", now)
        .maybeSingle();

      if (lookupError) throw lookupError;
      if (!pending) {
        return jsonResponse({
          error:
            "This confirmation link is invalid, expired or already used. Return to Swayphics Insights to request a new confirmation.",
        }, 400, origin);
      }

      const { data: activated, error: activationError } = await db
        .from("newsletter_subscribers")
        .update({
          status: "active",
          confirmation_token_hash: null,
          confirmation_expires_at: null,
          confirmed_at: now,
          updated_at: now,
        })
        .eq("id", pending.id)
        .eq("status", "pending")
        .eq("confirmation_token_hash", tokenHash)
        .gt("confirmation_expires_at", now)
        .select("id")
        .maybeSingle();

      if (activationError) throw activationError;
      if (!activated) {
        return jsonResponse({
          error: "This confirmation link has expired or has already been used.",
        }, 409, origin);
      }

      return jsonResponse({
        success: true,
        message:
          "Your subscription is confirmed. Thank you for joining The Swayphics Edit.",
      }, 200, origin);
    }

    if (action !== "subscribe") {
      return jsonResponse({ error: "Unsupported newsletter action." }, 400, origin);
    }

    // A filled honeypot is acknowledged without creating or changing a record.
    if (cleanText(body.website, 200)) {
      return jsonResponse({
        success: true,
        message:
          "If this address can be subscribed, check your inbox for the next step.",
      }, 200, origin);
    }

    const email = cleanText(body.email, 254).toLowerCase();
    if (!isValidEmail(email)) {
      return jsonResponse({ error: "Please enter a valid email address." }, 400, origin);
    }
    if (body.consent !== true) {
      return jsonResponse({ error: "Please provide consent before subscribing." }, 400, origin);
    }

    const networkIdentifier = cleanText(
      request.headers.get("cf-connecting-ip"),
      128,
    );
    if (!networkIdentifier) {
      return jsonResponse(
        { error: "Newsletter service is temporarily unavailable." },
        503,
        origin,
      );
    }

    const sourceValue = cleanText(body.source, 20);
    const source = ["homepage", "insights", "article"].includes(sourceValue)
      ? sourceValue
      : "insights";
    const sourcePath = cleanText(body.source_path, 240) || null;
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(
      now.getTime() + CONFIRMATION_WINDOW_SECONDS * 1000,
    ).toISOString();

    const { data: existing, error: lookupError } = await db
      .from("newsletter_subscribers")
      .select("id,status")
      .eq("email", email)
      .maybeSingle();

    if (lookupError) throw lookupError;

    // Keep the response the same for active addresses to avoid exposing
    // whether a particular email address is already on the list.
    if (existing?.status === "active") {
      return jsonResponse({
        success: true,
        message:
          "If this address can be subscribed, check your inbox for the next step.",
      }, 200, origin);
    }

    const rateLimits = await Promise.all([
      consumeRateLimit(db, "newsletter_ip", networkIdentifier),
      consumeRateLimit(db, "newsletter_email", email),
    ]);

    if (rateLimits.some((limit) => !limit.allowed)) {
      const retryAfter = Math.max(
        ...rateLimits.filter((limit) => !limit.allowed).map((limit) =>
          limit.retryAfterSeconds
        ),
      );
      return jsonResponse({
        error: "Too many subscription attempts. Please try again later.",
      }, 429, origin, { "Retry-After": String(retryAfter) });
    }

    const rawToken = createToken();
    const tokenHash = await sha256(rawToken);
    const { data: saved, error: saveError } = await db
      .from("newsletter_subscribers")
      .upsert({
        email,
        status: "pending",
        source,
        source_path: sourcePath,
        consent_text: CONSENT_TEXT,
        consent_at: createdAt,
        confirmation_token_hash: tokenHash,
        confirmation_expires_at: expiresAt,
        unsubscribe_token_hash: tokenHash,
        confirmed_at: null,
        unsubscribed_at: null,
        updated_at: createdAt,
      }, { onConflict: "email" })
      .select("id")
      .single();

    if (saveError) throw saveError;

    await sendConfirmationEmail(email, rawToken);

    const { error: sentUpdateError } = await db
      .from("newsletter_subscribers")
      .update({
        last_email_sent_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", saved.id)
      .eq("status", "pending");

    if (sentUpdateError) {
      console.error(
        "Newsletter confirmation timestamp update failed:",
        sentUpdateError.message,
      );
    }

    return jsonResponse({
      success: true,
      message:
        "Please check your inbox and confirm your subscription. The link expires in 24 hours.",
    }, 200, origin);
  } catch (error) {
    console.error("Newsletter request failed:", error);
    return jsonResponse({
      error: error instanceof Error
        ? error.message
        : "We couldn't complete your request.",
    }, 500, origin);
  }
});
