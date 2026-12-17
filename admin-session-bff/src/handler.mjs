const COOKIE_NAME = "__Host-swayphics_admin_session";
const MAX_LOGIN_BODY_BYTES = 4 * 1024;
const MAX_WORKSPACE_WRITE_BODY_BYTES = 64 * 1024;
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
    "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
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
    if (!value || typeof value !== "object" || (Array.isArray(value) && !allowArray)) {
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
  let response;
  try {
    response = await fetchImpl(env)(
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
  } catch {
    return { status: "unavailable" };
  }
  if (response.status === 401) return { status: "unauthenticated" };
  if (!response.ok) return { status: "unavailable" };

  let user;
  try {
    user = await response.json();
  } catch {
    return { status: "unavailable" };
  }
  if (!user || typeof user.id !== "string" || !user.id) {
    return { status: "invalid" };
  }
  return { status: "ok", user };
}

function publicSessionUser(user, expectedUserId) {
  if (!user || user.id !== expectedUserId) return null;
  const result = { id: expectedUserId };
  if (
    typeof user.email === "string" &&
    user.email.length > 0 &&
    user.email.length <= 254 &&
    !/[\u0000-\u001f\u007f]/.test(user.email)
  ) {
    result.email = user.email;
  }
  return result;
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


async function verifyOwnerAdmin(env, auth, userId, accessToken) {
  if (
    typeof userId !== "string" ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(userId)
  ) {
    return "inactive";
  }
  const url = new URL(auth.url + "/rest/v1/admin_users");
  url.searchParams.set("select", "user_id,role,active");
  url.searchParams.set("user_id", "eq." + userId);
  url.searchParams.set("limit", "1");

  let response;
  try {
    response = await fetchImpl(env)(url.toString(), {
      method: "GET",
      headers: {
        apikey: auth.publishableKey,
        authorization: "Bearer " + accessToken,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return "unavailable";
  }
  if (response.status === 401) return "unauthenticated";
  if (!response.ok) return "unavailable";

  let rows;
  try { rows = await response.json(); } catch { return "unavailable"; }
  if (!Array.isArray(rows) || rows.length > 1) return "unavailable";
  const row = rows[0];
  if (!row || row.user_id !== userId || row.active !== true) return "inactive";
  return row.role === "owner" ? "owner" : "not_owner";
}

async function enforceOwnerAdminSession(session, env, origin) {
  const auth = authConfiguration(env);
  if (!auth) return json({ error: "admin_authorization_unavailable" }, 503, corsHeaders(origin));
  const status = await verifyOwnerAdmin(env, auth, session.userId, session.accessToken);
  if (status === "owner") return null;
  if (status === "unavailable") {
    return json({ error: "admin_authorization_unavailable" }, 503, corsHeaders(origin));
  }
  if (status === "unauthenticated" || status === "inactive") {
    try { await session.stub.deleteSession(); } catch {
      return json({ error: "session_invalidation_failed" }, 503, corsHeaders(origin));
    }
    return json(
      { error: status === "unauthenticated" ? "session_expired" : "active_swayphics_admin_required" },
      status === "unauthenticated" ? 401 : 403,
      { ...corsHeaders(origin), "set-cookie": clearSessionCookie() },
    );
  }
  return json({ error: "owner_access_required" }, 403, corsHeaders(origin));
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

  const identity = await verifySupabaseIdentity(env, auth, session.access_token);
  if (identity.status === "unavailable") {
    return json({ error: "authentication_service_unavailable" }, 503, corsHeaders(origin));
  }
  const verifiedUser = identity.status === "ok" ? identity.user : null;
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
        user: publicSessionUser(verifiedUser, verifiedUser.id),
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

  const identity = await verifySupabaseIdentity(
    env,
    authConfiguration(env),
    session.accessToken,
  );
  if (identity.status === "unavailable") {
    return sessionStatusResponse("unavailable", origin);
  }
  const publicUser = identity.status === "ok"
    ? publicSessionUser(identity.user, session.userId)
    : null;
  if (!publicUser) {
    try {
      await session.stub.deleteSession();
    } catch {
      return sessionStatusResponse("unavailable", origin);
    }
    return sessionStatusResponse("expired", origin);
  }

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
      user: publicUser,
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


const WORKSPACE_READ_POLICIES = Object.freeze({
  admin_users: {
    maxRows: 100,
    select: "user_id,full_name,email,role,active,created_at",
    selects: [
      "user_id,full_name,email,role,active,created_at",
      "user_id,full_name,email,role,active",
      "user_id,email,full_name,role,active",
    ],
    filters: ["user_id"],
    order: ["created_at.asc"],
  },
  admin_user_preferences: { maxRows: 1, select: "user_id,greeting_name", filters: ["user_id"], requiredFilters: ["user_id"] },
  tasks: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  leads: {
    maxRows: 500,
    maxRows: 500,
    select: "*",
    selects: ["*", "id,status,created_at,updated_at"],
    filters: ["created_at"],
    
    filterRules: {
      created_at: { pattern: /^gte\.\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/ },
    },
    variants: {
      "id,status,created_at,updated_at": { requiredFilters: ["created_at"], maxRows: 1000 },
    },
    order: ["created_at.desc"],
  },
  follow_ups: { maxRows: 500, select: "*", order: ["scheduled_for.asc"] },
  clients: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  client_projects: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  quotes: {
    maxRows: 500,
    maxRows: 500,
    select: "*",
    selects: ["*", "id,status,created_at,amount"],
    filters: ["created_at"],
    
    filterRules: {
      created_at: { pattern: /^gte\.\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/ },
    },
    variants: {
      "id,status,created_at,amount": { requiredFilters: ["created_at"], maxRows: 1000 },
    },
    order: ["created_at.desc"],
  },
  payments: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  website_enquiries: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  activity_log: { maxRows: 20, select: "*", order: ["created_at.desc"] },
  site_announcements: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  invoices: {
    maxRows: 500,
    maxRows: 500,
    select: "*",
    selects: ["*", "id,status,issue_date,total,archived"],
    filters: ["issue_date", "archived"],
    
    filterRules: {
      issue_date: { pattern: /^gte\.\d{4}-\d{2}-\d{2}$/ },
      archived: { values: ["eq.false"] },
    },
    variants: {
      "id,status,issue_date,total,archived": { requiredFilters: ["issue_date", "archived"], maxRows: 1000 },
    },
    order: ["created_at.desc"],
  },
  services: { maxRows: 500, select: "*", order: ["name.asc"] },
  invoice_settings: {
    maxRows: 1,
    select: "*",
    selects: [
      "*",
      "id,business_name,slogan,email,phone,website,address,bank_name,account_name,account_number,account_type,branch_code,swift_bic,payment_instructions,vat_registered,vat_number",
    ],
    filters: ["id"],
    requiredFilters: ["id"],
  },
  workflow_settings: {
    maxRows: 1,
    select: "id,monthly_revenue_target,monthly_new_leads_target,monthly_proposals_target,monthly_wins_target,target_conversion_rate,quote_validity_days,invoice_payment_terms_days,default_project_duration_days,default_project_task_template,review_link,updated_at",
    filters: ["id"],
    requiredFilters: ["id"],
  },
  admin_notification_preferences: {
    maxRows: 1, select: "*", filters: ["user_id"], requiredFilters: ["user_id"],
  },
  admin_dashboard_preferences: {
    maxRows: 1, select: "*", filters: ["user_id"], requiredFilters: ["user_id"],
  },
  admin_settings_audit_log: {
    maxRows: 30,
    select: "id,actor_id,setting_area,changed_fields,created_at",
    order: ["created_at.desc"],
  },
  communication_templates: {
    maxRows: 100,
    select: "id,template_key,name,subject,body,enabled,updated_at",
    order: ["name.asc"],
  },
  client_portal_requests: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  lead_stage_history: { maxRows: 500, select: "*", order: ["changed_at.asc"] },
  client_portal_tokens: { maxRows: 200, select: "id,client_id,active,expires_at,last_used_at,created_at", order: ["created_at.desc"] },
  lead_proposals: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  client_documents: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  communication_logs: { maxRows: 500, select: "*", order: ["contacted_at.desc"] },
  budget_entries: { maxRows: 500, select: "*", order: ["transaction_date.desc,created_at.desc"] },
  budget_category_allocations: { maxRows: 500, select: "*", order: ["period_month.desc,category.asc"] },
  payment_refunds: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  payment_attempts: { maxRows: 200, select: "id,invoice_id,payment_id,provider,environment,status", order: ["created_at.desc"] },
  lead_proposal_versions: { maxRows: 500, select: "*", order: ["created_at.desc"] },
  quote_items: { maxRows: 500, select: "*", order: ["position.asc,created_at.asc"] },
  admin_notifications: { maxRows: 100, select: "*", order: ["created_at.desc"] },
});

const MAX_WORKSPACE_READ_BYTES = 2 * 1024 * 1024;
const WORKSPACE_READ_TIMEOUT_MS = 10000;

function validateWorkspaceReadQuery(url, table, policy, userId) {
  const allowedKeys = new Set(["select", "order", "limit", ...(policy.filters || [])]);
  for (const key of url.searchParams.keys()) {
    if (!allowedKeys.has(key)) return { error: "query_parameter_not_allowed", status: 400 };
    if (url.searchParams.getAll(key).length !== 1) return { error: "duplicate_query_parameter", status: 400 };
  }

  const select = url.searchParams.get("select") || policy.select;
  const allowedSelections = policy.selects || [policy.select];
  if (!allowedSelections.includes(select)) return { error: "select_not_allowed", status: 403 };
  const selectionPolicy = policy.variants && policy.variants[select]
    ? policy.variants[select]
    : {};
  const requiredFilters = selectionPolicy.requiredFilters || policy.requiredFilters || [];
  const maxAllowedRows = selectionPolicy.maxRows || policy.maxRows;

  const order = url.searchParams.get("order");
  if (order && (!Array.isArray(policy.order) || !policy.order.includes(order))) {
    return { error: "order_not_allowed", status: 400 };
  }

  const requestedLimit = url.searchParams.get("limit");
  let limit = policy.maxRows;
  if (requestedLimit !== null) {
    if (!/^\d{1,4}$/.test(requestedLimit)) return { error: "invalid_limit", status: 400 };
    limit = Number(requestedLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > maxAllowedRows) {
      return { error: "limit_exceeded", status: 400 };
    }
  }

  for (const filter of policy.filters || []) {
    const value = url.searchParams.get(filter);
    if (value === null) {
      if (requiredFilters.includes(filter)) {
        return { error: "required_filter_missing", status: 400 };
      }
      continue;
    }
    if (filter === "user_id" && value !== "eq." + userId) {
      return { error: "user_scope_mismatch", status: 403 };
    }
    if (filter === "id" && value !== "eq.1") {
      return { error: "record_scope_mismatch", status: 403 };
    }
    const filterRule = policy.filterRules && policy.filterRules[filter];
    if (filterRule) {
      if (filterRule.values && !filterRule.values.includes(value)) {
        return { error: "filter_value_not_allowed", status: 400 };
      }
      if (filterRule.pattern && !filterRule.pattern.test(value)) {
        return { error: "filter_value_not_allowed", status: 400 };
      }
    }
  }

  const upstream = new URL("https://placeholder.invalid/rest/v1/" + table);
  for (const [key, value] of url.searchParams.entries()) {
    if (key !== "limit") upstream.searchParams.append(key, value);
  }
  upstream.searchParams.set("select", select);
  if (order) upstream.searchParams.set("order", order);
  upstream.searchParams.set("limit", String(limit));
  return { url: upstream };
}

async function readUpstreamJsonBounded(response) {
  if (response.body === null) return { text: "" };
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      total += item.value.byteLength;
      if (total > MAX_WORKSPACE_READ_BYTES) {
        await reader.cancel();
        return { error: "upstream_response_too_large" };
      }
      chunks.push(item.value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { error: "upstream_response_unavailable" };
  } finally {
    try { reader.releaseLock(); } catch { /* Stream may already be closed. */ }
  }
}


const WORKSPACE_WRITE_POLICIES = Object.freeze({
  admin_user_preferences: Object.freeze({ methods: Object.freeze(["POST", "DELETE"]) }),
  activity_log: Object.freeze({ methods: Object.freeze(["POST"]) }),
  tasks: Object.freeze({ methods: Object.freeze(["POST", "PATCH"]) }),
  follow_ups: Object.freeze({ methods: Object.freeze(["POST", "PATCH"]) }),
  leads: Object.freeze({ methods: Object.freeze(["PATCH"]) }),
  admin_users: Object.freeze({ methods: Object.freeze(["POST", "PATCH"]), ownerOnly: true }),
  services: Object.freeze({ methods: Object.freeze(["POST", "PATCH", "DELETE"]), ownerOnly: true }),
  invoice_settings: Object.freeze({ methods: Object.freeze(["PATCH"]), ownerOnly: true }),
  workflow_settings: Object.freeze({ methods: Object.freeze(["PATCH"]), ownerOnly: true }),
  admin_notification_preferences: Object.freeze({ methods: Object.freeze(["POST"]) }),
  admin_dashboard_preferences: Object.freeze({ methods: Object.freeze(["POST"]) }),
  communication_templates: Object.freeze({ methods: Object.freeze(["POST"]), ownerOnly: true }),
});
const WRITE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readWorkspaceWriteJson(request, allowArray = false) {
  if (!(request.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return { error: "unsupported_media_type", status: 415 };
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WORKSPACE_WRITE_BODY_BYTES) {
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
      if (totalBytes > MAX_WORKSPACE_WRITE_BODY_BYTES) {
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
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!value || typeof value !== "object" || (Array.isArray(value) && !allowArray)) {
      return { error: "invalid_body", status: 400 };
    }
    return { value };
  } catch {
    return { error: "invalid_body", status: 400 };
  } finally {
    try { reader.releaseLock(); } catch { /* Request stream may already be closed. */ }
  }
}

function hasOnlyKeys(value, allowed, required = []) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.every((key) => allowed.includes(key)) &&
    required.every((key) => Object.hasOwn(value, key));
}

function validateWorkspaceWrite(url, table, method, body, userId) {
  const entries = Array.from(url.searchParams.entries());
  const seen = new Set();
  for (const [key] of entries) {
    if (seen.has(key)) return { error: "duplicate_query_parameter", status: 400 };
    seen.add(key);
  }

  const validTimestamp = (value) =>
    typeof value === "string" &&
    value.length <= 40 &&
    Number.isFinite(Date.parse(value));
  const targetId = url.searchParams.get("id");
  const hasExactIdFilter =
    entries.length === 1 &&
    typeof targetId === "string" &&
    targetId.startsWith("eq.") &&
    WRITE_UUID_PATTERN.test(targetId.slice(3));

  const taskStatuses = new Set(["todo", "in progress", "review", "blocked", "completed"]);
  const taskPriorities = new Set(["low", "medium", "high", "urgent"]);
  const validTaskDate = (value) =>
    value === null || value === "" ||
    (typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
      new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value);
  const validateTaskPayload = (value, required) => {
    const fields = [
      "title", "description", "assigned_to", "priority", "status",
      "due_date", "client_id", "project_id", "lead_id"
    ];
    if (!hasOnlyKeys(value, fields, required)) return null;
    if (
      value.title !== undefined &&
      (typeof value.title !== "string" || value.title.trim().length < 1 ||
       value.title.length > 200 || /[\u0000-\u001f\u007f]/.test(value.title))
    ) return null;
    if (
      value.description !== undefined &&
      value.description !== null &&
      (typeof value.description !== "string" || value.description.length > 5000 ||
       /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.description))
    ) return null;
    if (value.priority !== undefined && !taskPriorities.has(value.priority)) return null;
    if (value.status !== undefined && !taskStatuses.has(value.status)) return null;
    if (value.due_date !== undefined && !validTaskDate(value.due_date)) return null;
    for (const field of ["assigned_to", "client_id", "project_id", "lead_id"]) {
      if (
        value[field] !== undefined &&
        value[field] !== null &&
        (typeof value[field] !== "string" || !WRITE_UUID_PATTERN.test(value[field]))
      ) return null;
    }
    const body = { ...value };
    if (body.due_date === "") body.due_date = null;
    return body;
  };

  if (table === "tasks" && ["POST", "PATCH"].includes(method)) {
    let taskBody;
    if (method === "POST") {
      if (entries.length !== 0) return { error: "query_parameter_not_allowed", status: 400 };
      taskBody = validateTaskPayload(body, ["title", "priority", "status"]);
    } else {
      if (!hasExactIdFilter) return { error: "target_not_allowed", status: 400 };
      if (
        hasOnlyKeys(body, ["status", "completed_at"], ["status", "completed_at"]) &&
        Object.keys(body).length === 2 &&
        body.status === "completed" &&
        validTimestamp(body.completed_at)
      ) {
        return {
          url: "/rest/v1/tasks?id=eq." + encodeURIComponent(targetId.slice(3)),
          method,
          body,
          prefer: "return=minimal",
        };
      }
      taskBody = validateTaskPayload(body, []);
    }
    if (!taskBody || Object.keys(taskBody).length === 0) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: method === "POST"
        ? "/rest/v1/tasks"
        : "/rest/v1/tasks?id=eq." + encodeURIComponent(targetId.slice(3)),
      method,
      body: taskBody,
      prefer: "return=representation",
    };
  }

  if (["tasks", "follow_ups"].includes(table) && method === "PATCH") {
    if (
      !hasExactIdFilter ||
      !hasOnlyKeys(body, ["status", "completed_at"], ["status", "completed_at"]) ||
      Object.keys(body).length !== 2 ||
      body.status !== "completed" ||
      !validTimestamp(body.completed_at)
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/" + table + "?id=eq." + encodeURIComponent(targetId.slice(3)),
      method,
      body,
      prefer: "return=minimal",
    };
  }

  if (table === "follow_ups" && ["POST", "PATCH"].includes(method)) {
    if (method === "POST" && entries.length !== 0) {
      return { error: "query_parameter_not_allowed", status: 400 };
    }
    if (method === "PATCH" && !hasExactIdFilter) {
      return { error: "target_not_allowed", status: 400 };
    }
    const fields = [
      "lead_id", "client_id", "assigned_to", "scheduled_for",
      "channel", "status", "note"
    ];
    if (!hasOnlyKeys(body, fields, fields)) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    if (
      (body.lead_id !== null &&
       (typeof body.lead_id !== "string" || !WRITE_UUID_PATTERN.test(body.lead_id))) ||
      (body.client_id !== null &&
       (typeof body.client_id !== "string" || !WRITE_UUID_PATTERN.test(body.client_id))) ||
      (!body.lead_id && !body.client_id) ||
      (body.assigned_to !== null &&
       (typeof body.assigned_to !== "string" || !WRITE_UUID_PATTERN.test(body.assigned_to))) ||
      typeof body.scheduled_for !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.scheduled_for) ||
      !Number.isFinite(Date.parse(body.scheduled_for + "T00:00:00.000Z")) ||
      new Date(body.scheduled_for + "T00:00:00.000Z").toISOString().slice(0, 10) !== body.scheduled_for ||
      !["whatsapp", "phone", "email", "meeting", "other"].includes(body.channel) ||
      !["pending", "completed", "skipped"].includes(body.status) ||
      (body.note !== null &&
       (typeof body.note !== "string" || body.note.length > 4000 ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body.note)))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: method === "POST"
        ? "/rest/v1/follow_ups"
        : "/rest/v1/follow_ups?id=eq." + encodeURIComponent(targetId.slice(3)),
      method,
      body,
      prefer: "return=representation",
    };
  }

  if (table === "leads" && method === "PATCH") {
    if (!hasExactIdFilter) {
      return { error: "target_not_allowed", status: 400 };
    }

    const keys = Object.keys(body).sort().join(",");
    const simpleTransition =
      keys === "status,updated_at" &&
      ["dormant", "lost", "new"].includes(body.status) &&
      validTimestamp(body.updated_at);
    const reactivate =
      keys === "next_follow_up,status,updated_at" &&
      body.status === "contacted" &&
      body.next_follow_up === null &&
      validTimestamp(body.updated_at);
    const followupClock =
      keys === "last_contacted_at,next_follow_up" &&
      validTimestamp(body.last_contacted_at) &&
      body.next_follow_up === null;

    if (!simpleTransition && !reactivate && !followupClock) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/leads?id=eq." + encodeURIComponent(targetId.slice(3)),
      method,
      body,
      prefer: "return=minimal",
    };
  }

  if (table === "admin_user_preferences" && method === "POST") {
    if (
      entries.length !== 1 ||
      url.searchParams.get("on_conflict") !== "user_id" ||
      !hasOnlyKeys(body, ["user_id", "greeting_name", "updated_at"], ["user_id", "greeting_name"]) ||
      body.user_id !== userId ||
      typeof body.greeting_name !== "string" ||
      body.greeting_name.trim().length < 1 ||
      body.greeting_name.trim().length > 60 ||
      /[\u0000-\u001f\u007f]/.test(body.greeting_name)
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    if (
      body.updated_at !== undefined &&
      (typeof body.updated_at !== "string" ||
       !Number.isFinite(Date.parse(body.updated_at)) ||
       body.updated_at.length > 40)
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/admin_user_preferences?on_conflict=user_id",
      method,
      body,
      prefer: "resolution=merge-duplicates,return=representation",
    };
  }

  if (table === "admin_user_preferences" && method === "DELETE") {
    if (
      entries.length !== 1 ||
      url.searchParams.get("user_id") !== "eq." + userId
    ) {
      return { error: "user_scope_mismatch", status: 403 };
    }
    return {
      url: "/rest/v1/admin_user_preferences?user_id=eq." + encodeURIComponent(userId),
      method,
      body: null,
      prefer: "return=minimal",
    };
  }


  if (table === "admin_users" && method === "POST") {
    if (
      entries.length !== 0 ||
      !hasOnlyKeys(body, ["user_id", "full_name", "email", "role", "active"], ["user_id", "full_name", "role", "active"]) ||
      typeof body.user_id !== "string" || !WRITE_UUID_PATTERN.test(body.user_id) ||
      typeof body.full_name !== "string" || body.full_name.trim().length < 1 || body.full_name.length > 120 ||
      /[\u0000-\u001f\u007f]/.test(body.full_name) ||
      !["owner", "team_member"].includes(body.role) ||
      typeof body.active !== "boolean"
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    if (
      body.email !== undefined &&
      body.email !== null &&
      (typeof body.email !== "string" || body.email.length > 254 || /[\u0000-\u001f\u007f]/.test(body.email) ||
       (body.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/admin_users",
      method,
      body,
      prefer: "return=minimal",
      ownerOnly: true,
    };
  }

  if (table === "admin_users" && method === "PATCH") {
    const target = url.searchParams.get("user_id");
    if (
      entries.length !== 1 ||
      typeof target !== "string" ||
      !target.startsWith("eq.") ||
      !WRITE_UUID_PATTERN.test(target.slice(3)) ||
      target.slice(3) === userId
    ) {
      return { error: "target_not_allowed", status: 403 };
    }
    if (
      !hasOnlyKeys(body, ["user_id", "full_name", "email", "role", "active"]) ||
      Object.keys(body).every((key) => key === "user_id") ||
      (body.user_id !== undefined && body.user_id !== target.slice(3)) ||
      (body.full_name !== undefined &&
       (typeof body.full_name !== "string" || body.full_name.trim().length < 1 ||
        body.full_name.length > 120 || /[\u0000-\u001f\u007f]/.test(body.full_name))) ||
      (body.role !== undefined && !["owner", "team_member"].includes(body.role)) ||
      (body.active !== undefined && typeof body.active !== "boolean") ||
      (body.email !== undefined && body.email !== null &&
       (typeof body.email !== "string" || body.email.length > 254 || /[\u0000-\u001f\u007f]/.test(body.email) ||
        (body.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email))))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    const cleanBody = { ...body };
    delete cleanBody.user_id;
    return {
      url: "/rest/v1/admin_users?user_id=eq." + encodeURIComponent(target.slice(3)),
      method,
      body: cleanBody,
      prefer: "return=minimal",
      ownerOnly: true,
    };
  }

  if (table === "services" && ["POST", "PATCH"].includes(method)) {
    let targetId = null;
    if (method === "POST") {
      if (entries.length !== 0) return { error: "query_parameter_not_allowed", status: 400 };
    } else {
      const target = url.searchParams.get("id");
      if (
        entries.length !== 1 || typeof target !== "string" || !target.startsWith("eq.") ||
        !WRITE_UUID_PATTERN.test(target.slice(3))
      ) {
        return { error: "target_not_allowed", status: 400 };
      }
      targetId = target.slice(3);
    }

    const rows = Array.isArray(body) ? body : [body];
    if (method === "POST" && (rows.length < 1 || rows.length > 50)) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    if (method === "PATCH" && rows.length !== 1) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    const allowed = ["name", "description", "category", "pricing_type", "default_price", "minimum_price", "maximum_price", "price_label", "recurring_interval", "active"];
    for (const row of rows) {
      if (
        !hasOnlyKeys(row, allowed, method === "POST" ? ["name", "pricing_type"] : []) ||
        (method === "PATCH" && Object.keys(row).length === 0) ||
        (row.name !== undefined && (typeof row.name !== "string" || row.name.trim().length < 1 || row.name.length > 160)) ||
        (row.description !== undefined && row.description !== null && (typeof row.description !== "string" || row.description.length > 4000)) ||
        (row.category !== undefined && row.category !== null && (typeof row.category !== "string" || row.category.length > 120)) ||
        (row.pricing_type !== undefined && !["fixed", "range", "from", "custom"].includes(row.pricing_type)) ||
        (row.recurring_interval !== undefined && !["none", "monthly", "yearly"].includes(row.recurring_interval)) ||
        (row.price_label !== undefined && row.price_label !== null && (typeof row.price_label !== "string" || row.price_label.length > 120)) ||
        (row.active !== undefined && typeof row.active !== "boolean") ||
        ["default_price", "minimum_price", "maximum_price"].some((key) =>
          row[key] !== undefined && row[key] !== null &&
          (typeof row[key] !== "number" || !Number.isFinite(row[key]) || row[key] < 0 || row[key] > 1000000000)
        )
      ) {
        return { error: "write_payload_not_allowed", status: 400 };
      }
    }
    return {
      url: method === "POST" ? "/rest/v1/services" : "/rest/v1/services?id=eq." + encodeURIComponent(targetId),
      method,
      body: Array.isArray(body) ? rows : rows[0],
      prefer: "return=minimal",
      ownerOnly: true,
    };
  }

  if (table === "services" && method === "DELETE") {
    const target = url.searchParams.get("id");
    if (
      entries.length !== 1 || typeof target !== "string" || !target.startsWith("eq.") ||
      !WRITE_UUID_PATTERN.test(target.slice(3))
    ) {
      return { error: "target_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/services?id=eq." + encodeURIComponent(target.slice(3)),
      method,
      body: null,
      prefer: "return=minimal",
      ownerOnly: true,
    };
  }



  if (table === "workflow_settings" && method === "PATCH") {
    if (
      entries.length !== 1 ||
      url.searchParams.get("id") !== "eq.1" ||
      !hasOnlyKeys(
        body,
        [
          "monthly_revenue_target", "monthly_new_leads_target", "monthly_proposals_target",
          "monthly_wins_target", "target_conversion_rate", "quote_validity_days",
          "invoice_payment_terms_days", "default_project_duration_days",
          "default_project_task_template", "review_link", "updated_at"
        ]
      ) ||
      Object.keys(body).every((key) => key === "updated_at")
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    const finiteRange = (value, min, max) =>
      typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
    const integerRange = (value, min, max) =>
      Number.isInteger(value) && value >= min && value <= max;
    if (
      (body.monthly_revenue_target !== undefined && !finiteRange(body.monthly_revenue_target, 0, 1000000000)) ||
      (body.monthly_new_leads_target !== undefined && !integerRange(body.monthly_new_leads_target, 0, 1000000)) ||
      (body.monthly_proposals_target !== undefined && !integerRange(body.monthly_proposals_target, 0, 1000000)) ||
      (body.monthly_wins_target !== undefined && !integerRange(body.monthly_wins_target, 0, 1000000)) ||
      (body.target_conversion_rate !== undefined && !finiteRange(body.target_conversion_rate, 0, 100)) ||
      (body.quote_validity_days !== undefined && !integerRange(body.quote_validity_days, 1, 365)) ||
      (body.invoice_payment_terms_days !== undefined && !integerRange(body.invoice_payment_terms_days, 0, 365)) ||
      (body.default_project_duration_days !== undefined && !integerRange(body.default_project_duration_days, 1, 365))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    if (body.default_project_task_template !== undefined) {
      if (!Array.isArray(body.default_project_task_template) || body.default_project_task_template.length > 25) {
        return { error: "write_payload_not_allowed", status: 400 };
      }
      for (const task of body.default_project_task_template) {
        if (
          !hasOnlyKeys(task, ["title", "due_offset_days", "priority"], ["title", "due_offset_days", "priority"]) ||
          typeof task.title !== "string" ||
          task.title.trim().length < 1 ||
          task.title.length > 120 ||
          !integerRange(task.due_offset_days, 0, 365) ||
          !["low", "medium", "high", "urgent"].includes(task.priority)
        ) {
          return { error: "write_payload_not_allowed", status: 400 };
        }
      }
    }
    if (body.review_link !== undefined) {
      if (typeof body.review_link !== "string" || body.review_link.length < 1 || body.review_link.length > 2048) {
        return { error: "write_payload_not_allowed", status: 400 };
      }
      try {
        const reviewUrl = new URL(body.review_link);
        if (!["https:", "http:"].includes(reviewUrl.protocol) || reviewUrl.username || reviewUrl.password) {
          return { error: "write_payload_not_allowed", status: 400 };
        }
      } catch {
        return { error: "write_payload_not_allowed", status: 400 };
      }
    }
    if (
      body.updated_at !== undefined &&
      (typeof body.updated_at !== "string" || body.updated_at.length > 40 ||
       !Number.isFinite(Date.parse(body.updated_at)))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/workflow_settings?id=eq.1",
      method,
      body,
      prefer: "return=representation",
      ownerOnly: true,
    };
  }

  if (table === "admin_notification_preferences" && method === "POST") {
    const preferenceKeys = [
      "in_app_notifications_enabled", "notify_sales", "notify_finance",
      "notify_delivery", "notify_innerme", "browser_push_enabled"
    ];
    if (
      entries.length !== 1 ||
      url.searchParams.get("on_conflict") !== "user_id" ||
      !hasOnlyKeys(body, ["user_id", ...preferenceKeys, "updated_at"], ["user_id", ...preferenceKeys]) ||
      body.user_id !== userId ||
      preferenceKeys.some((key) => typeof body[key] !== "boolean") ||
      (body.updated_at !== undefined &&
       (typeof body.updated_at !== "string" || body.updated_at.length > 40 ||
        !Number.isFinite(Date.parse(body.updated_at))))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/admin_notification_preferences?on_conflict=user_id",
      method,
      body,
      prefer: "resolution=merge-duplicates,return=representation",
    };
  }

  if (table === "admin_dashboard_preferences" && method === "POST") {
    if (
      entries.length !== 1 ||
      url.searchParams.get("on_conflict") !== "user_id" ||
      !hasOnlyKeys(
        body,
        [
          "user_id", "default_landing_view", "table_density", "date_format",
          "currency_display", "reduced_motion", "welcome_animation_enabled", "updated_at"
        ],
        [
          "user_id", "default_landing_view", "table_density", "date_format",
          "currency_display", "reduced_motion", "welcome_animation_enabled"
        ]
      ) ||
      body.user_id !== userId ||
      !["current", "leads", "followups", "tasks", "clients", "projects", "invoices", "settings", "innerme"].includes(body.default_landing_view) ||
      !["comfortable", "compact"].includes(body.table_density) ||
      !["en-ZA", "iso"].includes(body.date_format) ||
      !["symbol", "code"].includes(body.currency_display) ||
      typeof body.reduced_motion !== "boolean" ||
      typeof body.welcome_animation_enabled !== "boolean" ||
      (body.updated_at !== undefined &&
       (typeof body.updated_at !== "string" || body.updated_at.length > 40 ||
        !Number.isFinite(Date.parse(body.updated_at))))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/admin_dashboard_preferences?on_conflict=user_id",
      method,
      body,
      prefer: "resolution=merge-duplicates,return=representation",
    };
  }

  if (table === "communication_templates" && method === "POST") {
    const templateNames = {
      initial_outreach: "Initial prospect outreach",
      follow_up_1: "First follow-up",
      follow_up_2: "Second follow-up",
      meeting_confirmation: "Meeting confirmation",
      proposal_follow_up: "Proposal follow-up",
      payment_reminder: "Payment reminder",
      review_request: "Project review request",
    };
    if (
      entries.length !== 1 ||
      url.searchParams.get("on_conflict") !== "template_key" ||
      !hasOnlyKeys(
        body,
        ["template_key", "name", "subject", "body", "enabled", "updated_by", "updated_at"],
        ["template_key", "name", "subject", "body", "enabled", "updated_by", "updated_at"]
      ) ||
      typeof body.template_key !== "string" ||
      templateNames[body.template_key] !== body.name ||
      body.updated_by !== userId ||
      typeof body.subject !== "string" ||
      body.subject.length > 180 ||
      /[\u0000-\u001f\u007f]/.test(body.subject) ||
      typeof body.body !== "string" ||
      body.body.trim().length < 1 ||
      body.body.length > 10000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body.body) ||
      typeof body.enabled !== "boolean" ||
      typeof body.updated_at !== "string" ||
      body.updated_at.length > 40 ||
      !Number.isFinite(Date.parse(body.updated_at))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/communication_templates?on_conflict=template_key",
      method,
      body,
      prefer: "resolution=merge-duplicates,return=representation",
      ownerOnly: true,
    };
  }

  if (table === "invoice_settings" && method === "PATCH") {
    if (
      entries.length !== 1 ||
      url.searchParams.get("id") !== "eq.1" ||
      !hasOnlyKeys(
        body,
        [
          "business_name", "slogan", "email", "phone", "website", "address",
          "bank_name", "account_name", "account_number", "account_type",
          "branch_code", "swift_bic", "payment_instructions", "vat_registered",
          "vat_number", "updated_at"
        ],
        ["business_name", "vat_registered"]
      ) ||
      typeof body.business_name !== "string" ||
      body.business_name.trim().length < 1 ||
      body.business_name.length > 160 ||
      /[\u0000-\u001f\u007f]/.test(body.business_name) ||
      typeof body.vat_registered !== "boolean"
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }

    const stringLimits = {
      slogan: 240,
      email: 254,
      phone: 80,
      website: 2048,
      address: 1200,
      bank_name: 120,
      account_name: 160,
      account_number: 80,
      account_type: 80,
      branch_code: 40,
      swift_bic: 20,
      payment_instructions: 4000,
      vat_number: 60,
    };
    const multilineFields = new Set(["address", "payment_instructions"]);
    for (const [key, maxLength] of Object.entries(stringLimits)) {
      if (body[key] === undefined) continue;
      if (
        typeof body[key] !== "string" ||
        body[key].length > maxLength ||
        (multilineFields.has(key)
          ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(body[key])
          : /[\u0000-\u001f\u007f]/.test(body[key]))
      ) {
        return { error: "write_payload_not_allowed", status: 400 };
      }
    }
    if (
      body.email !== undefined &&
      body.email !== "" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    if (body.website !== undefined && body.website !== "") {
      try {
        const website = new URL(body.website);
        if (
          !["https:", "http:"].includes(website.protocol) ||
          website.username ||
          website.password
        ) {
          return { error: "write_payload_not_allowed", status: 400 };
        }
      } catch {
        return { error: "write_payload_not_allowed", status: 400 };
      }
    }
    if (
      body.vat_registered &&
      (typeof body.vat_number !== "string" || !body.vat_number.trim())
    ) {
      return { error: "vat_number_required", status: 400 };
    }
    if (
      body.updated_at !== undefined &&
      (typeof body.updated_at !== "string" ||
       body.updated_at.length > 40 ||
       !Number.isFinite(Date.parse(body.updated_at)))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/invoice_settings?id=eq.1",
      method,
      body,
      prefer: "return=representation",
      ownerOnly: true,
    };
  }

  if (table === "activity_log" && method === "POST") {
    if (
      entries.length !== 0 ||
      !hasOnlyKeys(body, ["actor_id", "action", "entity_type", "entity_id"], ["actor_id", "action", "entity_type", "entity_id"]) ||
      body.actor_id !== userId ||
      typeof body.action !== "string" ||
      body.action.trim().length < 1 ||
      body.action.length > 240 ||
      /[\u0000-\u001f\u007f]/.test(body.action) ||
      typeof body.entity_type !== "string" ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(body.entity_type) ||
      (body.entity_id !== null &&
       (typeof body.entity_id !== "string" || !WRITE_UUID_PATTERN.test(body.entity_id)))
    ) {
      return { error: "write_payload_not_allowed", status: 400 };
    }
    return {
      url: "/rest/v1/activity_log",
      method,
      body,
      prefer: "return=minimal",
    };
  }

  return { error: "write_operation_not_allowed", status: 405 };
}

async function handleWorkspaceWrite(request, env, origin, url, table) {
  const policy = WORKSPACE_WRITE_POLICIES[table];
  if (!policy) {
    return json(
      { error: WORKSPACE_READ_POLICIES[table] ? "method_not_allowed" : "route_not_found" },
      WORKSPACE_READ_POLICIES[table] ? 405 : 404,
      corsHeaders(origin),
    );
  }
  if (!policy.methods.includes(request.method)) {
    return json({ error: "method_not_allowed" }, 405, corsHeaders(origin));
  }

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

  if (policy.ownerOnly) {
    const ownerDenial = await enforceOwnerAdminSession(session, env, origin);
    if (ownerDenial) return ownerDenial;
  }

  let body = null;
  if (request.method !== "DELETE") {
    const parsed = await readWorkspaceWriteJson(request, table === "services" && request.method === "POST");
    if (parsed.error) return json({ error: parsed.error }, parsed.status, corsHeaders(origin));
    body = parsed.value;
  } else if (request.body !== null) {
    return json({ error: "unexpected_body" }, 400, corsHeaders(origin));
  }

  const validated = validateWorkspaceWrite(url, table, request.method, body, session.userId);
  if (validated.error) return json({ error: validated.error }, validated.status, corsHeaders(origin));

  const auth = authConfiguration(env);
  if (!auth) return json({ error: "upstream_unavailable" }, 503, corsHeaders(origin));
  const upstreamUrl = new URL(auth.url + validated.url);
  const upstreamHeaders = {
    apikey: auth.publishableKey,
    authorization: "Bearer " + session.accessToken,
    accept: "application/json",
    prefer: validated.prefer,
  };
  const upstreamInit = {
    method: validated.method,
    headers: upstreamHeaders,
    signal: AbortSignal.timeout(WORKSPACE_READ_TIMEOUT_MS),
  };
  if (validated.body !== null) {
    upstreamHeaders["content-type"] = "application/json";
    upstreamInit.body = JSON.stringify(validated.body);
  }

  let upstream;
  try {
    upstream = await fetchImpl(env)(upstreamUrl.toString(), upstreamInit);
  } catch {
    return json({ error: "upstream_unavailable" }, 503, corsHeaders(origin));
  }
  if (upstream.status === 401) {
    try { await session.stub.deleteSession(); } catch {
      return json({ error: "session_invalidation_failed" }, 503, corsHeaders(origin));
    }
    return json(
      { error: "session_expired" },
      401,
      { ...corsHeaders(origin), "set-cookie": clearSessionCookie() },
    );
  }
  if (!upstream.ok) {
    return json(
      { error: upstream.status === 404 ? "upstream_resource_unavailable" : "upstream_request_failed" },
      upstream.status === 404 ? 404 : upstream.status >= 500 ? 503 : upstream.status,
      corsHeaders(origin),
    );
  }

  const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
  if (upstream.body === null) {
    return new Response(null, { status: upstream.status, headers: corsHeaders(origin) });
  }
  if (!contentType.includes("application/json")) {
    return json({ error: "upstream_content_type_invalid" }, 502, corsHeaders(origin));
  }
  const bounded = await readUpstreamJsonBounded(upstream);
  if (bounded.error) {
    return json({ error: bounded.error }, bounded.error === "upstream_response_too_large" ? 413 : 502, corsHeaders(origin));
  }
  if (!bounded.text) return new Response(null, { status: upstream.status, headers: corsHeaders(origin) });
  let payload;
  try {
    payload = JSON.parse(bounded.text);
  } catch {
    return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
  }
  if (!Array.isArray(payload)) return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
  return json(payload, upstream.status, corsHeaders(origin));
}


const WORKSPACE_RPC_POLICIES = Object.freeze({
  get_swayphics_automation_status: Object.freeze({ args: "none", response: "governance_status" }),
  get_swayphics_automation_run_history: Object.freeze({ args: "limit", response: "governance_history" }),
  process_swayphics_stale_leads: Object.freeze({ args: "none", response: "integer" }),
  mark_swayphics_lead_not_interested: Object.freeze({ args: "lead_id", response: "iso_date" }),
  convert_swayphics_enquiry_to_lead: Object.freeze({ args: "uuid", argName: "p_enquiry_id", response: "uuid" }),
  convert_swayphics_lead_to_client: Object.freeze({ args: "uuid", argName: "p_lead_id", response: "uuid" }),
  set_swayphics_lead_manual_contact: Object.freeze({ args: "manual_contact", response: "lead_contact" }),
});



function validNullableIsoTimestamp(value) {
  return value === null || (
    typeof value === "string" &&
    value.length <= 40 &&
    Number.isFinite(Date.parse(value))
  );
}

function validNullableDate(value) {
  return value === null || (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + "T00:00:00.000Z")) &&
    new Date(value + "T00:00:00.000Z").toISOString().slice(0, 10) === value
  );
}

function projectManualContactLead(payload, leadId, userId, expectedContacted) {
  const row = Array.isArray(payload)
    ? (payload.length === 1 ? payload[0] : null)
    : payload;
  if (
    !row || typeof row !== "object" || Array.isArray(row) ||
    row.id !== leadId ||
    typeof row.contacted_manually !== "boolean" ||
    row.contacted_manually !== expectedContacted ||
    (row.contacted_manually_by !== null && row.contacted_manually_by !== userId) ||
    !validNullableIsoTimestamp(row.contacted_manually_at) ||
    !validNullableIsoTimestamp(row.last_contacted_at) ||
    !validNullableDate(row.next_follow_up) ||
    typeof row.status !== "string" ||
    row.status.length < 1 || row.status.length > 40 ||
    /[\u0000-\u001f\u007f]/.test(row.status) ||
    typeof row.updated_at !== "string" ||
    row.updated_at.length > 40 ||
    !Number.isFinite(Date.parse(row.updated_at))
  ) {
    return null;
  }
  if (expectedContacted) {
    if (
      row.contacted_manually_by !== userId ||
      row.contacted_manually_at === null ||
      row.last_contacted_at === null ||
      row.next_follow_up === null
    ) {
      return null;
    }
  } else if (row.contacted_manually_at !== null || row.contacted_manually_by !== null) {
    return null;
  }

  return {
    id: row.id,
    contacted_manually: row.contacted_manually,
    contacted_manually_at: row.contacted_manually_at,
    contacted_manually_by: row.contacted_manually_by,
    last_contacted_at: row.last_contacted_at,
    next_follow_up: row.next_follow_up,
    status: row.status,
    updated_at: row.updated_at,
  };
}

const ALLOWED_AUTOMATION_JOB_NAMES = new Set([
  "swayphics-stale-lead-followups",
  "swayphics-invoice-status-refresh",
  "swayphics-leads-due-today",
  "swayphics-quote-expiry-reminders",
]);
const ALLOWED_CRON_STATUSES = new Set(["succeeded", "failed", "running"]);
const ALLOWED_AUTOMATION_SUMMARIES = new Set([
  "Completed successfully.",
  "Failed. Review Supabase job logs for details.",
  "Currently running.",
  "An unrecognised run status was recorded.",
]);

function validIsoTimestampOrNull(value) {
  return value === null || (
    typeof value === "string" &&
    value.length <= 40 &&
    Number.isFinite(Date.parse(value))
  );
}

function projectGovernanceRpcResponse(rpcName, rows) {
  if (!Array.isArray(rows)) return null;
  if (rpcName === "get_swayphics_automation_status") {
    if (rows.length > 4) return null;
    const projected = [];
    for (const row of rows) {
      if (
        !row || typeof row !== "object" || Array.isArray(row) ||
        !ALLOWED_AUTOMATION_JOB_NAMES.has(row.job_name) ||
        typeof row.schedule !== "string" || row.schedule.length > 120 ||
        /[\u0000-\u001f\u007f]/.test(row.schedule) ||
        typeof row.active !== "boolean" ||
        !validIsoTimestampOrNull(row.last_run) ||
        (row.last_status !== null && !ALLOWED_CRON_STATUSES.has(row.last_status))
      ) return null;
      projected.push({
        job_name: row.job_name,
        schedule: row.schedule,
        active: row.active,
        last_run: row.last_run,
        last_status: row.last_status,
      });
    }
    return projected;
  }

  if (rpcName === "get_swayphics_automation_run_history") {
    if (rows.length > 80) return null;
    const projected = [];
    for (const row of rows) {
      if (
        !row || typeof row !== "object" || Array.isArray(row) ||
        !Number.isSafeInteger(row.run_id) || row.run_id < 1 ||
        !ALLOWED_AUTOMATION_JOB_NAMES.has(row.job_name) ||
        !validIsoTimestampOrNull(row.started_at) || row.started_at === null ||
        !validIsoTimestampOrNull(row.finished_at) ||
        (row.duration_ms !== null &&
         (!Number.isSafeInteger(row.duration_ms) || row.duration_ms < 0)) ||
        !ALLOWED_CRON_STATUSES.has(row.run_status) ||
        !ALLOWED_AUTOMATION_SUMMARIES.has(row.result_summary)
      ) return null;
      projected.push({
        run_id: row.run_id,
        job_name: row.job_name,
        started_at: row.started_at,
        finished_at: row.finished_at,
        duration_ms: row.duration_ms,
        run_status: row.run_status,
        result_summary: row.result_summary,
      });
    }
    return projected;
  }
  return null;
}

async function handleWorkspaceRpc(request, env, origin, url, rpcName) {
  const policy = WORKSPACE_RPC_POLICIES[rpcName];
  if (!policy) return json({ error: "route_not_found" }, 404, corsHeaders(origin));
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, corsHeaders(origin));
  if (url.searchParams.size !== 0) {
    return json({ error: "query_parameter_not_allowed" }, 400, corsHeaders(origin));
  }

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

  const parsed = await readWorkspaceWriteJson(request);
  if (parsed.error) return json({ error: parsed.error }, parsed.status, corsHeaders(origin));
  let args;
  if (policy.args === "none") {
    if (Object.keys(parsed.value).length !== 0) {
      return json({ error: "rpc_arguments_not_allowed" }, 400, corsHeaders(origin));
    }
    args = {};
  } else if (policy.args === "limit") {
    if (
      !hasOnlyKeys(parsed.value, ["p_limit"], ["p_limit"]) ||
      !Number.isInteger(parsed.value.p_limit) ||
      parsed.value.p_limit < 1 ||
      parsed.value.p_limit > 20
    ) {
      return json({ error: "rpc_arguments_not_allowed" }, 400, corsHeaders(origin));
    }
    args = { p_limit: parsed.value.p_limit };
  } else if (policy.args === "lead_id") {
    if (
      !hasOnlyKeys(parsed.value, ["p_lead_id"], ["p_lead_id"]) ||
      typeof parsed.value.p_lead_id !== "string" ||
      !WRITE_UUID_PATTERN.test(parsed.value.p_lead_id)
    ) {
      return json({ error: "rpc_arguments_not_allowed" }, 400, corsHeaders(origin));
    }
    args = { p_lead_id: parsed.value.p_lead_id };
  } else if (policy.args === "uuid") {
    const argName = policy.argName;
    const value = parsed.value && parsed.value[argName];
    if (
      !hasOnlyKeys(parsed.value, [argName], [argName]) ||
      typeof value !== "string" ||
      !WRITE_UUID_PATTERN.test(value)
    ) {
      return json({ error: "rpc_arguments_not_allowed" }, 400, corsHeaders(origin));
    }
    args = { [argName]: value };
  } else if (policy.args === "manual_contact") {
    if (
      !hasOnlyKeys(parsed.value, ["p_lead_id", "p_contacted"], ["p_lead_id", "p_contacted"]) ||
      typeof parsed.value.p_lead_id !== "string" ||
      !WRITE_UUID_PATTERN.test(parsed.value.p_lead_id) ||
      typeof parsed.value.p_contacted !== "boolean"
    ) {
      return json({ error: "rpc_arguments_not_allowed" }, 400, corsHeaders(origin));
    }
    args = {
      p_lead_id: parsed.value.p_lead_id,
      p_contacted: parsed.value.p_contacted,
    };
  } else {
    return json({ error: "rpc_arguments_not_allowed" }, 400, corsHeaders(origin));
  }

  const auth = authConfiguration(env);
  if (!auth) return json({ error: "upstream_unavailable" }, 503, corsHeaders(origin));
  const upstreamUrl = new URL(auth.url + "/rest/v1/rpc/" + rpcName);
  let upstream;
  try {
    upstream = await fetchImpl(env)(upstreamUrl.toString(), {
      method: "POST",
      headers: {
        apikey: auth.publishableKey,
        authorization: "Bearer " + session.accessToken,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(WORKSPACE_READ_TIMEOUT_MS),
    });
  } catch {
    return json({ error: "upstream_unavailable" }, 503, corsHeaders(origin));
  }

  if (upstream.status === 401) {
    try { await session.stub.deleteSession(); } catch {
      return json({ error: "session_invalidation_failed" }, 503, corsHeaders(origin));
    }
    return json(
      { error: "session_expired" },
      401,
      { ...corsHeaders(origin), "set-cookie": clearSessionCookie() },
    );
  }
  if (!upstream.ok) {
    return json(
      { error: upstream.status === 404 ? "upstream_resource_unavailable" : "upstream_request_failed" },
      upstream.status === 404 ? 404 : upstream.status >= 500 ? 503 : upstream.status,
      corsHeaders(origin),
    );
  }
  if (!(upstream.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return json({ error: "upstream_content_type_invalid" }, 502, corsHeaders(origin));
  }
  const bounded = await readUpstreamJsonBounded(upstream);
  if (bounded.error) {
    return json({ error: bounded.error }, bounded.error === "upstream_response_too_large" ? 413 : 502, corsHeaders(origin));
  }
  let payload;
  try { payload = bounded.text ? JSON.parse(bounded.text) : null; } catch {
    return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
  }
  if (policy.response === "integer") {
    if (!Number.isSafeInteger(payload) || payload < 0) {
      return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
    }
    return json(payload, upstream.status, corsHeaders(origin));
  }
  if (policy.response === "iso_date") {
    if (
      typeof payload !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(payload) ||
      !Number.isFinite(Date.parse(payload + "T00:00:00.000Z")) ||
      new Date(payload + "T00:00:00.000Z").toISOString().slice(0, 10) !== payload
    ) {
      return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
    }
    return json(payload, upstream.status, corsHeaders(origin));
  }
  if (policy.response === "uuid") {
    if (typeof payload !== "string" || !WRITE_UUID_PATTERN.test(payload)) {
      return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
    }
    return json(payload, upstream.status, corsHeaders(origin));
  }
  if (policy.response === "lead_contact") {
    const projected = projectManualContactLead(
      payload,
      args.p_lead_id,
      session.userId,
      args.p_contacted,
    );
    if (projected === null) {
      return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
    }
    return json(projected, upstream.status, corsHeaders(origin));
  }

  const projected = projectGovernanceRpcResponse(rpcName, payload);
  if (projected === null) {
    return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
  }
  return json(projected, upstream.status, corsHeaders(origin));
}

async function handleWorkspaceRead(request, env, origin, url, table) {
  const policy = WORKSPACE_READ_POLICIES[table];
  if (!policy) return json({ error: "route_not_found" }, 404, corsHeaders(origin));
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { ...corsHeaders(origin), allow: "GET, OPTIONS" });

  let session;
  try {
    session = await loadSession(request, env);
  } catch {
    return sessionStatusResponse("unavailable", origin);
  }
  if (session.status !== "ok") return sessionStatusResponse(session.status, origin);

  const adminDenial = await enforceActiveAdminSession(session, env, origin);
  if (adminDenial) return adminDenial;

  const validated = validateWorkspaceReadQuery(url, table, policy, session.userId);
  if (validated.error) return json({ error: validated.error }, validated.status, corsHeaders(origin));

  const auth = authConfiguration(env);
  if (!auth) return json({ error: "upstream_unavailable" }, 503, corsHeaders(origin));
  const upstreamUrl = new URL(auth.url + validated.url.pathname);
  upstreamUrl.search = validated.url.search;

  let upstream;
  try {
    upstream = await fetchImpl(env)(upstreamUrl.toString(), {
      method: "GET",
      headers: {
        apikey: auth.publishableKey,
        authorization: "Bearer " + session.accessToken,
        accept: "application/json",
      },
      signal: AbortSignal.timeout(WORKSPACE_READ_TIMEOUT_MS),
    });
  } catch {
    return json({ error: "upstream_unavailable" }, 503, corsHeaders(origin));
  }

  if (upstream.status === 401) {
    try { await session.stub.deleteSession(); } catch {
      return json({ error: "session_invalidation_failed" }, 503, corsHeaders(origin));
    }
    return json(
      { error: "session_expired" },
      401,
      { ...corsHeaders(origin), "set-cookie": clearSessionCookie() },
    );
  }

  const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
  if (!upstream.ok) {
    return json(
      { error: upstream.status === 404 ? "upstream_resource_unavailable" : "upstream_request_failed" },
      upstream.status === 404 ? 404 : upstream.status >= 500 ? 503 : upstream.status,
      corsHeaders(origin),
    );
  }
  if (!contentType.includes("application/json")) {
    return json({ error: "upstream_content_type_invalid" }, 502, corsHeaders(origin));
  }

  const bounded = await readUpstreamJsonBounded(upstream);
  if (bounded.error) {
    return json({ error: bounded.error }, bounded.error === "upstream_response_too_large" ? 413 : 502, corsHeaders(origin));
  }

  let payload;
  try {
    payload = bounded.text ? JSON.parse(bounded.text) : null;
  } catch {
    return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
  }
  if (!Array.isArray(payload) && payload !== null) {
    return json({ error: "upstream_response_invalid" }, 502, corsHeaders(origin));
  }

  const headers = corsHeaders(origin);
  headers["content-type"] = "application/json; charset=utf-8";
  const contentRange = upstream.headers.get("content-range");
  if (contentRange) headers["content-range"] = contentRange;
  const etag = upstream.headers.get("etag");
  if (etag) headers.etag = etag;
  return json(payload, upstream.status, headers);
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
      !["GET", "POST", "PATCH", "DELETE"].includes(requestedMethod.toUpperCase()) ||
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

  const workspaceRpcMatch = url.pathname.match(/^\/v1\/rest\/v1\/rpc\/([a-z_][a-z0-9_]*)$/);
  if (workspaceRpcMatch) {
    return await handleWorkspaceRpc(request, env, origin, url, workspaceRpcMatch[1]);
  }

  const workspaceReadMatch = url.pathname.match(/^\/v1\/rest\/v1\/([a-z_][a-z0-9_]*)$/);
  if (workspaceReadMatch) {
    if (request.method === "GET") {
      return await handleWorkspaceRead(request, env, origin, url, workspaceReadMatch[1]);
    }
    return await handleWorkspaceWrite(request, env, origin, url, workspaceReadMatch[1]);
  }

  return json({ error: "not_found" }, 404, corsHeaders(origin));
}
