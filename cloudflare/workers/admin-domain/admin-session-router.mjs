const SESSION_COOKIE = "__Host-sway_admin_session";
const MAX_BODY_BYTES = 16 * 1024;
const MAX_BANK_STATEMENT_IMPORT_BODY_BYTES = 12 * 1024 * 1024;
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
const ADMIN_HOST = "admin.swayphics.co.za";

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function cookieValue(request, name) {
  const cookieHeader = request.headers.get("cookie") || "";
  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() === name) {
      return item.slice(separator + 1).trim();
    }
  }
  return "";
}

function sessionCookie(value) {
  return SESSION_COOKIE + "=" + value + "; Path=/; Max-Age=" +
    SESSION_MAX_AGE_SECONDS + "; Secure; HttpOnly; SameSite=Lax";
}

function clearSessionCookie() {
  return SESSION_COOKIE + "=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure; HttpOnly; SameSite=Lax";
}

function addSecurityHeaders(response, setCookie) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.delete("Access-Control-Allow-Origin");
  headers.delete("Access-Control-Allow-Credentials");
  if (setCookie) headers.set("Set-Cookie", setCookie);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function decodeBase64Bytes(value) {
  const binary = atob(String(value || ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function hmacHex(secret, value) {
  const rawKey = decodeBase64Bytes(secret);
  if (rawKey.byteLength !== 32) {
    throw new Error("Session encryption is not configured.");
  }

  // Derive a purpose-specific HMAC key so the AES-GCM encryption key is never
  // reused directly as a signing key.
  const rootKey = await crypto.subtle.importKey(
    "raw",
    rawKey,
    "HKDF",
    false,
    ["deriveKey"]
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode("swayphics-admin-bff-kdf-v1"),
      info: new TextEncoder().encode("login-rate-limit-hmac-key-v1")
    },
    rootKey,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function randomSessionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function validSessionId(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function expectedOrigin(env) {
  return String(env.ADMIN_ORIGIN || ("https://" + ADMIN_HOST)).replace(/\/+$/, "");
}

function validateRequestOrigin(request, env, isMutation) {
  const expected = expectedOrigin(env);
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");

  if (origin && origin !== expected) return false;
  if (fetchSite && fetchSite !== "same-origin") return false;
  if (isMutation && origin !== expected) return false;
  return true;
}

function isKnownRoute(pathname, method) {
  if (pathname === "/api/login") return method === "POST";
  if (pathname === "/api/session") return method === "GET";
  if (pathname === "/api/logout") return method === "POST";
  if (pathname === "/api/admin/yoco-test-payments/cleanup-candidates") return method === "GET";
  if (pathname === "/api/admin/manual-test-eft/void-status") return method === "GET";
  if (pathname === "/api/admin/manual-test-eft/void") return method === "POST";
  if (/^\/api\/admin\/yoco-test-payments\/[0-9a-f-]+\/cleanup$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/admin/invoices/partial-payment") return method === "GET";
  if (/^\/api\/admin\/invoices\/[0-9a-f-]+\/partial-payment$/i.test(pathname)) return method === "PUT";
  if (pathname === "/api/admin/manual-payments/queue") return method === "GET";
  if (pathname === "/api/admin/manual-payments") return method === "POST";
  if (pathname === "/api/admin/bank-transfers/queue") return method === "GET";
  if (/^\/api\/admin\/bank-transfers\/[0-9a-f-]+\/proof$/i.test(pathname)) return method === "GET";
  if (/^\/api\/admin\/bank-transfers\/[0-9a-f-]+\/approve$/i.test(pathname)) return method === "POST";
  if (/^\/api\/admin\/bank-transfers\/[0-9a-f-]+\/reject$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/admin/proposals/review-board") return method === "GET";
  if (/^\/api\/admin\/proposals\/[0-9a-f-]+\/send-for-review$/i.test(pathname)) return method === "POST";
  if (/^\/api\/admin\/proposal-review-links\/[0-9a-f-]+\/revoke$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/admin/sales-handoff") return method === "GET";
  if (/^\/api\/admin\/quotes\/[0-9a-f-]+\/items$/i.test(pathname)) return method === "GET";
  if (pathname === "/api/admin/tender-corporate-groups") return method === "GET";
  if (pathname === "/api/admin/leads/email-consent") return method === "GET";
  if (/^\/api\/admin\/leads\/[0-9a-f-]+\/email-consent$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/admin/payment-reconciliation/overview") return method === "GET";
  if (/^\/api\/admin\/payment-reconciliation\/cases\/[0-9a-f-]+\/history$/i.test(pathname)) return method === "GET";
  if (/^\/api\/admin\/payment-reconciliation\/cases\/[0-9a-f-]+\/evidence$/i.test(pathname)) return method === "POST";
  if (/^\/api\/admin\/payment-reconciliation\/cases\/[0-9a-f-]+\/status$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/admin/budget/expenses-and-receipts") return method === "GET";
  if (/^\/api\/admin\/budget\/receipts\/[0-9a-f-]+\/download$/i.test(pathname)) return method === "GET";
  if (pathname === "/api/admin/bank-statements/imports") return method === "GET" || method === "POST";
  if (/^\/api\/admin\/bank-statements\/imports\/[0-9a-f-]+$/i.test(pathname)) return method === "GET";
  if (/^\/api\/admin\/bank-statements\/imports\/[0-9a-f-]+\/review-pool$/i.test(pathname)) return method === "GET";
  if (/^\/api\/admin\/bank-statements\/lines\/[0-9a-f-]+\/review$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/admin/payment-receipts/queue") return method === "GET";
  if (/^\/api\/admin\/payment-receipts\/[0-9a-f-]+\/send$/i.test(pathname)) return method === "POST";
  if (pathname === "/api/bof/assessments") return method === "GET";
  if (/^\/api\/bof\/assessments\/[0-9a-f-]+$/i.test(pathname)) return method === "GET";
  if (/^\/api\/bof\/assessments\/[0-9a-f-]+\/enquiry$/i.test(pathname)) return method === "GET";
  if (pathname === "/api/bof/convert") return method === "POST";
  return false;
}

async function readBoundedBody(request, maxBytes = MAX_BODY_BYTES) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) {
    return { ok: false, tooLarge: true };
  }
  if (!request.body) return { ok: true, bytes: new Uint8Array() };

  // Consume the original stream: cloning tees it and can leave an unread branch buffering the body.
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, tooLarge: true };
      }
      chunks.push(part.value);
    }
  } catch {
    return { ok: false, tooLarge: false };
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}

async function internalRequest(stub, pathname, search, request) {
  const method = request.method.toUpperCase();
  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);

  let body;
  if (method !== "GET" && method !== "HEAD") {
    const maxBytes = pathname === "/api/admin/bank-statements/imports" && method === "POST"
      ? MAX_BANK_STATEMENT_IMPORT_BODY_BYTES
      : MAX_BODY_BYTES;
    const bounded = await readBoundedBody(request, maxBytes);
    if (!bounded.ok) {
      return jsonError(
        bounded.tooLarge ? "The request is too large." : "The request body could not be read.",
        bounded.tooLarge ? 413 : 400
      );
    }
    body = bounded.bytes;
  }

  const internal = new Request(
    "https://admin-session.internal" + pathname + search,
    { method, headers, body }
  );

  return stub.fetch(internal);
}

export async function handleAdminBffRequest(request, env) {
  const incoming = new URL(request.url);
  const localDevelopmentHost = incoming.hostname === "localhost" ||
    incoming.hostname === "127.0.0.1";
  if (incoming.hostname !== ADMIN_HOST && !localDevelopmentHost) {
    return jsonError("Not found.", 404);
  }
  if (localDevelopmentHost) {
    const configuredProject = String(env.SUPABASE_URL || "");
    if (
      env.BFF_ENVIRONMENT !== "test" ||
      configuredProject.includes("sqifhribgsqfaxgtobsa.supabase.co")
    ) {
      return jsonError("Local BFF testing requires an isolated non-production Supabase project.", 503);
    }
  }

  const method = request.method.toUpperCase();
  const pathname = incoming.pathname;

  if (!pathname.startsWith("/api/") && pathname !== "/api") return null;
  if (!isKnownRoute(pathname, method)) {
    if (method !== "GET" && method !== "POST" && method !== "PUT") {
      return jsonError("Method not allowed.", 405);
    }
    return jsonError("Not found.", 404);
  }

  const mutation = method !== "GET";
  if (!validateRequestOrigin(request, env, mutation)) {
    return jsonError("The request origin could not be verified.", 403);
  }

  if (mutation && !/^application\/json(?:\s*;|$)/i.test(
    request.headers.get("content-type") || ""
  )) {
    return jsonError("A JSON request body is required.", 415);
  }

  if (!env.ADMIN_SESSIONS || typeof env.ADMIN_SESSIONS.idFromName !== "function") {
    return jsonError("Administrator sessions are not configured.", 503);
  }

  if (pathname === "/api/login") {
    const clientIp = String(request.headers.get("cf-connecting-ip") || "").trim();
    if (!/^[0-9a-fA-F:.]{2,64}$/.test(clientIp)) {
      return jsonError("Administrator sign-in is temporarily unavailable.", 503);
    }

    // Hash the edge-provided address together with the server secret. The raw
    // address is not persisted or passed into the Durable Object request.
    let limiterName;
    try {
      limiterName = await hmacHex(
        String(env.LOGIN_RATE_LIMIT_HMAC_KEY || ""),
        "admin-login-rate:" + clientIp
      );
    } catch {
      return jsonError("Administrator sign-in is temporarily unavailable.", 503);
    }
    const limiter = env.ADMIN_SESSIONS.get(
      env.ADMIN_SESSIONS.idFromName(limiterName)
    );
    const gate = await internalRequest(
      limiter,
      "/login-rate/consume",
      "",
      new Request("https://admin-session.internal/login-rate/consume", { method: "POST" })
    );

    if (!gate.ok) {
      return jsonError("Administrator sign-in is temporarily unavailable.", 503);
    }

    let gateResult;
    try {
      gateResult = await gate.json();
    } catch {
      return jsonError("Administrator sign-in is temporarily unavailable.", 503);
    }

    if (gateResult?.allowed !== true) {
      const blocked = jsonError("Too many sign-in attempts. Please try again later.", 429);
      const headers = new Headers(blocked.headers);
      headers.set("Retry-After", String(
        Number.isInteger(gateResult?.retryAfter)
          ? Math.max(1, gateResult.retryAfter)
          : 900
      ));
      return new Response(blocked.body, {
        status: blocked.status,
        headers
      });
    }

    const sessionId = randomSessionId();
    const durableId = await sha256Hex("admin-session:" + sessionId);
    const stub = env.ADMIN_SESSIONS.get(env.ADMIN_SESSIONS.idFromName(durableId));
    const upstream = await internalRequest(stub, "/login", "", request);

    if (!upstream.ok) return addSecurityHeaders(upstream);

    // A successful sign-in clears the failed-attempt window for this client.
    await internalRequest(
      limiter,
      "/login-rate/reset",
      "",
      new Request("https://admin-session.internal/login-rate/reset", { method: "POST" })
    );

    return addSecurityHeaders(upstream, sessionCookie(sessionId));
  }

  const sessionId = cookieValue(request, SESSION_COOKIE);
  if (!validSessionId(sessionId)) {
    const response = jsonError("Sign in to continue.", 401);
    return addSecurityHeaders(
      response,
      pathname === "/api/logout" ? clearSessionCookie() : null
    );
  }

  const durableId = await sha256Hex("admin-session:" + sessionId);
  const stub = env.ADMIN_SESSIONS.get(env.ADMIN_SESSIONS.idFromName(durableId));
  const response = await internalRequest(
    stub,
    pathname,
    incoming.search,
    request
  );

  // A 401 means the session is invalid. A 403 can also mean that a valid
  // administrator lacks an owner-only capability, so only clear the cookie
  // when the actor explicitly marks its own session as revoked.
  const invalidSession = response.headers.get("X-Admin-Session-Invalid") === "true";
  if (pathname === "/api/logout" || response.status === 401 || invalidSession) {
    return addSecurityHeaders(response, clearSessionCookie());
  }
  return addSecurityHeaders(response);
}

export const ADMIN_SESSION_COOKIE_NAME = SESSION_COOKIE;
