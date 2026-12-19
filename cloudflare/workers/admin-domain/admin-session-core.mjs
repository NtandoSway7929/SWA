const SESSION_KEY = "admin_session_v1";
const MAX_BODY_BYTES = 16 * 1024;
const MAX_BANK_STATEMENT_IMPORT_BODY_BYTES = 12 * 1024 * 1024;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const REFRESH_SKEW_MS = 2 * 60 * 1000;
const LOGIN_RATE_LIMIT_KEY = "admin_login_rate_limit_v1";
const LOGIN_RATE_LIMIT_MAX = 8;
const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

const ASSESSMENT_SELECT = [
  "id",
  "assessment_version",
  "status",
  "business_name",
  "industry",
  "business_profile",
  "responses",
  "findings",
  "report",
  "contact_requested",
  "contact_requested_at",
  "contact_notice_version",
  "lead_id",
  "submitted_at",
  "created_at",
  "updated_at"
].join(",");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MANUAL_TEST_EFT_PAYMENT_ID = "4e8761b0-feec-429a-a690-7085b59aedcd";
const MANUAL_TEST_EFT_INVOICE_ID = "19c2cc60-89d9-4a7e-b609-a33ca33b2dbb";
const MANUAL_TEST_EFT_SUBMISSION_ID = "1eca46ef-3c9e-4e04-a72e-907431ad7bc6";
const MANUAL_TEST_EFT_CONFIRMATION = "VOID TEST EFT PAYMENT " + MANUAL_TEST_EFT_PAYMENT_ID;
const ALLOWED_ASSESSMENT_STATUSES = new Set([
  "completed",
  "contact_requested",
  "converted",
  "archived"
]);

function jsonResponse(value, status = 200, extraHeaders = {}) {
  return new Response(value === null ? null : JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, private",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...extraHeaders
    }
  });
}

function errorResponse(message, status, extraHeaders = {}) {
  return jsonResponse({ error: message }, status, extraHeaders);
}

function invalidAdminSessionResponse(message, status = 401) {
  return errorResponse(message, status, {
    "X-Admin-Session-Invalid": "true"
  });
}

function encodeBase64(bytes) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary);
}

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function base64UrlEncode(bytes) {
  return encodeBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value) {
  const normalised = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalised + "=".repeat((4 - normalised.length % 4) % 4);
  return decodeBase64(padded);
}

function getSupabaseConfig(env) {
  const baseUrl = String(env.SUPABASE_URL || "").replace(/\/+$/, "");
  const publishableKey = String(env.SUPABASE_PUBLISHABLE_KEY || "");
  let parsed;

  try {
    parsed = new URL(baseUrl);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== "https:" ||
    !/^[a-z0-9-]+\.supabase\.co$/i.test(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    parsed.pathname !== "/" ||
    parsed.search ||
    parsed.hash ||
    !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)
  ) {
    return null;
  }

  return { baseUrl: parsed.origin, publishableKey };
}

const ENCRYPTION_KEY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SESSION_ENVELOPE_VERSION = 2;
const SESSION_ENVELOPE_AAD_PREFIX = "swayphics-admin-session:v2:";

function readSessionEncryptionKeyring(env) {
  const serialized = String(env.SESSION_ENCRYPTION_KEYRING || "");
  if (!serialized || serialized.length > 8192) {
    throw new Error("Session encryption keyring is not configured.");
  }

  let keyring;
  try {
    keyring = JSON.parse(serialized);
  } catch {
    throw new Error("Session encryption keyring is invalid.");
  }

  if (
    !keyring ||
    typeof keyring !== "object" ||
    Array.isArray(keyring) ||
    typeof keyring.activeKeyId !== "string" ||
    !ENCRYPTION_KEY_ID_PATTERN.test(keyring.activeKeyId) ||
    !keyring.keys ||
    typeof keyring.keys !== "object" ||
    Array.isArray(keyring.keys)
  ) {
    throw new Error("Session encryption keyring is invalid.");
  }

  const keyIds = Object.keys(keyring.keys);
  if (
    keyIds.length < 1 ||
    keyIds.length > 8 ||
    !Object.prototype.hasOwnProperty.call(keyring.keys, keyring.activeKeyId)
  ) {
    throw new Error("Session encryption keyring is invalid.");
  }

  for (const keyId of keyIds) {
    const encoded = keyring.keys[keyId];
    if (
      !ENCRYPTION_KEY_ID_PATTERN.test(keyId) ||
      typeof encoded !== "string"
    ) {
      throw new Error("Session encryption keyring is invalid.");
    }

    let raw;
    try {
      raw = decodeBase64(encoded);
    } catch {
      throw new Error("Session encryption keyring is invalid.");
    }

    if (raw.byteLength !== 32 || encodeBase64(raw) !== encoded) {
      throw new Error("Session encryption keyring is invalid.");
    }
  }

  return {
    activeKeyId: keyring.activeKeyId,
    keys: keyring.keys
  };
}

async function importRawEncryptionKey(encoded) {
  const raw = decodeBase64(encoded);
  return crypto.subtle.importKey(
    "raw",
    raw,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

async function importEncryptionKey(env) {
  const keyring = readSessionEncryptionKeyring(env);
  return importRawEncryptionKey(keyring.keys[keyring.activeKeyId]);
}

async function encryptSession(session, env) {
  const keyring = readSessionEncryptionKeyring(env);
  const keyId = keyring.activeKeyId;
  const key = await importRawEncryptionKey(keyring.keys[keyId]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const additionalData = new TextEncoder().encode(SESSION_ENVELOPE_AAD_PREFIX + keyId);
  const cleartext = new TextEncoder().encode(JSON.stringify(session));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    cleartext
  );

  return {
    version: SESSION_ENVELOPE_VERSION,
    keyId,
    iv: encodeBase64(iv),
    ciphertext: encodeBase64(new Uint8Array(ciphertext))
  };
}

async function decryptSession(envelope, keyring) {
  if (
    !envelope ||
    envelope.version !== SESSION_ENVELOPE_VERSION ||
    typeof envelope.keyId !== "string" ||
    !ENCRYPTION_KEY_ID_PATTERN.test(envelope.keyId) ||
    typeof envelope.iv !== "string" ||
    typeof envelope.ciphertext !== "string" ||
    !Object.prototype.hasOwnProperty.call(keyring.keys, envelope.keyId)
  ) {
    throw new Error("Session record is invalid.");
  }

  const iv = decodeBase64(envelope.iv);
  const ciphertext = decodeBase64(envelope.ciphertext);
  if (iv.byteLength !== 12 || ciphertext.byteLength < 16) {
    throw new Error("Session record is invalid.");
  }

  const key = await importRawEncryptionKey(keyring.keys[envelope.keyId]);
  const additionalData = new TextEncoder().encode(
    SESSION_ENVELOPE_AAD_PREFIX + envelope.keyId
  );
  const cleartext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData },
    key,
    ciphertext
  );

  return {
    session: JSON.parse(new TextDecoder().decode(cleartext)),
    keyId: envelope.keyId
  };
}

function jwtExpiryMs(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return 0;
    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    return Number.isFinite(Number(claims.exp)) ? Number(claims.exp) * 1000 : 0;
  } catch {
    return 0;
  }
}

async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > maxBytes) {
    return { ok: false, status: 413, value: null };
  }

  let raw;
  try {
    raw = await request.text();
  } catch {
    return { ok: false, status: 400, value: null };
  }

  if (new TextEncoder().encode(raw).byteLength > maxBytes) {
    return { ok: false, status: 413, value: null };
  }

  try {
    const value = raw ? JSON.parse(raw) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return { ok: false, status: 400, value: null };
    }
    return { ok: true, status: 200, value };
  } catch {
    return { ok: false, status: 400, value: null };
  }
}

function isValidEmail(value) {
  return typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isValidSupabaseUser(user) {
  return Boolean(
    user &&
    typeof user.id === "string" &&
    UUID_PATTERN.test(user.id)
  );
}

function isTransientStatus(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export function createAdminSessionActor(storage, env, fetchImpl = fetch, now = () => Date.now()) {
  const config = getSupabaseConfig(env);
  let serial = Promise.resolve();
  let currentSession = null;

  async function upstream(path, options = {}) {
    if (!config) {
      return { ok: false, status: 503, data: null };
    }

    const headers = {
      "apikey": config.publishableKey,
      "Content-Type": "application/json",
      ...(options.accessToken
        ? { "Authorization": "Bearer " + options.accessToken }
        : {})
    };

    let response;
    try {
      response = await fetchImpl(config.baseUrl + path, {
        method: options.method || "GET",
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        redirect: "manual"
      });
    } catch {
      return { ok: false, status: 503, data: null };
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    return {
      ok: response.ok,
      status: response.status,
      data
    };
  }

  async function saveSession(session) {
    const encrypted = await encryptSession(session, env);
    await storage.put(SESSION_KEY, encrypted);
    if (typeof storage.setAlarm === "function") {
      await storage.setAlarm(session.expiresAt);
    }
  }

  async function loadSession() {
    const encrypted = await storage.get(SESSION_KEY);
    if (!encrypted) return null;

    // Validate configuration before attempting decryption. A missing or
    // malformed deployment secret must fail as a service error, not destroy
    // otherwise recoverable session ciphertext.
    const keyring = readSessionEncryptionKeyring(env);
    let decrypted;
    try {
      decrypted = await decryptSession(encrypted, keyring);
    } catch {
      // Unknown/retired key IDs, invalid envelopes and authentication failures
      // invalidate this session. The browser must authenticate again.
      await clearSession();
      return null;
    }

    if (decrypted.session.expiresAt <= now()) {
      await clearSession();
      return null;
    }

    if (decrypted.keyId !== keyring.activeKeyId) {
      // Planned rotation: rewrap this session with the active key on its
      // next request. If storage fails, propagate a 503 and preserve the
      // previous ciphertext so the administrator can retry safely.
      await saveSession(decrypted.session);
    }

    return decrypted.session;
  }

  async function clearSession() {
    await storage.delete(SESSION_KEY);
    if (typeof storage.deleteAlarm === "function") {
      await storage.deleteAlarm();
    }
  }

  async function consumeLoginAttempt() {
    const timestamp = now();
    let record = await storage.get(LOGIN_RATE_LIMIT_KEY);

    if (
      !record ||
      !Number.isFinite(record.windowStartedAt) ||
      !Number.isFinite(record.attempts) ||
      timestamp >= record.windowStartedAt + LOGIN_RATE_LIMIT_WINDOW_MS
    ) {
      record = { attempts: 0, windowStartedAt: timestamp };
    }

    if (record.attempts >= LOGIN_RATE_LIMIT_MAX) {
      return {
        allowed: false,
        retryAfter: Math.max(
          1,
          Math.ceil((record.windowStartedAt + LOGIN_RATE_LIMIT_WINDOW_MS - timestamp) / 1000)
        )
      };
    }

    record.attempts += 1;
    await storage.put(LOGIN_RATE_LIMIT_KEY, record);

    if (typeof storage.setAlarm === "function") {
      await storage.setAlarm(record.windowStartedAt + LOGIN_RATE_LIMIT_WINDOW_MS);
    }

    return { allowed: true, remaining: LOGIN_RATE_LIMIT_MAX - record.attempts };
  }

  async function resetLoginAttempts() {
    await storage.delete(LOGIN_RATE_LIMIT_KEY);
    if (typeof storage.deleteAlarm === "function") {
      await storage.deleteAlarm();
    }
    return { reset: true };
  }

  async function refreshSession(session) {
    if (!session.refreshToken) {
      return { ok: false, revoked: true };
    }

    const result = await upstream("/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      body: {
        grant_type: "refresh_token",
        refresh_token: session.refreshToken
      }
    });

    if (!result.ok) {
      return {
        ok: false,
        revoked: !isTransientStatus(result.status) &&
          (result.status === 400 || result.status === 401 || result.status === 403),
        transient: isTransientStatus(result.status)
      };
    }

    const payload = result.data;
    if (
      !payload ||
      typeof payload.access_token !== "string" ||
      typeof payload.refresh_token !== "string"
    ) {
      return { ok: false, revoked: true };
    }

    session.accessToken = payload.access_token;
    session.refreshToken = payload.refresh_token;
    return { ok: true, revoked: false };
  }

  async function verifyUser(session) {
    const result = await upstream("/auth/v1/user", {
      accessToken: session.accessToken
    });

    if (!result.ok) return result;
    if (!isValidSupabaseUser(result.data) || result.data.id !== session.user.id) {
      return { ok: false, status: 401, data: null };
    }

    return result;
  }

  async function verifyAdmin(session) {
    const result = await upstream("/rest/v1/rpc/is_swayphics_admin", {
      method: "POST",
      accessToken: session.accessToken,
      body: {}
    });

    if (!result.ok) return result;
    return {
      ok: result.data === true,
      status: result.data === true ? 200 : 403,
      data: result.data
    };
  }

  async function revokeUnstoredSession(accessToken) {
    if (!accessToken) return;
    await upstream("/auth/v1/logout", {
      method: "POST",
      accessToken
    });
  }

  async function establishSession(body) {
    if (!config) return errorResponse("Administrator sign-in is temporarily unavailable.", 503);
    try {
      await importEncryptionKey(env);
    } catch {
      return errorResponse("Secure administrator sessions are not configured.", 503);
    }
    if (!isValidEmail(body.email) || typeof body.password !== "string" ||
        body.password.length < 1 || body.password.length > 1024) {
      return errorResponse("Enter a valid email address and password.", 400);
    }

    const result = await upstream("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: {
        email: body.email.trim(),
        password: body.password
      }
    });

    if (!result.ok || !result.data ||
        typeof result.data.access_token !== "string" ||
        typeof result.data.refresh_token !== "string" ||
        !isValidSupabaseUser(result.data.user)) {
      return errorResponse(
        isTransientStatus(result.status)
          ? "Sign-in is temporarily unavailable. Please try again."
          : "The sign-in details could not be verified.",
        isTransientStatus(result.status) ? 503 : 401
      );
    }

    const session = {
      accessToken: result.data.access_token,
      refreshToken: result.data.refresh_token,
      user: {
        id: result.data.user.id,
        email: typeof result.data.user.email === "string"
          ? result.data.user.email
          : ""
      },
      createdAt: now(),
      expiresAt: now() + SESSION_TTL_MS
    };

    const userCheck = await verifyUser(session);
    if (!userCheck.ok) {
      await revokeUnstoredSession(session.accessToken);
      return errorResponse(
        isTransientStatus(userCheck.status)
          ? "Administrator sign-in is temporarily unavailable."
          : "The sign-in session could not be verified.",
        isTransientStatus(userCheck.status) ? 503 : 401
      );
    }

    const adminCheck = await verifyAdmin(session);
    if (!adminCheck.ok) {
      await revokeUnstoredSession(session.accessToken);
      return errorResponse(
        isTransientStatus(adminCheck.status)
          ? "Administrator access could not be verified. Please try again."
          : "This account does not have active Swayphics administrator access.",
        isTransientStatus(adminCheck.status) ? 503 : 403
      );
    }

    try {
      await saveSession(session);
    } catch {
      await clearSession();
      await revokeUnstoredSession(session.accessToken);
      return errorResponse("A secure administrator session could not be created.", 503);
    }

    return jsonResponse({
      authenticated: true,
      user: session.user,
      expiresAt: session.expiresAt
    });
  }

  async function requireAdminSession() {
    const session = await loadSession();
    if (!session) {
      return { ok: false, response: errorResponse("Sign in to continue.", 401) };
    }

    if (!Number.isFinite(session.expiresAt) || session.expiresAt <= now()) {
      await clearSession();
      return { ok: false, response: errorResponse("Your administrator session has expired.", 401) };
    }

    const expiry = jwtExpiryMs(session.accessToken);
    if (!expiry || expiry <= now() + REFRESH_SKEW_MS) {
      const refreshed = await refreshSession(session);
      if (!refreshed.ok) {
        if (refreshed.transient) {
          return { ok: false, response: errorResponse("Session verification is temporarily unavailable.", 503) };
        }
        await clearSession();
        return { ok: false, response: errorResponse("Your administrator session has expired.", 401) };
      }
      await saveSession(session);
    }

    let userCheck = await verifyUser(session);
    if (!userCheck.ok && userCheck.status === 401) {
      const refreshed = await refreshSession(session);
      if (!refreshed.ok) {
        if (refreshed.transient) {
          return { ok: false, response: errorResponse("Session verification is temporarily unavailable.", 503) };
        }
        await clearSession();
        return { ok: false, response: errorResponse("Your administrator session is no longer valid.", 401) };
      }
      await saveSession(session);
      userCheck = await verifyUser(session);
    }

    if (!userCheck.ok) {
      if (isTransientStatus(userCheck.status)) {
        return { ok: false, response: errorResponse("Session verification is temporarily unavailable.", 503) };
      }
      await clearSession();
      return { ok: false, response: errorResponse("Your administrator session is no longer valid.", 401) };
    }

    const adminCheck = await verifyAdmin(session);
    if (!adminCheck.ok) {
      if (isTransientStatus(adminCheck.status)) {
        return { ok: false, response: errorResponse("Administrator access verification is temporarily unavailable.", 503) };
      }
      await clearSession();
      return { ok: false, response: invalidAdminSessionResponse("Active Swayphics administrator access is required.", 403) };
    }

    session.user = {
      id: userCheck.data.id,
      email: typeof userCheck.data.email === "string" ? userCheck.data.email : ""
    };
    await saveSession(session);

    return { ok: true, session };
  }

  async function listAssessments(url) {
    const params = new URLSearchParams();
    params.set("select", ASSESSMENT_SELECT);
    params.set("order", "submitted_at.desc");
    const requestedLimit = Number(url.searchParams.get("limit") || 100);
    const limit = Number.isInteger(requestedLimit)
      ? Math.min(200, Math.max(1, requestedLimit))
      : 100;
    params.set("limit", String(limit));

    const status = url.searchParams.get("status");
    if (status && status !== "all") {
      if (!ALLOWED_ASSESSMENT_STATUSES.has(status)) {
        return errorResponse("The requested assessment filter is invalid.", 400);
      }
      params.set("status", "eq." + status);
    }

    const contactRequested = url.searchParams.get("contact_requested");
    if (contactRequested === "true" || contactRequested === "false") {
      params.set("contact_requested", "eq." + contactRequested);
    }

    const result = await upstream("/rest/v1/business_assessments?" + params.toString(), {
      accessToken: currentSession.accessToken
    });

    if (!result.ok) {
      return errorResponse(
        isTransientStatus(result.status)
          ? "Assessment records are temporarily unavailable."
          : "Assessment records could not be loaded.",
        isTransientStatus(result.status) ? 503 : 502
      );
    }

    return jsonResponse(Array.isArray(result.data) ? result.data : []);
  }

  async function getAssessment(url, pathname) {
    const rawId = pathname.slice("/api/bof/assessments/".length);
    let assessmentId;
    try {
      assessmentId = decodeURIComponent(rawId);
    } catch {
      return errorResponse("The assessment reference is invalid.", 400);
    }

    if (!UUID_PATTERN.test(assessmentId)) {
      return errorResponse("The assessment reference is invalid.", 400);
    }

    const params = new URLSearchParams({
      select: ASSESSMENT_SELECT,
      id: "eq." + assessmentId,
      limit: "1"
    });
    const result = await upstream("/rest/v1/business_assessments?" + params.toString(), {
      accessToken: currentSession.accessToken
    });

    if (!result.ok) {
      return errorResponse(
        isTransientStatus(result.status)
          ? "The assessment is temporarily unavailable."
          : "The assessment could not be loaded.",
        isTransientStatus(result.status) ? 503 : 502
      );
    }

    const row = Array.isArray(result.data) ? result.data[0] : null;
    return row
      ? jsonResponse(row)
      : errorResponse("The assessment could not be found.", 404);
  }

  async function getLinkedEnquiry(pathname) {
    const match = pathname.match(/^\/api\/bof\/assessments\/([0-9a-f-]+)\/enquiry$/i);
    const assessmentId = match && match[1];
    if (!assessmentId || !UUID_PATTERN.test(assessmentId)) {
      return errorResponse("The assessment reference is invalid.", 400);
    }

    const params = new URLSearchParams({
      select: "id,name,business_name,email,phone,service,message,status,created_at,source,assessment_id",
      assessment_id: "eq." + assessmentId,
      limit: "1"
    });

    const result = await upstream("/rest/v1/website_enquiries?" + params.toString(), {
      accessToken: currentSession.accessToken
    });

    if (!result.ok) {
      return errorResponse(
        isTransientStatus(result.status)
          ? "The linked contact request is temporarily unavailable."
          : "The linked contact request could not be loaded.",
        isTransientStatus(result.status) ? 503 : 502
      );
    }

    const row = Array.isArray(result.data) ? result.data[0] : null;
    return row ? jsonResponse(row) : jsonResponse(null);
  }

  async function convertAssessment(request) {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const assessmentId = body.p_assessment_id;
    const action = body.p_action;

    if (!UUID_PATTERN.test(String(assessmentId || "")) ||
        !["preview", "link_existing", "create_new"].includes(action)) {
      return errorResponse("The assessment conversion request is invalid.", 400);
    }

    if (body.p_existing_lead_id != null &&
        !UUID_PATTERN.test(String(body.p_existing_lead_id))) {
      return errorResponse("The selected lead reference is invalid.", 400);
    }

    if (body.p_business_name_override != null &&
        (typeof body.p_business_name_override !== "string" ||
          body.p_business_name_override.length > 150)) {
      return errorResponse("The business name is invalid.", 400);
    }

    if (body.p_confirm_create_new != null &&
        typeof body.p_confirm_create_new !== "boolean") {
      return errorResponse("The conversion confirmation is invalid.", 400);
    }

    const payload = {
      p_assessment_id: assessmentId,
      p_action: action,
      p_existing_lead_id: body.p_existing_lead_id || null,
      p_business_name_override: body.p_business_name_override || null,
      p_confirm_create_new: body.p_confirm_create_new === true
    };

    const result = await upstream("/rest/v1/rpc/convert_business_assessment_to_lead", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: payload
    });

    if (!result.ok) {
      return errorResponse(
        isTransientStatus(result.status)
          ? "Lead conversion is temporarily unavailable."
          : "The assessment could not be converted.",
        isTransientStatus(result.status) ? 503 : 502
      );
    }

    return jsonResponse(result.data);
  }

  async function invoiceSettingsFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.message === "string"
        ? result.data.message.trim().slice(0, 300)
        : typeof result.data?.error === "string"
          ? result.data.error.trim().slice(0, 300)
          : "";
      return errorResponse(message || fallback, result.status);
    }
    return errorResponse(fallback, 503);
  }

  async function listInvoicePartialPaymentSettings(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The invoice settings list does not accept query parameters.", 400);
    }

    const result = await upstream(
      "/rest/v1/invoices?select=id,invoice_number,total,amount_outstanding,status,currency,partial_payment_enabled,deposit_amount&order=created_at.desc&limit=200",
      {
        method: "GET",
        accessToken: currentSession.accessToken
      }
    );

    if (!result.ok) {
      return invoiceSettingsFailure(result, "Eligible invoice payment settings could not be loaded.");
    }
    if (!Array.isArray(result.data)) {
      return errorResponse("Eligible invoice payment settings could not be loaded.", 502);
    }

    const invoices = result.data.flatMap((row) => {
      if (!row || typeof row !== "object" || !UUID_PATTERN.test(String(row.id || ""))) {
        return [];
      }

      const status = String(row.status || "").trim().toLowerCase();
      const currency = String(row.currency || "ZAR").trim().toUpperCase();
      const outstandingValue = row.amount_outstanding === null ||
        row.amount_outstanding === undefined
        ? row.total
        : row.amount_outstanding;
      const outstanding = Number(outstandingValue);

      if (
        ["draft", "cancelled", "paid"].includes(status) ||
        currency !== "ZAR" ||
        !Number.isFinite(outstanding) ||
        outstanding <= 0
      ) {
        return [];
      }

      const total = Number(row.total);
      const deposit = row.deposit_amount === null || row.deposit_amount === undefined
        ? null
        : Number(row.deposit_amount);

      return [{
        id: row.id.toLowerCase(),
        invoice_number: typeof row.invoice_number === "string" ? row.invoice_number : "",
        total: Number.isFinite(total) ? total : null,
        amount_outstanding: outstanding,
        status: typeof row.status === "string" ? row.status : "",
        currency: "ZAR",
        partial_payment_enabled: row.partial_payment_enabled === true,
        deposit_amount: deposit !== null && Number.isFinite(deposit) ? deposit : null
      }];
    });

    return jsonResponse({ ok: true, invoices });
  }

  async function updateInvoicePartialPaymentSettings(request, pathname) {
    const requestUrl = new URL(request.url);
    if ([...requestUrl.searchParams.keys()].length > 0) {
      return errorResponse("The invoice payment settings route does not accept query parameters.", 400);
    }

    const match = pathname.match(
      /^\/api\/admin\/invoices\/([0-9a-f-]+)\/partial-payment$/i
    );
    const invoiceId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!invoiceId) {
      return errorResponse("A valid invoice is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedFields = new Set(["partial_payment_enabled", "deposit_amount"]);
    if (Object.keys(body).some((key) => !allowedFields.has(key))) {
      return errorResponse("The invoice payment settings contain unsupported fields.", 400);
    }

    if (typeof body.partial_payment_enabled !== "boolean") {
      return errorResponse("Partial payment must be explicitly enabled or disabled.", 400);
    }

    let depositAmount = null;
    if (body.deposit_amount !== null && body.deposit_amount !== undefined) {
      const amountText = typeof body.deposit_amount === "string"
        ? body.deposit_amount.trim()
        : typeof body.deposit_amount === "number"
          ? String(body.deposit_amount)
          : "";

      if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(amountText)) {
        return errorResponse("The minimum deposit must be a valid amount with up to two decimal places.", 400);
      }

      depositAmount = Number(amountText);
      if (
        !Number.isFinite(depositAmount) ||
        depositAmount <= 0 ||
        depositAmount > 9999999999.99
      ) {
        return errorResponse("The minimum deposit must be greater than zero and within the supported amount range.", 400);
      }
    }

    if (!body.partial_payment_enabled && depositAmount !== null) {
      return errorResponse("A minimum deposit can only be configured when partial payments are enabled.", 400);
    }

    const result = await upstream("/rest/v1/rpc/admin_set_invoice_payment_settings", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_invoice_id: invoiceId,
        p_online_payment_enabled: true,
        p_partial_payment_enabled: body.partial_payment_enabled,
        p_deposit_amount: depositAmount,
        p_provider: "paystack"
      }
    });

    if (!result.ok) {
      return invoiceSettingsFailure(result, "The invoice payment settings could not be saved. Refresh the invoice and try again.");
    }

    const settings = result.data;
    if (
      !settings ||
      typeof settings !== "object" ||
      Array.isArray(settings) ||
      String(settings.invoice_id || "").toLowerCase() !== invoiceId ||
      settings.online_payment_enabled !== true ||
      settings.online_payment_provider !== "paystack" ||
      settings.partial_payment_enabled !== body.partial_payment_enabled
    ) {
      return errorResponse("The invoice payment settings response could not be verified.", 502);
    }

    const savedDeposit = settings.deposit_amount === null || settings.deposit_amount === undefined
      ? null
      : Number(settings.deposit_amount);
    if (
      (depositAmount === null && savedDeposit !== null) ||
      (depositAmount !== null &&
        (!Number.isFinite(savedDeposit) || Math.abs(savedDeposit - depositAmount) > 0.001))
    ) {
      return errorResponse("The invoice payment settings response could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      invoice_id: invoiceId,
      online_payment_enabled: true,
      online_payment_provider: "paystack",
      partial_payment_enabled: body.partial_payment_enabled,
      deposit_amount: savedDeposit
    });
  }

  async function manualPaymentFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }

    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";
      return errorResponse(message || fallback, result.status);
    }

    return errorResponse(fallback, 503);
  }

  async function listManualPaymentQueue() {
    const result = await upstream("/functions/v1/admin-manual-payment", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: { action: "list" }
    });

    if (!result.ok) {
      return manualPaymentFailure(result, "Outstanding invoices could not be loaded.");
    }

    if (result.data?.ok !== true || !Array.isArray(result.data.invoices)) {
      return errorResponse("Outstanding invoices could not be loaded.", 503);
    }

    const invoices = result.data.invoices.flatMap((row) => {
      if (!row || typeof row !== "object" || !UUID_PATTERN.test(String(row.id || ""))) {
        return [];
      }
      const client = row.client && typeof row.client === "object" ? row.client : {};
      return [{
        id: row.id,
        invoice_number: typeof row.invoice_number === "string" ? row.invoice_number : "",
        status: typeof row.status === "string" ? row.status : "",
        currency: typeof row.currency === "string" ? row.currency : "ZAR",
        total: row.total,
        amount_paid: row.amount_paid,
        amount_outstanding: row.amount_outstanding,
        due_date: row.due_date || null,
        partial_payment_enabled: row.partial_payment_enabled === true,
        client: {
          business_name: typeof client.business_name === "string" ? client.business_name : null,
          contact_name: typeof client.contact_name === "string" ? client.contact_name : null
        }
      }];
    });

    return jsonResponse({ invoices });
  }

  async function recordManualPayment(request) {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedKeys = new Set([
      "invoice_id",
      "amount",
      "method",
      "reference",
      "notes",
      "payment_date",
      "idempotency_key"
    ]);

    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return errorResponse("The manual payment request contains unsupported fields.", 400);
    }

    const invoiceId = typeof body.invoice_id === "string" ? body.invoice_id : "";
    const idempotencyKey = typeof body.idempotency_key === "string" ? body.idempotency_key : "";
    const method = typeof body.method === "string" ? body.method : "";
    const amountText = typeof body.amount === "string"
      ? body.amount.trim()
      : typeof body.amount === "number"
        ? String(body.amount)
        : "";
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    const paymentDate = typeof body.payment_date === "string" ? body.payment_date : "";
    const amount = Number(amountText);

    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(paymentDate)
      ? new Date(paymentDate + "T00:00:00.000Z")
      : null;
    const validDate = Boolean(
      parsedDate &&
      Number.isFinite(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 10) === paymentDate
    );

    if (
      !UUID_PATTERN.test(invoiceId) ||
      !UUID_PATTERN.test(idempotencyKey) ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(amountText) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 9999999999.99 ||
      !["EFT", "Cash", "Other"].includes(method) ||
      reference.length > 120 ||
      notes.length > 1000 ||
      (method === "EFT" && !reference) ||
      !validDate
    ) {
      return errorResponse(
        "Check the invoice, amount, payment method, date and required EFT reference.",
        400
      );
    }

    const result = await upstream("/functions/v1/admin-manual-payment", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        action: "record",
        invoice_id: invoiceId,
        amount: amountText,
        method,
        reference,
        notes,
        payment_date: paymentDate,
        idempotency_key: idempotencyKey
      }
    });

    if (!result.ok) {
      return manualPaymentFailure(result, "The payment could not be recorded. Refresh the invoice list and try again.");
    }

    if (result.data?.ok !== true || !UUID_PATTERN.test(String(result.data.payment_id || ""))) {
      return errorResponse("The payment could not be recorded. Refresh the invoice list and try again.", 503);
    }

    return jsonResponse({
      ok: true,
      duplicate: result.data.duplicate === true,
      payment_id: result.data.payment_id,
      receipt_number: typeof result.data.receipt_number === "string" ? result.data.receipt_number : null,
      amount: result.data.amount,
      currency: typeof result.data.currency === "string" ? result.data.currency : null,
      email_status: ["sent", "failed", "pending"].includes(result.data.email_status)
        ? result.data.email_status
        : "pending"
    }, result.data.duplicate === true ? 200 : 201);
  }

  async function bankTransferFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";
      return errorResponse(message || fallback, result.status);
    }
    if (result.status === 404) {
      return errorResponse("The bank-transfer submission or proof could not be found.", 404);
    }
    return errorResponse(fallback, 503);
  }

  function submissionIdFromPath(pathname, action) {
    const match = pathname.match(
      new RegExp("^/api/admin/bank-transfers/([0-9a-f-]+)/" + action + "$", "i")
    );
    const id = match && match[1];
    return id && UUID_PATTERN.test(id) ? id.toLowerCase() : "";
  }

  async function callBankTransfer(body, fallback) {
    const result = await upstream("/functions/v1/bank-transfer", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body
    });
    if (!result.ok) {
      return { ok: false, response: await bankTransferFailure(result, fallback) };
    }
    if (result.data?.ok !== true) {
      return {
        ok: false,
        response: errorResponse(fallback, 503)
      };
    }
    return { ok: true, data: result.data };
  }

  async function listBankTransferQueue() {
    const result = await callBankTransfer(
      { action: "list" },
      "The bank-transfer review queue could not be loaded."
    );
    if (!result.ok) return result.response;
    if (!Array.isArray(result.data.pending)) {
      return errorResponse("The bank-transfer review queue could not be loaded.", 503);
    }

    const pending = result.data.pending.flatMap((row) => {
      if (!row || typeof row !== "object" ||
          !UUID_PATTERN.test(String(row.id || "")) ||
          !UUID_PATTERN.test(String(row.invoice_id || "")) ||
          !UUID_PATTERN.test(String(row.client_id || ""))) {
        return [];
      }
      const invoice = row.invoice && typeof row.invoice === "object" ? row.invoice : {};
      const client = row.client && typeof row.client === "object" ? row.client : {};
      const amount = Number(row.amount);
      const outstanding = Number(invoice.amount_outstanding);

      return [{
        id: row.id,
        invoice_id: row.invoice_id,
        client_id: row.client_id,
        amount: Number.isFinite(amount) ? amount : 0,
        bank_reference: typeof row.bank_reference === "string" ? row.bank_reference : "",
        proof_file_name: typeof row.proof_file_name === "string" ? row.proof_file_name : "",
        proof_mime_type: typeof row.proof_mime_type === "string" ? row.proof_mime_type : "",
        proof_size_bytes: Number.isFinite(Number(row.proof_size_bytes)) ? Number(row.proof_size_bytes) : 0,
        status: row.status === "pending_review" ? "pending_review" : "",
        submitted_at: typeof row.submitted_at === "string" ? row.submitted_at : "",
        invoice: {
          id: invoice.id === row.invoice_id ? invoice.id : row.invoice_id,
          invoice_number: typeof invoice.invoice_number === "string" ? invoice.invoice_number : "",
          status: typeof invoice.status === "string" ? invoice.status : "",
          total: Number.isFinite(Number(invoice.total)) ? Number(invoice.total) : 0,
          amount_outstanding: Number.isFinite(outstanding) ? outstanding : 0
        },
        client: {
          id: row.client_id,
          business_name: typeof client.business_name === "string" ? client.business_name : null,
          contact_name: typeof client.contact_name === "string" ? client.contact_name : null
        }
      }];
    });

    return jsonResponse({ ok: true, pending, count: pending.length });
  }

  async function getBankTransferProof(pathname) {
    const submissionId = submissionIdFromPath(pathname, "proof");
    if (!submissionId) {
      return errorResponse("A valid submission is required.", 400);
    }

    const result = await callBankTransfer(
      { action: "proof", submission_id: submissionId },
      "The bank-transfer proof could not be opened."
    );
    if (!result.ok) return result.response;

    const signedUrl = typeof result.data.signed_url === "string" ? result.data.signed_url : "";
    const fileName = typeof result.data.file_name === "string" ? result.data.file_name.trim() : "";
    const expiresIn = Number(result.data.expires_in);
    let parsed;
    try {
      parsed = new URL(signedUrl);
    } catch {
      return errorResponse("The bank-transfer proof link could not be verified.", 502);
    }

    if (
      !config ||
      parsed.protocol !== "https:" ||
      parsed.origin !== config.baseUrl ||
      parsed.username ||
      parsed.password ||
      parsed.hash ||
      !parsed.pathname.startsWith("/storage/v1/object/sign/swayphics-payment-proofs/") ||
      !parsed.search ||
      !fileName ||
      fileName.length > 150 ||
      expiresIn !== 300
    ) {
      return errorResponse("The bank-transfer proof link could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      signed_url: parsed.toString(),
      file_name: fileName,
      expires_in: 300
    });
  }

  async function approveBankTransfer(request, pathname) {
    const submissionId = submissionIdFromPath(pathname, "approve");
    if (!submissionId) {
      return errorResponse("A valid submission is required.", 400);
    }
    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    if (Object.keys(parsed.value).length !== 0) {
      return errorResponse("The approval request contains unsupported fields.", 400);
    }

    const result = await callBankTransfer(
      { action: "approve", submission_id: submissionId },
      "This submission could not be approved. Refresh the queue and verify the current invoice balance."
    );
    if (!result.ok) return result.response;

    const outcome = result.data.result;
    if (
      !outcome ||
      outcome.ok !== true ||
      outcome.submission_id !== submissionId ||
      !UUID_PATTERN.test(String(outcome.payment_id || ""))
    ) {
      return errorResponse("The bank-transfer approval result could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      result: {
        duplicate: outcome.duplicate === true,
        submission_id: outcome.submission_id,
        payment_id: outcome.payment_id,
        receipt_number: typeof outcome.receipt_number === "string" ? outcome.receipt_number : null,
        amount: outcome.amount
      }
    }, outcome.duplicate === true ? 200 : 201);
  }

  async function rejectBankTransfer(request, pathname) {
    const submissionId = submissionIdFromPath(pathname, "reject");
    if (!submissionId) {
      return errorResponse("A valid submission is required.", 400);
    }
    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    const body = parsed.value;
    if (
      Object.keys(body).length !== 1 ||
      typeof body.reason !== "string" ||
      body.reason.trim().length < 1 ||
      body.reason.trim().length > 1000
    ) {
      return errorResponse("A rejection reason of 1–1,000 characters is required.", 400);
    }

    const result = await callBankTransfer(
      {
        action: "reject",
        submission_id: submissionId,
        reason: body.reason.trim()
      },
      "This submission could not be rejected. Refresh the queue and try again."
    );
    if (!result.ok) return result.response;

    const outcome = result.data.result;
    if (
      !outcome ||
      outcome.ok !== true ||
      outcome.submission_id !== submissionId ||
      outcome.status !== "rejected"
    ) {
      return errorResponse("The bank-transfer rejection result could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      result: {
        submission_id: outcome.submission_id,
        status: "rejected"
      }
    });
  }

  async function reconciliationFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";
      return errorResponse(message || fallback, result.status);
    }
    return errorResponse(fallback, 503);
  }

  async function getReconciliationPayload(body, fallback) {
    const result = await upstream("/functions/v1/reconcile-payment", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body
    });

    if (!result.ok) {
      return { ok: false, response: await reconciliationFailure(result, fallback) };
    }

    const data = result.data;
    if (
      data?.ok !== true ||
      data.mode !== "read_only_manual_reconciliation" ||
      data.environment !== "test"
    ) {
      return {
        ok: false,
        response: errorResponse("The reconciliation service did not return the expected read-only test-environment response.", 502)
      };
    }

    return { ok: true, data };
  }

  async function tenderCampaignFailure(result, fallback) {
    if (result.status === 401) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", 401);
    }
    if (result.status === 403) {
      return errorResponse("Active Swayphics administrator permission is required for the Tender & Corporate Groups workspace.", 403);
    }
    if (result.status === 404) {
      return errorResponse("The Tender & Corporate Groups campaign could not be found.", 404);
    }
    return errorResponse(fallback, 503);
  }

  function tenderText(value, max = 4000) {
    if (typeof value !== "string") return null;
    return value.trim().slice(0, max);
  }

  function tenderNullableInteger(value, min, max) {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
  }

  async function listTenderCorporateGroups(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The Tender & Corporate Groups read route does not accept query parameters.", 400);
    }

    const campaignPath =
      "/rest/v1/lead_campaigns?select=id,campaign_key,name,description,status,updated_at" +
      "&campaign_key=eq.tender-corporate-groups-2026&limit=2";
    const campaignResult = await upstream(campaignPath, {
      method: "GET",
      accessToken: currentSession.accessToken
    });
    if (!campaignResult.ok) {
      return tenderCampaignFailure(campaignResult, "The Tender & Corporate Groups campaign could not be loaded.");
    }
    if (!Array.isArray(campaignResult.data) || campaignResult.data.length === 0) {
      return errorResponse("The Tender & Corporate Groups campaign has not been configured.", 404);
    }
    if (campaignResult.data.length !== 1) {
      return errorResponse("The Tender & Corporate Groups campaign configuration is ambiguous.", 502);
    }

    const campaignRow = campaignResult.data[0];
    if (
      !campaignRow ||
      !UUID_PATTERN.test(String(campaignRow.id || "")) ||
      campaignRow.campaign_key !== "tender-corporate-groups-2026" ||
      typeof campaignRow.name !== "string" ||
      !["draft", "active", "paused", "completed", "archived"].includes(campaignRow.status)
    ) {
      return errorResponse("The Tender & Corporate Groups campaign record is invalid.", 502);
    }
    const campaignId = campaignRow.id.toLowerCase();

    const prospectSelect = [
      "id","campaign_id","lead_id","source_prospect_id","business_name",
      "registered_company_name","business_category","industry","province","city",
      "website_url","website_status","website_issues","affected_urls",
      "email","additional_email","phone","whatsapp","physical_address",
      "tender_participation_evidence","tender_award_history","tender_reference",
      "procuring_entity","tender_award_value","verified_award_count",
      "tender_dependence_evidence","digital_opportunity","recommended_services",
      "original_priority","original_score","outreach_angle","source_urls",
      "contact_verification_status","audit_status","audit_notes","audit_evidence_urls",
      "audit_outreach_disposition","qualification_status","stage","email_consent_status",
      "do_not_contact","contact_person","contact_source","website_audit_problem",
      "website_audit_evidence","website_recommended_improvement",
      "website_commercial_opportunity","website_audit_priority","website_audit_score",
      "commercial_intelligence_assessment","score_breakdown","recommended_outreach_approach",
      "updated_at"
    ].join(",");
    const evidenceSelect = [
      "id","campaign_id","prospect_id","source_prospect_id","tender_record_id",
      "company_name","tender_reference","procuring_institution","tender_description",
      "award_value","award_date","procurement_role","company_award_count","evidence_url"
    ].join(",");

    const prospectPath =
      "/rest/v1/lead_campaign_prospects?select=" + prospectSelect +
      "&campaign_id=eq." + campaignId +
      "&order=business_name.asc&limit=251";
    const evidencePath =
      "/rest/v1/lead_campaign_tender_evidence?select=" + evidenceSelect +
      "&campaign_id=eq." + campaignId +
      "&order=tender_record_id.asc&limit=1001";

    const [prospectResult, evidenceResult] = await Promise.all([
      upstream(prospectPath, {
        method: "GET",
        accessToken: currentSession.accessToken
      }),
      upstream(evidencePath, {
        method: "GET",
        accessToken: currentSession.accessToken
      })
    ]);

    if (!prospectResult.ok) {
      return tenderCampaignFailure(prospectResult, "Campaign prospects could not be loaded.");
    }
    if (!evidenceResult.ok) {
      return tenderCampaignFailure(evidenceResult, "Campaign tender evidence could not be loaded.");
    }

    if (
      !Array.isArray(prospectResult.data) ||
      !Array.isArray(evidenceResult.data) ||
      prospectResult.data.length > 250 ||
      evidenceResult.data.length > 1000
    ) {
      return errorResponse("The campaign exceeds the fixed read limit and requires a paginated workspace route.", 422);
    }

    const qualificationStatuses = new Set(["research_required", "qualified", "disqualified"]);
    const campaignStages = new Set([
      "research_required","verified","consent_requested","consent_granted",
      "outreach_ready","engaged","preview_shared","proposal_sent","negotiating",
      "won","lost","nurture","do_not_contact"
    ]);
    const consentStatuses = new Set(["not_requested","requested","granted","declined","revoked"]);
    const prospectIds = new Set();
    const prospects = [];

    for (const row of prospectResult.data) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        String(row.campaign_id || "").toLowerCase() !== campaignId ||
        typeof row.business_name !== "string" ||
        !row.business_name.trim() ||
        typeof row.source_prospect_id !== "string" ||
        !row.source_prospect_id.trim() ||
        !qualificationStatuses.has(row.qualification_status) ||
        !campaignStages.has(row.stage) ||
        !consentStatuses.has(row.email_consent_status) ||
        typeof row.do_not_contact !== "boolean" ||
        (row.do_not_contact && row.stage !== "do_not_contact") ||
        (row.lead_id !== null && row.lead_id !== undefined && !UUID_PATTERN.test(String(row.lead_id)))
      ) {
        return errorResponse("The campaign prospect response contains an invalid record.", 502);
      }
      const id = row.id.toLowerCase();
      if (prospectIds.has(id)) {
        return errorResponse("The campaign prospect response contains duplicate records.", 502);
      }
      prospectIds.add(id);

      prospects.push({
        id,
        campaign_id: campaignId,
        lead_id: row.lead_id ? String(row.lead_id).toLowerCase() : null,
        source_prospect_id: tenderText(row.source_prospect_id, 160),
        business_name: tenderText(row.business_name, 240),
        registered_company_name: tenderText(row.registered_company_name, 240),
        business_category: tenderText(row.business_category, 160),
        industry: tenderText(row.industry, 160),
        province: tenderText(row.province, 100),
        city: tenderText(row.city, 120),
        website_url: tenderText(row.website_url, 2048),
        website_status: tenderText(row.website_status, 500),
        website_issues: tenderText(row.website_issues, 8000),
        affected_urls: tenderText(row.affected_urls, 8000),
        email: tenderText(row.email, 320),
        additional_email: tenderText(row.additional_email, 320),
        phone: tenderText(row.phone, 80),
        whatsapp: tenderText(row.whatsapp, 80),
        physical_address: tenderText(row.physical_address, 1000),
        tender_participation_evidence: tenderText(row.tender_participation_evidence, 8000),
        tender_award_history: tenderText(row.tender_award_history, 8000),
        tender_reference: tenderText(row.tender_reference, 240),
        procuring_entity: tenderText(row.procuring_entity, 500),
        tender_award_value: tenderText(row.tender_award_value, 240),
        verified_award_count: tenderNullableInteger(row.verified_award_count, 0, 2147483647),
        tender_dependence_evidence: tenderText(row.tender_dependence_evidence, 8000),
        digital_opportunity: tenderText(row.digital_opportunity, 8000),
        recommended_services: tenderText(row.recommended_services, 2000),
        original_priority: tenderText(row.original_priority, 80),
        original_score: tenderNullableInteger(row.original_score, 0, 100),
        outreach_angle: tenderText(row.outreach_angle, 4000),
        source_urls: tenderText(row.source_urls, 8000),
        contact_verification_status: tenderText(row.contact_verification_status, 160),
        audit_status: tenderText(row.audit_status, 160),
        audit_notes: tenderText(row.audit_notes, 8000),
        audit_evidence_urls: tenderText(row.audit_evidence_urls, 8000),
        audit_outreach_disposition: tenderText(row.audit_outreach_disposition, 500),
        qualification_status: row.qualification_status,
        stage: row.stage,
        email_consent_status: row.email_consent_status,
        do_not_contact: row.do_not_contact,
        contact_person: tenderText(row.contact_person, 240),
        contact_source: tenderText(row.contact_source, 1000),
        website_audit_problem: tenderText(row.website_audit_problem, 8000),
        website_audit_evidence: tenderText(row.website_audit_evidence, 8000),
        website_recommended_improvement: tenderText(row.website_recommended_improvement, 8000),
        website_commercial_opportunity: tenderText(row.website_commercial_opportunity, 8000),
        website_audit_priority: tenderText(row.website_audit_priority, 120),
        website_audit_score: tenderNullableInteger(row.website_audit_score, 0, 100),
        commercial_intelligence_assessment: tenderText(row.commercial_intelligence_assessment, 8000),
        score_breakdown: tenderText(row.score_breakdown, 8000),
        recommended_outreach_approach: tenderText(row.recommended_outreach_approach, 8000),
        updated_at: typeof row.updated_at === "string" ? row.updated_at : null
      });
    }

    const evidence = [];
    for (const row of evidenceResult.data) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        String(row.campaign_id || "").toLowerCase() !== campaignId ||
        !UUID_PATTERN.test(String(row.prospect_id || "")) ||
        !prospectIds.has(String(row.prospect_id).toLowerCase()) ||
        typeof row.tender_record_id !== "string" ||
        !row.tender_record_id.trim()
      ) {
        return errorResponse("The campaign tender-evidence response contains an invalid or unlinked record.", 502);
      }

      evidence.push({
        id: String(row.id).toLowerCase(),
        campaign_id: campaignId,
        prospect_id: String(row.prospect_id).toLowerCase(),
        source_prospect_id: tenderText(row.source_prospect_id, 160),
        tender_record_id: tenderText(row.tender_record_id, 240),
        company_name: tenderText(row.company_name, 240),
        tender_reference: tenderText(row.tender_reference, 240),
        procuring_institution: tenderText(row.procuring_institution, 500),
        tender_description: tenderText(row.tender_description, 8000),
        award_value: tenderText(row.award_value, 240),
        award_date: tenderText(row.award_date, 120),
        procurement_role: tenderText(row.procurement_role, 120),
        company_award_count: tenderNullableInteger(row.company_award_count, 0, 2147483647),
        evidence_url: tenderText(row.evidence_url, 2048)
      });
    }

    const responseData = {
      ok: true,
      campaign: {
        id: campaignId,
        campaign_key: campaignRow.campaign_key,
        name: tenderText(campaignRow.name, 160),
        description: tenderText(campaignRow.description, 2000),
        status: campaignRow.status,
        updated_at: typeof campaignRow.updated_at === "string" ? campaignRow.updated_at : null
      },
      prospects,
      tender_evidence: evidence,
      counts: {
        prospects: prospects.length,
        tender_evidence: evidence.length
      }
    };
    if (new TextEncoder().encode(JSON.stringify(responseData)).byteLength > 2 * 1024 * 1024) {
      return errorResponse("The campaign response exceeds the safe read size and requires paginated retrieval.", 422);
    }

    return jsonResponse(responseData);
  }

  async function commercialReadFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return errorResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }
    if (result.status === 404) {
      return errorResponse("The requested commercial record could not be found.", 404);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.message === "string"
        ? result.data.message.trim().slice(0, 300)
        : typeof result.data?.error === "string"
          ? result.data.error.trim().slice(0, 300)
          : "";
      return errorResponse(message || fallback, result.status);
    }
    return errorResponse(fallback, 503);
  }

  async function fixedCommercialRows(path, fallback) {
    const result = await upstream(path, {
      method: "GET",
      accessToken: currentSession.accessToken
    });
    if (!result.ok) {
      return {
        ok: false,
        response: await commercialReadFailure(result, fallback)
      };
    }
    if (!Array.isArray(result.data)) {
      return {
        ok: false,
        response: errorResponse("The commercial workspace returned an invalid response.", 502)
      };
    }
    return { ok: true, rows: result.data };
  }

  function commercialDate(value, maxLength = 80) {
    return typeof value === "string" && value.length <= maxLength ? value : null;
  }

  function commercialAmount(value) {
    if (value === null || value === undefined) return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }

  function commercialJsonSnapshot(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return value;
  }

  function commercialTermsUrl(value) {
    if (typeof value !== "string" || value.length > 2048) {
      return "https://swayphics.co.za/terms-and-conditions/";
    }
    try {
      const parsed = new URL(value);
      if (
        parsed.protocol === "https:" &&
        parsed.origin === "https://swayphics.co.za" &&
        parsed.pathname === "/terms-and-conditions/" &&
        !parsed.username &&
        !parsed.password
      ) {
        return parsed.toString();
      }
    } catch {
      // Use the canonical terms page below.
    }
    return "https://swayphics.co.za/terms-and-conditions/";
  }

  function escapeProposalHtml(value) {
    const replacements = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#039;"
    };
    return String(value === null || value === undefined ? "" : value)
      .replace(/[&<>"']/g, (character) => replacements[character]);
  }

  function proposalWriteFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      return errorResponse(
        result.status === 401
          ? "Administrator authentication has expired. Sign in again."
          : "This administrator is not permitted to perform the proposal operation.",
        result.status
      );
    }

    const code = typeof result.data?.code === "string" ? result.data.code : "";
    const message = typeof result.data?.message === "string"
      ? result.data.message.trim().slice(0, 300)
      : typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";

    if (code === "P0002" || result.status === 404) {
      return errorResponse(message || "The requested quotation or review link could not be found.", 404);
    }
    if (code === "42501") {
      return errorResponse(message || "The proposal operation is not permitted.", 403);
    }
    if (code === "55000" || code === "23505" || result.status === 409) {
      return errorResponse(message || fallback, 409);
    }
    if (["23514", "23503", "22023"].includes(code)) {
      return errorResponse(message || fallback, 422);
    }
    if (result.status === 400) {
      return errorResponse(message || fallback, 400);
    }
    return errorResponse(fallback, 503);
  }

  async function revokeProposalReviewLinkRpc(reviewLinkId, reason) {
    const result = await upstream("/rest/v1/rpc/admin_revoke_swayphics_quote_review", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_review_link_id: reviewLinkId,
        p_reason: reason
      }
    });

    if (!result.ok) {
      return {
        ok: false,
        response: proposalWriteFailure(result, "The proposal review link could not be revoked.")
      };
    }

    if (
      !result.data ||
      typeof result.data !== "object" ||
      result.data.success !== true ||
      !UUID_PATTERN.test(String(result.data.quote_id || ""))
    ) {
      return {
        ok: false,
        response: errorResponse(
          typeof result.data?.message === "string"
            ? result.data.message.slice(0, 300)
            : "The proposal review link revocation could not be confirmed.",
          409
        )
      };
    }

    return {
      ok: true,
      quoteId: String(result.data.quote_id).toLowerCase()
    };
  }

  async function sendProposalForReview(request, pathname) {
    const match = pathname.match(/^\/api\/admin\/proposals\/([0-9a-f-]+)\/send-for-review$/i);
    const quoteId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!quoteId) {
      return errorResponse("A valid quotation is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    if (Object.keys(parsed.value).length !== 0) {
      return errorResponse("The proposal send request does not accept caller-supplied recipient, content or action fields.", 400);
    }

    const issued = await upstream("/rest/v1/rpc/admin_issue_swayphics_quote_review", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: { p_quote_id: quoteId }
    });

    if (!issued.ok) {
      return proposalWriteFailure(issued, "The proposal review link could not be issued.");
    }

    const item = issued.data;
    const token = typeof item?.token === "string" ? item.token : "";
    const reviewLinkId = typeof item?.review_link_id === "string" &&
      UUID_PATTERN.test(item.review_link_id)
      ? item.review_link_id.toLowerCase()
      : "";
    const recipientEmail = typeof item?.recipient_email === "string"
      ? item.recipient_email.trim()
      : "";
    const contactType = item?.contact_type;
    const contactId = typeof item?.contact_id === "string" ? item.contact_id.toLowerCase() : "";
    const expiresAt = typeof item?.expires_at === "string" ? item.expires_at : "";
    const expiryDate = expiresAt ? new Date(expiresAt) : null;
    const quoteNumber = typeof item?.quote_number === "string" ? item.quote_number.trim() : "";
    const proposalTitle = typeof item?.proposal_title === "string" ? item.proposal_title.trim() : "";
    const businessName = typeof item?.business_name === "string" ? item.business_name.trim() : "";
    const recipientName = typeof item?.recipient_name === "string" ? item.recipient_name.trim() : "";
    const requiresEmailConsent = item?.requires_email_consent === true;

    const issuedResultValid =
      Boolean(reviewLinkId) &&
      /^[0-9a-f]{64}$/i.test(token) &&
      String(item?.quote_id || "").toLowerCase() === quoteId &&
      ["lead", "client"].includes(contactType) &&
      UUID_PATTERN.test(contactId) &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) &&
      recipientEmail.length <= 254 &&
      quoteNumber.length <= 80 &&
      proposalTitle.length <= 240 &&
      businessName.length <= 240 &&
      recipientName.length <= 160 &&
      expiryDate &&
      Number.isFinite(expiryDate.getTime()) &&
      expiryDate.getTime() > now() &&
      expiryDate.getTime() <= now() + 14 * 24 * 60 * 60 * 1000 + 60_000 &&
      (!requiresEmailConsent || contactType === "lead");

    if (!issuedResultValid) {
      if (reviewLinkId) {
        await revokeProposalReviewLinkRpc(
          reviewLinkId,
          "Proposal review link issuance returned an invalid server response."
        );
      }
      return errorResponse("The proposal review link could not be verified. Refresh the quotation before retrying.", 502);
    }

    const reviewUrl = "https://swayphics.co.za/proposal-review/?token=" + token;
    const greeting = recipientName
      ? "Hello " + escapeProposalHtml(recipientName) + ","
      : "Hello,";
    const quoteLabel = escapeProposalHtml(quoteNumber || "your quotation");
    const proposalLabel = escapeProposalHtml(proposalTitle || "your proposal");
    const businessLabel = escapeProposalHtml(businessName || "your business");
    const expiryLabel = new Intl.DateTimeFormat("en-ZA", { dateStyle: "long" }).format(expiryDate);
    const htmlMessage =
      "<p>" + greeting + "</p>" +
      "<p>We have prepared <strong>" + proposalLabel + "</strong> and the accompanying commercial quotation for " + businessLabel + ".</p>" +
      "<p>The quotation reference is <strong>" + quoteLabel + "</strong>. The review page includes the project scope, deliverables, once-off investment and any recurring charges.</p>" +
      '<p style="margin:24px 0;"><a href="' + reviewUrl + '" style="display:inline-block;background:#0152F4;color:#FFFFFF;text-decoration:none;padding:13px 20px;border-radius:8px;font-weight:700;">Review proposal</a></p>' +
      "<p>This private review link is available until " + escapeProposalHtml(expiryLabel) + ". You can accept or decline the quotation directly on the review page.</p>" +
      "<p>Kind regards,<br><strong>Swayphics</strong></p>";

    const emailResult = await upstream("/functions/v1/send-email", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        contact_type: contactType,
        contact_id: contactId,
        recipient_email: recipientEmail,
        subject: "Your Swayphics proposal | " + (quoteNumber || ""),
        message: htmlMessage,
        proposal_type: "not-website-related",
        ...(requiresEmailConsent ? { email_consent_action: "marketing" } : {})
      }
    });

    if (!emailResult.ok) {
      if (emailResult.status >= 500 || emailResult.status === 401) {
        if (emailResult.status === 401) {
          await clearSession();
        }
        return jsonResponse({
          ok: false,
          delivery_status: "unknown",
          review_link_active: true,
          do_not_retry: true,
          quote_id: quoteId,
          quote_number: quoteNumber || null,
          recipient_email: recipientEmail,
          error: "Email delivery could not be confirmed. The review link remains active; check Swayphics Mail and the quote status before retrying or revoking it."
        }, 502);
      }

      const revoked = await revokeProposalReviewLinkRpc(
        reviewLinkId,
        "Proposal email delivery failed before a successful send was confirmed."
      );
      if (!revoked.ok) {
        return jsonResponse({
          ok: false,
          delivery_status: "failed",
          review_link_active: true,
          reconciliation_required: true,
          quote_id: quoteId,
          quote_number: quoteNumber || null,
          error: "The email was not confirmed, and the issued review link could not be revoked. Check the quote status before retrying."
        }, 502);
      }

      const sendMessage = typeof emailResult.data?.error === "string"
        ? emailResult.data.error.trim().slice(0, 300)
        : typeof emailResult.data?.message === "string"
          ? emailResult.data.message.trim().slice(0, 300)
          : "The proposal email could not be sent.";
      return jsonResponse({
        ok: false,
        delivery_status: "failed",
        review_link_active: false,
        link_revoked: true,
        quote_id: quoteId,
        quote_number: quoteNumber || null,
        error: sendMessage
      }, 502);
    }

    const emailData = emailResult.data;
    if (
      emailData?.success !== true ||
      typeof emailData.recipient !== "string" ||
      emailData.recipient.trim().toLowerCase() !== recipientEmail.toLowerCase()
    ) {
      return jsonResponse({
        ok: false,
        delivery_status: "unknown",
        review_link_active: true,
        do_not_retry: true,
        quote_id: quoteId,
        quote_number: quoteNumber || null,
        recipient_email: recipientEmail,
        error: "The email service response could not be verified. The review link remains active; check Swayphics Mail before retrying."
      }, 502);
    }

    return jsonResponse({
      ok: true,
      delivery_status: "sent",
      quote_id: quoteId,
      quote_number: quoteNumber || null,
      review_link_id: reviewLinkId,
      recipient_email: recipientEmail,
      expires_at: expiresAt,
      email_message_logged: emailData.email_message_logged === true,
      email_consent_recorded: emailData.email_consent_recorded === true
    }, 201);
  }

  async function revokeProposalReviewLink(request, pathname) {
    const match = pathname.match(/^\/api\/admin\/proposal-review-links\/([0-9a-f-]+)\/revoke$/i);
    const reviewLinkId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!reviewLinkId) {
      return errorResponse("A valid proposal review link is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    if (Object.keys(parsed.value).length !== 0) {
      return errorResponse("The proposal revocation request does not accept caller-supplied reasons or actions.", 400);
    }

    const result = await revokeProposalReviewLinkRpc(
      reviewLinkId,
      "Revoked by a Swayphics administrator."
    );
    if (!result.ok) return result.response;

    return jsonResponse({
      ok: true,
      quote_id: result.quoteId,
      review_link_id: reviewLinkId
    });
  }

  async function listProposalReviewBoard(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The proposal review-board route does not accept query parameters.", 400);
    }

    const [quoteResult, responseResult, linkResult] = await Promise.all([
      fixedCommercialRows(
        "/rest/v1/quotes?select=id,status,quote_number,proposal_id,proposal_version_id,valid_until&order=created_at.desc&limit=101",
        "Proposal quotations could not be loaded."
      ),
      fixedCommercialRows(
        "/rest/v1/quote_review_responses?select=quote_id,decision,respondent_name,respondent_email,message,submitted_at&order=submitted_at.desc&limit=201",
        "Proposal review responses could not be loaded."
      ),
      fixedCommercialRows(
        "/rest/v1/quote_review_links?select=id,quote_id,expires_at,revoked_at,responded_at&order=created_at.desc&limit=201",
        "Proposal review-link state could not be loaded."
      )
    ]);

    for (const result of [quoteResult, responseResult, linkResult]) {
      if (!result.ok) return result.response;
    }
    if (
      quoteResult.rows.length > 100 ||
      responseResult.rows.length > 200 ||
      linkResult.rows.length > 200
    ) {
      return errorResponse("The proposal review board exceeds its fixed read limits and requires paginated retrieval.", 422);
    }

    const quotes = [];
    const quoteIds = new Set();
    for (const row of quoteResult.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !["draft", "sent", "accepted", "rejected", "expired"].includes(row.status)
      ) {
        return errorResponse("The proposal quotation response contains an invalid record.", 502);
      }
      const id = String(row.id).toLowerCase();
      if (quoteIds.has(id)) {
        return errorResponse("The proposal quotation response contains duplicate records.", 502);
      }
      if (
        (row.proposal_id !== null && row.proposal_id !== undefined && !UUID_PATTERN.test(String(row.proposal_id))) ||
        (row.proposal_version_id !== null && row.proposal_version_id !== undefined && !UUID_PATTERN.test(String(row.proposal_version_id)))
      ) {
        return errorResponse("A proposal quotation has an invalid proposal reference.", 502);
      }
      quoteIds.add(id);
      quotes.push({
        id,
        status: row.status,
        quote_number: tenderText(row.quote_number, 80),
        proposal_id: row.proposal_id ? String(row.proposal_id).toLowerCase() : null,
        proposal_version_id: row.proposal_version_id ? String(row.proposal_version_id).toLowerCase() : null,
        valid_until: commercialDate(row.valid_until, 20)
      });
    }

    const responses = [];
    const responseIds = new Set();
    for (const row of responseResult.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.quote_id || "")) ||
        !quoteIds.has(String(row.quote_id).toLowerCase()) ||
        !["accepted", "rejected"].includes(row.decision) ||
        typeof row.respondent_name !== "string" ||
        typeof row.respondent_email !== "string"
      ) {
        return errorResponse("A proposal review response is invalid or not linked to a returned quotation.", 502);
      }
      const key = String(row.quote_id).toLowerCase();
      if (responseIds.has(key)) continue;
      responseIds.add(key);
      responses.push({
        quote_id: key,
        decision: row.decision,
        respondent_name: tenderText(row.respondent_name, 160),
        respondent_email: tenderText(row.respondent_email, 254),
        message: tenderText(row.message, 4000),
        submitted_at: commercialDate(row.submitted_at)
      });
    }

    const reviewLinks = [];
    const linkedQuoteIds = new Set();
    const linkIds = new Set();
    for (const row of linkResult.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !UUID_PATTERN.test(String(row.quote_id || "")) ||
        !quoteIds.has(String(row.quote_id).toLowerCase())
      ) {
        return errorResponse("A proposal review link is invalid or not linked to a returned quotation.", 502);
      }
      const id = String(row.id).toLowerCase();
      const quoteId = String(row.quote_id).toLowerCase();
      if (linkIds.has(id)) {
        return errorResponse("The proposal review-link response contains duplicate records.", 502);
      }
      linkIds.add(id);
      if (linkedQuoteIds.has(quoteId)) continue;
      linkedQuoteIds.add(quoteId);
      reviewLinks.push({
        id,
        quote_id: quoteId,
        expires_at: commercialDate(row.expires_at),
        revoked_at: commercialDate(row.revoked_at),
        responded_at: commercialDate(row.responded_at)
      });
    }

    const responseData = {
      ok: true,
      quotes,
      responses,
      review_links: reviewLinks,
      counts: {
        quotes: quotes.length,
        responses: responses.length,
        review_links: reviewLinks.length
      }
    };
    if (new TextEncoder().encode(JSON.stringify(responseData)).byteLength > 1024 * 1024) {
      return errorResponse("The proposal review board exceeds the safe response size and requires paginated retrieval.", 422);
    }
    return jsonResponse(responseData);
  }

  async function listSalesHandoff(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The sales-handoff route does not accept query parameters.", 400);
    }

    const [quoteResult, agreementResult, projectResult] = await Promise.all([
      fixedCommercialRows(
        "/rest/v1/quotes?select=id,title,amount,status,quote_number,lead_id,client_id,invoice_id,proposal_id&order=created_at.desc&limit=101",
        "Accepted quotations could not be loaded."
      ),
      fixedCommercialRows(
        "/rest/v1/swayphics_project_agreements?select=id,agreement_number,quote_id,proposal_id,proposal_version_id,lead_id,client_id,agreement_title,proposal_snapshot,commercial_snapshot,terms_url,terms_document_sha,terms_acceptance_statement,accepted_by_name,accepted_by_email,accepted_at&order=accepted_at.desc&limit=101",
        "Accepted project agreements could not be loaded."
      ),
      fixedCommercialRows(
        "/rest/v1/client_projects?select=id,client_id,name,status,due_date,value,payment_status,source_quote_id,source_agreement_id&source_quote_id=not.is.null&order=created_at.desc&limit=101",
        "Projects linked to accepted quotations could not be loaded."
      )
    ]);

    for (const result of [quoteResult, agreementResult, projectResult]) {
      if (!result.ok) return result.response;
    }
    if (
      quoteResult.rows.length > 100 ||
      agreementResult.rows.length > 100 ||
      projectResult.rows.length > 100
    ) {
      return errorResponse("The accepted-sale workspace exceeds its fixed read limits and requires paginated retrieval.", 422);
    }

    const quotes = [];
    const quoteById = new Map();
    for (const row of quoteResult.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !["draft", "sent", "accepted", "rejected", "expired"].includes(row.status) ||
        typeof row.title !== "string" ||
        !row.title.trim() ||
        row.title.length > 240 ||
        !UUID_PATTERN.test(String(row.lead_id || "")) &&
          row.lead_id !== null && row.lead_id !== undefined ||
        !UUID_PATTERN.test(String(row.client_id || "")) &&
          row.client_id !== null && row.client_id !== undefined ||
        !UUID_PATTERN.test(String(row.invoice_id || "")) &&
          row.invoice_id !== null && row.invoice_id !== undefined ||
        !UUID_PATTERN.test(String(row.proposal_id || "")) &&
          row.proposal_id !== null && row.proposal_id !== undefined
      ) {
        return errorResponse("The sales-handoff quotation response contains an invalid record.", 502);
      }
      const id = String(row.id).toLowerCase();
      if (quoteById.has(id)) {
        return errorResponse("The sales-handoff quotation response contains duplicate records.", 502);
      }
      const quote = {
        id,
        title: row.title.slice(0, 240),
        amount: commercialAmount(row.amount),
        status: row.status,
        quote_number: tenderText(row.quote_number, 80),
        lead_id: row.lead_id ? String(row.lead_id).toLowerCase() : null,
        client_id: row.client_id ? String(row.client_id).toLowerCase() : null,
        invoice_id: row.invoice_id ? String(row.invoice_id).toLowerCase() : null,
        proposal_id: row.proposal_id ? String(row.proposal_id).toLowerCase() : null
      };
      quotes.push(quote);
      quoteById.set(id, quote);
    }

    const agreements = [];
    const agreementById = new Map();
    for (const row of agreementResult.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !UUID_PATTERN.test(String(row.quote_id || "")) ||
        !quoteById.has(String(row.quote_id).toLowerCase()) ||
        !UUID_PATTERN.test(String(row.proposal_id || "")) ||
        !UUID_PATTERN.test(String(row.proposal_version_id || "")) ||
        typeof row.agreement_number !== "string" ||
        typeof row.agreement_title !== "string"
      ) {
        return errorResponse("The accepted-agreement response is invalid or not linked to a returned quote.", 502);
      }
      const id = String(row.id).toLowerCase();
      if (agreementById.has(id)) {
        return errorResponse("The accepted-agreement response contains duplicate records.", 502);
      }
      const quoteId = String(row.quote_id).toLowerCase();
      const quote = quoteById.get(quoteId);
      const clientId = row.client_id ? String(row.client_id).toLowerCase() : null;
      if (
        (row.client_id !== null && row.client_id !== undefined && !UUID_PATTERN.test(String(row.client_id))) ||
        (row.lead_id !== null && row.lead_id !== undefined && !UUID_PATTERN.test(String(row.lead_id))) ||
        (quote.client_id && clientId && quote.client_id !== clientId)
      ) {
        return errorResponse("The accepted-agreement client association is inconsistent.", 502);
      }
      const agreement = {
        id,
        agreement_number: row.agreement_number.slice(0, 80),
        quote_id: quoteId,
        proposal_id: String(row.proposal_id).toLowerCase(),
        proposal_version_id: String(row.proposal_version_id).toLowerCase(),
        lead_id: row.lead_id ? String(row.lead_id).toLowerCase() : null,
        client_id: clientId,
        agreement_title: row.agreement_title.slice(0, 240),
        proposal_snapshot: commercialJsonSnapshot(row.proposal_snapshot),
        commercial_snapshot: commercialJsonSnapshot(row.commercial_snapshot),
        terms_url: commercialTermsUrl(row.terms_url),
        terms_document_sha: tenderText(row.terms_document_sha, 128),
        terms_acceptance_statement: tenderText(row.terms_acceptance_statement, 2000),
        accepted_by_name: tenderText(row.accepted_by_name, 160),
        accepted_by_email: tenderText(row.accepted_by_email, 254),
        accepted_at: commercialDate(row.accepted_at)
      };
      agreements.push(agreement);
      agreementById.set(id, agreement);
    }

    const projects = [];
    const projectIds = new Set();
    for (const row of projectResult.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !UUID_PATTERN.test(String(row.client_id || "")) ||
        !UUID_PATTERN.test(String(row.source_quote_id || "")) ||
        !quoteById.has(String(row.source_quote_id).toLowerCase()) ||
        !UUID_PATTERN.test(String(row.source_agreement_id || ""))
      ) {
        return errorResponse("A project record is invalid or not linked to a returned quotation.", 502);
      }
      const id = String(row.id).toLowerCase();
      if (projectIds.has(id)) {
        return errorResponse("The sales-handoff project response contains duplicate records.", 502);
      }
      projectIds.add(id);
      const agreementId = row.source_agreement_id ? String(row.source_agreement_id).toLowerCase() : null;
      const sourceQuoteId = String(row.source_quote_id).toLowerCase();
      const sourceQuote = quoteById.get(sourceQuoteId);
      const sourceAgreement = agreementId ? agreementById.get(agreementId) : null;
      if (
        agreementId && !sourceAgreement ||
        sourceAgreement && (
          sourceAgreement.quote_id !== sourceQuoteId ||
          sourceAgreement.client_id && sourceAgreement.client_id !== String(row.client_id).toLowerCase()
        ) ||
        sourceQuote.client_id && sourceQuote.client_id !== String(row.client_id).toLowerCase()
      ) {
        return errorResponse("A project references an inconsistent quote/agreement/client association.", 502);
      }
      projects.push({
        id,
        client_id: String(row.client_id).toLowerCase(),
        name: tenderText(row.name, 240),
        status: tenderText(row.status, 80),
        due_date: commercialDate(row.due_date, 20),
        value: commercialAmount(row.value),
        payment_status: tenderText(row.payment_status, 80),
        source_quote_id: String(row.source_quote_id).toLowerCase(),
        source_agreement_id: agreementId
      });
    }

    const responseData = {
      ok: true,
      quotes,
      agreements,
      projects,
      counts: {
        quotes: quotes.length,
        agreements: agreements.length,
        projects: projects.length
      }
    };
    if (new TextEncoder().encode(JSON.stringify(responseData)).byteLength > 2 * 1024 * 1024) {
      return errorResponse("The sales-handoff workspace exceeds the safe response size and requires paginated retrieval.", 422);
    }
    return jsonResponse(responseData);
  }

  async function listQuoteItems(url, pathname) {
    const match = pathname.match(/^\/api\/admin\/quotes\/([0-9a-f-]+)\/items$/i);
    const quoteId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!quoteId) {
      return errorResponse("A valid quotation is required.", 400);
    }
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The quote-items route does not accept query parameters.", 400);
    }

    const result = await fixedCommercialRows(
      "/rest/v1/quote_items?select=service_name_snapshot,description,quantity,billing_interval,position&quote_id=eq." +
        quoteId + "&order=position.asc&limit=101",
      "The quotation's saved service line items could not be loaded."
    );
    if (!result.ok) return result.response;
    if (result.rows.length > 100) {
      return errorResponse("This quotation has too many service line items for the fixed read limit.", 422);
    }

    const items = [];
    const positions = new Set();
    for (const row of result.rows) {
      if (
        !row ||
        typeof row !== "object" ||
        typeof row.service_name_snapshot !== "string" ||
        !row.service_name_snapshot.trim() ||
        row.service_name_snapshot.length > 240 ||
        typeof row.description !== "string" ||
        row.description.length > 12000 ||
        !Number.isFinite(Number(row.quantity)) ||
        Number(row.quantity) <= 0 ||
        typeof row.billing_interval !== "string" ||
        row.billing_interval.length > 80 ||
        !Number.isInteger(Number(row.position)) ||
        Number(row.position) < 0 ||
        Number(row.position) > 10000
      ) {
        return errorResponse("A quotation line-item record is invalid.", 502);
      }
      const position = Number(row.position);
      if (positions.has(position)) {
        return errorResponse("The quotation line-item response contains duplicate positions.", 502);
      }
      positions.add(position);
      items.push({
        service_name_snapshot: row.service_name_snapshot,
        description: row.description,
        quantity: Number(row.quantity),
        billing_interval: row.billing_interval,
        position
      });
    }

    const responseData = { ok: true, quote_id: quoteId, items };
    if (new TextEncoder().encode(JSON.stringify(responseData)).byteLength > 512 * 1024) {
      return errorResponse("The quotation line-item response exceeds the safe read size.", 422);
    }
    return jsonResponse(responseData);
  }

  async function leadConsentFailure(result, fallback) {
    if (result.status === 401) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", 401);
    }

    const message = typeof result.data?.message === "string"
      ? result.data.message.trim().slice(0, 300)
      : typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";

    if (result.status === 403) {
      return errorResponse(message || "Active administrator permission is required for this lead-consent operation.", 403);
    }
    if (result.status === 400 || result.status === 409) {
      return errorResponse(message || fallback, result.status);
    }
    if (result.status === 404) {
      return errorResponse(message || "The Standard Lead record could not be found.", 404);
    }
    return errorResponse(fallback, 503);
  }

  async function listLeadEmailConsent(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The lead-consent queue does not accept query parameters.", 400);
    }

    const path =
      "/rest/v1/leads?select=id,business_name,contact_name,email,phone,email_consent_required,email_consent_status,email_consent_requested_at,email_consent_granted_at,email_consent_channel" +
      "&email_consent_required=eq.true&order=business_name.asc&limit=100";
    const result = await upstream(path, {
      method: "GET",
      accessToken: currentSession.accessToken
    });

    if (!result.ok) {
      return await leadConsentFailure(result, "The lead email-consent queue could not be loaded.");
    }
    if (!Array.isArray(result.data) || result.data.length > 100) {
      return errorResponse("The lead email-consent queue response was invalid.", 502);
    }

    const allowedStatuses = new Set([
      "not_requested",
      "sending",
      "requested",
      "granted",
      "declined",
      "revoked"
    ]);
    const leads = [];
    for (const row of result.data) {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        typeof row.business_name !== "string" ||
        !row.business_name.trim() ||
        row.email_consent_required !== true ||
        !allowedStatuses.has(row.email_consent_status)
      ) {
        return errorResponse("The lead email-consent queue contains an invalid record.", 502);
      }

      const email = typeof row.email === "string" && row.email.length <= 320 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email.trim())
        ? row.email.trim()
        : null;

      leads.push({
        id: row.id,
        business_name: row.business_name.trim(),
        contact_name: typeof row.contact_name === "string" ? row.contact_name.trim().slice(0, 200) : null,
        email,
        phone: typeof row.phone === "string" ? row.phone.trim().slice(0, 80) : null,
        email_consent_required: true,
        email_consent_status: row.email_consent_status,
        email_consent_requested_at: typeof row.email_consent_requested_at === "string"
          ? row.email_consent_requested_at
          : null,
        email_consent_granted_at: typeof row.email_consent_granted_at === "string"
          ? row.email_consent_granted_at
          : null,
        email_consent_channel: typeof row.email_consent_channel === "string"
          ? row.email_consent_channel.trim().slice(0, 80)
          : null
      });
    }

    return jsonResponse({ ok: true, leads, count: leads.length });
  }

  async function recordLeadEmailConsent(request, pathname) {
    const match = pathname.match(/^\/api\/admin\/leads\/([0-9a-f-]+)\/email-consent$/i);
    const leadId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!leadId) {
      return errorResponse("A valid Standard Lead record is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedKeys = new Set([
      "decision",
      "response_name",
      "response_role",
      "evidence"
    ]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return errorResponse("The lead-consent request contains unsupported fields.", 400);
    }

    const decision = typeof body.decision === "string" ? body.decision : "";
    const responseName = body.response_name === null || body.response_name === undefined
      ? ""
      : typeof body.response_name === "string"
        ? body.response_name.trim()
        : null;
    const responseRole = body.response_role === null || body.response_role === undefined
      ? ""
      : typeof body.response_role === "string"
        ? body.response_role.trim()
        : null;
    const evidence = typeof body.evidence === "string" ? body.evidence.trim() : "";

    const affirmativeConsentEvidence =
      /\b(yes|consent|agree|approve|opt[ -]?in)\b/i.test(evidence) &&
      /\b(email|marketing)\b/i.test(evidence);

    if (
      !["grant", "decline", "revoke"].includes(decision) ||
      responseName === null ||
      responseRole === null ||
      Array.from(evidence).length < 8 ||
      Array.from(evidence).length > 8000 ||
      (responseName !== "" && Array.from(responseName).length > 200) ||
      (responseRole !== "" && Array.from(responseRole).length > 200) ||
      (decision === "grant" && (!responseName || !responseRole || !affirmativeConsentEvidence))
    ) {
      return errorResponse("Check the consent decision, required responder details and evidence (8–8,000 characters).", 400);
    }

    const result = await upstream("/rest/v1/rpc/record_swayphics_lead_email_consent", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_lead_id: leadId,
        p_decision: decision,
        p_response_name: responseName || null,
        p_response_role: responseRole || null,
        p_evidence: evidence
      }
    });

    if (!result.ok) {
      return await leadConsentFailure(
        result,
        "The consent response could not be confirmed. Refresh the lead-consent record before retrying."
      );
    }

    const expectedStatus = decision === "grant"
      ? "granted"
      : decision === "decline"
        ? "declined"
        : "revoked";
    const data = result.data;
    if (
      !data ||
      typeof data !== "object" ||
      data.success !== true ||
      String(data.lead_id || "").toLowerCase() !== leadId ||
      data.email_consent_status !== expectedStatus ||
      typeof data.recorded_at !== "string" ||
      !Number.isFinite(Date.parse(data.recorded_at))
    ) {
      return errorResponse(
        "The consent RPC result could not be verified. Refresh the lead-consent record before retrying.",
        502
      );
    }

    return jsonResponse({
      ok: true,
      lead_id: leadId,
      email_consent_status: expectedStatus,
      recorded_at: data.recorded_at
    });
  }

  function readReconciliationOffset(url, key) {
    const values = url.searchParams.getAll(key);
    if (values.length === 0) return 0;
    if (values.length !== 1 || !/^\d{1,6}$/.test(values[0])) return null;

    const parsed = Number(values[0]);
    return Number.isSafeInteger(parsed) && parsed >= 0 && parsed <= 100000
      ? parsed
      : null;
  }

  async function listPaymentReconciliation(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The reconciliation overview does not accept query parameters.", 400);
    }

    const result = await getReconciliationPayload(
      { limit: 100 },
      "Yoco test reconciliation data could not be loaded."
    );
    if (!result.ok) return result.response;

    const requiredCollections = [
      "attempts",
      "open_cases",
      "evidence",
      "case_actions",
      "refunds",
      "attempts_needing_attention",
      "webhook_events_needing_attention",
      "operational_alerts"
    ];
    if (!requiredCollections.every((key) => Array.isArray(result.data[key]))) {
      return errorResponse("Yoco test reconciliation data is incomplete.", 502);
    }
    if (!result.data.open_cases.every((row) =>
      row && typeof row.id === "string" && UUID_PATTERN.test(row.id) &&
      typeof row.status === "string"
    )) {
      return errorResponse("The reconciliation case list contains an invalid record.", 502);
    }
    if (
      !result.data.operational_summary ||
      typeof result.data.operational_summary !== "object" ||
      Array.isArray(result.data.operational_summary) ||
      !result.data.history_page ||
      typeof result.data.history_page !== "object"
    ) {
      return errorResponse("Yoco test reconciliation metadata is incomplete.", 502);
    }

    return jsonResponse({
      ok: true,
      mode: "read_only_manual_reconciliation",
      environment: "test",
      generated_at: typeof result.data.generated_at === "string" ? result.data.generated_at : null,
      monitoring_thresholds: result.data.monitoring_thresholds || {},
      operational_summary: result.data.operational_summary,
      operational_alerts: result.data.operational_alerts,
      attempts: result.data.attempts,
      open_cases: result.data.open_cases,
      evidence: result.data.evidence,
      case_actions: result.data.case_actions,
      refunds: result.data.refunds,
      attempts_needing_attention: result.data.attempts_needing_attention,
      webhook_events_needing_attention: result.data.webhook_events_needing_attention,
      history_page: result.data.history_page,
      actions_taken: []
    });
  }

  async function getPaymentReconciliationHistory(url, pathname) {
    const match = pathname.match(
      /^\/api\/admin\/payment-reconciliation\/cases\/([0-9a-f-]+)\/history$/i
    );
    const caseId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!caseId) {
      return errorResponse("A valid reconciliation case is required.", 400);
    }

    const allowedQueryKeys = new Set(["evidence_offset", "action_offset"]);
    for (const key of url.searchParams.keys()) {
      if (!allowedQueryKeys.has(key) || url.searchParams.getAll(key).length !== 1) {
        return errorResponse("The reconciliation history query is invalid.", 400);
      }
    }

    const evidenceOffset = readReconciliationOffset(url, "evidence_offset");
    const actionOffset = readReconciliationOffset(url, "action_offset");
    if (evidenceOffset === null || actionOffset === null) {
      return errorResponse("History offsets must be whole numbers between 0 and 100000.", 400);
    }

    const result = await getReconciliationPayload({
      limit: 100,
      history_case_id: caseId,
      evidence_offset: evidenceOffset,
      action_offset: actionOffset
    }, "Yoco test reconciliation history could not be loaded.");
    if (!result.ok) return result.response;

    if (
      !Array.isArray(result.data.evidence) ||
      !Array.isArray(result.data.case_actions) ||
      !result.data.history_page ||
      result.data.history_page.case_id !== caseId
    ) {
      return errorResponse("The reconciliation history response could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      environment: "test",
      evidence: result.data.evidence,
      case_actions: result.data.case_actions,
      history_page: result.data.history_page
    });
  }

  function reconciliationCaseIdFromPath(pathname, operation) {
    const match = pathname.match(
      new RegExp("^/api/admin/payment-reconciliation/cases/([0-9a-f-]+)/" + operation + "$", "i")
    );
    const caseId = match && match[1] ? match[1] : "";
    return UUID_PATTERN.test(caseId) ? caseId.toLowerCase() : "";
  }

  async function reconciliationWriteFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }

    const message = typeof result.data?.message === "string"
      ? result.data.message.trim().slice(0, 300)
      : typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";

    if (result.status === 409 || result.data?.code === "40001") {
      return errorResponse(message || "This reconciliation case changed. Refresh the case and review its latest history.", 409);
    }

    if (result.status === 400) {
      return errorResponse(message || fallback, 400);
    }

    if (result.status === 404) {
      return errorResponse(message || "The reconciliation case could not be found.", 404);
    }

    return errorResponse(fallback, 503);
  }

  async function addPaymentReconciliationEvidence(request, pathname) {
    const caseId = reconciliationCaseIdFromPath(pathname, "evidence");
    if (!caseId) {
      return errorResponse("A valid reconciliation case is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedKeys = new Set(["evidence_type", "note", "reference"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return errorResponse("The evidence request contains unsupported fields.", 400);
    }

    const evidenceType = typeof body.evidence_type === "string" ? body.evidence_type : "";
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const reference = body.reference === null || body.reference === undefined
      ? ""
      : typeof body.reference === "string"
        ? body.reference.trim()
        : null;
    const allowedEvidenceTypes = new Set([
      "provider_dashboard",
      "bank_statement",
      "client_confirmation",
      "provider_support",
      "internal_review",
      "other"
    ]);

    if (
      !allowedEvidenceTypes.has(evidenceType) ||
      !note ||
      Array.from(note).length > 2000 ||
      reference === null ||
      (reference !== "" && Array.from(reference).length > 240)
    ) {
      return errorResponse("Check the evidence category, note and optional reference lengths.", 400);
    }

    const result = await upstream("/rest/v1/rpc/admin_add_payment_reconciliation_evidence", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_reconciliation_id: caseId,
        p_evidence_type: evidenceType,
        p_note: note,
        p_reference: reference || null
      }
    });

    if (!result.ok) {
      return reconciliationWriteFailure(
        result,
        "The evidence result could not be confirmed. Refresh the case history before retrying."
      );
    }

    const evidenceId = typeof result.data === "string" ? result.data : "";
    if (!UUID_PATTERN.test(evidenceId)) {
      return errorResponse("The evidence record response could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      reconciliation_id: caseId,
      evidence_id: evidenceId
    }, 201);
  }

  async function updatePaymentReconciliationStatus(request, pathname) {
    const caseId = reconciliationCaseIdFromPath(pathname, "status");
    if (!caseId) {
      return errorResponse("A valid reconciliation case is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedKeys = new Set([
      "status",
      "reason",
      "outcome",
      "related_payment_id",
      "related_refund_id",
      "expected_updated_at"
    ]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return errorResponse("The case action contains unsupported fields.", 400);
    }

    const nextStatus = typeof body.status === "string" ? body.status : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const outcome = body.outcome === null || body.outcome === undefined
      ? null
      : typeof body.outcome === "string"
        ? body.outcome
        : "";
    const paymentId = body.related_payment_id === null || body.related_payment_id === undefined
      ? null
      : typeof body.related_payment_id === "string"
        ? body.related_payment_id.toLowerCase()
        : "";
    const refundId = body.related_refund_id === null || body.related_refund_id === undefined
      ? null
      : typeof body.related_refund_id === "string"
        ? body.related_refund_id.toLowerCase()
        : "";
    const expectedUpdatedAt = typeof body.expected_updated_at === "string"
      ? body.expected_updated_at
      : "";
    const closing = nextStatus === "resolved" || nextStatus === "dismissed";
    const allowedStatuses = new Set(["open", "investigating", "resolved", "dismissed"]);
    const allowedOutcomes = new Set([
      "provider_state_confirmed",
      "duplicate_or_replay",
      "financial_correction_recorded",
      "no_financial_effect",
      "false_positive"
    ]);
    const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
    const validTimestamp = timestampPattern.test(expectedUpdatedAt) &&
      Number.isFinite(Date.parse(expectedUpdatedAt));
    const validPaymentId = paymentId === null || UUID_PATTERN.test(paymentId);
    const validRefundId = refundId === null || UUID_PATTERN.test(refundId);
    const financialCorrection = outcome === "financial_correction_recorded";

    if (
      !allowedStatuses.has(nextStatus) ||
      !reason ||
      Array.from(reason).length > 2000 ||
      (outcome !== null && !allowedOutcomes.has(outcome)) ||
      !validPaymentId ||
      !validRefundId ||
      !validTimestamp ||
      (closing && outcome === null) ||
      (!closing && (outcome !== null || paymentId !== null || refundId !== null)) ||
      (financialCorrection && paymentId === null && refundId === null) ||
      (!financialCorrection && (paymentId !== null || refundId !== null))
    ) {
      return errorResponse("Check the requested status, reason, outcome, financial references and expected case version.", 400);
    }

    const result = await upstream("/rest/v1/rpc/admin_set_payment_reconciliation_status_v2", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_reconciliation_id: caseId,
        p_new_status: nextStatus,
        p_reason: reason,
        p_outcome: outcome,
        p_related_payment_id: paymentId,
        p_related_refund_id: refundId,
        p_expected_updated_at: expectedUpdatedAt
      }
    });

    if (!result.ok) {
      return reconciliationWriteFailure(result, "The reconciliation case could not be updated.");
    }

    const outcomeData = result.data;
    if (
      !outcomeData ||
      typeof outcomeData !== "object" ||
      outcomeData.reconciliation_id !== caseId ||
      outcomeData.status !== nextStatus ||
      outcomeData.previous_status !== (nextStatus === "investigating" ? "open" : "investigating") ||
      (outcomeData.outcome ?? null) !== outcome
    ) {
      return errorResponse("The case action response could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      reconciliation_id: caseId,
      previous_status: outcomeData.previous_status,
      status: nextStatus,
      outcome
    });
  }

  async function requireSwayphicsOwner(operation = "bank-statement") {
    const result = await upstream("/rest/v1/rpc/is_swayphics_owner", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {}
    });

    if (!result.ok) {
      if (result.status === 401) {
        await clearSession();
        return errorResponse("Administrator access is no longer valid. Sign in again.", 401);
      }
      return errorResponse("Owner permissions could not be verified.", 503);
    }

    if (result.data !== true) {
      return errorResponse("This " + operation + " operation is restricted to the active Swayphics owner.", 403);
    }

    return null;
  }

  async function ownerPaymentFailure(result, fallback) {
    if (result.status === 401) {
      await clearSession();
      return errorResponse("Administrator access is no longer valid. Sign in again.", 401);
    }
    if (result.status === 403) {
      return errorResponse("This payment-maintenance operation requires active Swayphics owner access.", 403);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.message === "string"
        ? result.data.message.trim().slice(0, 300)
        : typeof result.data?.error === "string"
          ? result.data.error.trim().slice(0, 300)
          : "";
      return errorResponse(message || fallback, result.status);
    }
    return errorResponse(fallback, 503);
  }

  async function callOwnerPaymentRpc(name, body, fallback) {
    const result = await upstream("/rest/v1/rpc/" + name, {
      method: "POST",
      accessToken: currentSession.accessToken,
      body
    });
    if (!result.ok) {
      return {
        ok: false,
        response: await ownerPaymentFailure(result, fallback)
      };
    }
    return { ok: true, data: result.data };
  }

  async function listYocoTestPaymentCleanupCandidates() {
    const ownerDenied = await requireSwayphicsOwner("test-payment cleanup");
    if (ownerDenied) return ownerDenied;

    const result = await callOwnerPaymentRpc(
      "admin_list_yoco_test_payment_cleanup_candidates",
      {},
      "Verified Yoco test-payment cleanup candidates could not be loaded."
    );
    if (!result.ok) return result.response;

    if (result.data?.ok !== true || !Array.isArray(result.data.payments)) {
      return errorResponse("The Yoco test-payment candidate response could not be verified.", 502);
    }

    const payments = result.data.payments.flatMap((row) => {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.payment_id || "")) ||
        !UUID_PATTERN.test(String(row.invoice_id || ""))
      ) {
        return [];
      }
      const amount = Number(row.amount);
      return [{
        payment_id: String(row.payment_id).toLowerCase(),
        invoice_id: String(row.invoice_id).toLowerCase(),
        invoice_number: typeof row.invoice_number === "string" ? row.invoice_number : "",
        client_name: typeof row.client_name === "string" ? row.client_name : "",
        amount: Number.isFinite(amount) ? amount : null,
        currency: typeof row.currency === "string" ? row.currency : "",
        paid_at: typeof row.paid_at === "string" ? row.paid_at : null,
        receipt_number: typeof row.receipt_number === "string" ? row.receipt_number : ""
      }];
    });

    return jsonResponse({ ok: true, payments });
  }

  async function getManualTestEftVoidStatus() {
    const ownerDenied = await requireSwayphicsOwner("manual test-EFT void");
    if (ownerDenied) return ownerDenied;

    const result = await callOwnerPaymentRpc(
      "admin_get_manual_test_eft_void_status",
      {},
      "The specific manual test-EFT status could not be loaded."
    );
    if (!result.ok) return result.response;

    const row = result.data;
    if (
      !row ||
      typeof row !== "object" ||
      row.ok !== true ||
      String(row.payment_id || "").toLowerCase() !== MANUAL_TEST_EFT_PAYMENT_ID ||
      String(row.invoice_id || "").toLowerCase() !== MANUAL_TEST_EFT_INVOICE_ID ||
      row.invoice_number !== "SWY-2026-0010" ||
      row.receipt_number !== "SW-RCPT-2026-000001" ||
      String(row.bank_transfer_submission_id || "").toLowerCase() !== MANUAL_TEST_EFT_SUBMISSION_ID
    ) {
      return errorResponse("The R700 manual test-EFT status no longer matches its fixed reviewed transaction.", 409);
    }

    return jsonResponse({
      ok: true,
      payment_id: MANUAL_TEST_EFT_PAYMENT_ID,
      payment_status: row.payment_status,
      payment_provider: row.payment_provider ?? null,
      amount: Number(row.amount),
      currency: row.currency,
      method: row.method,
      reference: row.reference,
      invoice_id: MANUAL_TEST_EFT_INVOICE_ID,
      invoice_number: row.invoice_number,
      invoice_status: row.invoice_status,
      invoice_amount_paid: Number(row.invoice_amount_paid),
      invoice_amount_outstanding: Number(row.invoice_amount_outstanding),
      invoice_archived: row.invoice_archived === true,
      receipt_number: row.receipt_number,
      receipt_voided_at: row.receipt_voided_at ?? null,
      receipt_void_reason: row.receipt_void_reason ?? null,
      bank_transfer_submission_id: MANUAL_TEST_EFT_SUBMISSION_ID,
      bank_transfer_status: row.bank_transfer_status,
      bank_transfer_voided_at: row.bank_transfer_voided_at ?? null,
      bank_transfer_void_reason: row.bank_transfer_void_reason ?? null,
      audit_id: row.audit_id ?? null,
      audit_created_at: row.audit_created_at ?? null
    });
  }

  async function voidManualTestEft(request) {
    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    const body = parsed.value;
    if (
      Object.keys(body).some((key) => !["confirmation", "reason"].includes(key)) ||
      body.confirmation !== MANUAL_TEST_EFT_CONFIRMATION ||
      typeof body.reason !== "string" ||
      body.reason.trim().length < 10 ||
      body.reason.trim().length > 500
    ) {
      return errorResponse("The exact R700 test-EFT confirmation and a 10–500-character reason are required.", 400);
    }

    const ownerDenied = await requireSwayphicsOwner("manual test-EFT void");
    if (ownerDenied) return ownerDenied;

    const result = await callOwnerPaymentRpc(
      "admin_void_manual_test_eft",
      {
        p_payment_id: MANUAL_TEST_EFT_PAYMENT_ID,
        p_confirmation: MANUAL_TEST_EFT_CONFIRMATION,
        p_reason: body.reason.trim()
      },
      "The fixed R700 manual test-EFT could not be voided. Reload its owner-only status before retrying."
    );
    if (!result.ok) return result.response;

    const row = result.data;
    if (
      !row ||
      row.ok !== true ||
      String(row.payment_id || "").toLowerCase() !== MANUAL_TEST_EFT_PAYMENT_ID ||
      String(row.invoice_id || "").toLowerCase() !== MANUAL_TEST_EFT_INVOICE_ID ||
      String(row.bank_transfer_submission_id || "").toLowerCase() !== MANUAL_TEST_EFT_SUBMISSION_ID ||
      row.invoice_number !== "SWY-2026-0010" ||
      row.receipt_number !== "SW-RCPT-2026-000001" ||
      !UUID_PATTERN.test(String(row.audit_id || "")) ||
      Number(row.amount_voided) !== 700
    ) {
      return errorResponse("The fixed R700 test-EFT void response could not be verified. Refresh its owner-only status before retrying.", 502);
    }

    return jsonResponse({
      ok: true,
      payment_id: MANUAL_TEST_EFT_PAYMENT_ID,
      invoice_id: MANUAL_TEST_EFT_INVOICE_ID,
      invoice_number: "SWY-2026-0010",
      receipt_number: "SW-RCPT-2026-000001",
      bank_transfer_submission_id: MANUAL_TEST_EFT_SUBMISSION_ID,
      audit_id: row.audit_id,
      amount_voided: 700,
      message: typeof row.message === "string" ? row.message.slice(0, 500) : ""
    });
  }

  async function cleanupYocoTestPayment(request, pathname) {
    const match = pathname.match(
      /^\/api\/admin\/yoco-test-payments\/([0-9a-f-]+)\/cleanup$/i
    );
    const paymentId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!paymentId) return errorResponse("A valid Yoco test payment is required.", 400);

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    const body = parsed.value;
    const expectedConfirmation = "DELETE TEST PAYMENT " + paymentId;
    if (
      Object.keys(body).some((key) => !["confirmation", "reason"].includes(key)) ||
      body.confirmation !== expectedConfirmation ||
      typeof body.reason !== "string" ||
      body.reason.trim().length < 10 ||
      body.reason.trim().length > 500
    ) {
      return errorResponse("The exact payment-bound cleanup confirmation and a 10–500-character reason are required.", 400);
    }

    const ownerDenied = await requireSwayphicsOwner("Yoco test-payment cleanup");
    if (ownerDenied) return ownerDenied;

    const candidates = await callOwnerPaymentRpc(
      "admin_list_yoco_test_payment_cleanup_candidates",
      {},
      "Verified Yoco test-payment cleanup candidates could not be rechecked."
    );
    if (!candidates.ok) return candidates.response;
    const eligible = candidates.data?.ok === true &&
      Array.isArray(candidates.data.payments) &&
      candidates.data.payments.some((row) =>
        row && String(row.payment_id || "").toLowerCase() === paymentId
      );
    if (!eligible) {
      return errorResponse("This payment is no longer in the verified Yoco test cleanup candidate list. Refresh the list before continuing.", 409);
    }

    const result = await callOwnerPaymentRpc(
      "admin_cleanup_yoco_test_payment",
      {
        p_payment_id: paymentId,
        p_confirmation: expectedConfirmation,
        p_reason: body.reason.trim()
      },
      "The Yoco test payment could not be cleaned up. Refresh the candidate list before retrying."
    );
    if (!result.ok) return result.response;

    const row = result.data;
    if (
      !row ||
      row.ok !== true ||
      String(row.payment_id || "").toLowerCase() !== paymentId ||
      !UUID_PATTERN.test(String(row.payment_attempt_id || "")) ||
      !UUID_PATTERN.test(String(row.audit_id || "")) ||
      typeof row.receipt_number !== "string" ||
      !row.receipt_number
    ) {
      return errorResponse("The Yoco test cleanup response could not be verified. Refresh the candidate list before retrying.", 502);
    }

    return jsonResponse({
      ok: true,
      payment_id: paymentId,
      payment_attempt_id: row.payment_attempt_id,
      receipt_number: row.receipt_number,
      audit_id: row.audit_id,
      message: typeof row.message === "string" ? row.message.slice(0, 500) : ""
    });
  }

  function validBankStatementDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function shiftBankStatementDate(value, days) {
    const date = new Date(value + "T00:00:00.000Z");
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  }

  async function bankStatementFailure(result, fallback) {
    if (result.status === 401) {
      await clearSession();
      return errorResponse("Administrator access is no longer valid. Sign in again.", 401);
    }
    if (result.status === 403) {
      return errorResponse("The owner-only bank-statement permission was denied.", 403);
    }
    if (result.status === 404) {
      return errorResponse("The selected bank-statement record could not be found.", 404);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.message === "string"
        ? result.data.message.trim().slice(0, 300)
        : typeof result.data?.error === "string"
          ? result.data.error.trim().slice(0, 300)
          : "";
      return errorResponse(message || fallback, result.status);
    }
    return errorResponse(fallback, 503);
  }

  function bankStatementImportId(pathname, suffix = "") {
    const pattern = new RegExp(
      "^/api/admin/bank-statements/imports/([0-9a-f-]+)" + suffix + "$",
      "i"
    );
    const match = pathname.match(pattern);
    const id = match && match[1] ? match[1] : "";
    return UUID_PATTERN.test(id) ? id.toLowerCase() : "";
  }

  async function budgetReceiptFailure(result, fallback) {
    if (result.status === 401) {
      await clearSession();
      return errorResponse("Administrator access is no longer valid. Sign in again.", 401);
    }
    if (result.status === 403) {
      return errorResponse("This budget receipt operation requires active Swayphics owner access.", 403);
    }
    if (result.status === 404) {
      return errorResponse("The budget receipt or linked expense could not be found.", 404);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.message === "string"
        ? result.data.message.trim().slice(0, 300)
        : typeof result.data?.error === "string"
          ? result.data.error.trim().slice(0, 300)
          : "";
      return errorResponse(message || fallback, result.status);
    }
    return errorResponse(fallback, 503);
  }

  function safeBudgetReceiptStoragePath(storagePath, budgetEntryId) {
    if (
      typeof storagePath !== "string" ||
      storagePath.length < 1 ||
      storagePath.length > 500 ||
      typeof budgetEntryId !== "string" ||
      !UUID_PATTERN.test(budgetEntryId)
    ) {
      return false;
    }

    const parts = storagePath.split("/");
    if (
      parts.length !== 2 ||
      parts[0] !== budgetEntryId ||
      !parts[1] ||
      parts[1] === "." ||
      parts[1] === ".." ||
      !/^[A-Za-z0-9._-]{1,180}$/.test(parts[1]) ||
      /[\u0000-\u001f\u007f\\%?#]/.test(storagePath)
    ) {
      return false;
    }

    return true;
  }

  async function listBudgetExpensesAndReceipts(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The budget receipt list does not accept query parameters.", 400);
    }

    const ownerError = await requireSwayphicsOwner("budget receipts");
    if (ownerError) return ownerError;

    const [entriesResult, receiptsResult] = await Promise.all([
      upstream(
        "/rest/v1/budget_entries?select=id,description,category,amount,transaction_date,status,entry_type&entry_type=eq.expense&order=transaction_date.desc,created_at.desc&limit=201",
        { method: "GET", accessToken: currentSession.accessToken }
      ),
      upstream(
        "/rest/v1/budget_entry_receipts?select=id,budget_entry_id,original_filename,mime_type,size_bytes,uploaded_at&order=uploaded_at.desc&limit=1001",
        { method: "GET", accessToken: currentSession.accessToken }
      )
    ]);

    if (!entriesResult.ok) {
      return await budgetReceiptFailure(entriesResult, "Operating expenses could not be loaded.");
    }
    if (!receiptsResult.ok) {
      return await budgetReceiptFailure(receiptsResult, "Budget receipt records could not be loaded.");
    }
    if (!Array.isArray(entriesResult.data) || !Array.isArray(receiptsResult.data)) {
      return errorResponse("The budget receipt data response was invalid.", 502);
    }
    if (entriesResult.data.length > 200 || receiptsResult.data.length > 1000) {
      return errorResponse("The budget receipt list exceeds the supported page size. Narrow the ledger before retrying.", 422);
    }

    const entries = entriesResult.data.flatMap((row) => {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        row.entry_type !== "expense" ||
        !["posted", "void"].includes(row.status) ||
        typeof row.description !== "string" ||
        typeof row.category !== "string" ||
        !Number.isFinite(Number(row.amount)) ||
        Number(row.amount) <= 0 ||
        typeof row.transaction_date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.transaction_date)
      ) {
        return [];
      }

      return [{
        id: row.id,
        description: row.description,
        category: row.category,
        amount: Number(row.amount),
        transaction_date: row.transaction_date,
        status: row.status,
        entry_type: "expense"
      }];
    });

    const entryIds = new Set(entries.map((entry) => entry.id));
    const allowedMimeTypes = new Set([
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/webp"
    ]);
    const receipts = receiptsResult.data.flatMap((row) => {
      const sizeBytes = Number(row?.size_bytes);
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !UUID_PATTERN.test(String(row.budget_entry_id || "")) ||
        !entryIds.has(row.budget_entry_id) ||
        typeof row.original_filename !== "string" ||
        row.original_filename.trim().length < 1 ||
        row.original_filename.length > 255 ||
        !allowedMimeTypes.has(row.mime_type) ||
        !Number.isInteger(sizeBytes) ||
        sizeBytes < 1 ||
        sizeBytes > 10 * 1024 * 1024 ||
        typeof row.uploaded_at !== "string"
      ) {
        return [];
      }

      return [{
        id: row.id,
        budget_entry_id: row.budget_entry_id,
        original_filename: row.original_filename,
        mime_type: row.mime_type,
        size_bytes: sizeBytes,
        uploaded_at: row.uploaded_at
      }];
    });

    return jsonResponse({ ok: true, entries, receipts });
  }

  function budgetReceiptIdFromPath(pathname) {
    const match = pathname.match(
      /^\/api\/admin\/budget\/receipts\/([0-9a-f-]+)\/download$/i
    );
    const receiptId = match && match[1] ? match[1] : "";
    return UUID_PATTERN.test(receiptId) ? receiptId.toLowerCase() : "";
  }

  async function getBudgetReceiptDownloadUrl(pathname) {
    const receiptId = budgetReceiptIdFromPath(pathname);
    if (!receiptId) {
      return errorResponse("A valid budget receipt is required.", 400);
    }

    const ownerError = await requireSwayphicsOwner("budget receipt");
    if (ownerError) return ownerError;

    const receiptResult = await upstream(
      "/rest/v1/budget_entry_receipts?select=id,budget_entry_id,storage_path,original_filename,mime_type,size_bytes&id=eq." +
        encodeURIComponent(receiptId) +
        "&limit=1",
      { method: "GET", accessToken: currentSession.accessToken }
    );

    if (!receiptResult.ok) {
      return await budgetReceiptFailure(receiptResult, "The budget receipt could not be located.");
    }
    if (!Array.isArray(receiptResult.data)) {
      return errorResponse("The budget receipt lookup response was invalid.", 502);
    }
    if (receiptResult.data.length === 0) {
      return errorResponse("The budget receipt could not be found.", 404);
    }
    if (receiptResult.data.length !== 1) {
      return errorResponse("The budget receipt lookup returned an unexpected result.", 502);
    }

    const receipt = receiptResult.data[0];
    const budgetEntryId = typeof receipt?.budget_entry_id === "string"
      ? receipt.budget_entry_id.toLowerCase()
      : "";
    const storagePath = receipt?.storage_path;
    const allowedMimeTypes = new Set([
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/webp"
    ]);
    const sizeBytes = Number(receipt?.size_bytes);

    if (
      !UUID_PATTERN.test(String(receipt?.id || "")) ||
      receipt.id.toLowerCase() !== receiptId ||
      !UUID_PATTERN.test(budgetEntryId) ||
      !safeBudgetReceiptStoragePath(storagePath, budgetEntryId) ||
      typeof receipt.original_filename !== "string" ||
      receipt.original_filename.trim().length < 1 ||
      receipt.original_filename.length > 255 ||
      !allowedMimeTypes.has(receipt.mime_type) ||
      !Number.isInteger(sizeBytes) ||
      sizeBytes < 1 ||
      sizeBytes > 10 * 1024 * 1024
    ) {
      return errorResponse("The budget receipt metadata failed validation.", 409);
    }

    const entryResult = await upstream(
      "/rest/v1/budget_entries?select=id,entry_type,status&id=eq." +
        encodeURIComponent(budgetEntryId) +
        "&limit=1",
      { method: "GET", accessToken: currentSession.accessToken }
    );

    if (!entryResult.ok) {
      return await budgetReceiptFailure(entryResult, "The linked budget expense could not be verified.");
    }
    if (
      !Array.isArray(entryResult.data) ||
      entryResult.data.length !== 1 ||
      entryResult.data[0]?.id !== budgetEntryId ||
      entryResult.data[0]?.entry_type !== "expense" ||
      !["posted", "void"].includes(entryResult.data[0]?.status)
    ) {
      return errorResponse("The budget receipt is not linked to a valid expense entry.", 409);
    }

    const encodedStoragePath = storagePath.split("/").map(encodeURIComponent).join("/");
    const signedResult = await upstream(
      "/storage/v1/object/sign/swayphics-budget-receipts/" + encodedStoragePath,
      {
        method: "POST",
        accessToken: currentSession.accessToken,
        body: { expiresIn: 120 }
      }
    );

    if (!signedResult.ok) {
      return await budgetReceiptFailure(signedResult, "A secure budget receipt link could not be created.");
    }

    const rawSignedUrl = typeof signedResult.data?.signedURL === "string"
      ? signedResult.data.signedURL
      : typeof signedResult.data?.signedUrl === "string"
        ? signedResult.data.signedUrl
        : "";

    let signedUrl;
    try {
      if (!rawSignedUrl) throw new Error("Missing signed URL.");
      let candidate = rawSignedUrl;
      if (!/^https?:\/\//i.test(candidate)) {
        if (candidate.startsWith("/object/")) {
          candidate = "/storage/v1" + candidate;
        } else if (!candidate.startsWith("/storage/v1/")) {
          throw new Error("Unexpected signed URL path.");
        }
      }
      signedUrl = new URL(candidate, config.baseUrl);
      const base = new URL(config.baseUrl);
      const expectedPrefix = "/storage/v1/object/sign/swayphics-budget-receipts/";
      const encodedObjectPath = signedUrl.pathname.startsWith(expectedPrefix)
        ? signedUrl.pathname.slice(expectedPrefix.length)
        : "";
      const decodedObjectPath = decodeURIComponent(encodedObjectPath);

      if (
        signedUrl.protocol !== "https:" ||
        signedUrl.origin !== base.origin ||
        signedUrl.username ||
        signedUrl.password ||
        signedUrl.hash ||
        !encodedObjectPath ||
        decodedObjectPath !== storagePath ||
        !signedUrl.search
      ) {
        throw new Error("The signed URL does not match the requested private object.");
      }
    } catch {
      return errorResponse("The budget receipt link could not be verified.", 502);
    }

    return jsonResponse({
      ok: true,
      signed_url: signedUrl.toString(),
      original_filename: receipt.original_filename,
      mime_type: receipt.mime_type,
      size_bytes: sizeBytes,
      expires_in: 120
    });
  }

  async function listBankStatementImports(url) {
    if ([...url.searchParams.keys()].length > 0) {
      return errorResponse("The bank-statement list does not accept query parameters.", 400);
    }

    const ownerError = await requireSwayphicsOwner();
    if (ownerError) return ownerError;

    const result = await upstream(
      "/rest/v1/bank_statement_imports?select=id,account_label,source_file_name,period_start,period_end,row_count,status,imported_at&order=imported_at.desc&limit=50",
      {
        method: "GET",
        accessToken: currentSession.accessToken
      }
    );

    if (!result.ok) {
      return await bankStatementFailure(result, "Saved bank statements could not be loaded.");
    }
    if (!Array.isArray(result.data)) {
      return errorResponse("The saved bank-statement list response was invalid.", 502);
    }

    const imports = result.data.flatMap((row) => {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        typeof row.account_label !== "string" ||
        typeof row.source_file_name !== "string" ||
        !validBankStatementDate(row.period_start) ||
        !validBankStatementDate(row.period_end) ||
        !Number.isInteger(Number(row.row_count)) ||
        Number(row.row_count) < 0 ||
        !["imported", "reviewed", "archived"].includes(row.status)
      ) {
        return [];
      }
      return [{
        id: row.id,
        account_label: row.account_label,
        source_file_name: row.source_file_name,
        period_start: row.period_start,
        period_end: row.period_end,
        row_count: Number(row.row_count),
        status: row.status,
        imported_at: typeof row.imported_at === "string" ? row.imported_at : null
      }];
    });

    return jsonResponse({ imports });
  }

  async function getBankStatementImport(url, pathname) {
    const importId = bankStatementImportId(pathname);
    if (!importId) {
      return errorResponse("A valid bank-statement import is required.", 400);
    }

    for (const key of url.searchParams.keys()) {
      if (key !== "offset" || url.searchParams.getAll(key).length !== 1) {
        return errorResponse("The bank-statement line page query is invalid.", 400);
      }
    }

    const offsetValues = url.searchParams.getAll("offset");
    let offset = 0;
    if (offsetValues.length) {
      if (!/^\d{1,5}$/.test(offsetValues[0])) {
        return errorResponse("The line offset must be a whole number between 0 and 10000.", 400);
      }
      offset = Number(offsetValues[0]);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) {
        return errorResponse("The line offset must be a whole number between 0 and 10000.", 400);
      }
    }

    const ownerError = await requireSwayphicsOwner();
    if (ownerError) return ownerError;

    const encodedId = encodeURIComponent(importId);
    const [importResult, lineResult] = await Promise.all([
      upstream(
        "/rest/v1/bank_statement_imports?select=id,account_label,period_start,period_end,row_count,status,imported_at&id=eq." + encodedId + "&limit=1",
        { method: "GET", accessToken: currentSession.accessToken }
      ),
      upstream(
        "/rest/v1/bank_statement_lines?select=id,row_number,transaction_date,description,bank_reference,amount,match_status,matched_source_type,matched_source_id,ignore_reason&import_id=eq." + encodedId + "&order=row_number.asc&limit=101&offset=" + offset,
        { method: "GET", accessToken: currentSession.accessToken }
      )
    ]);

    if (!importResult.ok) {
      return await bankStatementFailure(importResult, "The saved bank statement could not be loaded.");
    }
    if (!lineResult.ok) {
      return await bankStatementFailure(lineResult, "Statement transaction rows could not be loaded.");
    }

    const record = Array.isArray(importResult.data) ? importResult.data[0] : null;
    if (!record || record.id !== importId) {
      return errorResponse("The selected bank-statement import could not be found.", 404);
    }
    if (!Array.isArray(lineResult.data)) {
      return errorResponse("The statement line response was invalid.", 502);
    }

    const lines = lineResult.data.flatMap((row) => {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !Number.isInteger(Number(row.row_number)) ||
        !validBankStatementDate(row.transaction_date) ||
        typeof row.description !== "string" ||
        !Number.isFinite(Number(row.amount)) ||
        !["unmatched", "matched", "ignored"].includes(row.match_status)
      ) {
        return [];
      }
      return [{
        id: row.id,
        row_number: Number(row.row_number),
        transaction_date: row.transaction_date,
        description: row.description,
        bank_reference: typeof row.bank_reference === "string" ? row.bank_reference : null,
        amount: Number(row.amount),
        match_status: row.match_status,
        matched_source_type: typeof row.matched_source_type === "string" ? row.matched_source_type : null,
        matched_source_id: typeof row.matched_source_id === "string" ? row.matched_source_id : null,
        ignore_reason: typeof row.ignore_reason === "string" ? row.ignore_reason : null
      }];
    });

    const hasMore = lines.length > 100;
    return jsonResponse({
      import: {
        id: record.id,
        account_label: record.account_label,
        period_start: record.period_start,
        period_end: record.period_end,
        row_count: Number(record.row_count),
        status: record.status,
        imported_at: record.imported_at || null
      },
      lines: lines.slice(0, 100),
      offset,
      has_more: hasMore
    });
  }

  async function getBankStatementReviewPool(url, pathname) {
    const importId = bankStatementImportId(pathname, "/review-pool");
    if (!importId || [...url.searchParams.keys()].length > 0) {
      return errorResponse("The bank-statement review-pool request is invalid.", 400);
    }

    const ownerError = await requireSwayphicsOwner();
    if (ownerError) return ownerError;

    const recordResult = await upstream(
      "/rest/v1/bank_statement_imports?select=id,period_start,period_end&id=eq." + encodeURIComponent(importId) + "&limit=1",
      { method: "GET", accessToken: currentSession.accessToken }
    );
    if (!recordResult.ok) {
      return await bankStatementFailure(recordResult, "The selected bank statement could not be loaded.");
    }
    const record = Array.isArray(recordResult.data) ? recordResult.data[0] : null;
    if (!record || record.id !== importId ||
        !validBankStatementDate(record.period_start) ||
        !validBankStatementDate(record.period_end)) {
      return errorResponse("The selected bank-statement period could not be verified.", 404);
    }

    const start = shiftBankStatementDate(record.period_start, -7);
    const end = shiftBankStatementDate(record.period_end, 7);
    const paymentPath =
      "/rest/v1/payments?select=id,amount,paid_at,reference,method,invoice:invoices(invoice_number)" +
      "&status=eq.paid&provider=is.null&method=eq.EFT&currency=eq.ZAR" +
      "&paid_at=gte." + start + "&paid_at=lt." + shiftBankStatementDate(end, 1) + "&limit=1000";
    const budgetPath =
      "/rest/v1/budget_entries?select=id,amount,transaction_date,entry_type,category,description,counterparty,reference,payment_method" +
      "&status=eq.posted&currency=eq.ZAR&transaction_date=gte." + start +
      "&transaction_date=lte." + end + "&limit=1000";
    const usedPath =
      "/rest/v1/bank_statement_lines?select=matched_source_type,matched_source_id&match_status=eq.matched&limit=10000";

    const [paymentsResult, entriesResult, usedResult] = await Promise.all([
      upstream(paymentPath, { method: "GET", accessToken: currentSession.accessToken }),
      upstream(budgetPath, { method: "GET", accessToken: currentSession.accessToken }),
      upstream(usedPath, { method: "GET", accessToken: currentSession.accessToken })
    ]);

    for (const result of [paymentsResult, entriesResult, usedResult]) {
      if (!result.ok) {
        return await bankStatementFailure(result, "Eligible bank-matching records could not be loaded.");
      }
      if (!Array.isArray(result.data)) {
        return errorResponse("The bank-matching candidate response was invalid.", 502);
      }
    }

    return jsonResponse({
      payments: paymentsResult.data.flatMap((row) => {
        if (!UUID_PATTERN.test(String(row?.id || "")) ||
            !Number.isFinite(Number(row.amount)) ||
            typeof row.paid_at !== "string") return [];
        const invoice = row.invoice && typeof row.invoice === "object" ? row.invoice : {};
        return [{
          id: row.id,
          amount: Number(row.amount),
          paid_at: row.paid_at,
          reference: typeof row.reference === "string" ? row.reference : null,
          method: typeof row.method === "string" ? row.method : null,
          invoice: { invoice_number: typeof invoice.invoice_number === "string" ? invoice.invoice_number : null }
        }];
      }),
      entries: entriesResult.data.flatMap((row) => {
        if (!UUID_PATTERN.test(String(row?.id || "")) ||
            !Number.isFinite(Number(row.amount)) ||
            !validBankStatementDate(row.transaction_date)) return [];
        return [{
          id: row.id,
          amount: Number(row.amount),
          transaction_date: row.transaction_date,
          entry_type: typeof row.entry_type === "string" ? row.entry_type : null,
          category: typeof row.category === "string" ? row.category : null,
          description: typeof row.description === "string" ? row.description : null,
          counterparty: typeof row.counterparty === "string" ? row.counterparty : null,
          reference: typeof row.reference === "string" ? row.reference : null,
          payment_method: typeof row.payment_method === "string" ? row.payment_method : null
        }];
      }),
      used: usedResult.data.flatMap((row) => {
        if (!["payment", "budget_entry"].includes(row?.matched_source_type) ||
            !UUID_PATTERN.test(String(row?.matched_source_id || ""))) return [];
        return [{
          source_type: row.matched_source_type,
          source_id: row.matched_source_id
        }];
      })
    });
  }

  async function importBankStatement(request) {
    const ownerError = await requireSwayphicsOwner();
    if (ownerError) return ownerError;

    const parsed = await readJsonBody(request, MAX_BANK_STATEMENT_IMPORT_BODY_BYTES);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413
          ? "The bank-statement import request exceeds the 12 MiB limit."
          : "The bank-statement import body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedKeys = new Set([
      "account_label",
      "source_file_name",
      "source_file_sha256",
      "period_start",
      "period_end",
      "rows"
    ]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return errorResponse("The bank-statement import contains unsupported fields.", 400);
    }

    const accountLabel = typeof body.account_label === "string" ? body.account_label.trim() : "";
    const fileName = typeof body.source_file_name === "string" ? body.source_file_name.trim() : "";
    const fileHash = typeof body.source_file_sha256 === "string" ? body.source_file_sha256 : "";
    const periodStart = body.period_start;
    const periodEnd = body.period_end;
    const rows = body.rows;

    if (
      accountLabel.length < 1 || accountLabel.length > 100 ||
      fileName.length < 1 || fileName.length > 240 ||
      !/^[a-f0-9]{64}$/.test(fileHash) ||
      !validBankStatementDate(periodStart) ||
      !validBankStatementDate(periodEnd) ||
      periodEnd < periodStart ||
      !Array.isArray(rows) ||
      rows.length < 1 ||
      rows.length > 10000
    ) {
      return errorResponse("Check the account label, file details, statement period and 1–10,000 transaction rows.", 400);
    }

    const rowNumbers = new Set();
    const validatedRows = [];
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        return errorResponse("Each statement row must be an object.", 400);
      }
      const rowKeys = new Set([
        "row_number",
        "transaction_date",
        "description",
        "bank_reference",
        "amount",
        "line_fingerprint"
      ]);
      if (Object.keys(row).some((key) => !rowKeys.has(key))) {
        return errorResponse("A statement row contains unsupported fields.", 400);
      }
      const rowNumber = Number(row.row_number);
      const date = row.transaction_date;
      const description = typeof row.description === "string" ? row.description.trim() : "";
      const bankReference = row.bank_reference === null || row.bank_reference === undefined
        ? ""
        : typeof row.bank_reference === "string"
          ? row.bank_reference.trim()
          : null;
      const amountText = typeof row.amount === "string" || typeof row.amount === "number"
        ? String(row.amount).trim()
        : "";
      const amount = Number(amountText);
      const fingerprint = typeof row.line_fingerprint === "string" ? row.line_fingerprint : "";

      if (
        !Number.isInteger(rowNumber) || rowNumber < 1 || rowNumber > 10001 ||
        rowNumbers.has(rowNumber) ||
        !validBankStatementDate(date) ||
        !description || Array.from(description).length > 500 ||
        bankReference === null || Array.from(bankReference).length > 240 ||
        !/^-?(?:0|[1-9]\d{0,9})(?:\.\d{1,2})?$/.test(amountText) ||
        !Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 9999999999.99 ||
        !/^[a-f0-9]{64}$/.test(fingerprint)
      ) {
        return errorResponse("A transaction row has an invalid row number, date, description, reference, amount or fingerprint.", 400);
      }

      rowNumbers.add(rowNumber);
      validatedRows.push({
        row_number: rowNumber,
        transaction_date: date,
        description,
        bank_reference: bankReference,
        amount: amountText,
        line_fingerprint: fingerprint
      });
    }

    const result = await upstream("/rest/v1/rpc/import_bank_statement", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_account_label: accountLabel,
        p_source_file_name: fileName,
        p_source_file_sha256: fileHash,
        p_period_start: periodStart,
        p_period_end: periodEnd,
        p_rows: validatedRows
      }
    });

    if (!result.ok) {
      if (result.status === 401) {
        await clearSession();
        return errorResponse("Administrator access is no longer valid. Sign in again.", 401);
      }
      if (result.status === 403) {
        return errorResponse("The owner-only bank-statement import permission was denied.", 403);
      }
      if (result.status === 400 || result.status === 409) {
        const message = typeof result.data?.message === "string"
          ? result.data.message.trim().slice(0, 300)
          : typeof result.data?.error === "string"
            ? result.data.error.trim().slice(0, 300)
            : "";
        return errorResponse(message || "The statement import was rejected. Refresh the saved statements list before retrying.", result.status);
      }
      return errorResponse("The statement import result could not be confirmed. Refresh the saved statements list before retrying.", 503);
    }

    const importId = String(result.data?.import_id || "");
    if (
      result.data?.ok !== true ||
      !UUID_PATTERN.test(importId) ||
      Number(result.data.row_count) !== validatedRows.length
    ) {
      return errorResponse("The statement import response could not be verified. Refresh the saved statements list before retrying.", 502);
    }

    return jsonResponse({
      ok: true,
      import_id: importId,
      row_count: validatedRows.length
    }, 201);
  }

  async function reviewBankStatementLine(request, pathname) {
    const lineMatch = pathname.match(
      /^\/api\/admin\/bank-statements\/lines\/([0-9a-f-]+)\/review$/i
    );
    const lineId = lineMatch && UUID_PATTERN.test(lineMatch[1])
      ? lineMatch[1].toLowerCase()
      : "";
    if (!lineId) {
      return errorResponse("A valid bank-statement line is required.", 400);
    }

    const ownerError = await requireSwayphicsOwner();
    if (ownerError) return ownerError;

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }

    const body = parsed.value;
    const allowedKeys = new Set(["decision", "source_type", "source_id", "ignore_reason"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return errorResponse("The line-review decision contains unsupported fields.", 400);
    }

    const decision = typeof body.decision === "string" ? body.decision : "";
    const sourceType = body.source_type === null || body.source_type === undefined
      ? null
      : typeof body.source_type === "string"
        ? body.source_type
        : "";
    const sourceId = body.source_id === null || body.source_id === undefined
      ? null
      : typeof body.source_id === "string"
        ? body.source_id.toLowerCase()
        : "";
    const ignoreReason = body.ignore_reason === null || body.ignore_reason === undefined
      ? null
      : typeof body.ignore_reason === "string"
        ? body.ignore_reason.trim()
        : "";

    if (
      decision === "ignored"
        ? sourceType !== null || sourceId !== null ||
          typeof ignoreReason !== "string" || !ignoreReason ||
          Array.from(ignoreReason).length > 1000
        : decision === "matched"
          ? !["payment", "budget_entry"].includes(sourceType) ||
            !UUID_PATTERN.test(String(sourceId || "")) ||
            ignoreReason !== null
          : true
    ) {
      return errorResponse("Check the match/ignore decision, source reference and required reason.", 400);
    }

    const result = await upstream("/rest/v1/rpc/review_bank_statement_line", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        p_line_id: lineId,
        p_decision: decision,
        p_source_type: sourceType,
        p_source_id: sourceId,
        p_ignore_reason: ignoreReason
      }
    });

    if (!result.ok) {
      return await bankStatementFailure(
        result,
        "The bank-statement review decision could not be recorded. Refresh this line before retrying."
      );
    }

    if (
      result.data?.ok !== true ||
      result.data.line_id !== lineId ||
      result.data.decision !== decision ||
      (decision === "matched" &&
        (result.data.source_type !== sourceType || result.data.source_id !== sourceId))
    ) {
      return errorResponse("The bank-statement review response could not be verified. Refresh this line before retrying.", 502);
    }

    return jsonResponse({
      ok: true,
      line_id: lineId,
      decision,
      source_type: decision === "matched" ? sourceType : null,
      source_id: decision === "matched" ? sourceId : null
    });
  }

  async function paymentReceiptFailure(result, fallback) {
    if (result.status === 401 || result.status === 403) {
      await clearSession();
      return invalidAdminSessionResponse("Administrator access is no longer valid. Sign in again.", result.status);
    }
    if (result.status === 400 || result.status === 409) {
      const message = typeof result.data?.error === "string"
        ? result.data.error.trim().slice(0, 300)
        : "";
      return errorResponse(message || fallback, result.status);
    }
    if (result.status === 404) {
      return errorResponse("The payment receipt could not be found.", 404);
    }
    return errorResponse(fallback, 503);
  }

  async function listPaymentReceipts() {
    const result = await upstream("/functions/v1/deliver-payment-receipt", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: { action: "list" }
    });

    if (!result.ok) {
      return paymentReceiptFailure(result, "Payment receipts could not be loaded.");
    }
    if (result.data?.ok !== true || !Array.isArray(result.data.receipts)) {
      return errorResponse("Payment receipts could not be loaded.", 503);
    }

    const receipts = result.data.receipts.flatMap((row) => {
      if (
        !row ||
        typeof row !== "object" ||
        !UUID_PATTERN.test(String(row.id || "")) ||
        !UUID_PATTERN.test(String(row.payment_id || ""))
      ) {
        return [];
      }

      const client = row.client && typeof row.client === "object" ? row.client : {};
      const delivery = row.delivery && typeof row.delivery === "object"
        ? row.delivery
        : {};
      const deliveryStatus = ["pending", "sending", "sent", "failed"].includes(delivery.status)
        ? delivery.status
        : "pending";
      const providerStatus = [
        "unknown", "delivered", "delayed", "bounced", "complained"
      ].includes(delivery.provider_delivery_status)
        ? delivery.provider_delivery_status
        : "unknown";

      return [{
        id: row.id,
        payment_id: row.payment_id,
        receipt_number: typeof row.receipt_number === "string" ? row.receipt_number : "",
        issued_at: typeof row.issued_at === "string" ? row.issued_at : null,
        voided_at: typeof row.voided_at === "string" ? row.voided_at : null,
        void_reason: typeof row.void_reason === "string" ? row.void_reason.slice(0, 500) : null,
        payment_status: typeof row.payment_status === "string" ? row.payment_status : null,
        amount: row.amount === null || row.amount === undefined || !Number.isFinite(Number(row.amount))
          ? null
          : Number(row.amount),
        currency: typeof row.currency === "string" ? row.currency : "ZAR",
        method: typeof row.method === "string" ? row.method : null,
        client: {
          business_name: typeof client.business_name === "string" ? client.business_name : null,
          contact_name: typeof client.contact_name === "string" ? client.contact_name : null,
          email: typeof client.email === "string" ? client.email : null
        },
        delivery: {
          status: deliveryStatus,
          recipient_email: typeof delivery.recipient_email === "string" ? delivery.recipient_email : null,
          attempt_count: Number.isFinite(Number(delivery.attempt_count))
            ? Number(delivery.attempt_count)
            : 0,
          last_attempt_at: typeof delivery.last_attempt_at === "string" ? delivery.last_attempt_at : null,
          sent_at: typeof delivery.sent_at === "string" ? delivery.sent_at : null,
          last_error: typeof delivery.last_error === "string" ? delivery.last_error.slice(0, 1000) : null,
          provider_delivery_status: providerStatus,
          provider_delivered_at: typeof delivery.provider_delivered_at === "string"
            ? delivery.provider_delivered_at
            : null
        }
      }];
    });

    return jsonResponse({ ok: true, receipts });
  }

  async function sendPaymentReceipt(request, pathname) {
    const match = pathname.match(
      /^\/api\/admin\/payment-receipts\/([0-9a-f-]+)\/send$/i
    );
    const paymentId = match && match[1] && UUID_PATTERN.test(match[1])
      ? match[1].toLowerCase()
      : "";
    if (!paymentId) {
      return errorResponse("A valid payment is required.", 400);
    }

    const parsed = await readJsonBody(request);
    if (!parsed.ok) {
      return errorResponse(
        parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
        parsed.status
      );
    }
    if (Object.keys(parsed.value).length !== 0) {
      return errorResponse("The receipt request contains unsupported fields.", 400);
    }

    const result = await upstream("/functions/v1/deliver-payment-receipt", {
      method: "POST",
      accessToken: currentSession.accessToken,
      body: {
        action: "send",
        payment_id: paymentId
      }
    });

    if (!result.ok) {
      return paymentReceiptFailure(result, "The payment receipt could not be sent. Refresh its delivery status before retrying.");
    }
    if (
      result.data?.ok !== true ||
      typeof result.data.receipt_number !== "string" ||
      !result.data.receipt_number
    ) {
      return errorResponse("The payment receipt response could not be verified.", 502);
    }

    if (result.data.already_sent === true) {
      return jsonResponse({
        ok: true,
        already_sent: true,
        receipt_number: result.data.receipt_number,
        recipient: null,
        provider_message_id: null
      });
    }

    const recipient = typeof result.data.recipient === "string"
      ? result.data.recipient.trim()
      : "";
    if (!recipient || recipient.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return errorResponse("The receipt was processed, but its delivery response could not be verified. Refresh the queue before retrying.", 502);
    }

    return jsonResponse({
      ok: true,
      already_sent: false,
      receipt_number: result.data.receipt_number,
      recipient,
      provider_message_id: typeof result.data.provider_message_id === "string"
        ? result.data.provider_message_id.slice(0, 200)
        : null
    });
  }

  async function revokeAndClear() {
    const session = await loadSession();
    if (session && session.accessToken && config) {
      // Local invalidation is authoritative for this BFF session even if Supabase
      // logout is temporarily unavailable. No token is returned to the browser.
      await upstream("/auth/v1/logout", {
        method: "POST",
        accessToken: session.accessToken
      });
    }
    await clearSession();
    return new Response(null, {
      status: 204,
      headers: {
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "X-Content-Type-Options": "nosniff"
      }
    });
  }

  async function handle(request) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (url.pathname === "/login-rate/consume") {
      return method === "POST"
        ? jsonResponse(await consumeLoginAttempt())
        : errorResponse("Method not allowed.", 405);
    }

    if (url.pathname === "/login-rate/reset") {
      return method === "POST"
        ? jsonResponse(await resetLoginAttempts())
        : errorResponse("Method not allowed.", 405);
    }

    if (!config) {
      return errorResponse("Administrator services are not configured.", 503);
    }

    if (url.pathname === "/login") {
      if (method !== "POST") {
        return errorResponse("Method not allowed.", 405);
      }
      const parsed = await readJsonBody(request);
      if (!parsed.ok) {
        return errorResponse(
          parsed.status === 413 ? "The request is too large." : "The request body is invalid.",
          parsed.status
        );
      }
      return establishSession(parsed.value);
    }

    if (url.pathname === "/api/logout") {
      return method === "POST"
        ? revokeAndClear()
        : errorResponse("Method not allowed.", 405);
    }

    if (method !== "GET" && method !== "POST" && method !== "PUT") {
      return errorResponse("Method not allowed.", 405);
    }

    const authorised = await requireAdminSession();
    if (!authorised.ok) return authorised.response;
    currentSession = authorised.session;

    if (url.pathname === "/api/session" && method === "GET") {
      return jsonResponse({
        authenticated: true,
        user: currentSession.user,
        expiresAt: currentSession.expiresAt
      });
    }

    if (url.pathname === "/api/admin/invoices/partial-payment" && method === "GET") {
      return listInvoicePartialPaymentSettings(url);
    }

    if (/^\/api\/admin\/invoices\/[0-9a-f-]+\/partial-payment$/i.test(url.pathname) && method === "PUT") {
      return updateInvoicePartialPaymentSettings(request, url.pathname);
    }

    if (url.pathname === "/api/admin/manual-payments/queue" && method === "GET") {
      return listManualPaymentQueue();
    }

    if (url.pathname === "/api/admin/manual-payments" && method === "POST") {
      return recordManualPayment(request);
    }


    if (url.pathname === "/api/admin/budget/expenses-and-receipts" && method === "GET") {
      return listBudgetExpensesAndReceipts(url);
    }

    if (/^\/api\/admin\/budget\/receipts\/[0-9a-f-]+\/download$/i.test(url.pathname) && method === "GET") {
      return getBudgetReceiptDownloadUrl(url.pathname);
    }

    if (url.pathname === "/api/admin/bank-statements/imports" && method === "GET") {
      return listBankStatementImports(url);
    }

    if (url.pathname === "/api/admin/bank-statements/imports" && method === "POST") {
      return importBankStatement(request);
    }

    if (/^\/api\/admin\/bank-statements\/imports\/[0-9a-f-]+$/i.test(url.pathname) && method === "GET") {
      return getBankStatementImport(url, url.pathname);
    }

    if (/^\/api\/admin\/bank-statements\/imports\/[0-9a-f-]+\/review-pool$/i.test(url.pathname) && method === "GET") {
      return getBankStatementReviewPool(url, url.pathname);
    }

    if (/^\/api\/admin\/bank-statements\/lines\/[0-9a-f-]+\/review$/i.test(url.pathname) && method === "POST") {
      return reviewBankStatementLine(request, url.pathname);
    }

    if (url.pathname === "/api/admin/yoco-test-payments/cleanup-candidates" && method === "GET") {
      return listYocoTestPaymentCleanupCandidates();
    }

    if (url.pathname === "/api/admin/manual-test-eft/void-status" && method === "GET") {
      return getManualTestEftVoidStatus();
    }

    if (url.pathname === "/api/admin/manual-test-eft/void" && method === "POST") {
      return voidManualTestEft(request);
    }

    if (/^\/api\/admin\/yoco-test-payments\/[0-9a-f-]+\/cleanup$/i.test(url.pathname) && method === "POST") {
      return cleanupYocoTestPayment(request, url.pathname);
    }

    if (url.pathname === "/api/admin/proposals/review-board" && method === "GET") {
      return listProposalReviewBoard(url);
    }

    if (/^\/api\/admin\/proposals\/[0-9a-f-]+\/send-for-review$/i.test(url.pathname) && method === "POST") {
      return sendProposalForReview(request, url.pathname);
    }

    if (/^\/api\/admin\/proposal-review-links\/[0-9a-f-]+\/revoke$/i.test(url.pathname) && method === "POST") {
      return revokeProposalReviewLink(request, url.pathname);
    }

    if (url.pathname === "/api/admin/sales-handoff" && method === "GET") {
      return listSalesHandoff(url);
    }

    if (/^\/api\/admin\/quotes\/[0-9a-f-]+\/items$/i.test(url.pathname) && method === "GET") {
      return listQuoteItems(url, url.pathname);
    }

    if (url.pathname === "/api/admin/tender-corporate-groups" && method === "GET") {
      return listTenderCorporateGroups(url);
    }

    if (url.pathname === "/api/admin/leads/email-consent" && method === "GET") {
      return listLeadEmailConsent(url);
    }

    if (/^\/api\/admin\/leads\/[0-9a-f-]+\/email-consent$/i.test(url.pathname) && method === "POST") {
      return recordLeadEmailConsent(request, url.pathname);
    }

    if (url.pathname === "/api/admin/payment-reconciliation/overview" && method === "GET") {
      return listPaymentReconciliation(url);
    }

    if (/^\/api\/admin\/payment-reconciliation\/cases\/[0-9a-f-]+\/history$/i.test(url.pathname) && method === "GET") {
      return getPaymentReconciliationHistory(url, url.pathname);
    }

    if (/^\/api\/admin\/payment-reconciliation\/cases\/[0-9a-f-]+\/evidence$/i.test(url.pathname) && method === "POST") {
      return addPaymentReconciliationEvidence(request, url.pathname);
    }

    if (/^\/api\/admin\/payment-reconciliation\/cases\/[0-9a-f-]+\/status$/i.test(url.pathname) && method === "POST") {
      return updatePaymentReconciliationStatus(request, url.pathname);
    }

    if (url.pathname === "/api/admin/payment-receipts/queue" && method === "GET") {
      return listPaymentReceipts();
    }

    if (/^\/api\/admin\/payment-receipts\/[0-9a-f-]+\/send$/i.test(url.pathname) && method === "POST") {
      return sendPaymentReceipt(request, url.pathname);
    }

    if (url.pathname === "/api/admin/bank-transfers/queue" && method === "GET") {
      return listBankTransferQueue();
    }

    if (/^\/api\/admin\/bank-transfers\/[0-9a-f-]+\/proof$/i.test(url.pathname) && method === "GET") {
      return getBankTransferProof(url.pathname);
    }

    if (/^\/api\/admin\/bank-transfers\/[0-9a-f-]+\/approve$/i.test(url.pathname) && method === "POST") {
      return approveBankTransfer(request, url.pathname);
    }

    if (/^\/api\/admin\/bank-transfers\/[0-9a-f-]+\/reject$/i.test(url.pathname) && method === "POST") {
      return rejectBankTransfer(request, url.pathname);
    }

    if (url.pathname === "/api/bof/assessments" && method === "GET") {
      return listAssessments(url);
    }

    if (/^\/api\/bof\/assessments\/[0-9a-f-]+\/enquiry$/i.test(url.pathname) && method === "GET") {
      return getLinkedEnquiry(url.pathname);
    }

    if (url.pathname.startsWith("/api/bof/assessments/") && method === "GET") {
      return getAssessment(url, url.pathname);
    }

    if (url.pathname === "/api/bof/convert" && method === "POST") {
      return convertAssessment(request);
    }

    return errorResponse("Not found.", 404);
  }

  // A single Durable Object represents one browser session. Serialising the
  // complete request lifecycle prevents concurrent requests from racing a
  // one-time Supabase refresh-token rotation for that session.
  return function fetchSerialised(request) {
    const next = serial
      .then(() => handle(request))
      .catch(() => errorResponse("Administrator services are temporarily unavailable.", 503));
    serial = next.then(() => undefined, () => undefined);
    return next;
  };
}
