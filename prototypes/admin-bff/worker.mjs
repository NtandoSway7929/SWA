const SESSION_COOKIE = "__Host-swayphics_admin_session";
const MFA_PENDING_COOKIE = "__Host-swayphics_admin_mfa";
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MFA_PENDING_TTL_SECONDS = 10 * 60;
const MFA_MAX_VERIFY_ATTEMPTS = 5;
const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 10;
const LOGIN_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_RATE_LIMIT_STORAGE_KEY = "login-rate-window";
const ACCESS_REFRESH_SKEW_MS = 60 * 1000;
const REFRESH_STALE_AFTER_MS = 30 * 1000;
const MAX_LOGIN_BODY_BYTES = 16 * 1024;
const BOF_ASSESSMENT_LIST_PATH = "/rest/v1/business_assessments?select=id,assessment_version,status,business_name,industry,business_profile,responses,findings,report,contact_requested,contact_requested_at,lead_id,submitted_at,created_at,updated_at&order=submitted_at.desc&limit=200";
const BOF_ASSESSMENT_DETAIL_SELECT = "id,assessment_version,status,business_name,industry,business_profile,responses,findings,report,contact_requested,contact_requested_at,lead_id,submitted_at,created_at,updated_at";
const BOF_ENQUIRY_SELECT = "id,name,business_name,email,phone,service,message,status,created_at,source,assessment_id";
const BOF_EVIDENCE_SELECT = "id,source_type,platform,source_status,source_url,source_title,observations,evidence_notes,identity_match_status,identity_match_basis,captured_by,observed_at,created_at,expires_at,retention_hold_until,retention_hold_reason,retention_hold_set_at,retention_hold_set_by,supersedes_evidence_id,correction_reason";
const BOF_WITHDRAWAL_SELECT = "id,request_channel,request_reference,recorded_by,recorded_at";
const BOF_RETENTION_EVENT_SELECT = "evidence_id,action,hold_until,reason,performed_at,performed_by";
const BOF_PRIVACY_REQUEST_SELECT = "id,request_type,request_channel,verification_method,identity_verified,verified_at,status,case_reference,request_summary,recorded_by,assigned_to,received_at,updated_at,completed_at";
const BOF_PRIVACY_EVENT_SELECT = "id,request_id,assessment_id,event_type,previous_status,new_status,reason,performed_by,performed_at";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, private");
  headers.set("Pragma", "no-cache");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(JSON.stringify(payload), { status, headers });
}

function emptyResponse(status = 204, extraHeaders = {}) {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store, private");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(null, { status, headers });
}

function cookieHeader(sessionId) {
  return SESSION_COOKIE + "=" + sessionId +
    "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
    String(SESSION_TTL_SECONDS);
}

function expiredCookieHeader() {
  return SESSION_COOKIE +
    "=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
}

function mfaPendingCookieHeader(pendingId) {
  return MFA_PENDING_COOKIE + "=" + pendingId +
    "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=" +
    String(MFA_PENDING_TTL_SECONDS);
}

function expiredMfaPendingCookieHeader() {
  return MFA_PENDING_COOKIE +
    "=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT";
}

function getCookie(request, name) {
  const cookieHeaderValue = request.headers.get("Cookie") || "";
  for (const part of cookieHeaderValue.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return "";
}

function isValidSessionId(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function createSessionId() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function isAllowedOrigin(request, env) {
  const configured = typeof env.APP_ORIGIN === "string" ? env.APP_ORIGIN : "";
  if (!configured || request.headers.get("Origin") !== configured) return false;
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  return !fetchSite || fetchSite === "same-origin";
}

function getSupabaseBaseUrl(env) {
  if (typeof env.SUPABASE_URL !== "string" || !env.SUPABASE_URL) {
    throw new Error("BFF_NOT_CONFIGURED");
  }
  const url = new URL(env.SUPABASE_URL);
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
      url.search || url.hash) {
    throw new Error("BFF_NOT_CONFIGURED");
  }
  if (typeof env.SUPABASE_PUBLISHABLE_KEY !== "string" ||
      !env.SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("BFF_NOT_CONFIGURED");
  }
  if (!env.APP_ORIGIN || new URL(env.APP_ORIGIN).origin !== env.APP_ORIGIN) {
    throw new Error("BFF_NOT_CONFIGURED");
  }
  if (!env.ADMIN_SESSIONS) throw new Error("BFF_NOT_CONFIGURED");
  return url.origin;
}

function upstreamFetch(env) {
  if (typeof env.UPSTREAM_FETCH === "function") return env.UPSTREAM_FETCH;
  if (env.SUPABASE_UPSTREAM && typeof env.SUPABASE_UPSTREAM.fetch === "function") {
    return env.SUPABASE_UPSTREAM.fetch.bind(env.SUPABASE_UPSTREAM);
  }
  return fetch;
}

async function readJsonLimited(request, maxBytes) {
  const contentType = (request.headers.get("Content-Type") || "")
    .split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    return { ok: false, status: 415 };
  }

  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return { ok: false, status: 413 };
  }
  if (!request.body) return { ok: false, status: 400 };

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      totalBytes += result.value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(result.value);
    }
  } catch {
    return { ok: false, status: 400 };
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}

async function supabaseRequest(env, path, options = {}) {
  const baseUrl = getSupabaseBaseUrl(env);
  const headers = new Headers(options.headers || {});
  headers.set("apikey", env.SUPABASE_PUBLISHABLE_KEY);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  return upstreamFetch(env)(baseUrl + path, {
    ...options,
    headers,
    signal: options.signal || AbortSignal.timeout(10000)
  });
}

async function parseJsonResponse(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function revokeUpstreamSession(env, accessToken) {
  if (!accessToken) return;
  try {
    await supabaseRequest(env, "/auth/v1/logout", {
      method: "POST",
      headers: { Authorization: "Bearer " + accessToken }
    });
  } catch {
    // The local BFF session is still destroyed if upstream logout is unavailable.
  }
}

function decodeJwtPayload(token) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;

  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function getAuthenticatorAssuranceLevel(accessToken) {
  // The caller first verifies the bearer token with Supabase /auth/v1/user.
  // Only then is its signed AAL claim used for the BFF authorization decision.
  const payload = decodeJwtPayload(accessToken);
  return payload && payload.aal === "aal2" ? "aal2" : "aal1";
}

async function verifyAuthenticatedIdentity(env, session) {
  let userResponse;
  try {
    userResponse = await supabaseRequest(env, "/auth/v1/user", {
      method: "GET",
      headers: { Authorization: "Bearer " + session.accessToken }
    });
  } catch {
    return { kind: "upstream_error" };
  }

  if (userResponse.status === 401 || userResponse.status === 403) {
    return { kind: "unauthenticated" };
  }
  if (!userResponse.ok) return { kind: "upstream_error" };

  const user = await parseJsonResponse(userResponse);
  if (!user || typeof user.id !== "string" || !user.id ||
      user.id !== session.userId) {
    return { kind: "unauthenticated" };
  }

  // Supabase's documented MFA factor-list endpoint is PostgREST
  // /rest/v1/auth/factors. Do not assume factors are embedded in /auth/v1/user.
  let factorsResponse;
  try {
    factorsResponse = await supabaseRequest(
      env,
      "/rest/v1/auth/factors?select=id,factor_type,status,friendly_name",
      {
        method: "GET",
        headers: { Authorization: "Bearer " + session.accessToken }
      }
    );
  } catch {
    return { kind: "upstream_error" };
  }

  if (factorsResponse.status === 401 || factorsResponse.status === 403) {
    return { kind: "unauthenticated" };
  }
  if (!factorsResponse.ok) return { kind: "upstream_error" };
  const factors = await parseJsonResponse(factorsResponse);
  if (!Array.isArray(factors)) return { kind: "upstream_error" };

  return {
    kind: "authenticated",
    user: {
      id: user.id,
      email: typeof user.email === "string" ? user.email : null
    },
    factors: factors.filter((factor) =>
      factor && typeof factor.id === "string" &&
      (factor.factor_type === "totp" || factor.factor_type === "phone") &&
      typeof factor.status === "string"
    )
  };
}

async function verifyAdminIdentity(env, session) {
  const identity = await verifyAuthenticatedIdentity(env, session);
  if (identity.kind !== "authenticated") return identity;

  // This privileged predicate is intentionally deferred until after AAL2.
  // Production may apply the same AAL2 requirement inside this RPC and its
  // dependent RLS policies; an AAL1 password session cannot pass that gate.
  let adminResponse;
  try {
    adminResponse = await supabaseRequest(env, "/rest/v1/rpc/is_swayphics_admin", {
      method: "POST",
      headers: { Authorization: "Bearer " + session.accessToken },
      body: "{}"
    });
  } catch {
    return { kind: "upstream_error" };
  }

  if (adminResponse.status === 401 || adminResponse.status === 403) {
    return { kind: "unauthenticated" };
  }
  if (!adminResponse.ok) return { kind: "upstream_error" };

  const isAdmin = await parseJsonResponse(adminResponse);
  if (isAdmin !== true) return { kind: "not_admin" };
  return { ...identity, kind: "authorized" };
}

async function verifyAdminSession(env, session) {
  if (getAuthenticatorAssuranceLevel(session.accessToken) !== "aal2") {
    return { kind: "mfa_required" };
  }
  return verifyAdminIdentity(env, session);
}

function sessionStub(env, sessionId) {
  const id = env.ADMIN_SESSIONS.idFromName(sessionId);
  return env.ADMIN_SESSIONS.get(id);
}

async function callSessionObject(env, sessionId, path, method = "GET", body) {
  const stub = sessionStub(env, sessionId);
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  return stub.fetch(new Request("https://admin-session.internal" + path, init));
}

function accessTokenExpiry(tokens) {
  const expiresIn = Number(tokens && tokens.expires_in);
  const expiresAt = Number(tokens && tokens.expires_at);
  return Number.isFinite(expiresAt) && expiresAt > 0
    ? expiresAt * 1000
    : Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1000 : 0);
}

async function createActiveAdminSession(env, identity, tokens) {
  const accessTokenExpiresAt = accessTokenExpiry(tokens);
  if (!Number.isFinite(accessTokenExpiresAt) || accessTokenExpiresAt <= Date.now() ||
      typeof tokens.access_token !== "string" ||
      typeof tokens.refresh_token !== "string") {
    await revokeUpstreamSession(env, tokens && tokens.access_token);
    return jsonResponse({ error: "A verified administrator session could not be created." }, 502);
  }

  const sessionId = createSessionId();
  const sessionExpiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  let created;
  try {
    created = await callSessionObject(env, sessionId, "/internal/create", "POST", {
      userId: identity.user.id,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      accessTokenExpiresAt,
      sessionExpiresAt
    });
  } catch {
    await revokeUpstreamSession(env, tokens.access_token);
    return jsonResponse({ error: "A secure session could not be created." }, 503);
  }

  if (!created.ok) {
    await revokeUpstreamSession(env, tokens.access_token);
    return jsonResponse({ error: "A secure session could not be created." }, 503);
  }

  return jsonResponse(
    {
      authenticated: true,
      user: identity.user,
      expiresAt: new Date(sessionExpiresAt).toISOString()
    },
    200,
    { "Set-Cookie": cookieHeader(sessionId) }
  );
}

async function createPendingMfaSession(env, identity, provisionalSession) {
  const factors = Array.isArray(identity.factors) ? identity.factors : [];
  const totpFactors = factors.filter((factor) =>
    factor && (factor.factor_type === "totp" || factor.type === "totp") &&
    typeof factor.id === "string" && factor.id
  );
  const verifiedFactor = totpFactors.find((factor) => factor.status === "verified");
  const unfinishedFactor = totpFactors.find((factor) => factor.status === "unverified");

  let mode = "verify";
  let factorId = "";
  let qrCode = "";
  let secret = "";
  let friendlyName = "Authenticator app";

  if (verifiedFactor) {
    factorId = verifiedFactor.id;
    friendlyName = typeof verifiedFactor.friendly_name === "string" &&
      verifiedFactor.friendly_name.trim()
      ? verifiedFactor.friendly_name.trim()
      : "Authenticator app";
  } else if (unfinishedFactor) {
    // Supabase does not return the enrollment secret again after the initial
    // enroll call. Do not create duplicate factors or claim that this flow can
    // recover an interrupted setup.
    await revokeUpstreamSession(env, provisionalSession.accessToken);
    return jsonResponse({
      error: "An unfinished authenticator setup already exists for this account. Contact the system owner to reset that unverified factor before retrying."
    }, 409);
  } else {
    mode = "enroll";
    friendlyName = "Swayphics administrator authenticator";
    let enrollmentResponse;
    try {
      enrollmentResponse = await supabaseRequest(env, "/auth/v1/factors", {
        method: "POST",
        headers: { Authorization: "Bearer " + provisionalSession.accessToken },
        body: JSON.stringify({
          factor_type: "totp",
          friendly_name: friendlyName
        })
      });
    } catch {
      await revokeUpstreamSession(env, provisionalSession.accessToken);
      return jsonResponse({ error: "Authenticator setup is temporarily unavailable." }, 503);
    }

    const enrollment = await parseJsonResponse(enrollmentResponse);
    if (!enrollmentResponse.ok || !enrollment ||
        typeof enrollment.id !== "string" || !enrollment.id ||
        !enrollment.totp ||
        typeof enrollment.totp.qr_code !== "string" ||
        typeof enrollment.totp.secret !== "string") {
      await revokeUpstreamSession(env, provisionalSession.accessToken);
      return jsonResponse({
        error: "Authenticator enrollment could not be started. Administrator access is blocked until MFA setup is available."
      }, 503);
    }

    factorId = enrollment.id;
    qrCode = enrollment.totp.qr_code;
    secret = enrollment.totp.secret;
  }

  const pendingId = createSessionId();
  const pendingExpiresAt = Date.now() + MFA_PENDING_TTL_SECONDS * 1000;
  let created;
  try {
    created = await callSessionObject(env, pendingId, "/internal/create-pending", "POST", {
      userId: identity.user.id,
      accessToken: provisionalSession.accessToken,
      accessTokenExpiresAt: provisionalSession.accessTokenExpiresAt,
      pendingExpiresAt,
      factorId,
      mode,
      qrCode,
      secret,
      friendlyName
    });
  } catch {
    await revokeUpstreamSession(env, provisionalSession.accessToken);
    return jsonResponse({ error: "A secure MFA challenge could not be created." }, 503);
  }

  if (!created.ok) {
    await revokeUpstreamSession(env, provisionalSession.accessToken);
    return jsonResponse({ error: "A secure MFA challenge could not be created." }, 503);
  }

  return jsonResponse({
    authenticated: false,
    mfaRequired: true,
    mode,
    friendlyName,
    qrCode: qrCode || null,
    secret: secret || null,
    expiresAt: new Date(pendingExpiresAt).toISOString()
  }, 202, { "Set-Cookie": mfaPendingCookieHeader(pendingId) });
}

async function consumeLoginRateLimit(request, env) {
  // Cloudflare supplies CF-Connecting-IP at the Worker edge. Do not trust
  // X-Forwarded-For or browser-provided alternatives for this security key.
  const clientIp = String(request.headers.get("CF-Connecting-IP") || "").trim();
  const hmacSecret = typeof env.ADMIN_LOGIN_RATE_LIMIT_SECRET === "string"
    ? env.ADMIN_LOGIN_RATE_LIMIT_SECRET
    : "";
  if (!clientIp || clientIp.length > 64 || /[\\s,]/.test(clientIp) ||
      hmacSecret.length < 32) {
    return { kind: "unavailable" };
  }

  let digestHex;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(hmacSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const digest = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(clientIp)
    );
    digestHex = Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return { kind: "unavailable" };
  }
  const objectName = "login-rate:" + digestHex;

  let response;
  try {
    response = await sessionStub(env, objectName).fetch(
      new Request("https://admin-session.internal/internal/login-rate-limit", {
        method: "POST"
      })
    );
  } catch {
    return { kind: "unavailable" };
  }

  if (!response.ok) return { kind: "unavailable" };
  const result = await parseJsonResponse(response);
  if (!result || typeof result.allowed !== "boolean") {
    return { kind: "unavailable" };
  }
  return {
    kind: result.allowed ? "allowed" : "limited",
    retryAfterSeconds: Number.isInteger(result.retryAfterSeconds)
      ? result.retryAfterSeconds
      : LOGIN_RATE_LIMIT_WINDOW_MS / 1000
  };
}

async function handleLogin(request, env) {
  if (!isAllowedOrigin(request, env)) {
    return jsonResponse({ error: "Request origin not allowed." }, 403);
  }

  const rateLimit = await consumeLoginRateLimit(request, env);
  if (rateLimit.kind === "unavailable") {
    return jsonResponse({ error: "Sign-in protection is temporarily unavailable." }, 503);
  }
  if (rateLimit.kind === "limited") {
    return jsonResponse(
      { error: "Too many sign-in attempts. Wait before trying again." },
      429,
      { "Retry-After": String(rateLimit.retryAfterSeconds) }
    );
  }

  const parsed = await readJsonLimited(request, MAX_LOGIN_BODY_BYTES);
  if (!parsed.ok) {
    return jsonResponse({ error: "Invalid login request." }, parsed.status);
  }
  const email = typeof parsed.value.email === "string" ? parsed.value.email.trim() : "";
  const password = typeof parsed.value.password === "string" ? parsed.value.password : "";
  if (!email || email.length > 320 || !password || password.length > 1024) {
    return jsonResponse({ error: "Email address and password are required." }, 400);
  }

  let tokenResponse;
  try {
    tokenResponse = await supabaseRequest(env, "/auth/v1/token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });
  } catch {
    return jsonResponse({ error: "Sign-in is temporarily unavailable." }, 503);
  }

  const tokens = await parseJsonResponse(tokenResponse);
  if (!tokenResponse.ok || !tokens ||
      typeof tokens.access_token !== "string" ||
      typeof tokens.refresh_token !== "string" ||
      !tokens.user || typeof tokens.user.id !== "string") {
    return jsonResponse({ error: "Email address or password is incorrect." }, 401);
  }

  const provisionalSession = {
    userId: tokens.user.id,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    accessTokenExpiresAt: accessTokenExpiry(tokens)
  };

  if (!Number.isFinite(provisionalSession.accessTokenExpiresAt) ||
      provisionalSession.accessTokenExpiresAt <= Date.now()) {
    await revokeUpstreamSession(env, tokens.access_token);
    return jsonResponse({ error: "Sign-in could not establish a valid session." }, 502);
  }

  // AAL1 can prove the account identity and list its enrolled factors, but
  // cannot pass the administrator authorization predicate. That predicate
  // may itself be AAL2-gated in the production database. Defer it until the
  // Supabase TOTP verification returns an AAL2 token.
  if (getAuthenticatorAssuranceLevel(tokens.access_token) === "aal2") {
    const verification = await verifyAdminSession(env, provisionalSession);
    if (verification.kind !== "authorized") {
      await revokeUpstreamSession(env, tokens.access_token);
      if (verification.kind === "upstream_error") {
        return jsonResponse({ error: "Administrator access could not be verified." }, 503);
      }
      return jsonResponse({ error: "This account does not have Swayphics administrator access." }, 403);
    }
    return createActiveAdminSession(env, verification, tokens);
  }

  const identity = await verifyAuthenticatedIdentity(env, provisionalSession);
  if (identity.kind !== "authenticated") {
    await revokeUpstreamSession(env, tokens.access_token);
    if (identity.kind === "upstream_error") {
      return jsonResponse({ error: "The signed-in account could not be verified." }, 503);
    }
    return jsonResponse({ error: "Email address or password is incorrect." }, 401);
  }

  return createPendingMfaSession(env, identity, provisionalSession);
}

async function handleMfaStatus(request, env) {
  const pendingId = getCookie(request, MFA_PENDING_COOKIE);
  if (!isValidSessionId(pendingId)) {
    return jsonResponse({ mfaRequired: false });
  }

  let pendingResponse;
  try {
    pendingResponse = await callSessionObject(env, pendingId, "/internal/pending");
  } catch {
    return jsonResponse({ error: "The MFA challenge is temporarily unavailable." }, 503);
  }

  if (!pendingResponse.ok) {
    return jsonResponse(
      { mfaRequired: false },
      200,
      { "Set-Cookie": expiredMfaPendingCookieHeader() }
    );
  }

  const pending = await parseJsonResponse(pendingResponse);
  if (!pending || pending.status !== "mfa_pending") {
    await callSessionObject(env, pendingId, "/internal/delete", "POST").catch(() => {});
    return jsonResponse(
      { mfaRequired: false },
      200,
      { "Set-Cookie": expiredMfaPendingCookieHeader() }
    );
  }

  return jsonResponse({
    mfaRequired: true,
    mode: pending.mode,
    friendlyName: pending.friendlyName,
    qrCode: pending.qrCode || null,
    secret: pending.secret || null,
    expiresAt: new Date(pending.pendingExpiresAt).toISOString()
  });
}

async function handleMfaVerify(request, env) {
  if (!isAllowedOrigin(request, env)) {
    return jsonResponse({ error: "Request origin not allowed." }, 403);
  }

  const pendingId = getCookie(request, MFA_PENDING_COOKIE);
  if (!isValidSessionId(pendingId)) {
    return jsonResponse(
      { error: "Your MFA setup session has expired. Sign in again." },
      401,
      { "Set-Cookie": expiredMfaPendingCookieHeader() }
    );
  }

  const parsed = await readJsonLimited(request, 4 * 1024);
  if (!parsed.ok) return jsonResponse({ error: "Enter a valid authenticator code." }, parsed.status);
  const code = typeof parsed.value.code === "string" ? parsed.value.code.trim() : "";
  if (!/^\d{6,8}$/.test(code)) {
    return jsonResponse({ error: "Enter the current six- to eight-digit authenticator code." }, 400);
  }

  let pendingResponse;
  try {
    pendingResponse = await callSessionObject(env, pendingId, "/internal/pending");
  } catch {
    return jsonResponse({ error: "The MFA challenge is temporarily unavailable." }, 503);
  }
  if (!pendingResponse.ok) {
    return jsonResponse(
      { error: "Your MFA setup session has expired. Sign in again." },
      401,
      { "Set-Cookie": expiredMfaPendingCookieHeader() }
    );
  }
  const pending = await parseJsonResponse(pendingResponse);
  if (!pending || pending.status !== "mfa_pending" ||
      typeof pending.factorId !== "string" ||
      typeof pending.accessToken !== "string") {
    await callSessionObject(env, pendingId, "/internal/delete", "POST").catch(() => {});
    return jsonResponse(
      { error: "The MFA challenge is invalid. Sign in again." },
      401,
      { "Set-Cookie": expiredMfaPendingCookieHeader() }
    );
  }

  // A fresh challenge is created for each submitted code. Supabase verifies
  // the code against the factor without exposing the AAL1 bearer token to the
  // browser.
  let challengeResponse;
  try {
    challengeResponse = await supabaseRequest(
      env,
      "/auth/v1/factors/" + encodeURIComponent(pending.factorId) + "/challenge",
      {
        method: "POST",
        headers: { Authorization: "Bearer " + pending.accessToken }
      }
    );
  } catch {
    return jsonResponse({ error: "MFA challenge is temporarily unavailable." }, 503);
  }

  const challenge = await parseJsonResponse(challengeResponse);
  if (!challengeResponse.ok || !challenge || typeof challenge.id !== "string") {
    if (challengeResponse.status === 429) {
      return jsonResponse(
        { error: "Too many MFA requests. Please wait before trying again." },
        429,
        challengeResponse.headers.get("Retry-After")
          ? { "Retry-After": challengeResponse.headers.get("Retry-After") }
          : {}
      );
    }
    return jsonResponse({
      error: "The authenticator challenge could not be started. Administrator access remains blocked."
    }, 503);
  }

  const verificationResponse = await supabaseRequest(
    env,
    "/auth/v1/factors/" + encodeURIComponent(pending.factorId) + "/verify",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + pending.accessToken },
      body: JSON.stringify({ challenge_id: challenge.id, code })
    }
  ).catch(() => null);

  if (!verificationResponse) {
    return jsonResponse({ error: "MFA verification is temporarily unavailable." }, 503);
  }

  const verifiedTokens = await parseJsonResponse(verificationResponse);
  if (!verificationResponse.ok || !verifiedTokens ||
      typeof verifiedTokens.access_token !== "string" ||
      typeof verifiedTokens.refresh_token !== "string") {
    if (verificationResponse.status >= 500 || verificationResponse.status === 429) {
      return jsonResponse(
        { error: "MFA verification is temporarily unavailable. Please try again." },
        verificationResponse.status === 429 ? 429 : 503,
        verificationResponse.headers.get("Retry-After")
          ? { "Retry-After": verificationResponse.headers.get("Retry-After") }
          : {}
      );
    }

    let attemptResponse;
    try {
      attemptResponse = await callSessionObject(env, pendingId, "/internal/mfa-attempt", "POST");
    } catch {
      attemptResponse = null;
    }
    const attempts = attemptResponse ? await parseJsonResponse(attemptResponse) : null;
    if (attempts && attempts.locked === true) {
      await revokeUpstreamSession(env, pending.accessToken);
      await callSessionObject(env, pendingId, "/internal/delete", "POST").catch(() => {});
      return jsonResponse(
        { error: "Too many incorrect authenticator codes. Sign in again to restart MFA." },
        429,
        { "Set-Cookie": expiredMfaPendingCookieHeader() }
      );
    }
    return jsonResponse(
      { error: "That authenticator code could not be verified. Check the code and try again." },
      400
    );
  }

  const verifiedSession = {
    userId: pending.userId,
    accessToken: verifiedTokens.access_token,
    refreshToken: verifiedTokens.refresh_token,
    accessTokenExpiresAt: accessTokenExpiry(verifiedTokens)
  };
  const identity = await verifyAdminSession(env, verifiedSession);
  if (identity.kind !== "authorized") {
    await revokeUpstreamSession(env, verifiedTokens.access_token);
    await revokeUpstreamSession(env, pending.accessToken);
    await callSessionObject(env, pendingId, "/internal/delete", "POST").catch(() => {});
    const status = identity.kind === "not_admin" ? 403 : 401;
    return jsonResponse(
      { error: "The second-factor administrator session could not be verified. Sign in again." },
      status,
      { "Set-Cookie": expiredMfaPendingCookieHeader() }
    );
  }

  const response = await createActiveAdminSession(env, identity, verifiedTokens);
  if (response.status === 200) {
    await callSessionObject(env, pendingId, "/internal/delete", "POST").catch(() => {});
    response.headers.append("Set-Cookie", expiredMfaPendingCookieHeader());
  }
  return response;
}

async function handleMfaCancel(request, env) {
  if (!isAllowedOrigin(request, env)) {
    return jsonResponse({ error: "Request origin not allowed." }, 403);
  }

  const pendingId = getCookie(request, MFA_PENDING_COOKIE);
  if (isValidSessionId(pendingId)) {
    try {
      const response = await callSessionObject(env, pendingId, "/internal/pending");
      if (response.ok) {
        const pending = await parseJsonResponse(response);
        if (pending && typeof pending.accessToken === "string") {
          await revokeUpstreamSession(env, pending.accessToken);
        }
      }
    } catch {
      // Local pending-session deletion is still mandatory.
    }
    await callSessionObject(env, pendingId, "/internal/delete", "POST").catch(() => {});
  }

  return emptyResponse(204, { "Set-Cookie": expiredMfaPendingCookieHeader() });
}

async function requireAdminSession(request, env) {
  const sessionId = getCookie(request, SESSION_COOKIE);
  if (!isValidSessionId(sessionId)) {
    return {
      ok: false,
      response: jsonResponse(
        { authenticated: false },
        401,
        { "Set-Cookie": expiredCookieHeader() }
      )
    };
  }

  let sessionResponse;
  try {
    sessionResponse = await callSessionObject(env, sessionId, "/internal/session");
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: "Session service is temporarily unavailable." }, 503)
    };
  }

  if (sessionResponse.status === 409) {
    return {
      ok: false,
      response: jsonResponse(
        { error: "Session refresh is already in progress. Retry shortly." },
        503,
        { "Retry-After": "1" }
      )
    };
  }
  if (!sessionResponse.ok) {
    await callSessionObject(env, sessionId, "/internal/delete", "POST").catch(() => {});
    return {
      ok: false,
      response: jsonResponse(
        { authenticated: false },
        401,
        { "Set-Cookie": expiredCookieHeader() }
      )
    };
  }

  const session = await parseJsonResponse(sessionResponse);
  if (!session || typeof session.accessToken !== "string" ||
      typeof session.userId !== "string") {
    return {
      ok: false,
      response: jsonResponse({ error: "Session state is invalid." }, 503)
    };
  }

  const verification = await verifyAdminSession(env, session);
  if (verification.kind === "upstream_error") {
    return {
      ok: false,
      response: jsonResponse({ error: "Administrator access could not be verified." }, 503)
    };
  }
  if (verification.kind !== "authorized") {
    await revokeUpstreamSession(env, session.accessToken);
    await callSessionObject(env, sessionId, "/internal/delete", "POST").catch(() => {});
    const status = verification.kind === "not_admin" ? 403 : 401;
    return {
      ok: false,
      response: jsonResponse(
        { authenticated: false },
        status,
        { "Set-Cookie": expiredCookieHeader() }
      )
    };
  }

  return {
    ok: true,
    sessionId,
    session,
    user: verification.user
  };
}

async function handleSession(request, env) {
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;

  return jsonResponse({
    authenticated: true,
    user: authorization.user,
    expiresAt: new Date(authorization.session.sessionExpiresAt).toISOString()
  });
}

async function handleBofAssessments(request, env) {
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;

  let response;
  try {
    response = await supabaseRequest(env, BOF_ASSESSMENT_LIST_PATH, {
      method: "GET",
      headers: { Authorization: "Bearer " + authorization.session.accessToken }
    });
  } catch {
    return jsonResponse({ error: "Assessment records are temporarily unavailable." }, 503);
  }

  if (response.status === 401 || response.status === 403) {
    await revokeUpstreamSession(env, authorization.session.accessToken);
    await callSessionObject(env, authorization.sessionId, "/internal/delete", "POST").catch(() => {});
    return jsonResponse(
      { authenticated: false },
      401,
      { "Set-Cookie": expiredCookieHeader() }
    );
  }
  if (!response.ok) {
    return jsonResponse({ error: "Assessment records could not be loaded." }, 502);
  }

  const assessments = await parseJsonResponse(response);
  if (!Array.isArray(assessments)) {
    return jsonResponse({ error: "Assessment service returned an invalid response." }, 502);
  }
  return jsonResponse({ assessments });
}

function isUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

async function readBofRows(env, authorization, path, errorLabel) {
  let response;
  try {
    response = await supabaseRequest(env, path, {
      method: "GET",
      headers: { Authorization: "Bearer " + authorization.session.accessToken }
    });
  } catch {
    return { ok: false, response: jsonResponse({ error: errorLabel + " are temporarily unavailable." }, 503) };
  }

  if (response.status === 401 || response.status === 403) {
    await revokeUpstreamSession(env, authorization.session.accessToken);
    await callSessionObject(env, authorization.sessionId, "/internal/delete", "POST").catch(() => {});
    return {
      ok: false,
      response: jsonResponse({ authenticated: false }, 401, { "Set-Cookie": expiredCookieHeader() })
    };
  }
  if (!response.ok) {
    return { ok: false, response: jsonResponse({ error: errorLabel + " could not be loaded." }, 502) };
  }
  const rows = await parseJsonResponse(response);
  if (!Array.isArray(rows)) {
    return { ok: false, response: jsonResponse({ error: "The assessment service returned an invalid response." }, 502) };
  }
  return { ok: true, rows };
}

async function handleBofAssessmentDetail(request, env, assessmentId) {
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;
  const path = "/rest/v1/business_assessments?select=" + BOF_ASSESSMENT_DETAIL_SELECT +
    "&id=eq." + assessmentId + "&limit=1";
  const result = await readBofRows(env, authorization, path, "Assessment details");
  if (!result.ok) return result.response;
  if (!result.rows.length) return jsonResponse({ error: "Assessment not found." }, 404);
  return jsonResponse({ assessment: result.rows[0] });
}

async function handleBofLinkedEnquiry(request, env, assessmentId) {
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;
  const path = "/rest/v1/website_enquiries?select=" + BOF_ENQUIRY_SELECT +
    "&assessment_id=eq." + assessmentId + "&limit=1";
  const result = await readBofRows(env, authorization, path, "Linked enquiry");
  if (!result.ok) return result.response;
  return jsonResponse({ enquiry: result.rows[0] || null });
}



async function callBofRpc(env, authorization, rpcName, payload) {
  let response;
  try {
    response = await supabaseRequest(env, "/rest/v1/rpc/" + rpcName, {
      method: "POST",
      headers: { Authorization: "Bearer " + authorization.session.accessToken },
      body: JSON.stringify(payload)
    });
  } catch {
    return { ok: false, response: jsonResponse({ error: "The BOF service is temporarily unavailable." }, 503) };
  }
  if (response.status === 401 || response.status === 403) {
    await revokeUpstreamSession(env, authorization.session.accessToken);
    await callSessionObject(env, authorization.sessionId, "/internal/delete", "POST").catch(() => {});
    return { ok: false, response: jsonResponse({ authenticated: false }, 401, { "Set-Cookie": expiredCookieHeader() }) };
  }
  if (!response.ok) {
    return { ok: false, response: jsonResponse({ error: "The BOF operation was rejected." }, response.status >= 500 ? 502 : 422) };
  }
  return { ok: true, value: await parseJsonResponse(response) };
}

function hasOnlyKeys(value, allowedKeys) {
  return value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).every((key) => allowedKeys.includes(key));
}

async function handleBofPrivacyMutation(request, env, kind, assessmentId, requestId) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: "Request origin not allowed." }, 403);
  if (assessmentId && !isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  if (requestId && !isUuid(requestId)) return jsonResponse({ error: "A valid privacy request ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;

  const parsed = await readJsonLimited(request, 8 * 1024);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return jsonResponse({ error: "Invalid privacy request payload." }, parsed.status || 400);
  }

  let rpcName;
  let payload;
  if (kind === "record") {
    if (!hasOnlyKeys(parsed.value, ["requestType", "requestChannel", "caseReference", "requestSummary"])) {
      return jsonResponse({ error: "Unexpected privacy request fields." }, 400);
    }
    const { requestType, requestChannel, caseReference, requestSummary } = parsed.value;
    if (!["access", "correction", "deletion"].includes(requestType) ||
        !["email", "whatsapp", "phone", "in_person", "other"].includes(requestChannel) ||
        (caseReference !== undefined && caseReference !== null && (typeof caseReference !== "string" || caseReference.length > 120)) ||
        (requestSummary !== undefined && requestSummary !== null && (typeof requestSummary !== "string" || requestSummary.length > 1000))) {
      return jsonResponse({ error: "Privacy request details are invalid." }, 400);
    }
    rpcName = "record_business_assessment_privacy_request";
    payload = {
      p_assessment_id: assessmentId,
      p_request_type: requestType,
      p_request_channel: requestChannel,
      p_case_reference: caseReference || null,
      p_request_summary: requestSummary || null
    };
  } else if (kind === "verify") {
    if (!hasOnlyKeys(parsed.value, ["verificationMethod", "reason"])) {
      return jsonResponse({ error: "Unexpected verification fields." }, 400);
    }
    const { verificationMethod, reason } = parsed.value;
    if (!["reply_to_assessment_email", "callback_to_assessment_number", "verified_existing_client_channel", "other"].includes(verificationMethod) ||
        typeof reason !== "string" || reason.trim().length < 20 || reason.trim().length > 500) {
      return jsonResponse({ error: "Identity verification details are invalid." }, 400);
    }
    rpcName = "verify_business_assessment_privacy_request";
    payload = { p_request_id: requestId, p_verification_method: verificationMethod, p_reason: reason.trim() };
  } else {
    if (!hasOnlyKeys(parsed.value, ["newStatus", "reason"])) {
      return jsonResponse({ error: "Unexpected status update fields." }, 400);
    }
    const { newStatus, reason } = parsed.value;
    if (!["in_progress", "completed", "rejected"].includes(newStatus) ||
        typeof reason !== "string" || reason.trim().length < 20 || reason.trim().length > 500) {
      return jsonResponse({ error: "Privacy request status details are invalid." }, 400);
    }
    rpcName = "update_business_assessment_privacy_request_status";
    payload = { p_request_id: requestId, p_new_status: newStatus, p_reason: reason.trim() };
  }

  const result = await callBofRpc(env, authorization, rpcName, payload);
  if (!result.ok) return result.response;
  return jsonResponse(kind === "record" ? { requestId: result.value } : { eventId: result.value });
}


const BOF_MANUAL_EVIDENCE_CONSENT_VERSION = "bof-public-presence-manual-v2";

function isAllowedEvidenceUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || !url.hostname || url.port && !/^\d{1,5}$/.test(url.port)) return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".lan") ||
        host.endsWith(".corp") || host.endsWith(".home") || host.endsWith(".intranet")) return false;
    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(":")) return false;
    if (/^(?:0x[0-9a-f]+|\d+)(?:\.(?:0x[0-9a-f]+|\d+))*$/i.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

async function performBofWrite(env, authorization, path, payload) {
  let response;
  try {
    response = await supabaseRequest(env, path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + authorization.session.accessToken,
        Prefer: "return=minimal"
      },
      body: JSON.stringify(payload)
    });
  } catch {
    return { ok: false, response: jsonResponse({ error: "The BOF operation is temporarily unavailable." }, 503) };
  }
  if (response.status === 401 || response.status === 403) {
    await revokeUpstreamSession(env, authorization.session.accessToken);
    await callSessionObject(env, authorization.sessionId, "/internal/delete", "POST").catch(() => {});
    return { ok: false, response: jsonResponse({ authenticated: false }, 401, { "Set-Cookie": expiredCookieHeader() }) };
  }
  if (!response.ok) {
    return { ok: false, response: jsonResponse({ error: "The BOF operation was rejected by its database safeguards." }, response.status >= 500 ? 502 : 422) };
  }
  return { ok: true };
}

async function handleBofEvidenceCreate(request, env, assessmentId) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: "Request origin not allowed." }, 403);
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;
  const parsed = await readJsonLimited(request, 12 * 1024);
  if (!parsed.ok || !hasOnlyKeys(parsed.value, [
    "sourceType", "platform", "sourceStatus", "sourceUrl", "sourceTitle",
    "observations", "evidenceNotes", "identityMatchStatus", "identityMatchBasis",
    "supersedesEvidenceId", "correctionReason"
  ])) return jsonResponse({ error: "Invalid evidence payload." }, parsed.status || 400);

  const value = parsed.value;
  const platformBySource = {
    website: "website",
    google_business_profile: "google_maps",
    social_profile: ["instagram", "facebook", "tiktok", "linkedin"]
  };
  const platformValid = value.sourceType === "social_profile"
    ? platformBySource.social_profile.includes(value.platform)
    : platformBySource[value.sourceType] === value.platform;
  const statuses = ["observed", "needs_admin_review", "unavailable", "not_supplied"];
  const identityStatuses = ["confirmed", "ambiguous", "rejected", "not_checked"];
  const observationsValid = value.observations && typeof value.observations === "object" &&
    !Array.isArray(value.observations) &&
    Object.keys(value.observations).length <= 30 &&
    Object.values(value.observations).every((entry) => typeof entry === "boolean");
  const basisValid = Array.isArray(value.identityMatchBasis) &&
    value.identityMatchBasis.length <= 10 &&
    value.identityMatchBasis.every((entry) => typeof entry === "string" && entry.length <= 250);
  const urlValid = value.sourceStatus === "not_supplied"
    ? value.sourceUrl === null
    : isAllowedEvidenceUrl(value.sourceUrl);
  const titleValid = value.sourceTitle === null ||
    (typeof value.sourceTitle === "string" && value.sourceTitle.length <= 250);
  const notesValid = typeof value.evidenceNotes === "string" &&
    value.evidenceNotes.trim().length > 0 && value.evidenceNotes.length <= 1000;
  const correctionId = value.supersedesEvidenceId || null;
  const correctionReason = value.correctionReason || null;
  if (!platformValid || !statuses.includes(value.sourceStatus) ||
      !identityStatuses.includes(value.identityMatchStatus) ||
      !observationsValid || !basisValid || !urlValid || !titleValid || !notesValid ||
      (value.sourceStatus === "not_supplied" && value.identityMatchStatus !== "not_checked") ||
      (value.identityMatchStatus === "confirmed" && value.sourceStatus !== "observed") ||
      (correctionId !== null && (!isUuid(correctionId) ||
        typeof correctionReason !== "string" || correctionReason.trim().length < 20 || correctionReason.trim().length > 500)) ||
      (correctionId === null && correctionReason !== null)) {
    return jsonResponse({ error: "Evidence details are invalid." }, 400);
  }

  const payload = {
    assessment_id: assessmentId,
    source_type: value.sourceType,
    platform: value.platform,
    source_status: value.sourceStatus,
    source_url: value.sourceUrl,
    source_title: value.sourceTitle,
    observations: value.observations,
    evidence_notes: value.evidenceNotes.trim(),
    identity_match_status: value.identityMatchStatus,
    identity_match_basis: value.identityMatchBasis,
    consent_version: BOF_MANUAL_EVIDENCE_CONSENT_VERSION,
    captured_by: authorization.user.id,
    supersedes_evidence_id: correctionId,
    correction_reason: correctionReason ? correctionReason.trim() : null
  };
  const result = await performBofWrite(env, authorization, "/rest/v1/business_assessment_manual_evidence", payload);
  if (!result.ok) return result.response;
  return jsonResponse({ saved: true });
}

async function handleBofEvidenceWithdrawal(request, env, assessmentId) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: "Request origin not allowed." }, 403);
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;
  const parsed = await readJsonLimited(request, 4 * 1024);
  if (!parsed.ok || !hasOnlyKeys(parsed.value, [
    "requestChannel", "verificationMethod", "requestReference", "identityVerified"
  ])) return jsonResponse({ error: "Invalid withdrawal payload." }, parsed.status || 400);
  const value = parsed.value;
  if (!["email", "whatsapp", "phone", "in_person", "other"].includes(value.requestChannel) ||
      !["reply_to_assessment_email", "callback_to_assessment_number", "verified_existing_client_channel", "other"].includes(value.verificationMethod) ||
      value.identityVerified !== true ||
      (value.requestReference !== undefined && value.requestReference !== null &&
        (typeof value.requestReference !== "string" || value.requestReference.length > 120))) {
    return jsonResponse({ error: "Withdrawal verification details are invalid." }, 400);
  }
  const payload = {
    assessment_id: assessmentId,
    consent_version: BOF_MANUAL_EVIDENCE_CONSENT_VERSION,
    request_channel: value.requestChannel,
    verification_method: value.verificationMethod,
    request_reference: value.requestReference || null,
    identity_verified: true,
    recorded_by: authorization.user.id
  };
  const result = await performBofWrite(env, authorization, "/rest/v1/business_assessment_manual_evidence_withdrawals", payload);
  if (!result.ok) return result.response;
  return jsonResponse({ recorded: true });
}

async function handleBofRetentionHold(request, env, assessmentId) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: "Request origin not allowed." }, 403);
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;
  const parsed = await readJsonLimited(request, 4 * 1024);
  if (!parsed.ok || !hasOnlyKeys(parsed.value, ["evidenceId", "action", "holdUntil", "reason"])) {
    return jsonResponse({ error: "Invalid retention-hold payload." }, parsed.status || 400);
  }
  const value = parsed.value;
  if (!isUuid(value.evidenceId) || !["set", "release"].includes(value.action) ||
      typeof value.reason !== "string" || value.reason.trim().length < 20 || value.reason.trim().length > 500 ||
      (value.action === "set" && typeof value.holdUntil !== "string") ||
      (value.action === "release" && value.holdUntil !== undefined)) {
    return jsonResponse({ error: "Retention-hold details are invalid." }, 400);
  }
  const evidencePath = "/rest/v1/business_assessment_manual_evidence?select=id,assessment_id" +
    "&id=eq." + value.evidenceId + "&assessment_id=eq." + assessmentId + "&limit=1";
  const evidenceResult = await readBofRows(env, authorization, evidencePath, "Evidence record");
  if (!evidenceResult.ok) return evidenceResult.response;
  if (!evidenceResult.rows.length) return jsonResponse({ error: "Evidence record not found for this assessment." }, 404);

  const rpcName = value.action === "set"
    ? "set_business_assessment_manual_evidence_retention_hold"
    : "release_business_assessment_manual_evidence_retention_hold";
  const rpcPayload = value.action === "set"
    ? {
        p_evidence_id: value.evidenceId,
        p_hold_until: value.holdUntil,
        p_reason: value.reason.trim()
      }
    : {
        p_evidence_id: value.evidenceId,
        p_reason: value.reason.trim()
      };
  const result = await callBofRpc(env, authorization, rpcName, rpcPayload);
  if (!result.ok) return result.response;
  return jsonResponse({ eventId: result.value });
}


async function handleBofConversion(request, env, assessmentId) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: "Request origin not allowed." }, 403);
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;

  const parsed = await readJsonLimited(request, 8 * 1024);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return jsonResponse({ error: "Invalid conversion payload." }, parsed.status || 400);
  }
  const value = parsed.value;
  if (!["preview", "link_existing", "create_new"].includes(value.action)) {
    return jsonResponse({ error: "Choose a valid conversion action." }, 400);
  }

  let payload;
  if (value.action === "preview") {
    if (!hasOnlyKeys(value, ["action"])) return jsonResponse({ error: "Unexpected preview fields." }, 400);
    payload = {
      p_assessment_id: assessmentId,
      p_action: "preview"
    };
  } else if (value.action === "link_existing") {
    if (!hasOnlyKeys(value, ["action", "existingLeadId"]) || !isUuid(value.existingLeadId)) {
      return jsonResponse({ error: "A valid existing lead ID is required." }, 400);
    }
    payload = {
      p_assessment_id: assessmentId,
      p_action: "link_existing",
      p_existing_lead_id: value.existingLeadId
    };
  } else {
    const matchIds = value.confirmedMatchIds === undefined ? [] : value.confirmedMatchIds;
    if (!hasOnlyKeys(value, ["action", "businessNameOverride", "confirmCreateNew", "confirmedMatchIds"]) ||
        value.confirmCreateNew !== true ||
        (value.businessNameOverride !== undefined && value.businessNameOverride !== null &&
          (typeof value.businessNameOverride !== "string" || value.businessNameOverride.trim().length > 150)) ||
        !Array.isArray(matchIds) || matchIds.length > 10 ||
        !matchIds.every(isUuid) || new Set(matchIds).size !== matchIds.length) {
      return jsonResponse({ error: "New-lead confirmation details are invalid." }, 400);
    }
    payload = {
      p_assessment_id: assessmentId,
      p_action: "create_new",
      p_business_name_override: value.businessNameOverride || null,
      p_confirm_create_new: true,
      p_confirmed_match_ids: matchIds
    };
  }

  const result = await callBofRpc(env, authorization, "convert_business_assessment_to_lead", payload);
  if (!result.ok) return result.response;
  if (!result.value || typeof result.value !== "object" || Array.isArray(result.value)) {
    return jsonResponse({ error: "The conversion service returned an invalid response." }, 502);
  }
  return jsonResponse({ result: result.value });
}

async function handleBofPrivacyRequests(request, env, assessmentId) {
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;

  const requestPath = "/rest/v1/business_assessment_privacy_requests?select=" +
    BOF_PRIVACY_REQUEST_SELECT + "&assessment_id=eq." + assessmentId +
    "&order=received_at.desc&limit=50";
  const requestResult = await readBofRows(env, authorization, requestPath, "Privacy requests");
  if (!requestResult.ok) return requestResult.response;

  const eventPath = "/rest/v1/business_assessment_privacy_request_events?select=" +
    BOF_PRIVACY_EVENT_SELECT + "&assessment_id=eq." + assessmentId +
    "&order=performed_at.desc&limit=200";
  const eventResult = await readBofRows(env, authorization, eventPath, "Privacy request events");
  if (!eventResult.ok) return eventResult.response;

  const requestIds = new Set(requestResult.rows.map((row) => row && row.id).filter(isUuid));
  const events = eventResult.rows.filter((event) =>
    event && requestIds.has(event.request_id) && event.assessment_id === assessmentId
  );
  return jsonResponse({ requests: requestResult.rows, events });
}

async function handleBofEvidenceHistory(request, env, assessmentId) {
  if (!isUuid(assessmentId)) return jsonResponse({ error: "A valid assessment ID is required." }, 400);
  const authorization = await requireAdminSession(request, env);
  if (!authorization.ok) return authorization.response;

  const queries = [
    ["/rest/v1/business_assessment_manual_evidence?select=" + BOF_EVIDENCE_SELECT +
      "&assessment_id=eq." + assessmentId + "&order=created_at.desc&limit=50", "Evidence history"],
    ["/rest/v1/business_assessment_manual_evidence_withdrawals?select=" + BOF_WITHDRAWAL_SELECT +
      "&assessment_id=eq." + assessmentId + "&limit=1", "Withdrawal history"],
    ["/rest/v1/business_assessment_manual_evidence_retention_events?select=" + BOF_RETENTION_EVENT_SELECT +
      "&assessment_id=eq." + assessmentId + "&order=performed_at.desc&limit=100", "Retention history"]
  ];
  const results = await Promise.all(queries.map(([path, label]) =>
    readBofRows(env, authorization, path, label)
  ));
  const failed = results.find((result) => !result.ok);
  if (failed) return failed.response;
  return jsonResponse({
    evidence: results[0].rows,
    withdrawals: results[1].rows,
    retentionEvents: results[2].rows
  });
}

async function handleLogout(request, env) {
  if (!isAllowedOrigin(request, env)) {
    return jsonResponse({ error: "Request origin not allowed." }, 403);
  }

  const sessionId = getCookie(request, SESSION_COOKIE);
  if (isValidSessionId(sessionId)) {
    try {
      const current = await callSessionObject(env, sessionId, "/internal/session");
      if (current.ok) {
        const session = await parseJsonResponse(current);
        if (session && typeof session.accessToken === "string") {
          await revokeUpstreamSession(env, session.accessToken);
        }
      }
    } catch {
      // Local destruction is still mandatory when upstream is unavailable.
    }
    await callSessionObject(env, sessionId, "/internal/delete", "POST").catch(() => {});
  }

  return emptyResponse(204, { "Set-Cookie": expiredCookieHeader() });
}

export class AdminSessionDurableObject {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/internal/login-rate-limit" && request.method === "POST") {
      const now = Date.now();
      const result = await this.state.storage.transaction(async (transaction) => {
        const current = await transaction.get(LOGIN_RATE_LIMIT_STORAGE_KEY);
        const timestamps = Array.isArray(current && current.timestamps)
          ? current.timestamps.filter((timestamp) =>
            Number.isFinite(timestamp) &&
            timestamp > now - LOGIN_RATE_LIMIT_WINDOW_MS &&
            timestamp <= now
          )
          : [];

        if (timestamps.length >= LOGIN_RATE_LIMIT_MAX_ATTEMPTS) {
          return {
            allowed: false,
            retryAfterSeconds: Math.max(
              1,
              Math.ceil(
                (timestamps[0] + LOGIN_RATE_LIMIT_WINDOW_MS - now) / 1000
              )
            )
          };
        }

        timestamps.push(now);
        await transaction.put(LOGIN_RATE_LIMIT_STORAGE_KEY, { timestamps });
        return {
          allowed: true,
          remaining: LOGIN_RATE_LIMIT_MAX_ATTEMPTS - timestamps.length
        };
      });

      const stored = await this.state.storage.get(LOGIN_RATE_LIMIT_STORAGE_KEY);
      if (stored && Array.isArray(stored.timestamps) && stored.timestamps.length) {
        await this.state.storage.setAlarm(
          stored.timestamps[0] + LOGIN_RATE_LIMIT_WINDOW_MS
        );
      }
      return jsonResponse(result);
    }

    if (url.pathname === "/internal/create" && request.method === "POST") {
      const parsed = await readJsonLimited(request, MAX_LOGIN_BODY_BYTES);
      if (!parsed.ok) return jsonResponse({ error: "Invalid session payload." }, parsed.status);

      const value = parsed.value;
      if (!value || typeof value.userId !== "string" ||
          typeof value.accessToken !== "string" ||
          typeof value.refreshToken !== "string" ||
          !Number.isFinite(value.accessTokenExpiresAt) ||
          !Number.isFinite(value.sessionExpiresAt) ||
          value.sessionExpiresAt <= Date.now()) {
        return jsonResponse({ error: "Invalid session payload." }, 400);
      }

      await this.state.storage.put("session", {
        status: "active",
        userId: value.userId,
        accessToken: value.accessToken,
        refreshToken: value.refreshToken,
        accessTokenExpiresAt: value.accessTokenExpiresAt,
        sessionExpiresAt: value.sessionExpiresAt,
        refreshAttempt: null,
        createdAt: Date.now()
      });
      await this.state.storage.setAlarm(value.sessionExpiresAt);
      return jsonResponse({ stored: true }, 201);
    }

    if (url.pathname === "/internal/create-pending" && request.method === "POST") {
      const parsed = await readJsonLimited(request, MAX_LOGIN_BODY_BYTES);
      if (!parsed.ok) return jsonResponse({ error: "Invalid pending MFA state." }, parsed.status);

      const value = parsed.value;
      if (!value || typeof value.userId !== "string" ||
          typeof value.accessToken !== "string" ||
          !Number.isFinite(value.accessTokenExpiresAt) ||
          !Number.isFinite(value.pendingExpiresAt) ||
          value.pendingExpiresAt <= Date.now() ||
          value.pendingExpiresAt > Date.now() + MFA_PENDING_TTL_SECONDS * 1000 + 5000 ||
          typeof value.factorId !== "string" || !value.factorId ||
          !["enroll", "verify"].includes(value.mode)) {
        return jsonResponse({ error: "Invalid pending MFA state." }, 400);
      }

      await this.state.storage.put("session", {
        status: "mfa_pending",
        userId: value.userId,
        accessToken: value.accessToken,
        accessTokenExpiresAt: value.accessTokenExpiresAt,
        pendingExpiresAt: value.pendingExpiresAt,
        factorId: value.factorId,
        mode: value.mode,
        qrCode: typeof value.qrCode === "string" ? value.qrCode : "",
        secret: typeof value.secret === "string" ? value.secret : "",
        friendlyName: typeof value.friendlyName === "string" ? value.friendlyName : "Authenticator app",
        failedAttempts: 0,
        createdAt: Date.now()
      });
      await this.state.storage.setAlarm(value.pendingExpiresAt);
      return jsonResponse({ stored: true }, 201);
    }

    if (url.pathname === "/internal/pending" && request.method === "GET") {
      const pending = await this.state.storage.get("session");
      if (!pending || pending.status !== "mfa_pending") {
        return jsonResponse({ error: "Pending MFA session not found." }, 401);
      }
      if (pending.pendingExpiresAt <= Date.now()) {
        if (typeof pending.accessToken === "string") {
          await revokeUpstreamSession(this.env, pending.accessToken);
        }
        await this.state.storage.delete("session");
        await this.state.storage.deleteAlarm();
        return jsonResponse({ error: "Pending MFA session not found." }, 401);
      }
      return jsonResponse(pending);
    }

    if (url.pathname === "/internal/mfa-attempt" && request.method === "POST") {
      const result = await this.state.storage.transaction(async (transaction) => {
        const pending = await transaction.get("session");
        if (!pending || pending.status !== "mfa_pending" ||
            pending.pendingExpiresAt <= Date.now()) {
          return { locked: true, attempts: MFA_MAX_VERIFY_ATTEMPTS };
        }
        pending.failedAttempts = (Number(pending.failedAttempts) || 0) + 1;
        const locked = pending.failedAttempts >= MFA_MAX_VERIFY_ATTEMPTS;
        if (locked) {
          pending.status = "mfa_locked";
          pending.accessToken = null;
          pending.secret = "";
          pending.qrCode = "";
          pending.factorId = "";
        }
        await transaction.put("session", pending);
        return { locked, attempts: pending.failedAttempts };
      });
      return jsonResponse(result);
    }

    if (url.pathname === "/internal/session" && request.method === "GET") {
      const result = await this.getSession();
      if (result.kind === "busy") {
        return jsonResponse({ error: "Refresh in progress." }, 409);
      }
      if (result.kind !== "ready") {
        return jsonResponse({ error: "Reauthentication required." }, 401);
      }
      return jsonResponse(result.session);
    }

    if (url.pathname === "/internal/delete" && request.method === "POST") {
      await this.state.storage.delete("session");
      await this.state.storage.deleteAlarm();
      return emptyResponse(204);
    }

    return jsonResponse({ error: "Not found." }, 404);
  }

  async getSession() {
    const now = Date.now();
    const claim = await this.state.storage.transaction(async (transaction) => {
      const session = await transaction.get("session");
      if (!session || session.status !== "active" ||
          typeof session.refreshToken !== "string" ||
          typeof session.accessToken !== "string") {
        return { kind: "missing" };
      }
      if (session.sessionExpiresAt <= now) {
        await transaction.delete("session");
        return { kind: "expired" };
      }

      if (session.refreshAttempt) {
        if (now - session.refreshAttempt.startedAt > REFRESH_STALE_AFTER_MS) {
          session.status = "reauth_required";
          session.accessToken = null;
          session.refreshToken = null;
          session.refreshAttempt = null;
          await transaction.put("session", session);
          return { kind: "reauth_required" };
        }
        return { kind: "busy" };
      }

      if (session.accessTokenExpiresAt > now + ACCESS_REFRESH_SKEW_MS) {
        return { kind: "ready", session };
      }

      const attemptId = crypto.randomUUID();
      session.refreshAttempt = { attemptId, startedAt: now };
      await transaction.put("session", session);
      return {
        kind: "claimed",
        attemptId,
        refreshToken: session.refreshToken
      };
    });

    if (claim.kind !== "claimed") return claim;

    let response;
    let refreshed;
    try {
      response = await supabaseRequest(this.env, "/auth/v1/token?grant_type=refresh_token", {
        method: "POST",
        body: JSON.stringify({ refresh_token: claim.refreshToken })
      });
      if (response.ok) refreshed = await parseJsonResponse(response);
    } catch {
      refreshed = null;
    }

    const expiresIn = refreshed ? Number(refreshed.expires_in) : 0;
    const expiresAt = refreshed && Number.isFinite(Number(refreshed.expires_at))
      ? Number(refreshed.expires_at) * 1000
      : now + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn * 1000 : 0);
    const validRefresh = Boolean(response && response.ok && refreshed &&
      typeof refreshed.access_token === "string" &&
      typeof refreshed.refresh_token === "string" &&
      expiresAt > Date.now());

    const committed = await this.state.storage.transaction(async (transaction) => {
      const current = await transaction.get("session");
      if (!current || current.status !== "active" ||
          !current.refreshAttempt ||
          current.refreshAttempt.attemptId !== claim.attemptId) {
        return false;
      }

      if (!validRefresh) {
        current.status = "reauth_required";
        current.accessToken = null;
        current.refreshToken = null;
        current.refreshAttempt = null;
        await transaction.put("session", current);
        return true;
      }

      current.accessToken = refreshed.access_token;
      current.refreshToken = refreshed.refresh_token;
      current.accessTokenExpiresAt = expiresAt;
      current.refreshAttempt = null;
      await transaction.put("session", current);
      return true;
    });

    if (!committed || !validRefresh) return { kind: "reauth_required" };

    const updated = await this.state.storage.get("session");
    if (!updated || updated.status !== "active") return { kind: "reauth_required" };
    return { kind: "ready", session: updated };
  }

  async alarm() {
    const now = Date.now();
    const session = await this.state.storage.get("session");
    if (session && session.accessToken && session.accessTokenExpiresAt > now) {
      await revokeUpstreamSession(this.env, session.accessToken);
    }
    await this.state.storage.delete("session");

    // Login-rate objects share this Durable Object class but use a separate
    // storage key and object-name prefix. Expire the IP bucket after its window.
    const rateState = await this.state.storage.get(LOGIN_RATE_LIMIT_STORAGE_KEY);
    const liveAttempts = Array.isArray(rateState && rateState.timestamps)
      ? rateState.timestamps.filter((timestamp) =>
        Number.isFinite(timestamp) &&
        timestamp > now - LOGIN_RATE_LIMIT_WINDOW_MS &&
        timestamp <= now
      )
      : [];
    if (liveAttempts.length) {
      await this.state.storage.put(LOGIN_RATE_LIMIT_STORAGE_KEY, {
        timestamps: liveAttempts
      });
      await this.state.storage.setAlarm(
        liveAttempts[0] + LOGIN_RATE_LIMIT_WINDOW_MS
      );
    } else {
      await this.state.storage.delete(LOGIN_RATE_LIMIT_STORAGE_KEY);
      await this.state.storage.deleteAlarm();
    }
  }
}

export default {
  async fetch(request, env) {
    try {
      getSupabaseBaseUrl(env);
      const url = new URL(request.url);

      if (url.pathname === "/api/admin/session/login") {
        if (request.method !== "POST") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        return await handleLogin(request, env);
      }

      if (url.pathname === "/api/admin/session") {
        if (request.method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleSession(request, env);
      }

      if (url.pathname === "/api/admin/session/mfa") {
        if (request.method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleMfaStatus(request, env);
      }

      if (url.pathname === "/api/admin/session/mfa/verify") {
        if (request.method !== "POST") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        return await handleMfaVerify(request, env);
      }

      if (url.pathname === "/api/admin/session/mfa/cancel") {
        if (request.method !== "POST") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        return await handleMfaCancel(request, env);
      }

      if (url.pathname === "/api/admin/bof/assessments") {
        if (request.method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleBofAssessments(request, env);
      }

      const detailMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)$/);
      if (detailMatch) {
        if (request.method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleBofAssessmentDetail(request, env, detailMatch[1]);
      }

      const enquiryMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)\/linked-enquiry$/);
      if (enquiryMatch) {
        if (request.method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleBofLinkedEnquiry(request, env, enquiryMatch[1]);
      }

      const evidenceMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)\/evidence$/);
      if (evidenceMatch && request.method === "GET") {
        return await handleBofEvidenceHistory(request, env, evidenceMatch[1]);
      }
      if (evidenceMatch && request.method === "POST") {
        return await handleBofEvidenceCreate(request, env, evidenceMatch[1]);
      }
      if (evidenceMatch) return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });



      const evidenceWithdrawalMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)\/evidence-withdrawals$/);
      if (evidenceWithdrawalMatch && request.method === "POST") {
        return await handleBofEvidenceWithdrawal(request, env, evidenceWithdrawalMatch[1]);
      }
      const retentionHoldMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)\/evidence-retention-hold$/);
      if (retentionHoldMatch && request.method === "POST") {
        return await handleBofRetentionHold(request, env, retentionHoldMatch[1]);
      }


      const conversionMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)\/convert$/);
      if (conversionMatch) {
        if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        return await handleBofConversion(request, env, conversionMatch[1]);
      }

      const privacyRequestsMatch = url.pathname.match(/^\/api\/admin\/bof\/assessments\/([^/]+)\/privacy-requests$/);
      if (privacyRequestsMatch && request.method === "GET") {
        return await handleBofPrivacyRequests(request, env, privacyRequestsMatch[1]);
      }
      if (privacyRequestsMatch && request.method === "POST") {
        return await handleBofPrivacyMutation(request, env, "record", privacyRequestsMatch[1], null);
      }
      if (privacyRequestsMatch) return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET, POST" });

      const privacyVerifyMatch = url.pathname.match(/^\/api\/admin\/bof\/privacy-requests\/([^/]+)\/verify$/);
      if (privacyVerifyMatch) {
        if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        return await handleBofPrivacyMutation(request, env, "verify", null, privacyVerifyMatch[1]);
      }

      const privacyStatusMatch = url.pathname.match(/^\/api\/admin\/bof\/privacy-requests\/([^/]+)$/);
      if (privacyStatusMatch) {
        if (request.method !== "PATCH") return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "PATCH" });
        return await handleBofPrivacyMutation(request, env, "status", null, privacyStatusMatch[1]);
      }

      if (url.pathname === "/api/admin/session/logout") {
        if (request.method !== "POST") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        return await handleLogout(request, env);
      }

      return jsonResponse({ error: "Not found." }, 404);
    } catch (error) {
      const kind = error && error.message === "BFF_NOT_CONFIGURED"
        ? "BFF_NOT_CONFIGURED"
        : "INTERNAL_ERROR";
      return jsonResponse(
        { error: kind === "BFF_NOT_CONFIGURED"
          ? "The BFF is not configured."
          : "The request could not be completed." },
        kind === "BFF_NOT_CONFIGURED" ? 503 : 500
      );
    }
  }
};
