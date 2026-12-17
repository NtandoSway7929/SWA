import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import https from "node:https";
import { handleRequest } from "./src/handler.mjs";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const requirePlaywright = createRequire(join(process.env.PLAYWRIGHT_PACKAGE_ROOT || "", "package.json"));
const { chromium } = requirePlaywright("playwright");
const CERT_PATH = process.env.TLS_CERT_PATH;
const KEY_PATH = process.env.TLS_KEY_PATH;
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ACCESS_TOKEN = "chromium-synthetic-server-only-access-token";
const REFRESH_TOKEN = "chromium-synthetic-server-only-refresh-token";
const CSRF_TOKEN = "chromium-synthetic-csrf-token-long-enough-for-the-browser-test";
const COOKIE_NAME = "__Host-swayphics_admin_session";
const ARTIFACT_DIRECTORY = join(currentDirectory, "artifacts", "admin-session-bff-chromium");

let browser;
let frontendServer;
let bffServer;
let attackerServer;
let attackerOrigin;
let frontendOrigin;
let bffOrigin;
let serverEnvironment;
let browserRequestLog;
let upstreamRequestLog;
let sessionObjects;
let failWorkspaceReads;

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    if (!server || !server.listening) return resolve();
    server.close((error) => error ? reject(error) : resolve());
  });
}

async function readRequestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

function createSessionStub() {
  return {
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
        accessTokenExpiresAt: this.record.accessTokenExpiresAt,
        refreshPending: false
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
}

function syntheticAuthFetch(input, init = {}) {
  const url = new URL(String(input));
  const headers = new Headers(init.headers || {});
  upstreamRequestLog.push({
    url: url.href,
    method: String(init.method || "GET").toUpperCase(),
    headers,
    body: init.body || null
  });

  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
    return Promise.resolve(Response.json({
      access_token: ACCESS_TOKEN,
      refresh_token: REFRESH_TOKEN,
      expires_in: 3600,
      expires_at: Math.floor((Date.now() + 3600000) / 1000),
      user: { id: USER_ID }
    }));
  }
  if (url.pathname === "/auth/v1/user") {
    return Promise.resolve(Response.json({ id: USER_ID, email: "chromium-admin@example.test" }));
  }
  if (
    url.pathname === "/rest/v1/admin_users" &&
    url.searchParams.get("select") === "user_id,active"
  ) {
    return Promise.resolve(Response.json([{ user_id: USER_ID, active: true }]));
  }
  if (url.pathname === "/rest/v1/tasks") {
    if (failWorkspaceReads) return Promise.resolve(new Response("synthetic upstream outage", { status: 503 }));
    return Promise.resolve(Response.json([{
      id: "22222222-2222-4222-8222-222222222222",
      title: "Chromium synthetic task",
      status: "pending"
    }]));
  }
  if (url.pathname === "/rest/v1/client_portal_tokens") {
    if (failWorkspaceReads) return Promise.resolve(new Response("synthetic upstream outage", { status: 503 }));
    return Promise.resolve(Response.json([{
      id: "33333333-3333-4333-8333-333333333333",
      client_id: "44444444-4444-4444-8444-444444444444",
      active: true,
      expires_at: "2027-03-17T10:00:00Z",
      last_used_at: null,
      created_at: "2026-12-17T10:00:00Z"
    }]));
  }
  if (url.pathname === "/auth/v1/logout") {
    return Promise.resolve(new Response(null, { status: 204 }));
  }
  return Promise.reject(new Error("Unexpected synthetic upstream request: " + url.pathname));
}

function createEnvironment() {
  sessionObjects = new Map();
  browserRequestLog = [];
  upstreamRequestLog = [];
  failWorkspaceReads = false;
  return {
    SUPABASE_URL: "https://synthetic-project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "synthetic-publishable-key",
    SESSION_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString("base64"),
    LOGIN_RATE_LIMIT_HMAC_KEY: Buffer.alloc(32, 7).toString("base64"),
    ADMIN_ALLOWED_ORIGINS: frontendOrigin,
    LOGIN_ACCOUNT_LIMITER: {
      async limit() {
        return { success: true };
      }
    },
    SESSIONS: {
      idFromName(name) { return name; },
      get(name) {
        if (!sessionObjects.has(name)) sessionObjects.set(name, createSessionStub());
        return sessionObjects.get(name);
      }
    },
    AUTH_FETCH: syntheticAuthFetch
  };
}

function buildFrontendHtml() {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin BFF Chromium Test</title></head>
<body>
  <h1>Admin BFF Chromium Acceptance</h1>
  <button id="login" type="button">Sign in</button>
  <button id="bootstrap" type="button">Bootstrap session</button>
  <button id="read" type="button">Read workspace</button>
  <button id="logout" type="button">Sign out</button>
  <output id="result" aria-live="polite">ready</output>
  <script src="/admin-session-client.js"></script>
  <script>
    (function () {
      "use strict";
      const client = window.SwayphicsAdminSessionClient.createAdminSessionClient({
        baseUrl: ${JSON.stringify(bffOrigin)}
      });
      window.__adminBffTestClient = client;
      const output = document.getElementById("result");
      function report(value) { output.textContent = value; }
      async function run(label, operation) {
        try { report(label + ":running"); await operation(); }
        catch (error) { report(label + ":error:" + String(error.status || error.code || error.message)); }
      }
      document.getElementById("login").addEventListener("click", () => run("login", async () => {
        const session = await client.login({
          email: "chromium-admin@example.test",
          password: "chromium-synthetic-password"
        });
        report("login:ok:" + session.user.id);
      }));
      document.getElementById("bootstrap").addEventListener("click", () => run("bootstrap", async () => {
        const session = await client.bootstrap();
        report("bootstrap:ok:" + session.user.id);
      }));
      document.getElementById("read").addEventListener("click", () => run("read", async () => {
        const tasksResponse = await client.request("rest", "/rest/v1/tasks?select=*&order=created_at.desc");
        if (!tasksResponse.ok) { report("read:error:" + tasksResponse.status); return; }
        const tasks = await tasksResponse.json();
        const portalResponse = await client.request(
          "rest",
          "/rest/v1/client_portal_tokens?select=id%2Cclient_id%2Cactive%2Cexpires_at%2Clast_used_at%2Ccreated_at&order=created_at.desc"
        );
        if (!portalResponse.ok) { report("read:error:" + portalResponse.status); return; }
        const portalTokens = await portalResponse.json();
        report("read:ok:" + tasks.length + ":" + portalTokens.length + ":" + tasks[0].title);
      }));
      document.getElementById("logout").addEventListener("click", () => run("logout", async () => {
        await client.logout();
        report("logout:ok");
      }));
    })();
  </script>
</body>
</html>`;
}

before(async () => {
  assert.ok(CERT_PATH && KEY_PATH, "ephemeral TLS certificate paths must be provided by CI");
  const [cert, key] = await Promise.all([readFile(CERT_PATH), readFile(KEY_PATH)]);
  const tls = { cert, key };

  serverEnvironment = createEnvironment();
  bffServer = https.createServer(tls, async (incoming, outgoing) => {
    try {
      const body = await readRequestBody(incoming);
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
      }
      const requestUrl = new URL(incoming.url || "/", bffOrigin).href;
      const method = String(incoming.method || "GET").toUpperCase();
      const request = new Request(requestUrl, {
        method,
        headers,
        ...(body && !["GET", "HEAD"].includes(method) ? { body } : {})
      });
      const requestLogEntry = {
        url: requestUrl,
        method,
        origin: headers.get("origin"),
        cookie: headers.get("cookie"),
        authorization: headers.get("authorization"),
        apikey: headers.get("apikey"),
        requestedMethod: headers.get("access-control-request-method"),
        requestedHeaders: headers.get("access-control-request-headers")
      };
      browserRequestLog.push(requestLogEntry);
      const response = await handleRequest(request, serverEnvironment);
      requestLogEntry.responseStatus = response.status;
      for (const [name, value] of response.headers.entries()) {
        if (name !== "set-cookie") outgoing.setHeader(name, value);
      }
      const cookie = response.headers.get("set-cookie");
      if (cookie) outgoing.setHeader("set-cookie", cookie);
      const responseBody = ["HEAD", "204", "304"].includes(method) || response.status === 204
        ? Buffer.alloc(0)
        : Buffer.from(await response.arrayBuffer());
      outgoing.writeHead(response.status);
      outgoing.end(responseBody);
    } catch {
      outgoing.writeHead(500, { "cache-control": "no-store", "content-type": "application/json" });
      outgoing.end(JSON.stringify({ error: "synthetic_test_server_error" }));
    }
  });
  const bffPort = await listen(bffServer);
  bffOrigin = "https://127.0.0.1:" + bffPort;

  const browserScript = await readFile(join(currentDirectory, "..", "admin-dashboard", "admin-session-client.js"));
  frontendServer = https.createServer(tls, (incoming, outgoing) => {
    const pathname = new URL(incoming.url || "/", "https://127.0.0.1").pathname;
    if (pathname === "/admin-session-client.js") {
      outgoing.writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "no-store"
      });
      outgoing.end(browserScript);
      return;
    }
    if (pathname === "/" || pathname === "/index.html") {
      outgoing.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store"
      });
      outgoing.end(buildFrontendHtml());
      return;
    }
    outgoing.writeHead(404, { "content-type": "text/plain" });
    outgoing.end("Not found");
  });
  const frontendPort = await listen(frontendServer);
  frontendOrigin = "https://127.0.0.1:" + frontendPort;
  serverEnvironment.ADMIN_ALLOWED_ORIGINS = frontendOrigin;

  attackerServer = https.createServer(tls, (incoming, outgoing) => {
    const html = `<!doctype html><html><body><output id="result">starting</output><script>
      fetch(${JSON.stringify("https://127.0.0.1:")} + ${JSON.stringify(bffPort)} + "/v1/session", {
        method: "GET",
        credentials: "include",
        headers: { "content-type": "application/json" }
      }).then(response => {
        document.querySelector("#result").textContent = "unexpectedly-allowed:" + response.status;
      }).catch(() => {
        document.querySelector("#result").textContent = "blocked-by-cors";
      });
    </script></body></html>`;
    outgoing.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    outgoing.end(html);
  });
  const attackerPort = await listen(attackerServer);
  attackerOrigin = "https://127.0.0.1:" + attackerPort;

  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
});

after(async () => {
  if (browser) await browser.close();
  await closeServer(frontendServer);
  await closeServer(attackerServer);
  await closeServer(bffServer);
});

async function newTestPage() {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const externalRequests = [];
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith(frontendOrigin) && !url.startsWith(bffOrigin)) externalRequests.push(url);
  });
  await page.goto(frontendOrigin + "/", { waitUntil: "load" });
  return { context, page, externalRequests };
}

async function clickAndWait(page, id, expectedText) {
  await page.locator("#" + id).click();
  await page.waitForFunction(
    expected => document.querySelector("#result")?.textContent === expected,
    expectedText
  );
  assert.equal(await page.locator("#result").textContent(), expectedText);
}

test("Chromium: HttpOnly host cookie, CORS, login, bootstrap, workspace reads and logout", async () => {
  const { context, page, externalRequests } = await newTestPage();
  try {
    await clickAndWait(page, "login", "login:ok:" + USER_ID);
    const cookiesAfterLogin = await context.cookies(bffOrigin);
    const sessionCookie = cookiesAfterLogin.find(cookie => cookie.name === COOKIE_NAME);
    assert.ok(sessionCookie, "the browser must store the BFF session cookie");
    assert.equal(sessionCookie.httpOnly, true);
    assert.equal(sessionCookie.secure, true);
    assert.equal(sessionCookie.sameSite, "Lax");
    assert.equal(sessionCookie.path, "/");
    assert.equal(sessionCookie.domain, "127.0.0.1");

    const browserStorage = await page.evaluate(() => ({
      visibleCookies: document.cookie,
      localStorageKeys: Object.keys(localStorage),
      sessionStorageKeys: Object.keys(sessionStorage)
    }));
    assert.equal(browserStorage.visibleCookies.includes(COOKIE_NAME), false);
    assert.deepEqual(browserStorage.localStorageKeys, []);
    assert.deepEqual(browserStorage.sessionStorageKeys, []);

    await clickAndWait(page, "bootstrap", "bootstrap:ok:" + USER_ID);
    await clickAndWait(page, "read", "read:ok:1:1:Chromium synthetic task");

    const actualRequests = browserRequestLog.filter(call => call.method !== "OPTIONS");
    assert.ok(actualRequests.some(call => call.url.endsWith("/v1/session/login")));
    assert.ok(actualRequests.some(call => call.url.endsWith("/v1/session")));
    assert.ok(actualRequests.some(call => call.url.includes("/v1/rest/v1/tasks?")));
    assert.ok(actualRequests.some(call => call.url.includes("/v1/rest/v1/client_portal_tokens?")));
    assert.ok(actualRequests.every(call => call.origin === frontendOrigin));
    assert.ok(actualRequests.every(call => !call.authorization && !call.apikey));
    const bootstrapCall = actualRequests.find(call => call.url.endsWith("/v1/session"));
    const readCalls = actualRequests.filter(call => call.url.includes("/v1/rest/v1/"));
    assert.ok(!String(actualRequests.find(call => call.url.endsWith("/v1/session/login")).cookie || "").includes(COOKIE_NAME));
    assert.ok(bootstrapCall.cookie?.includes(COOKIE_NAME));
    assert.ok(readCalls.every(call => call.cookie?.includes(COOKIE_NAME)));

    const upstreamWorkspaceCalls = upstreamRequestLog.filter(call =>
      call.url.includes("/rest/v1/tasks?") || call.url.includes("/rest/v1/client_portal_tokens?")
    );
    assert.equal(upstreamWorkspaceCalls.length, 2);
    for (const call of upstreamWorkspaceCalls) {
      assert.equal(call.headers.get("authorization"), "Bearer " + ACCESS_TOKEN);
      assert.equal(call.headers.get("apikey"), "synthetic-publishable-key");
      assert.equal(call.headers.get("cookie"), null);
      assert.equal(call.headers.get("origin"), null);
    }
    assert.equal(upstreamRequestLog.some(call => String(call.body || "").includes(REFRESH_TOKEN)), false);
    assert.deepEqual(externalRequests, []);

    await clickAndWait(page, "logout", "logout:ok");
    assert.equal((await context.cookies(bffOrigin)).some(cookie => cookie.name === COOKIE_NAME), false);
    assert.equal(await page.evaluate(() => document.cookie), "");
  } catch (error) {
    await mkdir(ARTIFACT_DIRECTORY, { recursive: true });
    await page.screenshot({ path: join(ARTIFACT_DIRECTORY, "chromium-main-flow-failure.png"), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await context.close();
  }
});

test("Chromium: missing session and upstream failures never fall back to direct Supabase", async () => {
  {
    const { context, page, externalRequests } = await newTestPage();
    try {
      await clickAndWait(page, "bootstrap", "bootstrap:error:401");
      await clickAndWait(page, "read", "read:error:401");
      assert.deepEqual(externalRequests, []);
      assert.equal((await context.cookies(bffOrigin)).some(cookie => cookie.name === COOKIE_NAME), false);
    } finally {
      await context.close();
    }
  }

  {
    const { context, page, externalRequests } = await newTestPage();
    try {
      await clickAndWait(page, "login", "login:ok:" + USER_ID);
      await clickAndWait(page, "bootstrap", "bootstrap:ok:" + USER_ID);
      failWorkspaceReads = true;
      await clickAndWait(page, "read", "read:error:503");
      assert.deepEqual(externalRequests, []);
    } finally {
      failWorkspaceReads = false;
      await context.close();
    }
  }
});

test("Chromium: browser blocks an unapproved cross-origin session request", async () => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  try {
    await page.goto(attackerOrigin + "/", { waitUntil: "load" });
    await page.waitForFunction(
      () => document.querySelector("#result")?.textContent === "blocked-by-cors"
    );
    assert.equal(await page.locator("#result").textContent(), "blocked-by-cors");
    const deniedPreflight = browserRequestLog.find(call =>
      call.origin === attackerOrigin &&
      call.method === "OPTIONS" &&
      call.requestedMethod === "GET" &&
      call.responseStatus === 403
    );
    assert.ok(deniedPreflight, "the BFF must reject the browser's unapproved Origin preflight");
  } finally {
    await context.close();
  }
});
