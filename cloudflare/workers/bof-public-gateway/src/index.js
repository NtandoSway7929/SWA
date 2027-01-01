// First-party Cloudflare Worker gateway for public BOF diagnostic requests.
// Pins authentic CF-Connecting-IP at the Swayphics edge and signs forwarded
// requests to Supabase with HMAC-SHA256 so caller-spoofed headers are rejected.

const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za"
]);
const MAX_BODY_BYTES = 16_000;

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

async function signForwardRequest(secret, timestamp, clientIp, rawBody) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const payload = `${timestamp}.${clientIp}.${rawBody}`;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function handlePublicBofRequest(request, env = {}) {
  const origin = request.headers.get("Origin") || "";
  const url = new URL(request.url);

  if (url.pathname !== "/api/bof/assessments") {
    return new Response(JSON.stringify({ error: "Not found." }), {
      status: 404,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" }
    });
  }

  if (request.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return new Response(null, { status: 403, headers: corsHeaders("") });
    }
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" }
    });
  }

  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ error: "Origin not allowed." }), {
      status: 403,
      headers: { ...corsHeaders(""), "Content-Type": "application/json" }
    });
  }

  const clientIp = (request.headers.get("CF-Connecting-IP") || "").trim();
  const upstreamUrl = (env.SUPABASE_BOF_FUNCTION_URL || "").trim();
  const edgeSecret = (env.BOF_EDGE_GATEWAY_SECRET || "").trim();
  if (!clientIp || !upstreamUrl || !edgeSecret) {
    return new Response(JSON.stringify({ error: "Assessment gateway is not configured." }), {
      status: 503,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" }
    });
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return new Response(JSON.stringify({ error: "Request body is too large." }), {
      status: 413,
      headers: { ...corsHeaders(origin), "Content-Type": "application/json" }
    });
  }

  const timestamp = String(Date.now());
  const signature = await signForwardRequest(edgeSecret, timestamp, clientIp, rawBody);

  const upstreamResp = await fetch(upstreamUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": origin || "https://swayphics.co.za",
      "x-swayphics-client-ip": clientIp,
      "x-swayphics-edge-timestamp": timestamp,
      "x-swayphics-edge-signature": signature
    },
    body: rawBody
  });

  const respBody = await upstreamResp.text();
  return new Response(respBody, {
    status: upstreamResp.status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json"
    }
  });
}

export default {
  fetch(request, env) {
    return handlePublicBofRequest(request, env);
  }
};
