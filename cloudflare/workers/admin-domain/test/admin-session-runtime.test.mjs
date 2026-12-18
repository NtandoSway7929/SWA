import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports as workerExports } from "cloudflare:workers";
import {
  runDurableObjectAlarm,
  runInDurableObject
} from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { setupNetwork } from "@msw/cloudflare";

import { AdminSessionDO } from "../admin-session-do.mjs";

const network = setupNetwork();
const ADMIN_ORIGIN = "https://admin.swayphics.co.za";
const SUPABASE_URL = "https://bof-runtime-test.supabase.co";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function base64UrlJson(value) {
  return btoa(JSON.stringify(value))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function jwt(expiryMs) {
  return "header." + base64UrlJson({
    sub: USER_ID,
    exp: Math.floor(expiryMs / 1000)
  }) + ".signature";
}

function json(data, status = 200) {
  return HttpResponse.json(data, { status });
}

function registerSupabaseMocks({ admin = true } = {}) {
  const accessToken1 = jwt(Date.now() + 30_000);
  const accessToken2 = jwt(Date.now() + 60 * 60 * 1000);
  let refreshCount = 0;
  let passwordAttempts = 0;

  network.use(
    http.post(SUPABASE_URL + "/auth/v1/token", async ({ request }) => {
      const url = new URL(request.url);
      const body = await request.json();

      if (url.searchParams.get("grant_type") === "password") {
        passwordAttempts += 1;
        if (
          body.email !== "admin@example.com" ||
          body.password !== "correct-password"
        ) {
          return json({ msg: "Invalid login." }, 400);
        }

        return json({
          access_token: accessToken1,
          refresh_token: "runtime-refresh-token-1",
          token_type: "bearer",
          expires_in: 3600,
          user: { id: USER_ID, email: "admin@example.com" }
        });
      }

      if (url.searchParams.get("grant_type") === "refresh_token") {
        if (
          body.refresh_token !== "runtime-refresh-token-1" &&
          body.refresh_token !== "runtime-refresh-token-2"
        ) {
          return json({ msg: "Invalid refresh token." }, 400);
        }

        refreshCount += 1;
        return json({
          access_token: accessToken2,
          refresh_token: "runtime-refresh-token-2",
          token_type: "bearer",
          expires_in: 3600,
          user: { id: USER_ID, email: "admin@example.com" }
        });
      }

      return json({ msg: "Unsupported grant type." }, 400);
    }),

    http.get(SUPABASE_URL + "/auth/v1/user", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ msg: "Invalid access token." }, 401);
      }
      return json({ id: USER_ID, email: "admin@example.com" });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/is_swayphics_admin", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      return json(admin);
    }),

    http.post(SUPABASE_URL + "/auth/v1/logout", () => new HttpResponse(null, { status: 204 }))
  );

  return {
    accessToken1,
    accessToken2,
    get refreshCount() { return refreshCount; },
    get passwordAttempts() { return passwordAttempts; }
  };
}

function request(path, {
  method = "GET",
  cookie,
  body,
  ip = "203.0.113.41"
} = {}) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  if (method !== "GET") {
    headers.set("Origin", ADMIN_ORIGIN);
    headers.set("Content-Type", "application/json");
  }
  if (ip) headers.set("CF-Connecting-IP", ip);

  return new Request(ADMIN_ORIGIN + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function login(ip) {
  return workerExports.default.fetch(request("/api/login", {
    method: "POST",
    ip,
    body: {
      email: "admin@example.com",
      password: "correct-password"
    }
  }));
}

async function sessionDurableObject(cookie) {
  const value = cookie.split(";")[0].slice("__Host-sway_admin_session=".length);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("admin-session:" + value)
  );
  const idName = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const id = env.ADMIN_SESSIONS.idFromName(idName);
  return env.ADMIN_SESSIONS.get(id);
}

beforeAll(() => {
  network.enable();
});

afterEach(() => {
  network.resetHandlers();
});

afterAll(() => {
  network.disable();
});

describe("Swayphics admin session BFF in the Cloudflare Workers runtime", () => {
  it("uses the isolated test Supabase binding, encrypts session data in SQLite DO storage, rotates tokens, and expires abandoned sessions", async () => {
    expect(env.SUPABASE_URL).toBe(SUPABASE_URL);
    expect(env.SUPABASE_URL).not.toContain("sqifhribgsqfaxgtobsa");
    const supabase = registerSupabaseMocks();

    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);

    const setCookie = loginResponse.headers.get("Set-Cookie");
    expect(setCookie).toMatch(/^__Host-sway_admin_session=[A-Za-z0-9_-]{43};/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).not.toMatch(/Domain=/i);

    const cookie = setCookie.split(";")[0];
    const sessionResponse = await workerExports.default.fetch(
      request("/api/session", { cookie })
    );
    expect(sessionResponse.status).toBe(200);
    const session = await sessionResponse.json();
    expect(session.authenticated).toBe(true);
    expect(session.user).toEqual({
      id: USER_ID,
      email: "admin@example.com"
    });
    expect(supabase.refreshCount).toBe(1);

    const stub = await sessionDurableObject(cookie);
    await runInDurableObject(stub, async (instance, state) => {
      expect(instance).toBeInstanceOf(AdminSessionDO);

      const encrypted = await state.storage.get("admin_session_v1");
      expect(encrypted).toMatchObject({
        version: 2,
        keyId: "runtime-test-v1"
      });
      expect(typeof encrypted.iv).toBe("string");
      expect(typeof encrypted.ciphertext).toBe("string");
      expect(JSON.stringify(encrypted)).not.toContain(supabase.accessToken1);
      expect(JSON.stringify(encrypted)).not.toContain(supabase.accessToken2);
      expect(JSON.stringify(encrypted)).not.toContain("runtime-refresh-token-1");
      expect(JSON.stringify(encrypted)).not.toContain("runtime-refresh-token-2");
      expect(await state.storage.getAlarm()).toBe(session.expiresAt);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.get("admin_session_v1")).toBeUndefined();
      expect(await state.storage.getAlarm()).toBeNull();
    });

    const expiredResponse = await workerExports.default.fetch(
      request("/api/session", { cookie })
    );
    expect(expiredResponse.status).toBe(401);
  });

  it("denies an authenticated Supabase user who is not an active Swayphics administrator", async () => {
    registerSupabaseMocks({ admin: false });

    const response = await login();
    expect(response.status).toBe(403);
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(await response.json()).toMatchObject({
      error: "This account does not have active Swayphics administrator access."
    });
  });

  it("enforces the per-IP sign-in limit using an independent durable rate-limit object", async () => {
    const supabase = registerSupabaseMocks();

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await workerExports.default.fetch(request("/api/login", {
        method: "POST",
        ip: "203.0.113.52",
        body: {
          email: "admin@example.com",
          password: "incorrect-password"
        }
      }));
      expect(response.status).toBe(401);
    }

    const blocked = await workerExports.default.fetch(request("/api/login", {
      method: "POST",
      ip: "203.0.113.52",
      body: {
        email: "admin@example.com",
        password: "correct-password"
      }
    }));

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(supabase.passwordAttempts).toBe(8);

    const independentIp = await workerExports.default.fetch(request("/api/login", {
      method: "POST",
      ip: "203.0.113.53",
      body: {
        email: "admin@example.com",
        password: "incorrect-password"
      }
    }));
    expect(independentIp.status).toBe(401);
    expect(supabase.passwordAttempts).toBe(9);
  });
});
