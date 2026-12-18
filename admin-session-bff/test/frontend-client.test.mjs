import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../../admin-dashboard/admin-session-client.js", import.meta.url), "utf8");
const loginPage = await readFile(new URL("../../admin/index.html", import.meta.url), "utf8");
const dashboardPage = await readFile(new URL("../../admin-dashboard/index.html", import.meta.url), "utf8");

function loadClient() {
  const sandbox = {
    module: { exports: {} },
    Headers,
    URL,
    URLSearchParams,
    fetch,
    BroadcastChannel: undefined,
    console
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: "admin-session-client.js" });
  return sandbox.module.exports.createAdminSessionClient;
}

function makeBroadcastChannelHarness() {
  const messages = [];
  const channel = {
    onmessage: null,
    postMessage(value) { messages.push(value); },
    close() { this.closed = true; },
    deliver(value) {
      if (typeof this.onmessage === "function") this.onmessage({ data: value });
    }
  };
  return { channel, messages, factory: () => channel };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

const csrf = "csrf-token-for-tests-that-is-long-enough-0123456789";

test("bootstrap keeps CSRF in memory and authenticated requests use only the cookie", async () => {
  const calls = [];
  const { channel, messages, factory } = makeBroadcastChannelHarness();
  const create = loadClient();
  const client = create({
    baseUrl: "https://admin-api.example.test",
    broadcastChannelFactory: factory,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith("/v1/session")) {
        return jsonResponse({
          ok: true,
          user: {
            id: "admin-123",
            email: "admin@example.test",
            user_metadata: { full_name: "must be discarded" },
            app_metadata: { role: "must be discarded" }
          },
          csrf_token: csrf,
          expires_at: 123456789
        });
      }
      return jsonResponse({ inserted: true });
    }
  });

  const session = await client.bootstrap();
  assert.equal(session.ok, true);
  assert.equal(session.user.id, "admin-123");
  assert.equal(session.user.email, "admin@example.test");
  assert.deepEqual(Object.keys(session.user), ["id", "email"]);
  assert.equal(session.expires_at, 123456789);
  const response = await client.request("rest", "/rest/v1/leads?select=id", {
    method: "POST",
    body: { business_name: "Synthetic test" }
  });
  assert.equal(response.status, 200);

  assert.equal(calls[0].url, "https://admin-api.example.test/v1/session");
  assert.equal(calls[0].init.credentials, "include");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[1].url, "https://admin-api.example.test/v1/rest/v1/leads?select=id");
  assert.equal(calls[1].init.headers.get("x-csrf-token"), csrf);
  assert.equal(calls[1].init.headers.get("authorization"), null);
  assert.equal(calls[1].init.headers.get("apikey"), null);
  assert.equal(calls[1].init.headers.get("cookie"), null);
  assert.equal(calls[1].init.headers.get("content-type"), "application/json");
  assert.equal(calls[1].init.body, JSON.stringify({ business_name: "Synthetic test" }));
  assert.deepEqual(messages, []);
  assert.equal(channel.closed, undefined);
  client.close();
  assert.equal(channel.closed, true);
});

test("login strips token fields from its return value and never sends browser auth headers", async () => {
  const calls = [];
  const create = loadClient();
  const client = create({
    baseUrl: "https://admin-api.example.test",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return jsonResponse({
        ok: true,
        user: {
          id: "admin-123",
          email: "admin@example.test",
          user_metadata: { full_name: "must be discarded" },
          app_metadata: { role: "must be discarded" }
        },
        csrf_token: csrf,
        access_token: "must-not-escape",
        refresh_token: "must-not-escape"
      }, 201);
    }
  });

  const result = await client.login({ email: "admin@example.test", password: "synthetic-password" });
  assert.equal(result.ok, true);
  assert.equal(result.user.id, "admin-123");
  assert.equal(result.user.email, "admin@example.test");
  assert.deepEqual(Object.keys(result.user), ["id", "email"]);
  assert.equal(result.expires_at, null);
  assert.equal(JSON.stringify(result).includes("must-not-escape"), false);
  assert.equal(calls[0].url, "https://admin-api.example.test/v1/session/login");
  assert.equal(calls[0].init.credentials, "include");
  assert.equal(calls[0].init.headers.get("authorization"), null);
  assert.equal(calls[0].init.headers.get("apikey"), null);
  assert.equal(calls[0].init.body, JSON.stringify({ email: "admin@example.test", password: "synthetic-password" }));
  client.close();
});

test("state-changing proxy requests fail closed until session bootstrap supplies CSRF", async () => {
  let calls = 0;
  const client = loadClient()({
    baseUrl: "https://admin-api.example.test",
    fetchImpl: async () => { calls++; return jsonResponse({ ok: true }); }
  });
  await assert.rejects(
    client.request("rest", "/rest/v1/leads", { method: "POST", body: {} }),
    /bootstrapped/
  );
  assert.equal(calls, 0);
  client.close();
});

test("route family and same-origin checks reject arbitrary URLs and cross-family paths", async () => {
  let calls = 0;
  const client = loadClient()({
    baseUrl: "https://admin-api.example.test",
    fetchImpl: async () => { calls++; return jsonResponse({ ok: true }); }
  });
  await assert.rejects(client.request("rest", "https://attacker.example/rest/v1/leads"), /absolute-path/);
  await assert.rejects(client.request("functions", "/rest/v1/leads"), /selected route family/);
  await assert.rejects(client.request("storage", "//attacker.example/storage/v1/object/x"), /selected route family/);
  assert.equal(calls, 0);
  client.close();
});

test("callers cannot override Authorization, apikey, cookie, origin or CSRF headers", async () => {
  let calls = 0;
  const client = loadClient()({
    baseUrl: "https://admin-api.example.test",
    fetchImpl: async () => { calls++; return jsonResponse({ ok: true }); }
  });
  await assert.rejects(
    client.request("rest", "/rest/v1/leads", {
      method: "GET",
      headers: { Authorization: "Bearer fake", apikey: "fake" }
    }),
    /managed by the admin BFF/
  );
  assert.equal(calls, 0);
  client.close();
});

test("401 responses invalidate the in-memory CSRF token and notify same-tab listeners", async () => {
  let calls = 0;
  const events = [];
  const client = loadClient()({
    baseUrl: "https://admin-api.example.test",
    fetchImpl: async (url) => {
      calls++;
      if (String(url).endsWith("/v1/session")) {
        return jsonResponse({ ok: true, user: { id: "admin-123" }, csrf_token: csrf });
      }
      return jsonResponse({ error: "session_expired" }, 401);
    }
  });
  client.onSessionEvent((event) => events.push(event));
  await client.bootstrap();
  const response = await client.request("rest", "/rest/v1/leads");
  assert.equal(response.status, 401);
  await assert.rejects(client.request("rest", "/rest/v1/leads", { method: "POST", body: {} }), /bootstrapped/);
  assert.equal(calls, 2);
  assert.equal(JSON.stringify(events), JSON.stringify([{ type: "session-invalid", remote: false }]));
  client.close();
});

test("remote logout notification clears the in-memory CSRF token without forwarding secret data", async () => {
  const { channel, messages, factory } = makeBroadcastChannelHarness();
  const events = [];
  const client = loadClient()({
    baseUrl: "https://admin-api.example.test",
    broadcastChannelFactory: factory,
    fetchImpl: async () => jsonResponse({ ok: true, user: { id: "admin-123" }, csrf_token: csrf })
  });
  client.onSessionEvent((event) => events.push(event));
  await client.bootstrap();
  channel.deliver({ type: "logout", access_token: "untrusted-message" });
  assert.equal(JSON.stringify(events), JSON.stringify([{ type: "logout", remote: true }]));
  assert.deepEqual(messages, []);
  await assert.rejects(client.request("rest", "/rest/v1/leads", { method: "POST", body: {} }), /bootstrapped/);
  client.close();
});

test("Storage requests preserve raw Response bodies for file workflows", async () => {
  const calls = [];
  const client = loadClient()({
    baseUrl: "https://admin-api.example.test",
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "application/pdf" }
      });
    }
  });
  const response = await client.request("storage", "/storage/v1/object/sign/swayphics-budget-receipts/file.pdf");
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Array.from(new Uint8Array(await response.arrayBuffer())), [1, 2, 3]);
  assert.equal(calls[0].url, "https://admin-api.example.test/v1/storage/v1/object/sign/swayphics-budget-receipts/file.pdf");
  client.close();
});

test("BFF client source never accesses browser credential storage", () => {
  assert.equal(/localStorage|sessionStorage/.test(source), false);
});


test("shared client factory is loaded before dashboard modules but remains inactive", () => {
  assert.ok(loginPage.includes('src="../admin-dashboard/admin-session-client.js?v=20261217-bff-client-contract-1"'));
  assert.ok(loginPage.includes('src="../admin-dashboard/admin-session-startup.js?v=20261218-identity-bootstrap-adapter-1"'));
  const factoryIndex = dashboardPage.indexOf('src="admin-session-client.js?v=20261217-bff-client-contract-1"');
  const adapterIndex = dashboardPage.indexOf('src="admin-session-startup.js?v=20261218-identity-bootstrap-adapter-1"');
  const headEndIndex = dashboardPage.indexOf("</head>");
  const authStartIndex = dashboardPage.indexOf("window.swayphicsAdminSessionReady = verifyAdminSession()");
  const workspaceIndex = dashboardPage.indexOf('src="admin-workspace.js');
  assert.ok(factoryIndex >= 0);
  assert.ok(adapterIndex > factoryIndex);
  assert.ok(factoryIndex < headEndIndex);
  assert.ok(adapterIndex < headEndIndex);
  assert.ok(authStartIndex > adapterIndex);
  assert.ok(workspaceIndex > authStartIndex);
  assert.equal(/createAdminSessionClient\s*\(/.test(loginPage + dashboardPage), false);
  assert.equal(/createAdminSessionStartupAdapter\s*\(/.test(loginPage + dashboardPage), false);
});
