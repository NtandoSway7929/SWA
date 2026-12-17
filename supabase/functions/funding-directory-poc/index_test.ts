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
  lifecycleStatus?: number;
  lifecycleErrorCode?: string;
  lifecycleResult?: unknown;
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
    if (url.endsWith("/rpc/funding_directory_create_draft_poc") ||
        url.endsWith("/rpc/funding_directory_update_draft_poc") ||
        url.endsWith("/rpc/funding_directory_submit_revision_poc") ||
        url.endsWith("/rpc/funding_directory_review_revision_poc") ||
        url.endsWith("/rpc/funding_directory_create_followup_revision_poc") ||
        url.endsWith("/rpc/funding_directory_withdraw_programme_poc")) {
      if (options.lifecycleStatus && options.lifecycleStatus !== 200) {
        return Response.json({ code: options.lifecycleErrorCode ?? "XX000" }, { status: options.lifecycleStatus });
      }
      return Response.json(options.lifecycleResult ?? REVISION);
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


const DRAFT_FIELDS = {
  funder_name: "Synthetic Funder",
  funder_website: "https://example.invalid",
  programme_name: "Synthetic Draft",
  summary: "A synthetic draft for a local test.",
  instrument_type: "grant",
  geographic_scope: ["national"],
  opportunity_status: "unconfirmed",
  official_programme_url: "https://example.invalid/programme",
  last_verified_at: "2026-12-15T10:00:00.000Z",
  private_notes: "Private editorial note.",
  source_evidence: { source: "synthetic" },
};

Deno.test("creates a draft through the fixed RPC using the Auth-verified editor", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "create-draft",
    programme_id: "20000000-0000-4000-8000-000000000004",
    ...DRAFT_FIELDS,
    actor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_create_draft_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(payload.status, "draft");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_editor_id, USER);
  assertEquals(rpcBody.p_programme_id, "20000000-0000-4000-8000-000000000004");
  assertEquals(rpcBody.p_funder_name, "Synthetic Funder");
  assertEquals(rpcBody.p_source_evidence.source, "synthetic");
});

Deno.test("updates only through the fixed draft RPC with the verified editor", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "update-draft",
    revision_id: REVISION,
    ...DRAFT_FIELDS,
    actor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_update_draft_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(payload.status, "draft");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_editor_id, USER);
  assertEquals(rpcBody.p_revision_id, REVISION);
  assertEquals(rpcBody.p_programme_name, "Synthetic Draft");
});

Deno.test("submits a revision through the fixed RPC with the Auth-verified editor", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "submit-revision",
    revision_id: REVISION,
    editor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_submit_revision_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(payload.status, "pending_review");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_editor_id, USER);
  assertEquals(rpcBody.p_revision_id, REVISION);
});

Deno.test("rejects malformed draft fields before Auth or database access", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "create-draft",
    programme_id: "20000000-0000-4000-8000-000000000004",
    ...DRAFT_FIELDS,
    official_programme_url: "javascript:alert(1)",
  }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("maps a draft transaction authorization failure to HTTP 403", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "42501" });
  const response = await handler(request({
    action: "submit-revision",
    revision_id: REVISION,
  }));
  assertEquals(response.status, 403);
});

Deno.test("maps an invalid draft lifecycle transition to HTTP 409", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "P0001" });
  const response = await handler(request({
    action: "submit-revision",
    revision_id: REVISION,
  }));
  assertEquals(response.status, 409);
});


Deno.test("reviews a revision through the fixed RPC using the Auth-verified publisher", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "review-revision",
    revision_id: REVISION,
    decision: "rejected",
    reviewer_notes: "The public source does not support the claimed amount.",
    reviewer_id: OTHER,
    actor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_review_revision_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(payload.status, "rejected");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_revision_id, REVISION);
  assertEquals(rpcBody.p_reviewer_id, USER);
  assertEquals(rpcBody.p_decision, "rejected");
  assertEquals(rpcBody.p_reviewer_notes, "The public source does not support the claimed amount.");
  assertEquals(rpcCall!.headers.get("authorization"), "Bearer local-service-role-key");
});

Deno.test("supports changes_requested as a distinct review outcome", async () => {
  const { handler } = setup();
  const response = await handler(request({
    action: "review-revision",
    revision_id: REVISION,
    decision: "changes_requested",
    reviewer_notes: "Clarify the geographic scope.",
  }));
  const payload = await response.json();
  assertEquals(response.status, 200);
  assertEquals(payload.status, "changes_requested");
});

Deno.test("rejects a missing, blank or oversized private review reason before Auth", async () => {
  for (const reviewer_notes of [undefined, "", "   ", "x".repeat(1001)]) {
    const { handler, calls } = setup();
    const response = await handler(request({
      action: "review-revision",
      revision_id: REVISION,
      decision: "rejected",
      ...(reviewer_notes === undefined ? {} : { reviewer_notes }),
    }));
    assertEquals(response.status, 400);
    assertEquals(calls.length, 0);
  }
});

Deno.test("rejects unsupported review decisions before Auth", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "review-revision",
    revision_id: REVISION,
    decision: "approved",
    reviewer_notes: "Approval uses the separate publish action.",
  }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("maps publisher permission denial to HTTP 403", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "42501" });
  const response = await handler(request({
    action: "review-revision",
    revision_id: REVISION,
    decision: "rejected",
    reviewer_notes: "Insufficient evidence.",
  }));
  assertEquals(response.status, 403);
});

Deno.test("maps a completed or otherwise non-pending review to HTTP 409", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "P0001" });
  const response = await handler(request({
    action: "review-revision",
    revision_id: REVISION,
    decision: "changes_requested",
    reviewer_notes: "Update the source."
  }));
  assertEquals(response.status, 409);
});


Deno.test("creates a follow-up draft through the fixed RPC using the Auth-verified editor", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "create-followup-revision",
    parent_revision_id: REVISION,
    editor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_create_followup_revision_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(payload.status, "draft");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_parent_revision_id, REVISION);
  assertEquals(rpcBody.p_editor_id, USER);
});

Deno.test("rejects malformed parent revision identifiers before Auth", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "create-followup-revision",
    parent_revision_id: "not-a-uuid",
  }));
  assertEquals(response.status, 400);
  assertEquals(calls.length, 0);
});

Deno.test("maps follow-up revision permission denial to HTTP 403", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "42501" });
  const response = await handler(request({
    action: "create-followup-revision",
    parent_revision_id: REVISION,
  }));
  assertEquals(response.status, 403);
});

Deno.test("maps duplicate or invalid parent follow-up transition to HTTP 409", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "P0001" });
  const response = await handler(request({
    action: "create-followup-revision",
    parent_revision_id: REVISION,
  }));
  assertEquals(response.status, 409);
});

Deno.test("withdraws a published programme through the fixed RPC with verified publisher identity", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({
    action: "withdraw-programme",
    revision_id: REVISION,
    withdrawal_reason: "The funding programme has been formally discontinued.",
    publisher_id: OTHER,
    actor_id: OTHER,
  }));
  const payload = await response.json();
  const rpcCall = calls.find((call) => call.url.endsWith("/rpc/funding_directory_withdraw_programme_poc"));
  assertEquals(response.status, 200);
  assertEquals(payload.actor_id, USER);
  assertEquals(payload.revision_id, REVISION);
  assertEquals(payload.status, "withdrawn");
  assertEquals(rpcCall !== undefined, true);
  const rpcBody = JSON.parse(rpcCall!.body);
  assertEquals(rpcBody.p_revision_id, REVISION);
  assertEquals(rpcBody.p_publisher_id, USER);
  assertEquals(rpcBody.p_withdrawal_reason, "The funding programme has been formally discontinued.");
  assertEquals(rpcCall!.headers.get("authorization"), "Bearer local-service-role-key");
});

Deno.test("rejects a missing, blank or oversized withdrawal reason before Auth", async () => {
  for (const withdrawal_reason of [undefined, "", "   ", "x".repeat(1001)]) {
    const { handler, calls } = setup();
    const response = await handler(request({
      action: "withdraw-programme",
      revision_id: REVISION,
      ...(withdrawal_reason === undefined ? {} : { withdrawal_reason }),
    }));
    assertEquals(response.status, 400);
    assertEquals(calls.length, 0);
  }
});

Deno.test("maps publisher permission denial to HTTP 403 for withdrawal", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "42501" });
  const response = await handler(request({
    action: "withdraw-programme",
    revision_id: REVISION,
    withdrawal_reason: "Withdraw requested by an authorised publisher.",
  }));
  assertEquals(response.status, 403);
});

Deno.test("maps non-published or already withdrawn state to HTTP 409", async () => {
  const { handler } = setup({ lifecycleStatus: 400, lifecycleErrorCode: "P0001" });
  const response = await handler(request({
    action: "withdraw-programme",
    revision_id: REVISION,
    withdrawal_reason: "Duplicate withdrawal request.",
  }));
  assertEquals(response.status, 409);
});
