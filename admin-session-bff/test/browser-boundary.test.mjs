import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { handleRequest } from "../src/handler.mjs";

const FRONTEND_ORIGIN = "https://swayphics.co.za";
const BFF_ORIGIN = "https://admin-api.swayphics.co.za";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCESS_TOKEN = "synthetic-server-only-access-token";
const REFRESH_TOKEN = "synthetic-server-only-refresh-token";
const SESSION_COOKIE = "__Host-swayphics_admin_session";
const CSRF_TOKEN = "synthetic-csrf-token-with-sufficient-length-0123456789";
const clientSource = await readFile(
  new URL("../../admin-dashboard/admin-session-client.js", import.meta.url),
  "utf8"
);

function createBrowserClient(fetchImpl, accessLog) {
  const sandbox = {
    Headers,
    URL,
    URLSearchParams,
    document: {
      get cookie() {
        return "";
      }
    },
    localStorage: {
      getItem() { accessLog.localStorage += 1; return null; },
      setItem() { accessLog.localStorage += 1; },
      removeItem() { accessLog.localStorage += 1; },
      clear() { accessLog.localStorage += 1; }
    },
    sessionStorage: {
      getItem() { accessLog.sessionStorage += 1; return null; },
      setItem() { accessLog.sessionStorage += 1; },
      removeItem() { accessLog.sessionStorage += 1; },
      clear() { accessLog.sessionStorage += 1; }
    },
    fetch: fetchImpl,
    BroadcastChannel: undefined
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(clientSource, sandbox, { filename: "admin-session-client.js" });
  assert.ok(sandbox.SwayphicsAdminSessionClient);
  return sandbox.SwayphicsAdminSessionClient.createAdminSessionClient({
    baseUrl: BFF_ORIGIN,
    fetchImpl
  });
}

function createHarness() {
  const upstreamCalls = [];
  const browserCalls = [];
  const preflightCalls = [];
  const storageAccess = { localStorage: 0, sessionStorage: 0 };
  const cookieJar = new Map();
  const sessionStub = {
    record: null,
    async createSession(input) {
      this.record = { ...input };
      return { ok: true };
    },
    async getValidSession() {
      if (!this.record) return { status: "missing" };
      return {
        status: "ok",
        userId: this.record.userId,
        accessToken: this.record.accessToken,
        accessTokenExpiresAt: this.record.accessTokenExpiresAt
      };
    },
    async issueCsrfToken() {
      return CSRF_TOKEN;
    },
    async validateCsrfToken(token) {
      return token === CSRF_TOKEN;
    },
    async deleteSession() {
      this.record = null;
      return { ok: true };
    }
  };

  let workspaceReadUnavailable = false;
  const env = {
    SUPABASE_URL: "https://synthetic-project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-key",
    SESSION_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64"),
    LOGIN_RATE_LIMIT_HMAC_KEY: Buffer.alloc(32, 7).toString("base64"),
    ADMIN_ALLOWED_ORIGINS: FRONTEND_ORIGIN,
    LOGIN_ACCOUNT_LIMITER: {
      async limit() {
        return { success: true };
      }
    },
    SESSIONS: {
      idFromName(name) { return { name }; },
      get() { return sessionStub; }
    },
    AUTH_FETCH: async (input, init = {}) => {
      const url = new URL(String(input));
      upstreamCalls.push({
        url: url.href,
        method: String(init.method || "GET").toUpperCase(),
        headers: new Headers(init.headers || {}),
        body: init.body || null
      });

      if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
        return Response.json({
          access_token: ACCESS_TOKEN,
          refresh_token: REFRESH_TOKEN,
          expires_in: 3600,
          expires_at: Math.floor((Date.now() + 3600000) / 1000),
          user: { id: USER_ID }
        });
      }
      if (url.pathname === "/auth/v1/user") {
        return Response.json({ id: USER_ID, email: "synthetic-admin@example.test" });
      }
      if (
        url.pathname === "/rest/v1/admin_users" &&
        url.searchParams.get("select") === "user_id,active"
      ) {
        return Response.json([{ user_id: USER_ID, active: true }]);
      }
      if (url.pathname === "/rest/v1/tasks") {
        if (workspaceReadUnavailable) return new Response("synthetic upstream outage", { status: 503 });
        return Response.json([{
          id: "22222222-2222-4222-8222-222222222222",
          title: "Synthetic workspace task",
          status: "pending"
        }]);
      }
      if (url.pathname === "/rest/v1/client_portal_tokens") {
        if (workspaceReadUnavailable) return new Response("synthetic upstream outage", { status: 503 });
        return Response.json([{
          id: "33333333-3333-4333-8333-333333333333",
          client_id: "44444444-4444-4444-8444-444444444444",
          active: true,
          expires_at: "2027-03-17T10:00:00Z",
          last_used_at: null,
          created_at: "2026-12-17T10:00:00Z"
        }]);
      }
      if (url.pathname === "/auth/v1/logout") return new Response(null, { status: 204 });
      throw new Error("Unexpected synthetic upstream request: " + url.pathname);
    }
  };

  async function browserFetch(input, init = {}) {
    const url = new URL(String(input));
    assert.equal(url.origin, BFF_ORIGIN, "the browser client must use only the configured BFF origin");
    const method = String(init.method || "GET").toUpperCase();
    const clientHeaders = new Headers(init.headers || {});
    assert.equal(init.credentials, "include", "BFF calls must use credentialed fetches");

    const requestHeaderNames = Array.from(clientHeaders.keys()).sort();
    const contentType = (clientHeaders.get("content-type") || "").toLowerCase();
    const safeContentTypes = ["application/x-www-form-urlencoded", "multipart/form-data", "text/plain"];
    const hasUnsafeHeaders = requestHeaderNames.some((name) =>
      name === "content-type"
        ? !safeContentTypes.includes(contentType.split(";")[0])
        : true
    );
    const needsPreflight = !["GET", "HEAD", "POST"].includes(method) || hasUnsafeHeaders;

    if (needsPreflight) {
      const preflight = await handleRequest(new Request(url.href, {
        method: "OPTIONS",
        headers: {
          origin: FRONTEND_ORIGIN,
          "access-control-request-method": method,
          "access-control-request-headers": requestHeaderNames.join(",")
        }
      }), env);
      preflightCalls.push({ url: url.href, method, headers: requestHeaderNames, status: preflight.status });
      assert.equal(preflight.status, 204, "browser preflight must pass before the credentialed request");
      assert.equal(preflight.headers.get("access-control-allow-origin"), FRONTEND_ORIGIN);
      assert.equal(preflight.headers.get("access-control-allow-credentials"), "true");
      const allowed = (preflight.headers.get("access-control-allow-headers") || "").toLowerCase().split(",").map(x => x.trim());
      for (const name of requestHeaderNames) assert.ok(allowed.includes(name), "preflight must allow " + name);
    }

    const serverHeaders = new Headers(clientHeaders);
    serverHeaders.set("origin", FRONTEND_ORIGIN);
    const injectedCookies = [];
    if (init.credentials === "include") {
      for (const [name, value] of cookieJar.entries()) injectedCookies.push(name + "=" + value);
    }
    if (injectedCookies.length) serverHeaders.set("cookie", injectedCookies.join("; "));

    const response = await handleRequest(new Request(url.href, {
      method,
      headers: serverHeaders,
      body: ["GET", "HEAD"].includes(method) ? undefined : init.body,
      signal: init.signal,
      redirect: "manual"
    }), env);

    browserCalls.push({
      url: url.href,
      method,
      clientHeaders,
      serverHeaders,
      status: response.status
    });

    if (response.status !== 403 || response.headers.has("access-control-allow-origin")) {
      assert.equal(response.headers.get("access-control-allow-origin"), FRONTEND_ORIGIN);
      assert.equal(response.headers.get("access-control-allow-credentials"), "true");
    }

    const setCookie = response.headers.get("set-cookie");
    if (setCookie) {
      const [pair, ...attributes] = setCookie.split(";").map(value => value.trim());
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator);
      const value = pair.slice(separator + 1);
      const attributeSet = new Set(attributes.map(value => value.toLowerCase()));
      if (attributeSet.has("max-age=0")) {
        cookieJar.delete(name);
      } else {
        assert.equal(name, SESSION_COOKIE);
        assert.ok(attributeSet.has("path=/"));
        assert.ok(attributeSet.has("secure"));
        assert.ok(attributeSet.has("httponly"));
        assert.ok(attributeSet.has("samesite=lax"));
        assert.equal(attributes.some(value => value.toLowerCase().startsWith("domain=")), false);
        cookieJar.set(name, value);
      }
    }

    return response;
  }

  return {
    client: createBrowserClient(browserFetch, storageAccess),
    env,
    sessionStub,
    upstreamCalls,
    browserCalls,
    preflightCalls,
    storageAccess,
    cookieJar,
    get documentCookie() { return ""; },
    setWorkspaceReadUnavailable(value) { workspaceReadUnavailable = value === true; }
  };
}

test("browser boundary: login, bootstrap and allowlisted workspace reads use the HttpOnly BFF session", async () => {
  const harness = createHarness();
  const client = harness.client;

  const login = await client.login({
    email: "synthetic-admin@example.test",
    password: "synthetic-only-password"
  });
  assert.equal(login.ok, true);
  assert.equal(login.user.id, USER_ID);
  assert.equal(login.user.email, "synthetic-admin@example.test");
  assert.deepEqual(Object.keys(login.user), ["id", "email"]);
  assert.equal(JSON.stringify(login).includes(ACCESS_TOKEN), false);
  assert.equal(JSON.stringify(login).includes(REFRESH_TOKEN), false);

  const session = await client.bootstrap();
  assert.equal(session.ok, true);
  assert.equal(session.user.id, USER_ID);
  assert.equal(session.user.email, "synthetic-admin@example.test");
  assert.deepEqual(Object.keys(session.user), ["id", "email"]);
  assert.ok(Object.isFrozen(session.user));

  const tasksResponse = await client.request("rest", "/rest/v1/tasks?select=*&order=created_at.desc");
  assert.equal(tasksResponse.status, 200);
  const tasks = await tasksResponse.json();
  assert.equal(tasks[0].title, "Synthetic workspace task");

  const tokenResponse = await client.request(
    "rest",
    "/rest/v1/client_portal_tokens?select=id%2Cclient_id%2Cactive%2Cexpires_at%2Clast_used_at%2Ccreated_at&order=created_at.desc"
  );
  assert.equal(tokenResponse.status, 200);
  const tokenRows = await tokenResponse.json();
  assert.equal(tokenRows[0].active, true);
  assert.equal(Object.hasOwn(tokenRows[0], "token_hash"), false);

  assert.equal(harness.cookieJar.size, 1, "the test browser should retain only the BFF cookie");
  assert.equal(harness.cookieJar.has(SESSION_COOKIE), true);
  assert.equal(harness.documentCookie, "", "HttpOnly BFF cookie must not be visible to document.cookie");
  assert.deepEqual(harness.storageAccess, { localStorage: 0, sessionStorage: 0 });
  assert.equal(harness.preflightCalls.length, 2, "the JSON login and session-bootstrap requests must pass CORS preflight");
  assert.equal(harness.preflightCalls[0].status, 204);
  assert.equal(harness.preflightCalls[0].method, "POST");
  assert.equal(harness.preflightCalls[1].method, "GET");

  const loginCall = harness.browserCalls.find(call => call.url.endsWith("/v1/session/login"));
  assert.ok(loginCall);
  assert.equal(loginCall.method, "POST");
  assert.equal(loginCall.clientHeaders.get("authorization"), null);
  assert.equal(loginCall.clientHeaders.get("apikey"), null);
  assert.equal(loginCall.clientHeaders.get("cookie"), null);
  assert.equal((loginCall.serverHeaders.get("cookie") || "").startsWith(SESSION_COOKIE + "="), false);

  const workspaceCalls = harness.browserCalls.filter(call => call.url.includes("/v1/rest/v1/"));
  assert.equal(workspaceCalls.length, 2);
  for (const call of workspaceCalls) {
    assert.equal(call.clientHeaders.get("authorization"), null);
    assert.equal(call.clientHeaders.get("apikey"), null);
    assert.equal(call.clientHeaders.get("cookie"), null);
    assert.equal(call.clientHeaders.get("origin"), null);
    assert.equal(call.serverHeaders.get("cookie").startsWith(SESSION_COOKIE + "="), true);
    assert.equal(call.serverHeaders.get("authorization"), null);
    assert.equal(call.serverHeaders.get("apikey"), null);
  }

  const serverWorkspaceCalls = harness.upstreamCalls.filter(call =>
    call.url.includes("/rest/v1/tasks?") || call.url.includes("/rest/v1/client_portal_tokens?")
  );
  assert.equal(serverWorkspaceCalls.length, 2);
  for (const call of serverWorkspaceCalls) {
    assert.equal(call.headers.get("authorization"), "Bearer " + ACCESS_TOKEN);
    assert.equal(call.headers.get("apikey"), "synthetic-publishable-key");
    assert.equal(call.headers.get("cookie"), null);
    assert.equal(call.headers.get("origin"), null);
  }
  assert.equal(harness.upstreamCalls.some(call => String(call.body || "").includes(REFRESH_TOKEN)), false);
  client.close();
});

test("browser boundary: missing BFF session rejects bootstrap and data reads without legacy fallback", async () => {
  const harness = createHarness();
  const client = harness.client;

  await assert.rejects(client.bootstrap(), error => error.status === 401);
  const response = await client.request("rest", "/rest/v1/tasks?select=*&order=created_at.desc");
  assert.equal(response.status, 401);
  assert.equal(harness.cookieJar.size, 0);
  assert.equal(harness.upstreamCalls.length, 0);
  assert.equal(harness.browserCalls.length, 2);
  assert.ok(harness.browserCalls.every(call => call.url.startsWith(BFF_ORIGIN + "/v1/")));
  assert.deepEqual(harness.storageAccess, { localStorage: 0, sessionStorage: 0 });
  client.close();
});

test("browser boundary: upstream read outage is returned without direct Supabase fallback", async () => {
  const harness = createHarness();
  const client = harness.client;
  await client.login({
    email: "synthetic-admin@example.test",
    password: "synthetic-only-password"
  });
  await client.bootstrap();
  harness.setWorkspaceReadUnavailable(true);

  const response = await client.request("rest", "/rest/v1/tasks?select=*&order=created_at.desc");
  assert.equal(response.status, 503);
  assert.ok(harness.browserCalls.every(call => call.url.startsWith(BFF_ORIGIN + "/v1/")));
  assert.equal(harness.browserCalls.some(call => call.url.includes("supabase.co")), false);
  assert.deepEqual(harness.storageAccess, { localStorage: 0, sessionStorage: 0 });
  client.close();
});
