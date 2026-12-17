import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za",
]);

const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60;
const MAX_REQUEST_BYTES = 8 * 1024;

function corsHeaders(origin = "") {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "apikey, content-type, x-client-info",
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
) {
  return Response.json(body, {
    status,
    headers: { ...corsHeaders(origin), ...additionalHeaders },
  });
}

function cleanText(value: unknown) {
  return typeof value === "string"
    ? value.normalize("NFC").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim()
    : "";
}

async function hmacIdentifier(value: string) {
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

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";

  if (!ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Request origin is not allowed." }, 403, origin);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405, origin);
  }

  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "A JSON request body is required." }, 415, origin);
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: "The submission is too large." }, 413, origin);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error("Testimonial submission service is missing server configuration.");
    return jsonResponse({ error: "The testimonial service is temporarily unavailable." }, 503, origin);
  }

  let body: any;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BYTES) {
      return jsonResponse({ error: "The submission is too large." }, 413, origin);
    }
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "The submission could not be read." }, 400, origin);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "A valid submission is required." }, 400, origin);
  }

  // A filled honeypot is acknowledged without creating a database record.
  if (typeof body.website === "string" && body.website.trim()) {
    return jsonResponse({ ok: true }, 200, origin);
  }

  const name = cleanText(body.name);
  const business = body.business === null || body.business === undefined
    ? null
    : cleanText(body.business);
  const role = body.role === null || body.role === undefined
    ? null
    : cleanText(body.role);
  const quote = cleanText(body.quote);
  const rating = body.rating;

  if (
    typeof body.name !== "string" ||
    name.length < 2 ||
    name.length > 80
  ) {
    return jsonResponse({ error: "Please provide a valid name." }, 400, origin);
  }

  if (
    (body.business !== null && body.business !== undefined && typeof body.business !== "string") ||
    (business !== null && business.length > 100)
  ) {
    return jsonResponse({ error: "Please check the business name." }, 400, origin);
  }

  if (
    (body.role !== null && body.role !== undefined && typeof body.role !== "string") ||
    (role !== null && role.length > 100)
  ) {
    return jsonResponse({ error: "Please check the role." }, 400, origin);
  }

  if (typeof body.quote !== "string" || quote.length < 10 || quote.length > 1200) {
    return jsonResponse({ error: "Please provide a testimonial between 10 and 1,200 characters." }, 400, origin);
  }

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return jsonResponse({ error: "Please select a rating between 1 and 5." }, 400, origin);
  }

  if (body.publication_consent !== true) {
    return jsonResponse({ error: "Publication permission is required." }, 400, origin);
  }

  // Use only the client IP set by Supabase's Cloudflare ingress. Do not
  // trust the first X-Forwarded-For entry: callers can supply that value.
  const networkIdentifier = (request.headers.get("cf-connecting-ip") || "").trim();

  if (!networkIdentifier) {
    return jsonResponse({ error: "The testimonial service is temporarily unavailable." }, 503, origin);
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const identifierHash = await hmacIdentifier("testimonial_ip:" + networkIdentifier);
  const { data: rateLimit, error: rateLimitError } = await supabase.rpc(
    "take_business_assessment_rate_limit",
    {
      p_scope: "testimonial_ip",
      p_identifier_hash: identifierHash,
      p_max_attempts: RATE_LIMIT_MAX_ATTEMPTS,
      p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
    },
  );

  if (rateLimitError || !Array.isArray(rateLimit) || !rateLimit[0]) {
    console.error("Testimonial rate-limit check failed:", rateLimitError?.message || "No result returned.");
    return jsonResponse({ error: "The testimonial service is temporarily unavailable." }, 503, origin);
  }

  if (rateLimit[0].allowed !== true) {
    const retryAfter = Math.max(
      1,
      Math.min(Number(rateLimit[0].retry_after_seconds || 60), RATE_LIMIT_WINDOW_SECONDS),
    );
    return jsonResponse(
      { error: "Too many submissions. Please try again later." },
      429,
      origin,
      { "Retry-After": String(retryAfter) },
    );
  }

  const { error: insertError } = await supabase.from("testimonials").insert({
    name,
    business,
    role,
    quote,
    rating,
    approved: false,
    publication_consent: true,
    publication_consent_at: new Date().toISOString(),
    publication_consent_source: "website_form",
    publication_consent_version: "2026-12-14-v1",
  });

  if (insertError) {
    console.error("Testimonial insert failed:", insertError.message);
    return jsonResponse({ error: "Your testimonial could not be submitted. Please try again." }, 500, origin);
  }

  return jsonResponse({
    ok: true,
    message: "Thank you. Your testimonial has been received and will be reviewed by Swayphics.",
  }, 200, origin);
});
