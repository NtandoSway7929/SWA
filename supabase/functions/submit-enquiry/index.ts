import { createClient } from "npm:@supabase/supabase-js@2.120.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY =
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za",
]);

const ALLOWED_SERVICES = new Set([
  "Starter Package",
  "Launch Package",
  "Growth Package",
  "Logo Design",
  "Business Identity Kit",
  "Business Card Design",
  "Business Letterhead Design",
  "Packaging Design",
  "Apparel Design",
  "Website Design",
  "Google Business Profile",
  "Professional Email Setup",
  "Company Registration",
  "Booking System",
  "AI Customer Reply Setup",
  "Review Collection System",
  "Website Maintenance",
  "Something else",
]);

const MAX_REQUEST_BODY_BYTES = 16 * 1024;

function corsHeaders(origin = "") {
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

function errorResponse(
  message: string,
  status: number,
  origin: string,
) {
  return Response.json(
    { error: message },
    {
      status,
      headers: { ...corsHeaders(origin), "Cache-Control": "no-store" },
    },
  );
}

async function readLimitedRequestBody(
  request: Request,
): Promise<string | null> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (
      !Number.isFinite(declaredLength) ||
      declaredLength < 0 ||
      declaredLength > MAX_REQUEST_BODY_BYTES
    ) {
      return null;
    }
  }

  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bodyBytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bodyBytes);
}

function getClientIp(request: Request) {
  // Supabase Edge Functions are fronted by Cloudflare. Use only the
  // ingress-populated client IP; caller-controlled forwarding headers are
  // not a safe fallback for a security rate limit.
  return request.headers.get("cf-connecting-ip")?.trim() ?? "";
}

async function hashRateLimitIdentifiers(
  email: string | null,
  ip: string,
) {
  // A server-only HMAC key prevents the stored identifiers from being
  // reversible by someone who obtains a database-only copy of this table.
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SERVICE_ROLE_KEY),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  async function hash(namespace: "email" | "ip", value: string) {
    const signature = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(namespace + "|" + value),
    );
    return Array.from(new Uint8Array(signature))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }

  const [emailHash, ipHash] = await Promise.all([
    email ? hash("email", email) : Promise.resolve(null),
    hash("ip", ip),
  ]);

  return { emailHash, ipHash };
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin") || "";

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...corsHeaders(origin), "Cache-Control": "no-store" },
    });
  }

  if (request.method !== "POST") {
    return errorResponse("Method not allowed.", 405, origin);
  }

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return errorResponse("Request origin is not allowed.", 403, origin);
  }

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    console.error(
      "Swayphics enquiry function is missing server configuration.",
    );
    return errorResponse(
      "Enquiry service is temporarily unavailable.",
      503,
      origin,
    );
  }

  try {
    const rawBody = await readLimitedRequestBody(request);
    if (rawBody === null) {
      return errorResponse(
        "The enquiry details are too large. Please shorten your message and try again.",
        413,
        origin,
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return errorResponse(
        "Please submit a valid enquiry form.",
        400,
        origin,
      );
    }

    /* Hidden honeypot field for basic bot filtering. */
    const website = cleanText(
      (body as Record<string, unknown> | null)?.website,
      200,
    );

    if (website) {
      return Response.json(
        {
          ok: true,
          message: "Thank you. Your enquiry has been received.",
        },
        {
          status: 200,
          headers: { ...corsHeaders(origin), "Cache-Control": "no-store" },
    },
      );
    }

    const name = cleanText(
      (body as Record<string, unknown> | null)?.name,
      80,
    );

    const email = cleanText(
      (body as Record<string, unknown> | null)?.email,
      120,
    ).toLowerCase();

    const service = cleanText(
      (body as Record<string, unknown> | null)?.service,
      100,
    );

    const message = cleanText(
      (body as Record<string, unknown> | null)?.message,
      1500,
    );

    // Prefer gateway-provided client-IP headers. An unavailable client IP
    // fails closed instead of placing every visitor in one shared bucket.
    const clientIp = getClientIp(request);
    if (!clientIp) {
      console.error("Swayphics enquiry request has no forwarded client IP.");
      return errorResponse(
        "Enquiry service is temporarily unavailable.",
        503,
        origin,
      );
    }

    const { emailHash, ipHash } = await hashRateLimitIdentifiers(
      validEmail(email) ? email : null,
      clientIp,
    );

    const supabase = createClient(
      SUPABASE_URL,
      SERVICE_ROLE_KEY,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      },
    );

    // The database RPC atomically consumes both buckets. The IP bucket is
    // applied even when the submitted email or other fields are invalid.
    const { data: permitted, error: rateLimitError } = await supabase.rpc(
      "consume_swayphics_enquiry_rate_limit",
      {
        p_email_hash: emailHash,
        p_ip_hash: ipHash,
      },
    );

    if (rateLimitError) {
      console.error(
        "Swayphics enquiry rate-limit check failed:",
        rateLimitError.message,
      );
      return errorResponse(
        "We couldn't submit your enquiry right now. Please try again.",
        503,
        origin,
      );
    }

    if (permitted !== true) {
      return errorResponse(
        "Too many enquiries. Please wait a few minutes and try again.",
        429,
        origin,
      );
    }

    if (name.length < 2) {
      return errorResponse("Please enter a valid name.", 400, origin);
    }

    if (!validEmail(email)) {
      return errorResponse(
        "Please enter a valid email address.",
        400,
        origin,
      );
    }

    if (!service || !ALLOWED_SERVICES.has(service)) {
      return errorResponse(
        "Please select a valid service.",
        400,
        origin,
      );
    }

    if (message.length < 10) {
      return errorResponse(
        "Please provide a little more detail about the project.",
        400,
        origin,
      );
    }

    const { error } = await supabase
      .from("website_enquiries")
      .insert({
        name,
        email,
        service,
        message,
      });

    if (error) {
      console.error(
        "Swayphics enquiry insert failed:",
        error.message,
      );
      return errorResponse(
        "We couldn't submit your enquiry right now. Please try again.",
        503,
        origin,
      );
    }

    return Response.json(
      {
        ok: true,
        message: "Thank you. Your enquiry has been received.",
      },
      {
        status: 200,
        headers: { ...corsHeaders(origin), "Cache-Control": "no-store" },
    },
    );
  } catch (error) {
    console.error(
      "Swayphics enquiry function failed:",
      error?.message || error,
    );
    return errorResponse(
      "We couldn't process your enquiry. Please try again.",
      500,
      origin,
    );
  }
});
