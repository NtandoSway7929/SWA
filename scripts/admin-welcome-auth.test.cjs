"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const MARKER_KEY = "swayphics_admin_welcome_pending";
const MARKER_TTL_MS = 120000;

const loginHtml = fs.readFileSync(path.join(root, "admin/index.html"), "utf8");
const loginMfaSource = fs.readFileSync(path.join(root, "admin/admin-mfa-login.js"), "utf8");
const dashboardHtml = fs.readFileSync(path.join(root, "admin-dashboard/index.html"), "utf8");
const workspaceSource = fs.readFileSync(path.join(root, "admin-dashboard/admin-workspace.js"), "utf8");
const welcomeVisualSource = fs.readFileSync(path.join(root, "admin-dashboard/admin-welcome.js"), "utf8");

function extractFunction(source, name) {
  const signature = new RegExp("\\b(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const match = signature.exec(source);
  assert.ok(match, "Could not find function " + name);

  const start = match.index;
  const openingBrace = source.indexOf("{", match.index + match[0].length);
  assert.notEqual(openingBrace, -1, "Missing function body for " + name);

  let depth = 0;
  let state = "code";
  for (let i = openingBrace; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === "line-comment") {
      if (ch === "\n") state = "code";
      continue;
    }
    if (state === "block-comment") {
      if (ch === "*" && next === "/") {
        state = "code";
        i += 1;
      }
      continue;
    }
    if (state === "single" || state === "double" || state === "template") {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (
        (state === "single" && ch === "'") ||
        (state === "double" && ch === '"') ||
        (state === "template" && ch.charCodeAt(0) === 96)
      ) {
        state = "code";
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      state = "line-comment";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      state = "block-comment";
      i += 1;
      continue;
    }
    if (ch === "'") {
      state = "single";
      continue;
    }
    if (ch === '"') {
      state = "double";
      continue;
    }
    if (ch.charCodeAt(0) === 96) {
      state = "template";
      continue;
    }
    if (ch === "{") {
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }

  throw new Error("Unterminated function body for " + name);
}

function compileFunction(source, name, sandbox) {
  const context = sandbox || {};
  if (typeof context.AbortController !== "function") {
    context.AbortController = AbortController;
  }
  if (typeof context.setTimeout !== "function") {
    context.setTimeout = setTimeout;
  }
  if (typeof context.clearTimeout !== "function") {
    context.clearTimeout = clearTimeout;
  }
  if (context.window) {
    if (typeof context.window.setTimeout !== "function") {
      context.window.setTimeout = setTimeout;
    }
    if (typeof context.window.clearTimeout !== "function") {
      context.window.clearTimeout = clearTimeout;
    }
  }
  return vm.runInNewContext("(" + extractFunction(source, name) + ")", context, {
    filename: name + ".test-context.js"
  });
}

function makeStorage(seed) {
  const values = new Map(Object.entries(seed || {}));
  return {
    values,
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(String(key), String(value));
    },
    removeItem(key) {
      values.delete(String(key));
    }
  };
}

function fixedDate(now) {
  return class FixedDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  };
}

function makeMarker(userId, issuedAt) {
  return JSON.stringify({ version: 1, userId, issuedAt });
}

function makeAal2Token(userId) {
  const payload = Buffer.from(JSON.stringify({
    sub: userId || "admin-123",
    aal: "aal2",
    exp: 4102444800
  })).toString("base64url");
  return "header." + payload + ".signature";
}

function wireAdminMfaSessionHelpers(sandbox) {
  sandbox.getAdminSessionAssuranceLevel = compileFunction(
    dashboardHtml,
    "getAdminSessionAssuranceLevel",
    { atob }
  );
  sandbox.requireAdminMfaSession = function () {
    if (sandbox.getAdminSessionAssuranceLevel(sandbox.accessToken) !== "aal2") {
      const error = new Error("Administrator MFA is required.");
      error.code = "SWAYPHICS_ADMIN_MFA_REQUIRED";
      throw error;
    }
  };
}

test("administrator login requires MFA before storing tokens or creating the welcome marker", () => {
  assert.match(loginHtml, /admin-mfa-login\.js/);
  assert.match(loginHtml, /id="admin-mfa-panel"/);
  assert.match(loginMfaSource, /function handleLogin/);
  assert.match(loginMfaSource, /\/auth\/v1\/token\?grant_type=password/);
  assert.match(loginMfaSource, /\/auth\/v1\/factors/);
  assert.match(loginMfaSource, /\/challenge/);
  assert.match(loginMfaSource, /\/verify/);
  assert.match(loginMfaSource, /getAuthenticatorAssuranceLevel\(session\.access_token\) !== "aal2"/);
  assert.match(loginMfaSource, /userId:\s*pendingUserId/);
  assert.match(loginMfaSource, /version:\s*1/);
  assert.match(loginMfaSource, /issuedAt:\s*Date\.now\(\)/);

  const verifiedAt = loginMfaSource.indexOf('getAuthenticatorAssuranceLevel(session.access_token) !== "aal2"');
  const identityAt = loginMfaSource.indexOf('"/auth/v1/user"', verifiedAt);
  const tokenWriteAt = loginMfaSource.indexOf('localStorage.setItem(ACCESS_TOKEN_KEY', identityAt);
  assert.ok(verifiedAt >= 0, "AAL2 must be checked");
  assert.ok(identityAt > verifiedAt, "server identity must be verified after AAL2");
  assert.ok(tokenWriteAt > identityAt, "tokens must only be stored after MFA and identity verification");
  assert.doesNotMatch(loginHtml, /localStorage\.setItem\(\s*["']swayphics_admin_access_token/);
});

test("claim accepts a valid marker, consumes it immediately and prevents replay", () => {
  const now = 1800000000000;
  const storage = makeStorage({ [MARKER_KEY]: makeMarker("admin-123", now - 1000) });
  const claim = compileFunction(workspaceSource, "claimSwayphicsAdminWelcomeMarker", {
    window: { sessionStorage: storage },
    Date: fixedDate(now)
  });

  const marker = claim();
  assert.deepEqual(JSON.parse(JSON.stringify(marker)), {
    version: 1,
    userId: "admin-123",
    issuedAt: now - 1000
  });
  assert.equal(storage.getItem(MARKER_KEY), null);
  assert.equal(claim(), null, "a second claim cannot replay the marker");
});

test("claim accepts the exact two-minute expiry boundary", () => {
  const now = 1800000000000;
  const storage = makeStorage({ [MARKER_KEY]: makeMarker("admin-123", now - MARKER_TTL_MS) });
  const claim = compileFunction(workspaceSource, "claimSwayphicsAdminWelcomeMarker", {
    window: { sessionStorage: storage },
    Date: fixedDate(now)
  });

  assert.equal(claim().userId, "admin-123");
  assert.equal(storage.getItem(MARKER_KEY), null);
});

test("claim rejects expired, future-dated, malformed and structurally invalid markers", async (t) => {
  const now = 1800000000000;
  const cases = [
    ["expired marker", makeMarker("admin-123", now - MARKER_TTL_MS - 1)],
    ["future-dated marker", makeMarker("admin-123", now + 1)],
    ["malformed JSON", "{not-json"],
    ["unsupported version", JSON.stringify({ version: 2, userId: "admin-123", issuedAt: now })],
    ["missing identity", JSON.stringify({ version: 1, issuedAt: now })],
    ["blank identity", JSON.stringify({ version: 1, userId: "  ", issuedAt: now })],
    ["non-numeric timestamp", JSON.stringify({ version: 1, userId: "admin-123", issuedAt: "now" })]
  ];

  for (const [label, raw] of cases) {
    await t.test(label, () => {
      const storage = makeStorage({ [MARKER_KEY]: raw });
      const claim = compileFunction(workspaceSource, "claimSwayphicsAdminWelcomeMarker", {
        window: { sessionStorage: storage },
        Date: fixedDate(now)
      });
      assert.equal(claim(), null);
      assert.equal(storage.getItem(MARKER_KEY), null, "invalid markers are consumed");
    });
  }
});

test("claim safely skips when session storage access throws", () => {
  const storage = {
    getItem() { throw new Error("storage blocked"); },
    removeItem() { throw new Error("storage blocked"); }
  };
  const claim = compileFunction(workspaceSource, "claimSwayphicsAdminWelcomeMarker", {
    window: { sessionStorage: storage },
    Date: fixedDate(1800000000000)
  });
  assert.equal(claim(), null);
});

test("welcome event requires the matching server-verified active admin identity", async (t) => {
  const baseState = {
    currentUser: { id: "admin-123" },
    currentAdmin: { user_id: "admin-123", active: true, full_name: "  Alex Admin  " }
  };

  function runPublisher(overrides) {
    const events = [];
    const state = {
      currentUser: { ...baseState.currentUser },
      currentAdmin: { ...baseState.currentAdmin },
      ...(overrides.state || {})
    };
    const window = {
      swayphicsVerifiedAdminUserId: "admin-123",
      sessionStorage: makeStorage(),
      dispatchEvent(event) { events.push(event); },
      ...(overrides.window || {})
    };
    class TestCustomEvent {
      constructor(type, init) {
        this.type = type;
        this.detail = init && init.detail;
      }
    }
    const publish = compileFunction(workspaceSource, "publishAuthorizedSwayphicsAdminWelcome", {
      state, window, CustomEvent: TestCustomEvent
    });
    const marker = Object.prototype.hasOwnProperty.call(overrides, "marker")
      ? overrides.marker
      : { version: 1, userId: "admin-123", issuedAt: 1800000000000 };
    publish(marker);
    return events;
  }

  await t.test("valid identity emits one event with the trimmed name", () => {
    const events = runPublisher({});
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "swayphics:admin-welcome-authorized");
    assert.deepEqual(JSON.parse(JSON.stringify(events[0].detail)), { fullName: "Alex Admin", animate: true });
  });

  await t.test("saved greeting name takes precedence over the account full name", () => {
    const events = runPublisher({ state: { greetingName: "Sway" } });
    assert.equal(events.length, 1);
    assert.equal(events[0].detail.fullName, "Sway");
  });

  await t.test("blank greeting name falls back to the account full name", () => {
    const events = runPublisher({ state: { greetingName: "  " } });
    assert.equal(events.length, 1);
    assert.equal(events[0].detail.fullName, "Alex Admin");
  });

  await t.test("verified identity without a marker animates once on the first dashboard view", () => {
    const seenStorage = makeStorage();
    const events = runPublisher({
      marker: null,
      window: { sessionStorage: seenStorage }
    });
    assert.equal(events.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(events[0].detail)), {
      fullName: "Alex Admin",
      animate: true
    });
    assert.equal(
      seenStorage.getItem("swayphics_admin_welcome_seen_user"),
      "admin-123",
      "the seen-session guard is recorded before publishing the welcome"
    );
  });

  await t.test("refresh without a marker stays static after the greeting was shown", () => {
    const seenStorage = makeStorage({
      swayphics_admin_welcome_seen_user: "admin-123"
    });
    const events = runPublisher({
      marker: null,
      window: { sessionStorage: seenStorage }
    });
    assert.equal(events.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(events[0].detail)), {
      fullName: "Alex Admin",
      animate: false
    });
  });

  for (const [label, overrides] of [
    ["wrong marker user", { marker: { version: 1, userId: "other-user", issuedAt: 1 } }],
    ["wrong verified identity", { window: { swayphicsVerifiedAdminUserId: "other-user" } }],
    ["inactive admin", { state: { currentAdmin: { ...baseState.currentAdmin, active: false } } }],
    ["missing admin", { state: { currentAdmin: null } }],
    ["missing current user", { state: { currentUser: null } }],
    ["missing verified identity", { window: { swayphicsVerifiedAdminUserId: null } }]
  ]) {
    await t.test(label + " cannot emit the event", () => {
      assert.equal(runPublisher(overrides).length, 0);
    });
  }

  await t.test("missing full name emits a neutral empty name", () => {
    const events = runPublisher({
      state: { currentAdmin: { ...baseState.currentAdmin, full_name: null } }
    });
    assert.equal(events.length, 1);
    assert.equal(events[0].detail.fullName, "");
  });
});

test("greeting copy matches the South African time boundaries and neutral fallback", async (t) => {
  const cases = [
    [0, "Alex", "Welcome back, Alex", "Let’s make this session count."],
    [4, "Alex", "Welcome back, Alex", "Let’s make this session count."],
    [5, "Alex", "Good morning, Alex", "Let’s make something great today."],
    [11, "Alex", "Good morning, Alex", "Let’s make something great today."],
    [12, "Alex", "Good afternoon, Alex", "Let’s keep the momentum going."],
    [16, "Alex", "Good afternoon, Alex", "Let’s keep the momentum going."],
    [17, "Alex", "Good evening, Alex", "Let’s bring today’s ideas to life."],
    [20, "Alex", "Good evening, Alex", "Let’s bring today’s ideas to life."],
    [21, "Alex", "Welcome back, Alex", "Let’s make this session count."],
    [23, "Alex", "Welcome back, Alex", "Let’s make this session count."],
    [5, "", "Welcome back", "Let’s make something great today."],
    [12, "", "Welcome back", "Let’s keep the momentum going."],
    [17, "", "Welcome back", "Let’s bring today’s ideas to life."],
    [0, "", "Welcome back", "Let’s make this session count."]
  ];

  for (const [hour, fullName, expectedGreeting, expectedSubtitle] of cases) {
    await t.test("hour " + hour + ", name " + (fullName || "(missing)"), () => {
      const getCopy = compileFunction(welcomeVisualSource, "getWelcomeCopy", {
        getJohannesburgHour: () => hour
      });
      assert.deepEqual(JSON.parse(JSON.stringify(getCopy(fullName))), {
        greeting: expectedGreeting,
        subtitle: expectedSubtitle
      });
    });
  }

  await t.test("invalid timezone calculation uses a neutral fallback", () => {
    const getCopy = compileFunction(welcomeVisualSource, "getWelcomeCopy", {
      getJohannesburgHour: () => null
    });
    assert.deepEqual(JSON.parse(JSON.stringify(getCopy(""))), {
      greeting: "Welcome back",
      subtitle: "Let’s make this session count."
    });
  });
});

test("greeting hour explicitly requests the Africa/Johannesburg timezone", () => {
  let requestedOptions = null;
  const FakeDateTimeFormat = function (_locale, options) {
    requestedOptions = options;
    this.formatToParts = () => [{ type: "hour", value: "05" }];
  };
  const getHour = compileFunction(welcomeVisualSource, "getJohannesburgHour", {
    Intl: { DateTimeFormat: FakeDateTimeFormat },
    Date: class extends Date {}
  });
  assert.equal(getHour(), 5);
  assert.equal(requestedOptions.timeZone, "Africa/Johannesburg");
  assert.equal(requestedOptions.hourCycle, "h23");
});

test("session verification records the server-returned user ID", async () => {
  const storage = makeStorage({ [MARKER_KEY]: "pending" });
  const removed = [];
  const window = {
    sessionStorage: storage,
    setTimeout,
    clearTimeout,
    location: { href: "" },
    swayphicsVerifiedAdminUserId: "stale-user"
  };
  const sandbox = {
    accessToken: makeAal2Token("admin-123"),
    refreshToken: "refresh-token",
    atob,
    SUPABASE_URL: "https://supabase.example.invalid",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
    window,
    localStorage: { removeItem(key) { removed.push(key); } },
    refreshAdminSession: async () => true,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ id: "server-user-123" }) }),
    console: { error() {}, warn() {} }
  };
  sandbox.clearSwayphicsAdminWelcomeMarker = compileFunction(
    dashboardHtml, "clearSwayphicsAdminWelcomeMarker", { window }
  );

  wireAdminMfaSessionHelpers(sandbox);
  sandbox.SWAYPHICS_ADMIN_AUTH_TIMEOUT_MS = 15000;
  sandbox.withAdminRequestTimeout = compileFunction(
    dashboardHtml, "withAdminRequestTimeout", sandbox
  );
  const verify = compileFunction(dashboardHtml, "verifyAdminSession", sandbox);
  assert.equal(await verify(), true);
  assert.equal(window.swayphicsVerifiedAdminUserId, "server-user-123");
  assert.equal(removed.length, 0);
});

test("session verification retries after a 401 and records the refreshed identity", async () => {
  const window = {
    sessionStorage: makeStorage(),
    setTimeout,
    clearTimeout,
    location: { href: "" },
    swayphicsVerifiedAdminUserId: null
  };
  const refreshCalls = [];
  const requestHeaders = [];
  let requestCount = 0;
  const oldAal2Token = makeAal2Token("admin-123");
  const refreshedAal2Token = makeAal2Token("admin-123");
  const sandbox = {
    accessToken: oldAal2Token,
    refreshToken: "refresh-token",
    atob,
    SUPABASE_URL: "https://supabase.example.invalid",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
    window,
    localStorage: { removeItem() {} },
    refreshAdminSession: async force => {
      refreshCalls.push(force);
      if (force) sandbox.accessToken = refreshedAal2Token;
      return true;
    },
    fetch: async (url, init) => {
      requestCount += 1;
      requestHeaders.push(init.headers.Authorization);
      if (requestCount === 1) {
        return { ok: false, status: 401, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ id: "refreshed-server-user" }) };
    },
    console: { error() {}, warn() {} }
  };
  sandbox.clearSwayphicsAdminWelcomeMarker = compileFunction(
    dashboardHtml, "clearSwayphicsAdminWelcomeMarker", { window }
  );

  wireAdminMfaSessionHelpers(sandbox);
  sandbox.SWAYPHICS_ADMIN_AUTH_TIMEOUT_MS = 15000;
  sandbox.withAdminRequestTimeout = compileFunction(
    dashboardHtml, "withAdminRequestTimeout", sandbox
  );
  const verify = compileFunction(dashboardHtml, "verifyAdminSession", sandbox);
  assert.equal(await verify(), true);
  assert.deepEqual(refreshCalls, [false, true]);
  assert.equal(requestCount, 2);
  assert.deepEqual(requestHeaders, ["Bearer " + oldAal2Token, "Bearer " + refreshedAal2Token]);
  assert.equal(window.swayphicsVerifiedAdminUserId, "refreshed-server-user");
});

test("failed session verification clears marker, tokens and verified identity", async () => {
  const storage = makeStorage({ [MARKER_KEY]: "pending" });
  const removed = [];
  const window = {
    sessionStorage: storage,
    location: { href: "" },
    swayphicsVerifiedAdminUserId: "stale-user"
  };
  const sandbox = {
    accessToken: "expired-token",
    refreshToken: "bad-refresh-token",
    SUPABASE_URL: "https://supabase.example.invalid",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
    window,
    localStorage: { removeItem(key) { removed.push(key); } },
    refreshAdminSession: async () => false,
    fetch: async () => ({ ok: false, status: 401, json: async () => ({}) }),
    console: { error() {}, warn() {} }
  };
  sandbox.clearSwayphicsAdminWelcomeMarker = compileFunction(
    dashboardHtml, "clearSwayphicsAdminWelcomeMarker", { window }
  );

  wireAdminMfaSessionHelpers(sandbox);
  sandbox.SWAYPHICS_ADMIN_AUTH_TIMEOUT_MS = 15000;
  sandbox.withAdminRequestTimeout = compileFunction(
    dashboardHtml, "withAdminRequestTimeout", sandbox
  );
  const verify = compileFunction(dashboardHtml, "verifyAdminSession", sandbox);
  assert.equal(await verify(), false);
  assert.equal(window.swayphicsVerifiedAdminUserId, null);
  assert.equal(storage.getItem(MARKER_KEY), null);
  assert.deepEqual(removed.sort(), ["swayphics_admin_access_token", "swayphics_admin_refresh_token"]);
  assert.equal(window.location.href, "../admin/");
});

test("logout cleanup clears the pending marker and verified identity", () => {
  const logoutStart = dashboardHtml.indexOf('document\n        .getElementById("logout-button")');
  const logoutEnd = dashboardHtml.indexOf("/* =========================================================\n       START", logoutStart);
  assert.ok(logoutStart >= 0 && logoutEnd > logoutStart, "logout handler is present");
  const logoutSource = dashboardHtml.slice(logoutStart, logoutEnd);
  const removeAccessAt = logoutSource.indexOf('"swayphics_admin_access_token"');
  const removeRefreshAt = logoutSource.indexOf('"swayphics_admin_refresh_token"');
  const clearMarkerAt = logoutSource.indexOf("clearSwayphicsAdminWelcomeMarker();");
  const clearIdentityAt = logoutSource.indexOf("window.swayphicsVerifiedAdminUserId = null;");
  const redirectAt = logoutSource.indexOf('window.location.href =');
  assert.ok(removeAccessAt >= 0 && removeRefreshAt > removeAccessAt);
  assert.ok(clearMarkerAt > removeRefreshAt);
  assert.ok(clearIdentityAt > clearMarkerAt);
  assert.ok(redirectAt > clearIdentityAt);
});

test("missing server user ID fails verification", async () => {
  const storage = makeStorage({ [MARKER_KEY]: "pending" });
  const window = {
    sessionStorage: storage,
    location: { href: "" },
    swayphicsVerifiedAdminUserId: "stale-user"
  };
  const sandbox = {
    accessToken: makeAal2Token("admin-123"),
    refreshToken: "refresh-token",
    atob,
    SUPABASE_URL: "https://supabase.example.invalid",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
    window,
    localStorage: { removeItem() {} },
    refreshAdminSession: async () => true,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ email: "no-id@example.invalid" }) }),
    console: { error() {}, warn() {} }
  };
  sandbox.clearSwayphicsAdminWelcomeMarker = compileFunction(
    dashboardHtml, "clearSwayphicsAdminWelcomeMarker", { window }
  );

  wireAdminMfaSessionHelpers(sandbox);
  sandbox.SWAYPHICS_ADMIN_AUTH_TIMEOUT_MS = 15000;
  sandbox.withAdminRequestTimeout = compileFunction(
    dashboardHtml, "withAdminRequestTimeout", sandbox
  );
  const verify = compileFunction(dashboardHtml, "verifyAdminSession", sandbox);
  assert.equal(await verify(), false);
  assert.equal(window.swayphicsVerifiedAdminUserId, null);
  assert.equal(storage.getItem(MARKER_KEY), null);
});

test("workspace startup orders session verification and identity checks before event emission", () => {
  const boot = extractFunction(workspaceSource, "boot");
  const claimAt = boot.indexOf("claimSwayphicsAdminWelcomeMarker()");
  const waitAt = boot.indexOf("await sessionReady");
  const initializeAt = boot.indexOf("initialiseSwayButtonLoadingObserver()");
  const loadStateAt = boot.indexOf("loadState()");
  const identityCheckAt = boot.indexOf("String(state.currentUser.id) !== verifiedSessionUserId");
  const eventAt = boot.indexOf("publishAuthorizedSwayphicsAdminWelcome(welcomeMarker)");

  assert.ok(claimAt >= 0 && claimAt < waitAt, "marker is claimed before awaiting auth");
  assert.ok(waitAt < initializeAt, "session verification precedes workspace initialization");
  assert.ok(initializeAt < loadStateAt, "workspace initializes after verification");
  assert.ok(loadStateAt < identityCheckAt, "loaded user is checked against verified identity");
  assert.ok(identityCheckAt < eventAt, "event is emitted after identity match");
});

test("workspace boot stops safely when session readiness is missing, false or rejected", async (t) => {
  const cases = [
    ["missing readiness", undefined],
    ["verification false", Promise.resolve(false)],
    ["verification rejected", Promise.reject(new Error("verification failed"))]
  ];

  for (const [label, readiness] of cases) {
    await t.test(label, async () => {
      const failures = [];
      const boot = compileFunction(workspaceSource, "boot", {
        window: { swayphicsAdminSessionReady: readiness },
        recordWorkspaceStartupStage() {},
        claimSwayphicsAdminWelcomeMarker: () => null,
        showSwayphicsWorkspaceStartupFailure(message) {
          failures.push(message);
        },
        console: { error() {}, warn() {} }
      });
      await boot();
      assert.equal(failures.length, 1);
      assert.match(failures[0], /sign in again/i);
    });
  }
});

test("startup failure helper renders before the workspace shell exists", () => {
  const state = { initialDataLoading: true, initialDataError: null };
  const root = { innerHTML: "" };
  const helper = compileFunction(
    workspaceSource,
    "showSwayphicsWorkspaceStartupFailure",
    {
      state,
      document: {
        getElementById(id) {
          if (id === "sway-workspace-main") return null;
          if (id === "sway-admin-workspace") return root;
          return null;
        }
      },
      esc: value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;"),
      console: { error() {} }
    }
  );

  helper("Admin session verification could not start. Please sign in again.");
  assert.match(root.innerHTML, /Admin session verification could not start/);
  assert.equal(state.initialDataLoading, false);
});

test("startup failure helper renders a visible error without leaking internals", () => {
  const state = { initialDataLoading: true, initialDataError: null };
  const main = { innerHTML: "" };
  const helper = compileFunction(
    workspaceSource,
    "showSwayphicsWorkspaceStartupFailure",
    {
      state,
      document: { getElementById: () => main },
      esc: value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;"),
      console: { error() {} }
    }
  );

  helper("Please sign in again.", new Error("test detail"));
  assert.equal(state.initialDataLoading, false);
  assert.equal(state.initialDataError, "Please sign in again.");
  assert.match(main.innerHTML, /Please sign in again/);
});

console.log("Admin welcome authentication tests registered.");


test("saving a greeting name upserts a trimmed preference for the authenticated admin", async () => {
  const requests = [];
  const state = {
    currentUser: { id: "admin-123" },
    currentAdmin: { user_id: "admin-123", active: true, full_name: "Alex Admin" },
    greetingName: ""
  };
  const api = async (url, options) => {
    requests.push({ url, options });
    return [{ user_id: "admin-123", greeting_name: "Sway" }];
  };
  const save = compileFunction(workspaceSource, "saveGreetingName", {
    state,
    api,
    encodeURIComponent,
    updateWelcomeNameDisplay() {},
    Date
  });

  assert.equal(await save("  Sway  "), "Sway");
  assert.equal(state.greetingName, "Sway");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "/rest/v1/admin_user_preferences?on_conflict=user_id");
  assert.equal(requests[0].options.method, "POST");
  const payload = JSON.parse(requests[0].options.body);
  assert.equal(payload.user_id, "admin-123");
  assert.equal(payload.greeting_name, "Sway");
  assert.ok(Number.isFinite(Date.parse(payload.updated_at)));
  assert.equal(requests[0].options.headers.Prefer, "resolution=merge-duplicates,return=representation");
});

test("clearing a greeting name deletes only the authenticated admin preference", async () => {
  const requests = [];
  const state = {
    currentUser: { id: "admin-123" },
    currentAdmin: { user_id: "admin-123", active: true, full_name: "Alex Admin" },
    greetingName: "Sway"
  };
  const api = async (url, options) => {
    requests.push({ url, options });
    return null;
  };
  const save = compileFunction(workspaceSource, "saveGreetingName", {
    state,
    api,
    encodeURIComponent,
    updateWelcomeNameDisplay() {},
    Date
  });

  assert.equal(await save("   "), "");
  assert.equal(state.greetingName, "");
  assert.equal(requests.length, 1);
  assert.equal(
    requests[0].url,
    "/rest/v1/admin_user_preferences?user_id=eq.admin-123"
  );
  assert.equal(requests[0].options.method, "DELETE");
});

test("greeting settings include an ownership-protected preferences table", () => {
  const migrationPath = path.join(
    root,
    "supabase/migrations/20261024175248_admin_greeting_preferences.sql"
  );
  const migration = fs.readFileSync(migrationPath, "utf8");

  assert.match(workspaceSource, /id: "settings",\s*label: "Settings"/);
  assert.match(workspaceSource, /id="sway-admin-greeting-form"/);
  assert.match(workspaceSource, /admin_user_preferences\?select=user_id,greeting_name/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /using\s*\(\s*user_id\s*=\s*\(select auth\.uid\(\)\)\s*\)/i);
  assert.match(migration, /with check\s*\(\s*user_id\s*=\s*\(select auth\.uid\(\)\)\s*\)/i);
});
