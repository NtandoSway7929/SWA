import test from "node:test";
import assert from "node:assert/strict";
import {
  buildInnerMeMemoryInvokeOptions,
  buildInnerMeMemoryRequest,
  getInnerMeMemoryViewModel,
  INNERME_MEMORY_FUNCTION_REGION,
  normalizeInnerMeMemoryEntry,
  normalizeMemoryPagePath
} from "../innerme/memory/memory-settings.mjs";

test("memory state requests carry the versioned website memory-management context", () => {
  assert.deepEqual(buildInnerMeMemoryRequest("innerme_memory_state", {
    surface: "website",
    path: "/innerme/memory/?from=footer#settings"
  }), {
    action: "innerme_memory_state",
    context: {
      version: 1,
      surface: "website",
      task: "memory_management",
      page: { type: "other", path: "/innerme/memory/" },
      resource: null
    }
  });
});

test("member memory invoke options pin requests to the database region", () => {
  const body = buildInnerMeMemoryRequest("innerme_memory_state", {
    surface: "website",
    path: "/innerme/memory/"
  });
  const options = buildInnerMeMemoryInvokeOptions(body);

  assert.equal(INNERME_MEMORY_FUNCTION_REGION, "eu-west-1");
  assert.deepEqual(options, {
    body,
    headers: { "x-region": "eu-west-1" }
  });
  assert.throws(() => buildInnerMeMemoryInvokeOptions({ action: "public_chat" }), TypeError);
});

test("the member context can be reused by supported ecosystem surfaces", () => {
  for (const surface of ["website", "insights", "booking"]) {
    const request = buildInnerMeMemoryRequest("innerme_memory_state", {
      surface,
      path: "/account/memory"
    });
    assert.equal(request.context.surface, surface);
    assert.equal(request.context.task, "memory_management");
  }
});

test("revocation requests require an explicit confirmation flag", () => {
  const unconfirmed = buildInnerMeMemoryRequest("innerme_memory_revoke_and_delete", {
    surface: "website",
    path: "/innerme/memory/"
  });
  assert.equal(unconfirmed.explicit_user_confirmation, false);

  const confirmed = buildInnerMeMemoryRequest("innerme_memory_revoke_and_delete", {
    surface: "website",
    path: "/innerme/memory/",
    explicitUserConfirmation: true
  });
  assert.equal(confirmed.explicit_user_confirmation, true);
});

test("request builder rejects unsupported actions, admin surface and unsafe paths", () => {
  assert.throws(() => buildInnerMeMemoryRequest("public_chat"), TypeError);
  assert.throws(() => buildInnerMeMemoryRequest("innerme_memory_state", {
    surface: "admin",
    path: "/innerme/memory/"
  }), TypeError);
  assert.throws(() => normalizeMemoryPagePath("https://evil.example/path"), TypeError);
  assert.throws(() => normalizeMemoryPagePath("//evil.example/path"), TypeError);
  assert.throws(() => normalizeMemoryPagePath("/safe/" + String.fromCharCode(0) + "path"), TypeError);
  assert.throws(() => normalizeMemoryPagePath("/safe" + String.fromCharCode(92) + "path"), TypeError);
});

test("default view model remains session-only when no approved memory state exists", () => {
  assert.deepEqual(getInnerMeMemoryViewModel(null), {
    enabled: false,
    mode: "session_only",
    activeEntryCount: 0,
    consent: null,
    consentStatus: "none",
    canRevokeAndDelete: false
  });
});

test("view model enables revocation when consent or saved entries exist", () => {
  const model = getInnerMeMemoryViewModel({
    persistent_memory: { enabled: false, mode: "session_only" },
    consent: { status: "granted", expires_at: "2026-12-31T00:00:00.000Z" },
    active_entry_count: 2
  });
  assert.equal(model.enabled, false);
  assert.equal(model.canRevokeAndDelete, true);
  assert.equal(model.activeEntryCount, 2);
});

test("a revoked or expired consent record alone does not keep the delete action active", () => {
  const model = getInnerMeMemoryViewModel({
    persistent_memory: { enabled: false, mode: "session_only" },
    consent: { status: "revoked" },
    active_entry_count: 0
  });
  assert.equal(model.canRevokeAndDelete, false);
});

test("memory entries are normalised only from the structured backend fields", () => {
  assert.deepEqual(normalizeInnerMeMemoryEntry({
    entry_id: "entry-1",
    category: "response_preference",
    memory_key: "communication_style",
    memory_value: "concise",
    source_surface: "insights",
    created_at: "2026-12-17T20:00:00.000Z",
    expires_at: "2027-01-17T20:00:00.000Z"
  }), {
    id: "entry-1",
    category: "response_preference",
    categoryLabel: "Response preference",
    key: "communication_style",
    label: "Communication style",
    value: "concise",
    sourceSurface: "insights",
    createdAt: "2026-12-17T20:00:00.000Z",
    expiresAt: "2027-01-17T20:00:00.000Z"
  });
  assert.deepEqual(normalizeInnerMeMemoryEntry({
    entry_id: "entry-2",
    category: "business_context",
    memory_key: "business_industry",
    memory_value: "creative_media",
    source_surface: "website"
  }), {
    id: "entry-2",
    category: "business_context",
    categoryLabel: "Business context",
    key: "business_industry",
    label: "Business industry",
    value: "Creative and media",
    sourceSurface: "website",
    createdAt: null,
    expiresAt: null
  });
  assert.equal(normalizeInnerMeMemoryEntry({
    category: "conversation",
    memory_key: "transcript",
    memory_value: "raw conversation"
  }), null);
});
