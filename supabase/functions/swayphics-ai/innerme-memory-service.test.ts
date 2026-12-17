import {
  isInnerMeMemoryAction,
  processInnerMeMemoryAction,
} from "./innerme-memory-service.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const CONTEXT = { surface: "insights", task: "memory_management" };
const ORIGIN = "https://insights.swayphics.co.za";
const PRINCIPAL = { kind: "authenticated_user", userId: USER_ID, role: "member" };

function stateFixture(overrides: Record<string, unknown> = {}) {
  return {
    policy: {
      policy_version: "2026-12-v1",
      notice_version: null,
      approved: false,
      retention_days: null,
      expiry_cleanup_scheduled: true,
    },
    consent: null,
    active_entry_count: 0,
    ...overrides,
  };
}

function createMemoryClient(state = stateFixture()) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const client = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === "innerme_memory_get_state") {
        return { data: state, error: null };
      }
      if (name === "innerme_memory_revoke_and_delete") {
        return {
          data: {
            revoked_consents: 1,
            deleted_entries: 2,
            revoked_at: "2026-12-17T20:00:00.000Z",
          },
          error: null,
        };
      }
      if (name === "innerme_memory_read_entries") return { data: [], error: null };
      if (name === "innerme_memory_grant_consent") return { data: { status: "granted" }, error: null };
      if (name === "innerme_memory_upsert_entry") return { data: { stored: true }, error: null };
      return { data: null, error: { message: "unexpected_rpc" } };
    },
  };
  return { client, calls };
}

Deno.test("InnerMe member memory service action contract", async (t) => {
  await t.step("recognises only the five explicit memory actions", () => {
    for (const action of [
      "innerme_memory_state",
      "innerme_memory_grant_consent",
      "innerme_memory_save_entry",
      "innerme_memory_read_entries",
      "innerme_memory_revoke_and_delete",
    ]) {
      assert(isInnerMeMemoryAction(action), "Memory action should be recognised: " + action);
    }
    assert(!isInnerMeMemoryAction("public_chat"), "Public chat is not a memory action.");
    assert(!isInnerMeMemoryAction("execute_innerme_action"), "Admin execution is not a memory action.");
  });

  await t.step("requires a server-derived authenticated principal and member surface", async () => {
    const { client, calls } = createMemoryClient();
    const noUser = await processInnerMeMemoryAction({
      action: "innerme_memory_state",
      principal: { kind: "guest_session", userId: null },
      context: CONTEXT,
      origin: ORIGIN,
      body: {},
      memoryClient: client,
    });
    assertEqual(noUser.status, 401, "Unauthenticated state access");
    assertEqual(calls.length, 0, "No database access without principal");

    const adminSurface = await processInnerMeMemoryAction({
      action: "innerme_memory_state",
      principal: PRINCIPAL,
      context: { surface: "admin", task: "admin_assistance" },
      origin: "https://swayphics.co.za",
      body: {},
      memoryClient: client,
    });
    assertEqual(adminSurface.status, 400, "Admin context rejected");
    assertEqual(calls.length, 0, "No database access from admin context");
  });

  await t.step("returns session-only state while the release policy is unapproved", async () => {
    const { client, calls } = createMemoryClient();
    const response = await processInnerMeMemoryAction({
      action: "innerme_memory_state",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: {},
      memoryClient: client,
    });
    assertEqual(response.status, 200, "State status");
    assertEqual(response.payload.persistent_memory.enabled, false, "Persistent memory remains disabled");
    assertEqual(response.payload.persistent_memory.mode, "session_only", "Session-only mode");
    assertEqual(response.payload.consent, null, "No consent record");
    assertEqual(calls.length, 1, "Only the state RPC is called");
  });

  await t.step("returns member consent summary without database identifiers", async () => {
    const state = stateFixture({
      consent: {
        id: "consent-row-internal-id",
        user_id: USER_ID,
        purpose: "persistent_innerme_memory",
        policy_version: "2026-12-v1",
        notice_version: "innerme-memory-privacy-v1",
        status: "revoked",
        granted_at: "2026-12-01T12:00:00.000Z",
        expires_at: "2027-01-01T12:00:00.000Z",
        revoked_at: "2026-12-17T12:00:00.000Z",
      },
    });
    const { client } = createMemoryClient(state);
    const response = await processInnerMeMemoryAction({
      action: "innerme_memory_state",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: {},
      memoryClient: client,
    });

    assertEqual(response.status, 200, "State status");
    assertEqual(response.payload.consent.purpose, "persistent_innerme_memory", "Consent purpose");
    assertEqual(response.payload.consent.notice_version, "innerme-memory-privacy-v1", "Notice version");
    assertEqual(response.payload.consent.status, "revoked", "Consent status");
    assertEqual(response.payload.consent.granted_at, "2026-12-01T12:00:00.000Z", "Grant timestamp");
    assertEqual(response.payload.consent.expires_at, "2027-01-01T12:00:00.000Z", "Expiry timestamp");
    assertEqual(response.payload.consent.revoked_at, "2026-12-17T12:00:00.000Z", "Revocation timestamp");
    assertEqual(response.payload.persistent_memory.enabled, false, "Release remains disabled");
    assertEqual(response.payload.persistent_memory.mode, "session_only", "Session-only response mode");
    assert(!("policy_version" in response.payload.persistent_memory), "Internal policy version is not exposed");
    assert(!("missing_requirements" in response.payload.persistent_memory), "Internal release-gate details are not exposed");
    assert(!("id" in response.payload.consent), "Database consent row ID is not exposed");
    assert(!("user_id" in response.payload.consent), "Member owner UUID is not echoed");
    assert(!("policy_version" in response.payload.consent), "Internal policy version is not exposed");
  });

  await t.step("blocks consent and memory writes while the release switch and policy are disabled", async () => {
    const { client, calls } = createMemoryClient();
    const grant = await processInnerMeMemoryAction({
      action: "innerme_memory_grant_consent",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: { explicit_user_confirmation: true },
      memoryClient: client,
    });
    assertEqual(grant.status, 423, "Consent grant is locked");
    assertEqual(calls.length, 1, "Only policy state is fetched; no consent is written");

    calls.length = 0;
    const save = await processInnerMeMemoryAction({
      action: "innerme_memory_save_entry",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: {
        explicit_user_confirmation: true,
        category: "response_preference",
        key: "communication_style",
        value: "concise",
      },
      memoryClient: client,
    });
    assertEqual(save.status, 423, "Memory save is locked");
    assertEqual(calls.length, 1, "Only policy state is fetched; no memory is written");
  });

  await t.step("does not read persistent entries while memory release is disabled", async () => {
    const { client, calls } = createMemoryClient();
    const response = await processInnerMeMemoryAction({
      action: "innerme_memory_read_entries",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: {},
      memoryClient: client,
    });
    assertEqual(response.status, 423, "Memory read is locked");
    assertEqual(response.payload.entries.length, 0, "No entries are returned");
    assertEqual(calls.length, 1, "Only policy state is fetched");
  });

  await t.step("requires explicit confirmation before revoking and deleting memory", async () => {
    const { client, calls } = createMemoryClient();
    const denied = await processInnerMeMemoryAction({
      action: "innerme_memory_revoke_and_delete",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: { explicit_user_confirmation: false },
      memoryClient: client,
    });
    assertEqual(denied.status, 400, "Revocation confirmation");
    assertEqual(calls.length, 0, "No revocation before confirmation");

    const accepted = await processInnerMeMemoryAction({
      action: "innerme_memory_revoke_and_delete",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: { explicit_user_confirmation: true },
      memoryClient: client,
    });
    assertEqual(accepted.status, 200, "Confirmed revocation");
    assertEqual(accepted.payload.revoked, true, "Revocation result");
    assertEqual(accepted.payload.deleted_entries, 2, "Deleted entry count");
    assertEqual(calls.length, 1, "One revoke/delete RPC");
    assertEqual(calls[0].args.p_user_id, USER_ID, "Server-derived owner scope");
  });

  await t.step("fails closed when the state RPC is unavailable", async () => {
    const client = {
      rpc: async () => ({ data: null, error: { message: "unavailable" } }),
    };
    const response = await processInnerMeMemoryAction({
      action: "innerme_memory_state",
      principal: PRINCIPAL,
      context: CONTEXT,
      origin: ORIGIN,
      body: {},
      memoryClient: client,
    });
    assertEqual(response.status, 503, "Unavailable state");
  });
});
