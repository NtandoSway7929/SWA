"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const test = require("node:test");
const {
  createAdminMfaController,
  getAuthenticatorAssuranceLevel
} = require("../admin/admin-mfa-login.js");

const root = path.resolve(__dirname, "..");
const loginHtml = fs.readFileSync(path.join(root, "admin", "index.html"), "utf8");
const loginScript = fs.readFileSync(path.join(root, "admin", "admin-mfa-login.js"), "utf8");

const ACCESS_KEY = "swayphics_admin_access_token";
const REFRESH_KEY = "swayphics_admin_refresh_token";
const MARKER_KEY = "swayphics_admin_welcome_pending";

function jwt(aal, userId = "admin-1") {
  const payload = Buffer.from(JSON.stringify({
    sub: userId,
    aal,
    exp: 4102444800
  })).toString("base64url");
  return "header." + payload + ".signature";
}

class FakeElement {
  constructor(id) {
    this.id = id;
    this.value = "";
    this.textContent = "";
    this.className = "";
    this.hidden = false;
    this.disabled = false;
    this.children = [];
    this.listeners = {};
    this.src = "";
  }

  addEventListener(name, callback) {
    this.listeners[name] = callback;
  }

  appendChild(child) {
    this.children.push(child);
    return child;
  }

  replaceChildren(...children) {
    this.children = children;
  }

  removeAttribute(name) {
    if (name === "src") this.src = "";
  }
}

class FakeDocument {
  constructor() {
    this.elements = new Map();
  }

  getElementById(id) {
    if (!this.elements.has(id)) {
      this.elements.set(id, new FakeElement(id));
    }
    return this.elements.get(id);
  }

  createElement(tagName) {
    return new FakeElement(tagName);
  }
}

function makeHarness({
  verifiedFactors = true,
  verifiedAal = "aal2",
  disableMfa = false,
  failPassword = false,
  existingSession = false
} = {}) {
  const document = new FakeDocument();
  document.getElementById("admin-email").value = "admin@example.invalid";
  document.getElementById("admin-password").value = "test-password";

  const values = new Map();
  const originalAccess = existingSession ? "existing-admin-access-token" : null;
  const originalRefresh = existingSession ? "existing-admin-refresh-token" : null;
  if (existingSession) {
    values.set(ACCESS_KEY, originalAccess);
    values.set(REFRESH_KEY, originalRefresh);
  }
  const localWrites = [];
  const calls = [];
  const sessionValues = new Map();
  const userId = "admin-1";

  const localStorage = {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      localWrites.push({ key, value });
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    }
  };

  const sessionStorage = {
    getItem(key) {
      return sessionValues.has(key) ? sessionValues.get(key) : null;
    },
    setItem(key, value) {
      sessionValues.set(key, String(value));
    },
    removeItem(key) {
      sessionValues.delete(key);
    }
  };

  const pendingSession = {
    access_token: jwt("aal1", userId),
    refresh_token: "pending-refresh-token",
    user: { id: userId }
  };

  const verifiedSession = {
    access_token: jwt(verifiedAal, userId),
    refresh_token: "verified-refresh-token",
    user: { id: userId }
  };

  async function fetch(url, init) {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : null;

    calls.push({ pathname, search: parsed.search, method, body, headers: init.headers });

    // A first-factor session must never be written to persistent browser storage.
    if (/\/factors/.test(pathname) || /\/auth\/v1\/user$/.test(pathname)) {
      assert.equal(localStorage.getItem(ACCESS_KEY), originalAccess);
      assert.equal(localStorage.getItem(REFRESH_KEY), originalRefresh);
    }

    let payload = {};
    let status = 200;

    if (pathname.endsWith("/auth/v1/token")) {
      if (failPassword) {
        status = 401;
        payload = { message: "Synthetic invalid password." };
      } else {
        payload = pendingSession;
      }
    } else if (pathname.endsWith("/auth/v1/user")) {
      payload = { id: userId };
    } else if (pathname === "/rest/v1/auth/factors" && method === "GET") {
      if (disableMfa) {
        status = 403;
        payload = { code: "mfa_disabled", message: "MFA enrollment is not enabled" };
      } else {
        payload = verifiedFactors
          ? [{
              id: "factor-1",
              factor_type: "totp",
              status: "verified",
              friendly_name: "Work authenticator"
            }]
          : [];
      }
    } else if (pathname.endsWith("/auth/v1/factors") && method === "POST") {
      if (disableMfa) {
        status = 403;
        payload = { code: "mfa_disabled", message: "MFA enrollment is not enabled" };
      } else {
        payload = {
          id: "new-factor",
          factor_type: "totp",
          status: "unverified",
          totp: {
            qr_code: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
            secret: "TEST-SECRET-KEY"
          }
        };
      }
    } else if (/\/auth\/v1\/factors\/[^/]+\/challenge$/.test(pathname)) {
      payload = { id: "challenge-1", expires_at: "2099-01-01T00:00:00Z" };
    } else if (/\/auth\/v1\/factors\/[^/]+\/verify$/.test(pathname)) {
      assert.equal(body.challenge_id, "challenge-1");
      assert.match(body.code, /^\d{6,8}$/);
      payload = verifiedSession;
    } else if (pathname.endsWith("/auth/v1/logout")) {
      payload = {};
    } else {
      status = 404;
      payload = { message: "Unexpected test endpoint" };
    }

    return {
      ok: status >= 200 && status < 300,
      status,
      async json() { return payload; }
    };
  }

  const location = { href: "" };
  const browserWindow = {
    document,
    fetch,
    localStorage,
    sessionStorage,
    location,
    setTimeout(callback) { callback(); },
    Blob,
    URL
  };

  const controller = createAdminMfaController(browserWindow);
  controller.attach();

  return {
    browserWindow,
    document,
    calls,
    localStorage,
    localWrites,
    sessionStorage
  };
}

test("sign-in page uses an external MFA controller and contains a TOTP verification panel", () => {
  assert.match(loginHtml, /admin-mfa-login\.js/);
  assert.match(loginHtml, /id="admin-mfa-panel"/);
  assert.match(loginHtml, /autocomplete="one-time-code"/);
  assert.doesNotMatch(loginHtml, /localStorage\.setItem\(\s*["']swayphics_admin_access_token/);
  assert.match(loginScript, /getAuthenticatorAssuranceLevel\(session\.access_token\)/);
});

test("JWT assurance parser treats missing or invalid AAL as aal1", () => {
  assert.equal(getAuthenticatorAssuranceLevel(jwt("aal2")), "aal2");
  assert.equal(getAuthenticatorAssuranceLevel(jwt("aal1")), "aal1");
  assert.equal(getAuthenticatorAssuranceLevel("not-a-jwt"), "aal1");
  assert.equal(getAuthenticatorAssuranceLevel("header." + Buffer.from("{}").toString("base64url") + ".sig"), "aal1");
});

test("existing verified TOTP factor must be challenged and verified before tokens are stored", async () => {
  const harness = makeHarness({ verifiedFactors: true });
  const loginForm = harness.document.getElementById("admin-login-form");
  await loginForm.listeners.submit({ preventDefault() {} });

  assert.equal(harness.document.getElementById("admin-mfa-panel").hidden, false);
  assert.equal(harness.document.getElementById("mfa-heading").textContent, "Verify your sign-in");
  assert.equal(harness.localStorage.getItem(ACCESS_KEY), null);
  assert.equal(harness.localStorage.getItem(REFRESH_KEY), null);
  assert.ok(harness.calls.some(call => call.pathname.endsWith("/factors/factor-1/challenge")));

  const code = harness.document.getElementById("mfa-code");
  code.value = "123456";
  await harness.document.getElementById("mfa-verify-form").listeners.submit({ preventDefault() {} });

  assert.equal(harness.localStorage.getItem(ACCESS_KEY), jwt("aal2"));
  assert.equal(harness.localStorage.getItem(REFRESH_KEY), "verified-refresh-token");
  assert.ok(harness.sessionStorage.getItem(MARKER_KEY));
  assert.equal(harness.browserWindow.location.href, "/admin-dashboard/");
  assert.ok(harness.localWrites.some(write => write.key === ACCESS_KEY));
});

test("first administrator sign-in enrolls TOTP and stores only the verified aal2 session", async () => {
  const harness = makeHarness({ verifiedFactors: false });
  await harness.document.getElementById("admin-login-form").listeners.submit({ preventDefault() {} });

  assert.equal(harness.document.getElementById("mfa-heading").textContent, "Set up your authenticator");
  assert.equal(harness.document.getElementById("mfa-secret").textContent, "TEST-SECRET-KEY");
  assert.equal(harness.localStorage.getItem(ACCESS_KEY), null);
  assert.ok(harness.calls.some(call =>
    call.pathname.endsWith("/auth/v1/factors") &&
    call.method === "POST" &&
    call.body.factor_type === "totp"
  ));

  harness.document.getElementById("mfa-code").value = "654321";
  await harness.document.getElementById("mfa-verify-form").listeners.submit({ preventDefault() {} });

  assert.equal(harness.localStorage.getItem(ACCESS_KEY), jwt("aal2"));
  assert.equal(harness.localStorage.getItem(REFRESH_KEY), "verified-refresh-token");
  assert.equal(harness.browserWindow.location.href, "/admin-dashboard/");
});

test("an MFA response that is not aal2 fails closed and stores no token", async () => {
  const harness = makeHarness({ verifiedFactors: true, verifiedAal: "aal1" });
  await harness.document.getElementById("admin-login-form").listeners.submit({ preventDefault() {} });
  harness.document.getElementById("mfa-code").value = "123456";
  await harness.document.getElementById("mfa-verify-form").listeners.submit({ preventDefault() {} });

  assert.equal(harness.localStorage.getItem(ACCESS_KEY), null);
  assert.equal(harness.localStorage.getItem(REFRESH_KEY), null);
  assert.match(
    harness.document.getElementById("mfa-status").textContent,
    /second-factor session/
  );
  assert.equal(harness.browserWindow.location.href, "");
});

test("MFA-disabled Supabase configuration blocks administrator sign-in instead of falling back to aal1", async () => {
  const harness = makeHarness({ disableMfa: true });
  await harness.document.getElementById("admin-login-form").listeners.submit({ preventDefault() {} });

  assert.equal(harness.localStorage.getItem(ACCESS_KEY), null);
  assert.equal(harness.localStorage.getItem(REFRESH_KEY), null);
  assert.match(
    harness.document.getElementById("login-status").textContent,
    /MFA is not enabled/
  );
  assert.equal(harness.browserWindow.location.href, "");
});

test("a failed new login preserves an already authenticated session in another tab", async () => {
  const harness = makeHarness({ failPassword: true, existingSession: true });
  await harness.document.getElementById("admin-login-form").listeners.submit({ preventDefault() {} });

  assert.equal(harness.localStorage.getItem(ACCESS_KEY), "existing-admin-access-token");
  assert.equal(harness.localStorage.getItem(REFRESH_KEY), "existing-admin-refresh-token");
  assert.equal(harness.browserWindow.location.href, "");
  assert.match(
    harness.document.getElementById("login-status").textContent,
    /Synthetic invalid password/
  );
});

test("cancel clears the in-memory MFA attempt and returns to the login form", async () => {
  const harness = makeHarness({ verifiedFactors: true });
  await harness.document.getElementById("admin-login-form").listeners.submit({ preventDefault() {} });

  await harness.document.getElementById("mfa-cancel-button").listeners.click();
  assert.equal(harness.document.getElementById("admin-mfa-panel").hidden, true);
  assert.equal(harness.document.getElementById("admin-login-form").hidden, false);
  assert.equal(harness.localStorage.getItem(ACCESS_KEY), null);
  assert.ok(harness.calls.some(call =>
    call.pathname.endsWith("/auth/v1/logout") && call.search === "?scope=local"
  ));
});

console.log("Admin MFA TOTP login regression tests passed.");
