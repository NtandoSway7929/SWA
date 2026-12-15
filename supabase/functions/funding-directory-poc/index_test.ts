function assertEquals(actual: unknown, expected: unknown) {
  if (actual !== expected) throw new Error(`Expected ${String(expected)}, received ${String(actual)}`);
}
function assertStringIncludes(actual: string, expected: string) {
  if (!actual.includes(expected)) throw new Error(`Expected string to include ${expected}`);
}
import { createHandler } from "./handler.ts";

const USER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const REVISION = "30000000-0000-4000-8000-000000000001";
const TOKEN = "synthetic-access-token";

function setup(options: {
  authStatus?: number;
  authorizationResult?: unknown;
  failAuthorization?: boolean;
  publishStatus?: number;
  publishErrorCode?: string;
  publishResult?: unknown;
} = {}) {
  const calls: Array<{ url: string; headers: Headers; body: string }> = [];
  const env = (name: string) => ({
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_ANON_KEY: "local-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "local-service-role-key",
  }[name] ?? "");
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? init.body : "";
    calls.push({ url, headers, body });
    if (url.endsWith("/auth/v1/user")) {
      return Response.json({ id: USER }, { status: options.authStatus ?? 200 });
    }
    if (url.endsWith("/rpc/funding_directory_authorize_poc")) {
      if (options.failAuthorization) return Response.json({ code: "XX000" }, { status: 500 });
      return Response.json(options.authorizationResult ?? true);
    }
    if (url.endsWith("/rpc/funding_directory_publish_revision_poc")) {
      if (options.publishStatus && options.publishStatus !== 200) {
        return Response.json({ code: options.publishErrorCode ?? "XX000" }, { status: options.publishStatus });
      }
      return Response.json(options.publishResult ?? REVISION);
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

Deno.test("denies an actor when the private authorization RPC returns false", async () => {
  const { handler } = setup({ authorizationResult: false });
  const response = await handler(request({ action: "editor-check" }));
  assertEquals(response.status, 403);
});

Deno.test("sends verified actor and mapped publisher permission to the private RPC", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ action: "publisher-check", actor_id: OTHER }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_authorize_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.permission, "publisher");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_actor_id, USER);
  assertEquals(rpcBody.p_permission, "publisher");
  assertStringIncludes(rpcCall!.url, "/rest/v1/rpc/");
  assertEquals(rpcCall!.headers.get("authorization"), "Bearer local-service-role-key");
});

Deno.test("fails closed when the private authorization RPC fails", async () => {
  const { handler } = setup({ failAuthorization: true });
  const response = await handler(request({ action: "editor-check" }));
  assertEquals(response.status, 503);
  assertEquals(await response.text().then((text) => text.includes("private upstream details")), false);
});

Deno.test("rejects invalid revision identifiers before Auth or RPC calls", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ action: "publish-revision", revision_id: "not-a-uuid" }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("rejects reviewer notes longer than 1000 characters", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "publish-revision",
    revision_id: REVISION,
    reviewer_notes: "x".repeat(1001),
  }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("publishes using the Auth-verified reviewer and fixed transaction RPC", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "publish-revision",
    revision_id: REVISION,
    reviewer_notes: "Approved after source review.",
    reviewer_id: OTHER,
    actor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_publish_revision_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_revision_id, REVISION);
  assertEquals(rpcBody.p_reviewer_id, USER);
  assertEquals(rpcBody.p_reviewer_notes, "Approved after source review.");
  assertEquals(rpcCall!.headers.get("authorization"), "Bearer local-service-role-key");
  assertEquals(calls.some((call) => call.url.endsWith("/rpc/funding_directory_authorize_poc")), false);
});

Deno.test("maps database authorization denial to HTTP 403", async () => {
  const { handler } = setup({ publishStatus: 400, publishErrorCode: "42501" });
  const response = await handler(request({ action: "publish-revision", revision_id: REVISION }));
  assertEquals(response.status, 403);
});

Deno.test("maps invalid revision state to HTTP 409", async () => {
  const { handler } = setup({ publishStatus: 400, publishErrorCode: "P0001" });
  const response = await handler(request({ action: "publish-revision", revision_id: REVISION }));
  assertEquals(response.status, 409);
});

Deno.test("fails closed when the publication RPC is unavailable", async () => {
  const { handler } = setup({ publishStatus: 500 });
  const response = await handler(request({ action: "publish-revision", revision_id: REVISION }));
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
