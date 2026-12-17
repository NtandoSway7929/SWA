import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker, { AdminSessionDurableObject } from "../worker.mjs";

const APP_ORIGIN = "https://admin.example.test";
const SUPABASE_URL = "https://project.example.supabase.co";
const COOKIE_NAME = "__Host-swayphics_admin_session";

class MemoryStorage {
  constructor() {
    this.values = new Map();
    this.lock = Promise.resolve();
    this.alarmAt = null;
  }

  async get(key) {
    const value = this.values.get(key);
    return value === undefined ? undefined : structuredClone(value);
  }

  async put(key, value) {
    this.values.set(key, structuredClone(value));
  }

  async delete(key) {
    return this.values.delete(key);
  }

  async setAlarm(timestamp) {
    this.alarmAt = timestamp;
  }

  async deleteAlarm() {
    this.alarmAt = null;
  }

  async transaction(callback) {
    const previous = this.lock;
    let release;
    this.lock = new Promise((resolve) => { release = resolve; });
    await previous;
    const tx = {
      get: async (key) => {
        const value = this.values.get(key);
        return value === undefined ? undefined : structuredClone(value);
      },
      put: async (key, value) => {
        this.values.set(key, structuredClone(value));
      },
      delete: async (key) => this.values.delete(key)
    };
    try {
      return await callback(tx);
    } finally {
      release();
    }
  }
}

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function request(path, options = {}) {
  const method = options.method || "GET";
  const headers = new Headers();
  if (options.origin) headers.set("Origin", options.origin);
  if (options.fetchSite) headers.set("Sec-Fetch-Site", options.fetchSite);
  if (options.clientIp !== null) {
    headers.set("CF-Connecting-IP", options.clientIp || "203.0.113.10");
  }
  if (options.cookie) headers.set("Cookie", options.cookie);
  let body;
  if (options.body !== undefined) {
    headers.set("Content-Type", options.contentType || "application/json");
    body = typeof options.body === "string"
      ? options.body
      : JSON.stringify(options.body);
    if (options.contentLength) headers.set("Content-Length", String(options.contentLength));
  }
  return new Request("https://bff.example.test" + path, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : body
  });
}

function cookiePair(response) {
  const cookie = response.headers.get("Set-Cookie");
  assert.ok(cookie, "login must set the session cookie");
  return cookie.split(";")[0];
}

function makeJwt(aal, userId = "admin-user-1") {
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    aal,
    exp: 4102444800
  })).toString("base64url");
  return "header." + payload + ".signature";
}

function createUpstream(options = {}) {
  const calls = [];
  const userFactors = options.userFactors || (options.verifiedFactors
    ? [{
        id: "factor-1",
        factor_type: "totp",
        status: "verified",
        friendly_name: "Work authenticator"
      }]
    : []);
  const fetcher = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = init.method || "GET";
    const requestBody = typeof init.body === "string"
      ? (() => { try { return JSON.parse(init.body); } catch { return null; } })()
      : null;
    calls.push({
      path: url.pathname + url.search,
      method,
      body: init.body,
      headers: new Headers(init.headers || {})
    });

    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      if (options.loginStatus && options.loginStatus !== 200) {
        return json({ error: "invalid credentials" }, options.loginStatus);
      }
      return json({
        access_token: makeJwt("aal1"),
        refresh_token: "refresh-token-test",
        expires_in: 3600,
        user: { id: "admin-user-1", email: "admin@example.test" }
      });
    }
    if (url.pathname === "/auth/v1/user" && method === "GET") {
      return json({
        id: "admin-user-1",
        email: "admin@example.test"
      });
    }
    if (url.pathname === "/rest/v1/auth/factors" && method === "GET") {
      return json(userFactors);
    }
    if (url.pathname === "/auth/v1/factors" && method === "POST") {
      return json({
        id: "factor-1",
        factor_type: "totp",
        status: "unverified",
        friendly_name: "Swayphics administrator authenticator",
        totp: {
          qr_code: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
          secret: "SYNTHETIC-TOTP-SECRET"
        }
      });
    }
    if (/^\/auth\/v1\/factors\/[^/]+\/challenge$/.test(url.pathname) && method === "POST") {
      return json({ id: "challenge-1", expires_at: "2099-01-01T00:00:00Z" });
    }
    if (/^\/auth\/v1\/factors\/[^/]+\/verify$/.test(url.pathname) && method === "POST") {
      if (!requestBody || requestBody.challenge_id !== "challenge-1" ||
          requestBody.code !== (options.correctCode || "123456")) {
        return json({ message: "Invalid TOTP code." }, 400);
      }
      return json({
        access_token: makeJwt(options.verifiedAal || "aal2"),
        refresh_token: "refresh-token-mfa-test",
        expires_in: 3600,
        user: { id: "admin-user-1", email: "admin@example.test" }
      });
    }
    if (url.pathname === "/rest/v1/rpc/is_swayphics_admin" && method === "POST") {
      const adminResult = typeof options.isAdmin === "function" ? options.isAdmin() : options.isAdmin !== false;
      return json(adminResult === true);
    }
    if (url.pathname === "/rest/v1/business_assessments") {
      return json([{ id: "synthetic-assessment-1", business_name: "Synthetic Test Business" }]);
    }
    if (url.pathname === "/auth/v1/logout") {
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
      if (options.refresh) return options.refresh(input, init);
      return json({
        access_token: makeJwt("aal2"),
        refresh_token: "refresh-token-rotated",
        expires_in: 3600
      });
    }
    return json({ error: "unexpected upstream request" }, 404);
  };
  return { fetcher, calls };
}

async function loginAndVerify(env, code = "123456") {
  const login = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);
  assert.equal(login.status, 202);
  const pendingCookie = cookiePair(login);

  const status = await worker.fetch(request("/api/admin/session/mfa", { cookie: pendingCookie }), env);
  assert.equal(status.status, 200);
  assert.equal((await status.json()).mfaRequired, true);

  const verification = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie: pendingCookie,
    body: { code }
  }), env);
  assert.equal(verification.status, 200);
  return { login, status, verification, pendingCookie, cookie: cookiePair(verification) };
}

function createEnvironment(upstream) {
  const objects = new Map();
  const env = {
    APP_ORIGIN,
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
    ADMIN_LOGIN_RATE_LIMIT_SECRET: "synthetic-login-rate-limit-secret-32-bytes-minimum",
    UPSTREAM_FETCH: upstream.fetcher,
    ADMIN_SESSIONS: {
      idFromName(name) { return name; },
      get(id) {
        if (!objects.has(id)) {
          const state = { storage: new MemoryStorage() };
          const instance = new AdminSessionDurableObject(state, env);
          objects.set(id, { state, instance });
        }
        const entry = objects.get(id);
        return {
          fetch: (input, init) => {
            const internalRequest = input instanceof Request
              ? input
              : new Request(input, init);
            return entry.instance.fetch(internalRequest);
          }
        };
      }
    }
  };
  return { env, objects };
}

test("password login creates only a pending MFA session and issues the admin cookie after AAL2 verification", async () => {
  const upstream = createUpstream();
  const { env, objects } = createEnvironment(upstream);
  const response = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);

  assert.equal(response.status, 202);
  const pendingCookie = response.headers.get("Set-Cookie");
  assert.match(pendingCookie, /^__Host-swayphics_admin_mfa=[a-f0-9]{64};/);
  assert.match(pendingCookie, /Path=\//);
  assert.match(pendingCookie, /Secure/);
  assert.match(pendingCookie, /HttpOnly/);
  assert.match(pendingCookie, /SameSite=Strict/);
  assert.doesNotMatch(pendingCookie, /Domain=/i);
  assert.doesNotMatch(pendingCookie, /access-token-test|refresh-token-test/);

  const pendingBody = await response.json();
  assert.equal(pendingBody.authenticated, false);
  assert.equal(pendingBody.mfaRequired, true);
  assert.equal(pendingBody.mode, "enroll");
  assert.match(pendingBody.qrCode, /^data:image\/svg\+xml/);
  assert.equal(pendingBody.secret, "SYNTHETIC-TOTP-SECRET");
  assert.doesNotMatch(JSON.stringify(pendingBody), /access-token-test|refresh-token-test/);
  assert.equal(
    upstream.calls.some((call) => call.path === "/rest/v1/rpc/is_swayphics_admin"),
    false,
    "the AAL1 password session must not call the admin authorization predicate"
  );
  assert.equal(objects.size, 2);

  const pendingId = pendingCookie.split("=")[1].split(";")[0];
  const pendingState = await objects.get(pendingId).state.storage.get("session");
  assert.equal(pendingState.status, "mfa_pending");
  assert.equal(pendingState.accessToken, makeJwt("aal1"));
  assert.equal(pendingState.refreshToken, undefined);
  assert.ok(objects.get(pendingId).state.storage.alarmAt > Date.now());

  const status = await worker.fetch(request("/api/admin/session/mfa", {
    cookie: pendingCookie.split(";")[0]
  }), env);
  assert.equal(status.status, 200);
  assert.equal((await status.json()).mfaRequired, true);

  const verification = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie: pendingCookie.split(";")[0],
    body: { code: "123456" }
  }), env);
  assert.equal(verification.status, 200);
  const activeCookie = verification.headers.get("Set-Cookie");
  assert.match(activeCookie, /^__Host-swayphics_admin_session=[a-f0-9]{64};/);
  assert.match(activeCookie, /HttpOnly/);
  assert.match(activeCookie, /SameSite=Lax/);
  assert.match(activeCookie, /Max-Age=0/);
  const activeBody = await verification.json();
  assert.equal(activeBody.authenticated, true);
  assert.deepEqual(activeBody.user, { id: "admin-user-1", email: "admin@example.test" });
  assert.doesNotMatch(JSON.stringify(activeBody), /access-token|refresh-token/);

  const activeId = activeCookie.split("=")[1].split(";")[0];
  const activeState = await objects.get(activeId).state.storage.get("session");
  assert.equal(activeState.status, "active");
  assert.equal(activeState.accessToken, makeJwt("aal2"));
  assert.equal(activeState.refreshToken, "refresh-token-mfa-test");
  assert.equal(await objects.get(pendingId).state.storage.get("session"), undefined);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("an existing verified TOTP factor is challenged without creating a second factor", async () => {
  const upstream = createUpstream({ verifiedFactors: true });
  const { env, objects } = createEnvironment(upstream);
  const login = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);

  assert.equal(login.status, 202);
  const pendingCookie = cookiePair(login);
  const body = await login.json();
  assert.equal(body.mode, "verify");
  assert.equal(body.qrCode, null);
  assert.equal(body.secret, null);
  assert.ok(upstream.calls.some((call) => call.path.startsWith("/rest/v1/auth/factors?")));
  assert.equal(upstream.calls.some((call) =>
    call.path === "/auth/v1/factors" && call.method === "POST"
  ), false);

  const verification = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie: pendingCookie,
    body: { code: "123456" }
  }), env);
  assert.equal(verification.status, 200);
  assert.match(verification.headers.get("Set-Cookie"), /^__Host-swayphics_admin_session=/);
  assert.ok(upstream.calls.some((call) => call.path === "/auth/v1/factors/factor-1/challenge"));
  assert.equal(objects.size, 3);
});

test("an AAL1 response from MFA verification never creates an administrator session", async () => {
  const upstream = createUpstream({ verifiedAal: "aal1" });
  const { env, objects } = createEnvironment(upstream);
  const login = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);
  assert.equal(login.status, 202);
  const pendingCookie = cookiePair(login);

  const verification = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie: pendingCookie,
    body: { code: "123456" }
  }), env);

  assert.equal(verification.status, 401);
  assert.equal(verification.headers.get("Set-Cookie").includes("__Host-swayphics_admin_session="), false);
  assert.match(verification.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(objects.size, 2);
  assert.equal(await [...objects.values()][0].state.storage.get("session"), undefined);
});

test("five incorrect TOTP codes lock and revoke the pending first-factor session", async () => {
  const upstream = createUpstream({ correctCode: "654321" });
  const { env, objects } = createEnvironment(upstream);
  const login = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);
  assert.equal(login.status, 202);
  const pendingCookie = cookiePair(login);
  const pendingId = pendingCookie.split("=")[1].split(";")[0];

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await worker.fetch(request("/api/admin/session/mfa/verify", {
      method: "POST",
      origin: APP_ORIGIN,
      fetchSite: "same-origin",
      cookie: pendingCookie,
      body: { code: "123456" }
    }), env);
    assert.equal(response.status, 400);
  }

  const locked = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie: pendingCookie,
    body: { code: "123456" }
  }), env);
  assert.equal(locked.status, 429);
  assert.match(locked.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(await objects.get(pendingId).state.storage.get("session"), undefined);
  assert.ok(upstream.calls.some((call) => call.path === "/auth/v1/logout"));
});

test("foreign origins cannot verify or cancel a pending MFA session", async () => {
  const upstream = createUpstream();
  const { env, objects } = createEnvironment(upstream);
  const login = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);
  const pendingCookie = cookiePair(login);
  const pendingId = pendingCookie.split("=")[1].split(";")[0];

  const verify = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: "https://attacker.example",
    cookie: pendingCookie,
    body: { code: "123456" }
  }), env);
  const cancel = await worker.fetch(request("/api/admin/session/mfa/cancel", {
    method: "POST",
    origin: "https://attacker.example",
    cookie: pendingCookie,
    body: {}
  }), env);

  assert.equal(verify.status, 403);
  assert.equal(cancel.status, 403);
  assert.equal((await objects.get(pendingId).state.storage.get("session")).status, "mfa_pending");
});

test("login attempts are strictly rate-limited per Cloudflare client IP before Supabase Auth", async () => {
  const upstream = createUpstream();
  const { env, objects } = createEnvironment(upstream);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await worker.fetch(request("/api/admin/session/login", {
      method: "POST",
      origin: APP_ORIGIN,
      fetchSite: "same-origin",
      clientIp: "203.0.113.10",
      body: "{invalid-json"
    }), env);
    assert.equal(response.status, 400, "the first ten requests reach bounded JSON parsing");
  }

  assert.equal(upstream.calls.length, 0, "malformed requests must not reach Supabase Auth");

  const limited = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    clientIp: "203.0.113.10",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);

  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  assert.match((await limited.json()).error, /Too many sign-in attempts/);
  assert.equal(upstream.calls.length, 0, "rate-limited requests must not contact Supabase Auth");

  const separateIp = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    clientIp: "203.0.113.11",
    body: "{invalid-json"
  }), env);
  assert.equal(separateIp.status, 400, "another Cloudflare client IP gets an independent bucket");

  const rateObjects = [...objects.keys()].filter(key => key.startsWith("login-rate:"));
  assert.equal(rateObjects.length, 2, "rate-limit objects are keyed by a hash, not a raw IP");
  assert.ok(rateObjects.every(key => !key.includes("203.0.113.")));
});

test("login attempts are strictly rate-limited per Cloudflare client IP before Supabase Auth", async () => {
  const upstream = createUpstream();
  const { env, objects } = createEnvironment(upstream);

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await worker.fetch(request("/api/admin/session/login", {
      method: "POST",
      origin: APP_ORIGIN,
      fetchSite: "same-origin",
      clientIp: "203.0.113.10",
      body: "{invalid-json"
    }), env);
    assert.equal(response.status, 400, "the first ten requests reach bounded JSON parsing");
  }

  assert.equal(upstream.calls.length, 0, "malformed requests must not reach Supabase Auth");

  const limited = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    clientIp: "203.0.113.10",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);

  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("Retry-After")) > 0);
  assert.match((await limited.json()).error, /Too many sign-in attempts/);
  assert.equal(upstream.calls.length, 0, "rate-limited requests must not contact Supabase Auth");

  const separateIp = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    clientIp: "203.0.113.11",
    body: "{invalid-json"
  }), env);
  assert.equal(separateIp.status, 400, "another Cloudflare client IP gets an independent bucket");

  const rateObjects = [...objects.keys()].filter(key => key.startsWith("login-rate:"));
  assert.equal(rateObjects.length, 2);
  assert.ok(rateObjects.every(key => !key.includes("203.0.113.")),
    "rate-limit Durable Object names must contain only HMAC digests");

  const firstRateObject = objects.get(rateObjects[0]);
  await firstRateObject.state.storage.put("login-rate-window", {
    timestamps: [Date.now() - 10 * 60 * 1000 - 1]
  });
  await firstRateObject.instance.alarm();
  assert.equal(
    await firstRateObject.state.storage.get("login-rate-window"),
    undefined,
    "the Durable Object alarm must expire old IP-rate state"
  );
});

test("concurrent login attempts cannot exceed the per-IP allowance", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const responses = await Promise.all(Array.from({ length: 12 }, () =>
    worker.fetch(request("/api/admin/session/login", {
      method: "POST",
      origin: APP_ORIGIN,
      fetchSite: "same-origin",
      clientIp: "203.0.113.20",
      body: "{invalid-json"
    }), env)
  ));

  assert.equal(responses.filter(response => response.status === 400).length, 10);
  assert.equal(responses.filter(response => response.status === 429).length, 2);
  assert.equal(upstream.calls.length, 0);
});

test("login fails closed if Cloudflare does not supply a trusted client IP", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const response = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    clientIp: null,
    body: { email: "admin@example.test", password: "test-password" }
  }), env);

  assert.equal(response.status, 503);
  assert.equal(upstream.calls.length, 0);
});

test("login rejects a foreign origin before contacting Supabase", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const response = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: "https://attacker.example",
    body: { email: "admin@example.test", password: "test-password" }
  }), env);

  assert.equal(response.status, 403);
  assert.equal(upstream.calls.length, 0);
});

test("non-admin users cannot obtain an active BFF session after completing TOTP", async () => {
  const upstream = createUpstream({ isAdmin: false });
  const { env, objects } = createEnvironment(upstream);
  const login = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    body: { email: "user@example.test", password: "test-password" }
  }), env);

  assert.equal(login.status, 202);
  const pendingCookie = cookiePair(login);
  const pendingId = pendingCookie.split("=")[1].split(";")[0];

  const verification = await worker.fetch(request("/api/admin/session/mfa/verify", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie: pendingCookie,
    body: { code: "123456" }
  }), env);

  assert.equal(verification.status, 403);
  assert.equal(verification.headers.get("Set-Cookie").includes("__Host-swayphics_admin_session="), false);
  assert.match(verification.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(await objects.get(pendingId).state.storage.get("session"), undefined);
  assert.ok(upstream.calls.some((call) => call.path === "/auth/v1/logout"));
});

test("session introspection revalidates the database admin predicate without exposing tokens", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const { cookie } = await loginAndVerify(env);

  const response = await worker.fetch(request("/api/admin/session", { cookie }), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.authenticated, true);
  assert.equal(body.user.id, "admin-user-1");
  assert.doesNotMatch(JSON.stringify(body), /access-token-test|refresh-token-test/);
  assert.ok(upstream.calls.some((call) => call.path === "/rest/v1/rpc/is_swayphics_admin"));
});

test("BOF assessment listing is allowlisted, admin-checked and proxied with the user JWT", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const { cookie } = await loginAndVerify(env);

  const response = await worker.fetch(request("/api/admin/bof/assessments", { cookie }), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.assessments.length, 1);
  assert.equal(body.assessments[0].id, "synthetic-assessment-1");
  assert.doesNotMatch(JSON.stringify(body), /access-token-test|refresh-token-test/);

  const forwarded = upstream.calls.find((call) => call.path.startsWith("/rest/v1/business_assessments?"));
  assert.ok(forwarded, "the fixed BOF assessment-list route must be called");
  assert.equal(forwarded.method, "GET");
  assert.equal(forwarded.headers.get("Authorization"), "Bearer " + makeJwt("aal2"));
  assert.equal(forwarded.headers.get("apikey"), "sb_publishable_test_only");
  assert.ok(upstream.calls.some((call) => call.path === "/rest/v1/rpc/is_swayphics_admin"));
});

test("a disabled administrator is rejected on the next request and the BFF session is destroyed", async () => {
  let isAdmin = true;
  const upstream = createUpstream({ isAdmin: () => isAdmin });
  const { env, objects } = createEnvironment(upstream);
  const { cookie } = await loginAndVerify(env);
  const sessionId = cookie.slice(cookie.indexOf("=") + 1);

  isAdmin = false;
  const response = await worker.fetch(request("/api/admin/session", { cookie }), env);
  assert.equal(response.status, 403);
  assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(await objects.get(sessionId).state.storage.get("session"), undefined);
});

test("BOF assessment reads reject missing or invalid cookies before querying Supabase", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const noCookie = await worker.fetch(request("/api/admin/bof/assessments"), env);
  const badCookie = await worker.fetch(request("/api/admin/bof/assessments", {
    cookie: COOKIE_NAME + "=not-a-valid-session-id"
  }), env);

  assert.equal(noCookie.status, 401);
  assert.equal(badCookie.status, 401);
  assert.equal(upstream.calls.length, 0);
});

test("logout deletes the server-side session and expires the browser cookie", async () => {
  const upstream = createUpstream();
  const { env, objects } = createEnvironment(upstream);
  const { cookie } = await loginAndVerify(env);
  const sessionId = cookie.slice(cookie.indexOf("=") + 1);

  const response = await worker.fetch(request("/api/admin/session/logout", {
    method: "POST",
    origin: APP_ORIGIN,
    fetchSite: "same-origin",
    cookie
  }), env);

  assert.equal(response.status, 204);
  assert.match(response.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(await objects.get(sessionId).state.storage.get("session"), undefined);
  assert.equal(objects.get(sessionId).state.storage.alarmAt, null);
  assert.ok(upstream.calls.some((call) => call.path === "/auth/v1/logout"));
});

test("logout rejects a foreign origin and preserves the session", async () => {
  const upstream = createUpstream();
  const { env, objects } = createEnvironment(upstream);
  const { cookie } = await loginAndVerify(env);
  const sessionId = cookie.slice(cookie.indexOf("=") + 1);

  const response = await worker.fetch(request("/api/admin/session/logout", {
    method: "POST",
    origin: "https://attacker.example",
    cookie
  }), env);

  assert.equal(response.status, 403);
  assert.ok(await objects.get(sessionId).state.storage.get("session"));
});

test("two simultaneous expiry checks cannot rotate the same refresh token", async () => {
  let releaseRefresh;
  let signalStarted;
  const started = new Promise((resolve) => { signalStarted = resolve; });
  const delayed = new Promise((resolve) => { releaseRefresh = resolve; });
  let refreshCalls = 0;
  const upstream = createUpstream({
    refresh: async () => {
      refreshCalls += 1;
      signalStarted();
      await delayed;
      return json({
        access_token: "access-token-rotated",
        refresh_token: "refresh-token-rotated",
        expires_in: 3600
      });
    }
  });
  const { env } = createEnvironment(upstream);
  const state = { storage: new MemoryStorage() };
  await state.storage.put("session", {
    status: "active",
    userId: "admin-user-1",
    accessToken: "access-token-before",
    refreshToken: "refresh-token-before",
    accessTokenExpiresAt: Date.now() + 1000,
    sessionExpiresAt: Date.now() + 60 * 60 * 1000,
    refreshAttempt: null
  });
  const instance = new AdminSessionDurableObject(state, env);
  const internalRequest = () => new Request("https://session.internal/internal/session");

  const firstPromise = instance.fetch(internalRequest());
  await started;
  const second = await instance.fetch(internalRequest());
  assert.equal(second.status, 409);
  assert.equal(refreshCalls, 1);

  releaseRefresh();
  const first = await firstPromise;
  assert.equal(first.status, 200);
  const finalSession = await state.storage.get("session");
  assert.equal(finalSession.accessToken, "access-token-rotated");
  assert.equal(finalSession.refreshToken, "refresh-token-rotated");
  assert.equal(finalSession.refreshAttempt, null);
  assert.equal(refreshCalls, 1);
});

test("an ambiguous refresh failure fails closed and never retries the old refresh token", async () => {
  let refreshCalls = 0;
  const upstream = createUpstream({
    refresh: async () => {
      refreshCalls += 1;
      throw new Error("simulated response loss");
    }
  });
  const { env } = createEnvironment(upstream);
  const state = { storage: new MemoryStorage() };
  await state.storage.put("session", {
    status: "active",
    userId: "admin-user-1",
    accessToken: "access-token-before",
    refreshToken: "refresh-token-before",
    accessTokenExpiresAt: Date.now() + 1000,
    sessionExpiresAt: Date.now() + 60 * 60 * 1000,
    refreshAttempt: null
  });
  const instance = new AdminSessionDurableObject(state, env);
  const internalRequest = () => new Request("https://session.internal/internal/session");

  const first = await instance.fetch(internalRequest());
  const second = await instance.fetch(internalRequest());
  assert.equal(first.status, 401);
  assert.equal(second.status, 401);
  assert.equal(refreshCalls, 1);
  const saved = await state.storage.get("session");
  assert.equal(saved.status, "reauth_required");
  assert.equal(saved.accessToken, null);
  assert.equal(saved.refreshToken, null);
});

test("a persisted stale refresh marker requires reauthentication after a Worker restart", async () => {
  let refreshCalls = 0;
  const upstream = createUpstream({
    refresh: async () => {
      refreshCalls += 1;
      return json({ access_token: "unexpected", refresh_token: "unexpected", expires_in: 3600 });
    }
  });
  const { env } = createEnvironment(upstream);
  const state = { storage: new MemoryStorage() };
  await state.storage.put("session", {
    status: "active",
    userId: "admin-user-1",
    accessToken: "access-token-before",
    refreshToken: "refresh-token-before",
    accessTokenExpiresAt: Date.now() + 1000,
    sessionExpiresAt: Date.now() + 60 * 60 * 1000,
    refreshAttempt: { attemptId: "abandoned-attempt", startedAt: Date.now() - 60 * 1000 }
  });
  const instance = new AdminSessionDurableObject(state, env);
  const response = await instance.fetch(new Request("https://session.internal/internal/session"));

  assert.equal(response.status, 401);
  assert.equal(refreshCalls, 0);
  const saved = await state.storage.get("session");
  assert.equal(saved.status, "reauth_required");
});

test("oversized and malformed login payloads are rejected before upstream auth", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const oversized = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    body: "x".repeat(17 * 1024)
  }), env);
  assert.equal(oversized.status, 413);

  const malformed = await worker.fetch(request("/api/admin/session/login", {
    method: "POST",
    origin: APP_ORIGIN,
    body: "{not-json"
  }), env);
  assert.equal(malformed.status, 400);
  assert.equal(upstream.calls.length, 0);
});

test("prototype exposes no generic Supabase proxy or cross-origin CORS policy", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const response = await worker.fetch(request("/api/admin/proxy?url=https://attacker.example", {
    method: "GET"
  }), env);

  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(upstream.calls.length, 0);
});

test("session expiry alarm removes stored tokens", async () => {
  const upstream = createUpstream();
  const { env } = createEnvironment(upstream);
  const state = { storage: new MemoryStorage() };
  await state.storage.put("session", {
    status: "active",
    userId: "admin-user-1",
    accessToken: "access-token-test",
    refreshToken: "refresh-token-test",
    accessTokenExpiresAt: Date.now() + 60 * 60 * 1000,
    sessionExpiresAt: Date.now() + 1000,
    refreshAttempt: null
  });
  const instance = new AdminSessionDurableObject(state, env);
  await instance.alarm();
  assert.equal(await state.storage.get("session"), undefined);
  assert.ok(upstream.calls.some((call) => call.path === "/auth/v1/logout"));
});

test("Worker source does not use browser storage or privileged Supabase keys", async () => {
  const source = await readFile(new URL("../worker.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\blocalStorage\b|\bsessionStorage\b/);
  assert.doesNotMatch(source, /service_role|sb_secret_/i);
});
