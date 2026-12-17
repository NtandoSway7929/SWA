const COOKIE_NAME = "__Host-swayphics_admin_session";
const MAX_LOGIN_BODY_BYTES = 4 * 1024;
const ABSOLUTE_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const REFRESH_SKEW_MS = 120 * 1000;
const MIN_SESSION_HANDLE_LENGTH = 40;

function json(body, status, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...headers,
    },
  });
}

function noContent(headers = {}) {
  return new Response(null, {
    status: 204,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...headers,
    },
  });
}

function allowedOrigins(env) {
  const raw = env.ADMIN_ALLOWED_ORIGINS;
  const values = Array.isArray(raw) ? raw : String(raw || "").split(",");
  return new Set(values.map((value) => String(value).trim()).filter(Boolean));
}

function isAllowedOrigin(origin, env) {
  if (typeof origin !== "string" || !origin) return false;
  try {
    const url = new URL(origin);
    if (url.origin !== origin || url.username || url.password) return false;
    const localDevelopment =
      url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1");
    if (url.protocol !== "https:" && !localDevelopment) return false;
    return allowedOrigins(env).has(origin);
  } catch {
    return false;
  }
}

function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-credentials": "true",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-csrf-token",
    "access-control-max-age": "300",
    vary: "Origin",
  };
}

function getCookie(request) {
  const cookieHeader = request.headers.get("cookie") || "";
  for (const segment of cookieHeader.split(";")) {
    const separator = segment.indexOf("=");
    if (separator < 0) continue;
    if (segment.slice(0, separator).trim() !== COOKIE_NAME) continue;
    const value = segment.slice(separator + 1).trim();
    return /^[A-Za-z0-9_-]{40,60}$/.test(value) ? value : "";
  }
  return "";
}

function sessionCookie(handle, maxAgeSeconds) {
  return COOKIE_NAME + "=" + handle +
    "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
    String(Math.max(0, Math.floor(maxAgeSeconds)));
}

function clearSessionCookie() {
  return COOKIE_NAME + "=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0";
}

function base64Url(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomToken() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function loginRateLimitKey(email, env) {
  const encodedKey = env.LOGIN_RATE_LIMIT_HMAC_KEY;
  if (typeof encodedKey !== "string" || !encodedKey.trim()) return null;

  let rawKey;
  try {
    const normalised = encodedKey.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalised + "=".repeat((4 - normalised.length % 4) % 4);
    const binary = atob(padded);
    rawKey = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
  if (rawKey.byteLength !== 32) return null;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      rawKey,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const message = new TextEncoder().encode("swayphics-admin-login-v1:" + email.trim().toLowerCase());
    const signature = await crypto.subtle.sign("HMAC", key, message);
    return base64Url(new Uint8Array(signature));
  } catch {
    return null;
  }
}

async function consumeLoginRateLimit(email, env) {
  if (!env.LOGIN_ACCOUNT_LIMITER || typeof env.LOGIN_ACCOUNT_LIMITER.limit !== "function") {
    return "unavailable";
  }
  const key = await loginRateLimitKey(email, env);
  if (!key) return "unavailable";
  try {
    const result = await env.LOGIN_ACCOUNT_LIMITER.limit({ key });
    if (typeof result?.success !== "boolean") return "unavailable";
    return result.success ? "allowed" : "limited";
  } catch {
    return "unavailable";
  }
}

async function readLimitedJson(request) {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return { error: "unsupported_media_type", status: 415 };
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_LOGIN_BODY_BYTES) {
    return { error: "payload_too_large", status: 413 };
  }
  const reader = request.body?.getReader();
  if (!reader) return { error: "invalid_body", status: 400 };
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      if (!(item.value instanceof Uint8Array)) {
        await reader.cancel();
        return { error: "invalid_body", status: 400 };
      }
      totalBytes += item.value.byteLength;
      if (totalBytes > MAX_LOGIN_BODY_BYTES) {
        await reader.cancel();
        return { error: "payload_too_large", status: 413 };
      }
      chunks.push(item.value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { error: "invalid_body", status: 400 };
    }
    return { value };
  } catch {
    return { error: "invalid_body", status: 400 };
  } finally {
    try { reader.releaseLock(); } catch { /* Request stream may already be closed. */ }
  }
}

function fetchImpl(env) {
  return typeof env.AUTH_FETCH === "function" ? env.AUTH_FETCH : globalThis.fetch;
}

function authConfiguration(env) {
  let base;
  try {
    base = new URL(String(env.SUPABASE_URL || ""));
  } catch {
    return null;
  }
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    typeof env.SUPABASE_PUBLISHABLE_KEY !== "string" ||
    !env.SUPABASE_PUBLISHABLE_KEY
  ) return null;
  return {
    url: base.origin.replace(/\/+$/, ""),
    publishableKey: env.SUPABASE_PUBLISHABLE_KEY,
  };
}

async function sessionStub(env, handle) {
  if (!env.SESSIONS || typeof env.SESSIONS.idFromName !== "function" || typeof env.SESSIONS.get !== "function") {
    return null;
  }
  const name = await sha256Hex(handle);
  return env.SESSIONS.get(env.SESSIONS.idFromName(name));
}

function sessionStatusResponse(status, origin, headers = {}) {
  const cors = corsHeaders(origin);
  if (status === "missing" || status === "expired") {
    return json({ error: "session_expired" }, 401, { ...cors, "set-cookie": clearSessionCookie(), ...headers });
  }
  return json({ error: "session_unavailable" }, 503, { ...cors, ...headers });
}

async function verifySupabaseIdentity(env, auth, accessToken) {
  const response = await fetchImpl(env)(
    auth.url + "/auth/v1/user",
    {
      method: "GET",
      headers: {
        apikey: auth.publishableKey,
        authorization: "Bearer " + accessToken,
      },
      signal: AbortSignal.timeout(8000),
    },
  );
  if (!response.ok) return null;
  const user = await response.json();
  return user && typeof user.id === "string" && user.id ? user : null;
}

async function verifyActiveAdmin(env, auth, userId, accessToken) {
  if (
    typeof userId !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId)
  ) {
    return "inactive";
  }

  const url = new URL(auth.url + "/rest/v1/admin_users");
  url.searchParams.set("select", "user_id,active");
  url.searchParams.set("user_id", "eq." + userId);
  url.searchParams.set("active", "eq.true");
  url.searchParams.set("limit", "1");

  let response;
  try {
    response = await fetchImpl(env)(
      url.toString(),
      {
        method: "GET",
        headers: {
          apikey: auth.publishableKey,
          authorization: "Bearer " + accessToken,
          accept: "application/json",
        },
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    return "unavailable";
  }

  if (response.status === 401) return "unauthenticated";
  if (!response.ok) return "unavailable";

  let rows;
  try {
    rows = await response.json();
  } catch {
    return "unavailable";
  }
  if (!Array.isArray(rows)) return "unavailable";

  return rows.some((row) => row?.user_id === userId && row?.active === true)
    ? "active"
    : "inactive";
}

async function enforceActiveAdminSession(session, env, origin) {
  const auth = authConfiguration(env);
  if (!auth) return json({ error: "session_unavailable" }, 503, corsHeaders(origin));

  const status = await verifyActiveAdmin(env, auth, session.userId, session.accessToken);
  if (status === "active") return null;
  if (status === "unavailable") {
    return json({ error: "admin_authorization_unavailable" }, 503, corsHeaders(origin));
  }

  try {
    await session.stub.deleteSession();
  } catch {
    return json({ error: "session_invalidation_failed" }, 503, corsHeaders(origin));
  }

  if (status === "unauthenticated") {
    return json(
      { error: "session_expired" },
      401,
      { ...corsHeaders(origin), "set-cookie": clearSessionCookie() },
    );
  }
  return json(
    { error: "active_swayphics_admin_required" },
    403,
    { ...corsHeaders(origin), "set-cookie": clearSessionCookie() },
  );
}

async function handleLogin(request, env, origin) {
  const parsed = await readLimitedJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status, corsHeaders(origin));

  const email = typeof parsed.value.email === "string" ? parsed.value.email.trim() : "";
  const password = typeof parsed.value.password === "string" ? parsed.value.password : "";
  if (!email || email.length > 254 || !password || password.length > 1024) {
    return json({ error: "invalid_credentials" }, 400, corsHeaders(origin));
  }

  const auth = authConfiguration(env);
  if (!auth || !env.SESSIONS || typeof env.SESSION_ENCRYPTION_KEY !== "string") {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }

  const rateLimitStatus = await consumeLoginRateLimit(email, env);
  if (rateLimitStatus === "limited") {
    return json(
      { error: "authentication_temporarily_limited" },
      429,
      { ...corsHeaders(origin), "retry-after": "60" },
    );
  }
  if (rateLimitStatus !== "allowed") {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }

  let authResponse;
  try {
    authResponse = await fetchImpl(env)(
      auth.url + "/auth/v1/token?grant_type=password",
      {
        method: "POST",
        headers: {
          apikey: auth.publishableKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }

  if (authResponse.status === 400 || authResponse.status === 401) {
    return json({ error: "invalid_credentials" }, 401, corsHeaders(origin));
  }
  if (authResponse.status === 429) {
    return json({ error: "authentication_temporarily_limited" }, 429, corsHeaders(origin));
  }
  if (!authResponse.ok) {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }

  let session;
  try {
    session = await authResponse.json();
  } catch {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }
  if (
    typeof session?.access_token !== "string" ||
    !session.access_token ||
    typeof session?.refresh_token !== "string" ||
    !session.refresh_token ||
    !session.user ||
    typeof session.user.id !== "string" ||
    !session.user.id
  ) {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }

  let verifiedUser;
  try {
    verifiedUser = await verifySupabaseIdentity(env, auth, session.access_token);
  } catch {
    verifiedUser = null;
  }
  if (!verifiedUser || verifiedUser.id !== session.user.id) {
    return json({ error: "invalid_credentials" }, 401, corsHeaders(origin));
  }

  const adminStatus = await verifyActiveAdmin(env, auth, verifiedUser.id, session.access_token);
  if (adminStatus === "unavailable") {
    return json({ error: "admin_authorization_unavailable" }, 503, corsHeaders(origin));
  }
  if (adminStatus !== "active") {
    return json({ error: "active_swayphics_admin_required" }, 403, corsHeaders(origin));
  }

  const now = Date.now();
  const expiresIn = Number(session.expires_in);
  const accessTokenExpiresAt = Number.isFinite(Number(session.expires_at))
    ? Number(session.expires_at) * 1000
    : now + expiresIn * 1000;
  if (!Number.isFinite(accessTokenExpiresAt) || accessTokenExpiresAt <= now || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }

  const handle = randomToken();
  const stub = await sessionStub(env, handle);
  if (!stub) return json({ error: "session_service_unavailable" }, 503, corsHeaders(origin));

  try {
    await stub.createSession({
      userId: verifiedUser.id,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
      accessTokenExpiresAt,
      absoluteExpiresAt: now + ABSOLUTE_SESSION_TTL_MS,
    });
    const csrfToken = await stub.issueCsrfToken();
    if (typeof csrfToken !== "string" || !csrfToken) {
      await stub.deleteSession();
      return json({ error: "session_service_unavailable" }, 503, corsHeaders(origin));
    }
    return json(
      {
        ok: true,
        user: { id: verifiedUser.id },
        csrf_token: csrfToken,
        expires_at: now + ABSOLUTE_SESSION_TTL_MS,
      },
      201,
      {
        ...corsHeaders(origin),
        "set-cookie": sessionCookie(handle, ABSOLUTE_SESSION_TTL_MS / 1000),
      },
    );
  } catch {
    try { await stub.deleteSession(); } catch {
      // An unreachable session object must never create a browser-visible session.
    }
    try {
      await fetchImpl(env)(
        auth.url + "/auth/v1/logout",
        {
          method: "POST",
          headers: {
            apikey: auth.publishableKey,
            authorization: "Bearer " + session.access_token,
          },
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      // The login response remains fail-closed; no browser session is issued.
    }
    return json({ error: "session_service_unavailable" }, 503, corsHeaders(origin));
  }
}

async function loadSession(request, env) {
  const handle = getCookie(request);
  if (!handle || handle.length < MIN_SESSION_HANDLE_LENGTH) return { status: "missing" };
  const auth = authConfiguration(env);
  if (!auth) return { status: "unavailable" };
  const stub = await sessionStub(env, handle);
  if (!stub) return { status: "unavailable" };
  const session = await stub.getValidSession({
    supabaseUrl: auth.url,
    publishableKey: auth.publishableKey,
    refreshSkewMs: REFRESH_SKEW_MS,
    idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
  });
  return { ...session, stub, handle };
}

async function handleSessionGet(request, env, origin) {
  let session;
  try {
    session = await loadSession(request, env);
  } catch {
    return sessionStatusResponse("unavailable", origin);
  }
  if (session.status !== "ok") return sessionStatusResponse(session.status, origin);
  const adminDenial = await enforceActiveAdminSession(session, env, origin);
  if (adminDenial) return adminDenial;
  let csrfToken;
  try {
    csrfToken = await session.stub.issueCsrfToken();
  } catch {
    return sessionStatusResponse("unavailable", origin);
  }
  if (!csrfToken) return sessionStatusResponse("expired", origin);
  return json(
    {
      ok: true,
      user: { id: session.userId },
      csrf_token: csrfToken,
      expires_at: null,
    },
    200,
    corsHeaders(origin),
  );
}

async function handleRefresh(request, env, origin) {
  let session;
  try {
    session = await loadSession(request, env);
  } catch {
    return sessionStatusResponse("unavailable", origin);
  }
  if (session.status !== "ok") return sessionStatusResponse(session.status, origin);
  const adminDenial = await enforceActiveAdminSession(session, env, origin);
  if (adminDenial) return adminDenial;
  let validCsrf = false;
  try {
    validCsrf = await session.stub.validateCsrfToken(request.headers.get("x-csrf-token") || "");
  } catch {
    return sessionStatusResponse("unavailable", origin);
  }
  if (!validCsrf) return json({ error: "csrf_validation_failed" }, 403, corsHeaders(origin));
  return json(
    {
      ok: true,
      user: { id: session.userId },
      expires_at: null,
    },
    200,
    corsHeaders(origin),
  );
}

async function handleLogout(request, env, origin) {
  let session;
  try {
    session = await loadSession(request, env);
  } catch {
    return json({ error: "session_unavailable" }, 503, corsHeaders(origin));
  }
  if (session.status === "unavailable") {
    return json({ error: "session_unavailable" }, 503, corsHeaders(origin));
  }
  if (session.status !== "ok") {
    return noContent({ ...corsHeaders(origin), "set-cookie": clearSessionCookie() });
  }

  let validCsrf = false;
  try {
    validCsrf = await session.stub.validateCsrfToken(request.headers.get("x-csrf-token") || "");
  } catch {
    return json({ error: "session_unavailable" }, 503, corsHeaders(origin));
  }
  if (!validCsrf) return json({ error: "csrf_validation_failed" }, 403, corsHeaders(origin));

  const auth = authConfiguration(env);
  if (auth) {
    try {
      await fetchImpl(env)(
        auth.url + "/auth/v1/logout",
        {
          method: "POST",
          headers: {
            apikey: auth.publishableKey,
            authorization: "Bearer " + session.accessToken,
          },
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch {
      // Local invalidation must continue even when upstream revocation is unavailable.
    }
  }

  try {
    await session.stub.deleteSession();
  } catch {
    return json({ error: "session_invalidation_failed" }, 503, corsHeaders(origin));
  }
  return noContent({ ...corsHeaders(origin), "set-cookie": clearSessionCookie() });
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin") || "";
  if (!isAllowedOrigin(origin, env)) return json({ error: "origin_not_allowed" }, 403);

  if (request.method === "OPTIONS") {
    const requestedMethod = request.headers.get("access-control-request-method") || "";
    const requestedHeaders = (request.headers.get("access-control-request-headers") || "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    if (
      !["GET", "POST"].includes(requestedMethod.toUpperCase()) ||
      requestedHeaders.some((header) => !["content-type", "x-csrf-token"].includes(header))
    ) {
      return json({ error: "preflight_not_allowed" }, 403, { vary: "Origin" });
    }
    return noContent(corsHeaders(origin));
  }

  if (url.pathname === "/v1/session/login" && request.method === "POST") {
    return await handleLogin(request, env, origin);
  }
  if (url.pathname === "/v1/session" && request.method === "GET") {
    return await handleSessionGet(request, env, origin);
  }
  if (url.pathname === "/v1/session/refresh" && request.method === "POST") {
    return await handleRefresh(request, env, origin);
  }
  if (url.pathname === "/v1/session/logout" && request.method === "POST") {
    return await handleLogout(request, env, origin);
  }

  return json({ error: "not_found" }, 404, corsHeaders(origin));
}
