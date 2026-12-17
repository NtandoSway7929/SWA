/*
 * Swayphics first-party Sentry tunnel.
 *
 * This worker handles only the DSN-derived Sentry tunnel path. It forwards
 * the envelope body to the one allowlisted Sentry project and deliberately
 * does not forward cookies, authorization, visitor IP, or other request
 * headers. It is not a general-purpose proxy.
 */

const TUNNEL_PATH = "/18gn2xp";
const MAX_ENVELOPE_BYTES = 1024 * 1024;

const SENTRY_PUBLIC_KEY = "053e32b61ce722dd31d64ec27cbd613a";
const SENTRY_PROJECT_ID = "4512540160425984";
const SENTRY_INGEST_HOST = "o4512540092923904.ingest.us.sentry.io";
const SENTRY_ENVELOPE_URL =
  `https://${SENTRY_INGEST_HOST}/api/${SENTRY_PROJECT_ID}/envelope/?sentry_version=7&sentry_key=${SENTRY_PUBLIC_KEY}`;

const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za",
  "https://admin.swayphics.co.za",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
]);

function responseHeaders(origin) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Vary": "Origin",
    "X-Content-Type-Options": "nosniff"
  });

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "content-type");
    headers.set("Access-Control-Max-Age", "86400");
    headers.set("Access-Control-Expose-Headers", "Retry-After, X-Sentry-Rate-Limits");
  }

  return headers;
}

function jsonError(status, message, origin) {
  const headers = responseHeaders(origin);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ error: message }), { status, headers });
}

function hasExpectedDsn(dsnValue) {
  if (typeof dsnValue !== "string" || !dsnValue) return false;

  try {
    const dsn = new URL(dsnValue);
    const projectId = dsn.pathname.replace(/^\/+|\/+$/g, "");

    return (
      dsn.protocol === "https:" &&
      dsn.hostname.toLowerCase() === SENTRY_INGEST_HOST &&
      !dsn.port &&
      dsn.username === SENTRY_PUBLIC_KEY &&
      !dsn.password &&
      projectId === SENTRY_PROJECT_ID &&
      !dsn.search &&
      !dsn.hash
    );
  } catch {
    return false;
  }
}

function readEnvelopeDsn(bytes) {
  const lineFeed = bytes.indexOf(0x0a);
  if (lineFeed <= 0) return null;

  try {
    const headerText = new TextDecoder().decode(bytes.subarray(0, lineFeed));
    const header = JSON.parse(headerText);
    return header && typeof header.dsn === "string" ? header.dsn : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // The Cloudflare route is deliberately narrow; never handle site pages.
    if (url.pathname !== TUNNEL_PATH) {
      return new Response("Not found", {
        status: 404,
        headers: { "Cache-Control": "no-store" }
      });
    }

    const origin = request.headers.get("Origin");
    if (!origin || !ALLOWED_ORIGINS.has(origin)) {
      return jsonError(403, "Origin not allowed", origin);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: responseHeaders(origin)
      });
    }

    if (request.method !== "POST") {
      return jsonError(405, "Method not allowed", origin);
    }

    const contentType = request.headers.get("Content-Type") || "";
    const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
    if (!["application/x-sentry-envelope", "text/plain"].includes(mediaType)) {
      return jsonError(415, "Unsupported content type", origin);
    }

    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > MAX_ENVELOPE_BYTES) {
      return jsonError(413, "Envelope too large", origin);
    }

    let envelope;
    try {
      envelope = new Uint8Array(await request.arrayBuffer());
    } catch {
      return jsonError(400, "Could not read envelope", origin);
    }

    if (envelope.byteLength === 0 || envelope.byteLength > MAX_ENVELOPE_BYTES) {
      return jsonError(
        envelope.byteLength > MAX_ENVELOPE_BYTES ? 413 : 400,
        envelope.byteLength > MAX_ENVELOPE_BYTES ? "Envelope too large" : "Empty envelope",
        origin
      );
    }

    const dsn = readEnvelopeDsn(envelope);
    if (!hasExpectedDsn(dsn)) {
      return jsonError(403, "Sentry project is not allowlisted", origin);
    }

    try {
      const upstream = await fetch(SENTRY_ENVELOPE_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope"
        },
        body: envelope,
        redirect: "manual"
      });

      const headers = responseHeaders(origin);
      for (const name of ["Retry-After", "X-Sentry-Rate-Limits"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }

      return new Response(null, {
        status: upstream.status,
        headers
      });
    } catch {
      return jsonError(502, "Could not forward envelope to Sentry", origin);
    }
  }
};
