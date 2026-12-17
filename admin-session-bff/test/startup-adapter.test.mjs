import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(
  new URL("../../admin-dashboard/admin-session-startup.js", import.meta.url),
  "utf8"
);
const loginPage = await readFile(new URL("../../admin/index.html", import.meta.url), "utf8");
const dashboardPage = await readFile(new URL("../../admin-dashboard/index.html", import.meta.url), "utf8");

function loadAdapter() {
  const sandbox = { module: { exports: {} } };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(source, sandbox, { filename: "admin-session-startup.js" });
  return sandbox.module.exports;
}

function session(user = { id: "admin-123", email: "admin@example.test" }) {
  return { ok: true, user, expires_at: null };
}

test("startup adapter projects only the BFF verified identity for dashboard state", async () => {
  const calls = [];
  const client = {
    async bootstrap() {
      calls.push("bootstrap");
      return session({
        id: "admin-123",
        email: "admin@example.test",
        user_metadata: { full_name: "must be discarded" },
        app_metadata: { role: "must be discarded" },
        access_token: "must-not-escape"
      });
    },
    async login(credentials) {
      calls.push(["login", credentials.email]);
      return session({ id: "admin-456", email: "second@example.test", app_metadata: { role: "discard" } });
    },
    async logout() { calls.push("logout"); return true; },
    onSessionEvent(listener) { calls.push(["listener", typeof listener]); return () => calls.push("unsubscribe"); },
    close() { calls.push("close"); }
  };
  const adapter = loadAdapter().createAdminSessionStartupAdapter(client);

  const user = await adapter.bootstrapCurrentUser();
  assert.deepEqual({ id: user.id, email: user.email }, {
    id: "admin-123",
    email: "admin@example.test"
  });
  assert.deepEqual(Object.keys(user), ["id", "email"]);
  assert.equal(Object.isFrozen(user), true);
  assert.equal(JSON.stringify(user).includes("must-not-escape"), false);

  const loginUser = await adapter.loginCurrentUser({
    email: "second@example.test",
    password: "synthetic-password"
  });
  assert.deepEqual({ id: loginUser.id, email: loginUser.email }, {
    id: "admin-456",
    email: "second@example.test"
  });

  await adapter.logout();
  adapter.onSessionEvent(() => {});
  adapter.close();
  assert.deepEqual(calls, [
    "bootstrap",
    ["login", "second@example.test"],
    "logout",
    ["listener", "function"],
    "close"
  ]);
});

test("startup adapter propagates BFF bootstrap failures without a legacy fallback", async () => {
  const failure = new Error("synthetic BFF outage");
  const calls = [];
  const adapter = loadAdapter().createAdminSessionStartupAdapter({
    async bootstrap() { calls.push("bff-bootstrap"); throw failure; },
    async login() { calls.push("bff-login"); return session(); },
    async logout() { calls.push("bff-logout"); }
  });

  await assert.rejects(adapter.bootstrapCurrentUser(), error => error === failure);
  assert.deepEqual(calls, ["bff-bootstrap"]);
});

test("startup adapter rejects malformed identities instead of inventing defaults", async () => {
  for (const user of [
    null,
    {},
    { id: "" },
    { id: "admin-123", email: "" },
    { id: "admin-123", email: "invalid\nexample.test" },
    { id: "admin-123", email: "x".repeat(255) }
  ]) {
    const adapter = loadAdapter().createAdminSessionStartupAdapter({
      async bootstrap() { return { ok: true, user }; },
      async login() { return { ok: true, user }; },
      async logout() { return true; }
    });
    await assert.rejects(adapter.bootstrapCurrentUser(), /identity|email address/i);
  }
});

test("startup adapter script is loaded before dashboard startup code but remains inert", () => {
  const loginClient = loginPage.indexOf('src="../admin-dashboard/admin-session-client.js?v=20261217-bff-client-contract-1"');
  const loginAdapter = loginPage.indexOf('src="../admin-dashboard/admin-session-startup.js?v=20261218-identity-bootstrap-adapter-1"');
  const loginAuthHandler = loginPage.indexOf("SUPABASE AUTH");
  assert.ok(loginClient >= 0);
  assert.ok(loginAdapter > loginClient);
  assert.ok(loginAuthHandler > loginAdapter);

  const dashboardClient = dashboardPage.indexOf('src="admin-session-client.js?v=20261217-bff-client-contract-1"');
  const dashboardAdapter = dashboardPage.indexOf('src="admin-session-startup.js?v=20261218-identity-bootstrap-adapter-1"');
  const workspace = dashboardPage.indexOf('src="admin-workspace.js');
  assert.ok(dashboardClient >= 0);
  assert.ok(dashboardAdapter > dashboardClient);
  assert.ok(workspace > dashboardAdapter);

  assert.equal(/createAdminSessionStartupAdapter\s*\(/.test(loginPage + dashboardPage), false);
});
