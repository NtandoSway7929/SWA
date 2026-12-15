function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
}
function assertStringIncludes(actual: string, expected: string) {
  if (!actual.includes(expected)) throw new Error(`Expected string to include ${expected}`);
}
import { createHandler } from "./index.ts";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const TOKEN = "synthetic-access-token";

function setup(options: {
  authStatus?: number;
  adminRows?: unknown;
  membershipRows?: unknown;
  failAdmin?: boolean;
  failMembership?: boolean;
} = {}) {
  const calls: Array<{ url: string; headers: Headers }> = [];
  const env = (name: string) => ({
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_ANON_KEY: "local-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "local-service-role-key",
  }[name] ?? "");
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, headers });
    if (url.endsWith("/auth/v1/user")) {
      return Response.json({ id: USER }, { status: options.authStatus ?? 200 });
    }
    if (url.includes("/admin_users?")) {
      if (options.failAdmin) return new Response("private upstream details", { status: 500 });
      return Response.json(options.adminRows ?? [{ user_id: USER }]);
    }
    if (url.includes("/funding_directory_poc_memberships?")) {
      if (options.failMembership) return new Response("private upstream details", { status: 500 });
      return Response.json(options.membershipRows ?? [{ user_id: USER }]);
    }
    return new Response("not found", { status: 404 });
  };
  return { handler: createHandler({ env, fetcher }), calls };
}

function request(body: unknown, authorization = `Bearer ${TOKEN}`) {
  return new Request("http://localhost/funding-directory-poc", {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

Deno.test("rejects missing bearer token before calling dependencies", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ action: "editor-check" }, ""));
  assertEquals(response.status, 401);
  assertEquals(calls.length, 0);
});

Deno.test("rejects invalid Auth token", async () => {
  const { handler } = setup({ authStatus: 401 });
  const response = await handler(request({ action: "editor-check" }));
  assertEquals(response.status, 401);
});

Deno.test("derives actor from verified Auth user, ignoring forged actor_id", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ action: "editor-check", actor_id: OTHER }));
  const payload = await response.json();
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.actor_id === OTHER, false);
  assertEquals(calls[0].url.endsWith("/auth/v1/user"), true);
});

Deno.test("requires active administrator membership", async () => {
  const { handler } = setup({ adminRows: [] });
  const response = await handler(request({ action: "editor-check" }));
  assertEquals(response.status, 403);
});

Deno.test("requires feature-specific active membership", async () => {
  const { handler } = setup({ membershipRows: [] });
  const response = await handler(request({ action: "publisher-check" }));
  assertEquals(response.status, 403);
});

Deno.test("checks requested permission and uses verified actor in lookup", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ action: "publisher-check", actor_id: OTHER }));
  const payload = await response.json();
  assertEquals(response.status, 200);
  assertEquals(payload.permission, "publisher");
  assertStringIncludes(calls[2].url, `user_id=eq.${USER}`);
  assertStringIncludes(calls[2].url, "permission=eq.publisher");
});

Deno.test("fails closed when administrator lookup fails", async () => {
  const { handler } = setup({ failAdmin: true });
  const response = await handler(request({ action: "editor-check" }));
  assertEquals(response.status, 503);
  assertEquals(await response.text().then((text) => text.includes("private upstream details")), false);
});

Deno.test("fails closed when feature membership lookup fails", async () => {
  const { handler } = setup({ failMembership: true });
  const response = await handler(request({ action: "editor-check" }));
  assertEquals(response.status, 503);
});

Deno.test("rejects unsupported actions", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ action: "publish" }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("does not accept GET", async () => {
  const { handler } = setup();
  const response = await handler(new Request("http://localhost", { method: "GET" }));
  assertEquals(response.status, 405);
});
