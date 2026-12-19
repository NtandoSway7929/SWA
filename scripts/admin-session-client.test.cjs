const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const clientPath = path.join(
  __dirname,
  "..",
  "admin-dashboard",
  "admin-session-client.js"
);
const source = fs.readFileSync(clientPath, "utf8");
const ADMIN_ORIGIN = "https://admin.swayphics.co.za";

function createClient(fetchImpl, origin = ADMIN_ORIGIN) {
  const sandbox = {
    fetch: fetchImpl,
    location: { origin },
    URL
  };
  vm.runInNewContext(source, sandbox, {
    filename: "admin-session-client.js",
    timeout: 1000
  });
  return sandbox.SwayphicsAdminSession;
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
  };
}

test("signIn uses the BFF login route, sends only credentials and relies on the HttpOnly cookie", async () => {
  const calls = [];
  const client = createClient(async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      authenticated: true,
      user: { id: "admin-user-id", email: "admin@example.com" },
      expiresAt: 1800000000000
    });
  });

  const result = await client.signIn(" admin@example.com ", "correct-password");

  assert.equal(result.authenticated, true);
  assert.equal(result.user.email, "admin@example.com");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/login");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    email: "admin@example.com",
    password: "correct-password"
  });
  assert.equal(calls[0].init.credentials, "same-origin");
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.equal(calls[0].init.headers["Content-Type"], "application/json");
});

test("getSession calls only the session endpoint and sends no browser bearer token", async () => {
  const calls = [];
  const client = createClient(async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({
      authenticated: true,
      user: { id: "admin-user-id", email: "admin@example.com" },
      expiresAt: 1800000000000
    });
  });

  const result = await client.getSession();

  assert.equal(result.authenticated, true);
  assert.equal(calls[0].url, "/api/session");
  assert.equal(calls[0].init.method, "GET");
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.headers.Authorization, undefined);
  assert.equal(calls[0].init.credentials, "same-origin");
});

test("signOut posts an empty JSON object so the BFF can clear the HttpOnly cookie", async () => {
  const calls = [];
  const client = createClient(async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 204,
      json: async () => { throw new Error("204 responses have no JSON body"); }
    };
  });

  const result = await client.signOut();

  assert.equal(result, null);
  assert.equal(calls[0].url, "/api/logout");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), {});
  assert.equal(calls[0].init.credentials, "same-origin");
});

test("request supports only a same-origin named admin API route", async () => {
  const calls = [];
  const client = createClient(async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ ok: true });
  });

  await client.request("/api/admin/payment-reconciliation/overview");
  await client.request("/api/admin/payment-reconciliation/cases/44444444-4444-4444-8444-444444444444/status", {
    method: "POST",
    body: { status: "investigating", expected_updated_at: "2026-12-18T10:00:00Z" }
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/api/admin/payment-reconciliation/overview");
  assert.equal(calls[1].url, "/api/admin/payment-reconciliation/cases/44444444-4444-4444-8444-444444444444/status");
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.credentials, "same-origin");
});

test("request preserves bounded query strings for server-validated pagination", async () => {
  const calls = [];
  const client = createClient(async (url, init) => {
    calls.push({ url, init });
    return jsonResponse({ ok: true });
  });

  await client.request(
    "/api/admin/payment-reconciliation/cases/44444444-4444-4444-8444-444444444444/history?evidence_offset=100&action_offset=200"
  );

  assert.equal(
    calls[0].url,
    "/api/admin/payment-reconciliation/cases/44444444-4444-4444-8444-444444444444/history?evidence_offset=100&action_offset=200"
  );
});

test("request rejects external URLs, protocol-relative URLs, fragments and non-admin paths", async () => {
  const client = createClient(async () => jsonResponse({ ok: true }));

  for (const pathValue of [
    "https://evil.example/api/admin/manual-payments",
    "//evil.example/api/admin/manual-payments",
    "https://admin.swayphics.co.za.evil.example/api/admin/manual-payments",
    "/api/admin/manual-payments#fragment",
    "/api/admin-manual-payments",
    "/auth/v1/token?grant_type=password"
  ]) {
    await assert.rejects(
      client.request(pathValue),
      (error) => error && error.name === "TypeError"
    );
  }
});

test("request rejects arbitrary methods and caller-supplied transport options", async () => {
  const client = createClient(async () => jsonResponse({ ok: true }));

  await assert.rejects(
    client.request("/api/admin/manual-payments/queue", { method: "DELETE" }),
    (error) => error && error.name === "TypeError"
  );
  await assert.rejects(
    client.request("/api/admin/manual-payments/queue", {
      method: "GET",
      headers: { Authorization: "Bearer browser-token" }
    }),
    (error) => error && error.name === "TypeError"
  );
  await assert.rejects(
    client.request("/api/admin/manual-payments/queue", {
      method: "GET",
      credentials: "include"
    }),
    (error) => error && error.name === "TypeError"
  );
});

test("GET requests reject request bodies and mutation requests require JSON objects", async () => {
  const client = createClient(async () => jsonResponse({ ok: true }));

  await assert.rejects(
    client.request("/api/admin/manual-payments/queue", {
      method: "GET",
      body: {}
    }),
    (error) => error && error.name === "TypeError"
  );
  await assert.rejects(
    client.request("/api/admin/manual-payments", { method: "POST" }),
    (error) => error && error.name === "TypeError"
  );
  await assert.rejects(
    client.request("/api/admin/manual-payments", { method: "POST", body: [] }),
    (error) => error && error.name === "TypeError"
  );
});

test("non-success JSON responses become bounded AdminSessionError objects", async () => {
  const client = createClient(async () => jsonResponse({
    error: "This session is no longer active.",
    code: "ADMIN_REVOKED"
  }, 403));

  await assert.rejects(
    client.getSession(),
    (error) => {
      assert.equal(error.name, "AdminSessionError");
      assert.equal(error.status, 403);
      assert.equal(error.code, "ADMIN_REVOKED");
      assert.equal(error.message, "This session is no longer active.");
      return true;
    }
  );
});

test("invalid JSON and non-object JSON responses are rejected", async () => {
  const invalidJson = createClient(async () => ({
    ok: true,
    status: 200,
    json: async () => { throw new Error("invalid json"); }
  }));
  const nonObject = createClient(async () => jsonResponse(["not", "an", "object"]));

  await assert.rejects(
    invalidJson.getSession(),
    (error) => error && error.name === "AdminSessionError" && error.status === 200
  );
  await assert.rejects(
    nonObject.getSession(),
    (error) => error && error.name === "AdminSessionError"
  );
});

test("network failures become a safe service error while AbortError is preserved", async () => {
  const unavailable = createClient(async () => { throw new Error("socket details must not leak"); });
  const aborted = createClient(async () => {
    const error = new Error("aborted");
    error.name = "AbortError";
    throw error;
  });

  await assert.rejects(
    unavailable.getSession(),
    (error) => error && error.name === "AdminSessionError" &&
      error.status === 0 &&
      !error.message.includes("socket details")
  );
  await assert.rejects(
    aborted.getSession(),
    (error) => error && error.name === "AbortError"
  );
});

test("the client source does not read localStorage or create an Authorization header", () => {
  assert.equal(source.includes("localStorage"), false);
  assert.equal(source.includes("access_token"), false);
  assert.equal(source.includes("refresh_token"), false);
  assert.equal(source.includes("Authorization"), false);
});

test("signIn rejects missing credentials before sending a request", async () => {
  let fetchCount = 0;
  const client = createClient(async () => {
    fetchCount += 1;
    return jsonResponse({ authenticated: true });
  });

  await assert.rejects(client.signIn("", "password"), { name: "TypeError" });
  await assert.rejects(client.signIn("admin@example.com", ""), { name: "TypeError" });
  assert.equal(fetchCount, 0);
});
