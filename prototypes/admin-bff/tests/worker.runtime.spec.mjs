import { describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { env, exports } from "cloudflare:workers";
import { network } from "./network.mjs";

const APP_ORIGIN = "https://admin.example.test";
const COOKIE_NAME = "__Host-swayphics_admin_session";

function workerRequest(path, options = {}) {
  const method = options.method || "GET";
  const headers = new Headers();
  if (options.origin) headers.set("Origin", options.origin);
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  return new Request("https://admin.example.test" + path, {
    method,
    headers,
    body: method === "GET" || method === "HEAD"
      ? undefined
      : options.body === undefined ? undefined : JSON.stringify(options.body)
  });
}

function installSupabaseMock(options = {}) {
  const calls = [];
  const capture = (request) => {
    const url = new URL(request.url);
    calls.push({
      path: url.pathname + url.search,
      method: request.method,
      authorization: request.headers.get("Authorization"),
      apikey: request.headers.get("apikey")
    });
    return url;
  };

  network.use(
    http.post("https://project.example.supabase.co/auth/v1/token", async ({ request }) => {
      const url = capture(request);
      if (url.searchParams.get("grant_type") === "password") {
        return HttpResponse.json({
          access_token: "runtime-access-token",
          refresh_token: "runtime-refresh-token",
          expires_in: 3600,
          user: { id: "runtime-admin-user", email: "runtime-admin@example.test" }
        });
      }
      if (url.searchParams.get("grant_type") === "refresh_token") {
        if (options.onRefresh) return options.onRefresh(request);
        return HttpResponse.json({
          access_token: "runtime-access-token-rotated",
          refresh_token: "runtime-refresh-token-rotated",
          expires_in: 3600
        });
      }
      return HttpResponse.json({ error: "unexpected token grant" }, { status: 400 });
    }),
    http.get("https://project.example.supabase.co/auth/v1/user", ({ request }) => {
      capture(request);
      return HttpResponse.json({
        id: "runtime-admin-user",
        email: "runtime-admin@example.test"
      });
    }),
    http.post("https://project.example.supabase.co/rest/v1/rpc/is_swayphics_admin", ({ request }) => {
      capture(request);
      return HttpResponse.json(options.isAdmin === false ? false : true);
    }),
    http.get("https://project.example.supabase.co/rest/v1/business_assessments", ({ request }) => {
      capture(request);
      return HttpResponse.json([
        { id: "runtime-assessment-1", business_name: "Runtime Synthetic Business" }
      ]);
    }),
    http.post("https://project.example.supabase.co/auth/v1/logout", ({ request }) => {
      capture(request);
      return new HttpResponse(null, { status: 204 });
    })
  );
  return calls;
}
function cookiePair(response) {
  const cookie = response.headers.get("Set-Cookie");
  expect(cookie).toBeTruthy();
  return cookie.split(";")[0];
}


describe("Cloudflare Workers runtime integration", () => {
  it("runs login, Durable Object session storage, admin verification, BOF read and logout in workerd", async () => {
    const calls = installSupabaseMock();

    const login = await exports.default.fetch(workerRequest("/api/admin/session/login", {
      method: "POST",
      origin: APP_ORIGIN,
      body: {
        email: "runtime-admin@example.test",
        password: "synthetic-password-only"
      }
    }));

    expect(login.status).toBe(200);
    const cookie = login.headers.get("Set-Cookie");
    expect(cookie).toMatch(/^__Host-swayphics_admin_session=[a-f0-9]{64};/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).not.toMatch(/Domain=/i);

    const cookieValue = cookiePair(login);
    const session = await exports.default.fetch(workerRequest("/api/admin/session", {
      cookie: cookieValue
    }));
    expect(session.status).toBe(200);
    const sessionBody = await session.json();
    expect(sessionBody.authenticated).toBe(true);
    expect(sessionBody.user.id).toBe("runtime-admin-user");
    expect(JSON.stringify(sessionBody)).not.toContain("runtime-access-token");

    const assessmentList = await exports.default.fetch(workerRequest("/api/admin/bof/assessments", {
      cookie: cookieValue
    }));
    expect(assessmentList.status).toBe(200);
    const assessmentBody = await assessmentList.json();
    expect(assessmentBody.assessments[0].id).toBe("runtime-assessment-1");

    const logout = await exports.default.fetch(workerRequest("/api/admin/session/logout", {
      method: "POST",
      origin: APP_ORIGIN,
      cookie: cookieValue
    }));
    expect(logout.status).toBe(204);
    expect(logout.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);

    expect(calls.some((call) => call.path.startsWith("/auth/v1/token?grant_type=password"))).toBe(true);
    expect(calls.some((call) => call.path === "/rest/v1/rpc/is_swayphics_admin")).toBe(true);
    const assessmentCall = calls.find((call) => call.path.startsWith("/rest/v1/business_assessments?"));
    expect(assessmentCall).toBeTruthy();
    expect(assessmentCall.authorization).toBe("Bearer runtime-access-token");
    expect(assessmentCall.apikey).toBe("sb_publishable_test_only");
    expect(calls.some((call) => call.path === "/auth/v1/logout")).toBe(true);
  });

  it("uses real SQLite-backed Durable Object storage to serialize concurrent refresh calls", async () => {
    let releaseRefresh;
    let signalRefreshStarted;
    const refreshStarted = new Promise((resolve) => {
      signalRefreshStarted = resolve;
    });
    const refreshPending = new Promise((resolve) => {
      releaseRefresh = resolve;
    });
    let refreshCallCount = 0;

    network.use(
      http.post("https://project.example.supabase.co/auth/v1/token", async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("grant_type") !== "refresh_token") {
          return HttpResponse.json({ error: "unexpected token grant" }, { status: 400 });
        }
        refreshCallCount += 1;
        signalRefreshStarted();
        await refreshPending;
        return HttpResponse.json({
          access_token: "durable-object-rotated-access-token",
          refresh_token: "durable-object-rotated-refresh-token",
          expires_in: 3600
        });
      })
    );

    const id = env.ADMIN_SESSIONS.idFromName("bff-runtime-refresh-concurrency");
    const stub = env.ADMIN_SESSIONS.get(id);
    const create = await stub.fetch(new Request("https://session.internal/internal/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: "runtime-admin-user",
        accessToken: "expired-soon-access-token",
        refreshToken: "single-use-refresh-token",
        accessTokenExpiresAt: Date.now() + 500,
        sessionExpiresAt: Date.now() + 60 * 60 * 1000
      })
    }));
    expect(create.status).toBe(201);

    const internalSessionRequest = () =>
      new Request("https://session.internal/internal/session");

    const firstPromise = stub.fetch(internalSessionRequest());
    await refreshStarted;

    const concurrent = await stub.fetch(internalSessionRequest());
    expect(concurrent.status).toBe(409);
    expect(refreshCallCount).toBe(1);

    releaseRefresh();
    const first = await firstPromise;
    expect(first.status).toBe(200);
    const refreshedSession = await first.json();
    expect(refreshedSession.accessToken).toBe("durable-object-rotated-access-token");
    expect(refreshedSession.refreshToken).toBe("durable-object-rotated-refresh-token");
    expect(refreshedSession.refreshAttempt).toBeNull();
    expect(refreshCallCount).toBe(1);
  });
});
