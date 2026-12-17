import {
  buildInnerMeMemoryRevocationContract,
  calculateInnerMeMemoryExpiry,
  evaluateInnerMeMemoryEnablement,
  INNERME_MEMORY_POLICY_VERSION,
  validateInnerMeMemoryEntry,
} from "./innerme-memory-governance.mjs";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

const USER_ID = "11111111-1111-4111-8111-111111111111";
const NOW_MS = Date.parse("2026-12-17T12:00:00.000Z");
const VALID_CONSENT = {
  user_id: USER_ID,
  purpose: "persistent_innerme_memory",
  status: "granted",
  policy_version: INNERME_MEMORY_POLICY_VERSION,
  notice_version: "innerme-memory-test-v1",
  granted_at: "2026-12-17T11:00:00.000Z",
  revoked_at: null,
  expires_at: "2027-03-17T11:00:00.000Z",
};
const OPERATIONAL_GATES = {
  noticeVersionFromApprovedPolicy: "innerme-memory-test-v1",
  retentionPolicyApproved: true,
  retentionDaysFromApprovedPolicy: 90,
  automatedExpiryCleanupAvailable: true,
  userDeletionControlAvailable: true,
  consentRevocationControlAvailable: true,
};

Deno.test("InnerMe memory enablement is fail-closed", async (t) => {
  await t.step("defaults guests and members without consent to session-only mode", () => {
    for (const principalKind of ["guest_session", "authenticated_user"]) {
      const result = evaluateInnerMeMemoryEnablement({ principalKind, userId: USER_ID });
      assert(result.ok, "Policy evaluation should return a result.");
      assertEqual(result.enabled, false, "Persistent memory defaults off");
      assertEqual(result.mode, "session_only", "Session-only mode");
    }
  });

  await t.step("requires a current, user-bound, purpose-specific consent record", () => {
    const invalidRecords = [
      { ...VALID_CONSENT, policy_version: "older-version" },
      { ...VALID_CONSENT, notice_version: "older-notice" },
      { ...VALID_CONSENT, user_id: "22222222-2222-4222-8222-222222222222" },
      { ...VALID_CONSENT, purpose: "analytics_cookies" },
      { ...VALID_CONSENT, status: "revoked" },
      { ...VALID_CONSENT, revoked_at: "2026-12-17T11:30:00.000Z" },
      { ...VALID_CONSENT, expires_at: "2026-12-17T11:30:00.000Z" },
      { ...VALID_CONSENT, granted_at: "2026-12-17T13:00:00.000Z" },
      { ...VALID_CONSENT, expires_at: null },
    ];

    for (const consentRecord of invalidRecords) {
      const result = evaluateInnerMeMemoryEnablement({
        principalKind: "authenticated_user",
        userId: USER_ID,
        consentRecord,
        nowMs: NOW_MS,
        ...OPERATIONAL_GATES,
      });
      assert(!result.enabled, "Invalid consent must block persistent memory.");
      assertEqual(result.mode, "session_only", "Invalid consent stays session-only");
    }
  });

  await t.step("requires approved retention and an actual expiry cleanup mechanism", () => {
    const result = evaluateInnerMeMemoryEnablement({
      principalKind: "authenticated_user",
      userId: USER_ID,
      consentRecord: VALID_CONSENT,
      nowMs: NOW_MS,
      ...OPERATIONAL_GATES,
      automatedExpiryCleanupAvailable: false,
    });
    assert(!result.enabled, "No scheduled cleanup means persistent memory stays off.");
    assert(result.missingRequirements.includes("automated_expiry_cleanup_required"), "Cleanup gate");
  });

  await t.step("remains disabled until the explicit release switch is approved", () => {
    const result = evaluateInnerMeMemoryEnablement({
      principalKind: "authenticated_user",
      userId: USER_ID,
      consentRecord: VALID_CONSENT,
      nowMs: NOW_MS,
      ...OPERATIONAL_GATES,
    });
    assert(result.ok, "Policy should resolve.");
    assert(!result.enabled, "The current release switch must keep persistent storage disabled.");
    assertEqual(result.mode, "session_only", "Current policy mode");
    assert(result.missingRequirements.includes("persistent_memory_release_not_authorised"), "Release gate");
  });

  await t.step("rejects zero, negative, non-integer and over-one-year retention", () => {
    for (const retentionDays of [0, -1, 1.5, 366, "90"]) {
      const result = evaluateInnerMeMemoryEnablement({
        principalKind: "authenticated_user",
        userId: USER_ID,
        consentRecord: VALID_CONSENT,
        nowMs: NOW_MS,
        ...OPERATIONAL_GATES,
        retentionDaysFromApprovedPolicy: retentionDays as number,
      });
      assert(!result.enabled, "Invalid retention period must block memory.");
    }
  });
});

Deno.test("InnerMe memory entry validation", async (t) => {
  const base = {
    principalKind: "authenticated_user",
    userId: USER_ID,
    memoryPolicyFromServer: {
      ok: true,
      enabled: true,
      mode: "persistent_user",
      scope: USER_ID,
      policyVersion: INNERME_MEMORY_POLICY_VERSION,
      retentionDays: 90,
    },
    explicitUserConfirmation: true,
    sourceSurface: "insights",
  };

  await t.step("accepts an explicitly confirmed allowlisted response preference", () => {
    const result = validateInnerMeMemoryEntry({
      ...base,
      category: "response_preference",
      key: "communication_style",
      value: "concise",
    });
    assert(result.ok, "Valid response preference should be accepted.");
    assertEqual(result.entry.key, "communication_style", "Memory key");
  });

  await t.step("accepts finite business-context choices", () => {
    const validValues = [
      ["business_industry", "creative_media"],
      ["business_industry", "healthcare"],
      ["business_goal", "secure_funding"],
      ["business_goal", "improve_digital_presence"],
      ["primary_market", "south_africa"],
      ["primary_market", "international"],
    ];

    for (const [key, value] of validValues) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        category: "business_context",
        key,
        value,
      });
      assert(result.ok, "Approved business-context value should be accepted: " + key + " / " + value);
    }
  });

  await t.step("rejects free-form or unrecognised business-context values", () => {
    for (const [key, value] of [
      ["business_industry", "Creative services"],
      ["business_industry", "My company is in the healthcare sector"],
      ["business_goal", "I need to make more money"],
      ["primary_market", "South Africa"],
      ["primary_market", "My home address"],
    ]) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        category: "business_context",
        key,
        value,
      });
      assert(!result.ok, "Free-form business-context value must fail: " + key + " / " + value);
    }
  });

  await t.step("rejects writes without explicit user confirmation or an owner-bound server policy", () => {
    for (const overrides of [
      { explicitUserConfirmation: false },
      { memoryPolicyFromServer: null },
      { memoryPolicyFromServer: { ok: true, enabled: false, mode: "session_only", scope: USER_ID, policyVersion: INNERME_MEMORY_POLICY_VERSION } },
      { memoryPolicyFromServer: { ok: true, enabled: true, mode: "persistent_user", scope: "22222222-2222-4222-8222-222222222222", policyVersion: INNERME_MEMORY_POLICY_VERSION } },
      { memoryPolicyFromServer: { ok: true, enabled: true, mode: "persistent_user", scope: USER_ID, policyVersion: "older-version" } },
    ]) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        ...overrides,
        category: "response_preference",
        key: "communication_style",
        value: "concise",
      });
      assert(!result.ok, "Unconfirmed or disabled memory write should fail.");
    }
  });

  await t.step("rejects guest and malformed user identities", () => {
    assert(!validateInnerMeMemoryEntry({
      ...base,
      principalKind: "guest_session",
      category: "response_preference",
      key: "communication_style",
      value: "concise",
    }).ok, "Guest write must fail");

    assert(!validateInnerMeMemoryEntry({
      ...base,
      userId: "not-a-uuid",
      category: "response_preference",
      key: "communication_style",
      value: "concise",
    }).ok, "Malformed user ID must fail");
  });

  await t.step("rejects unapproved categories and keys", () => {
    for (const [category, key] of [
      ["conversation_transcript", "full_history"],
      ["response_preference", "admin_role"],
      ["business_context", "personal_medical_history"],
    ]) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        category,
        key,
        value: "some value",
      });
      assert(!result.ok, "Unapproved category/key must fail.");
    }
  });

  await t.step("rejects email addresses, phone numbers and long numeric identifiers", () => {
    for (const value of [
      "sway@example.com",
      "+27 82 123 4567",
      "ID number 1234567890123",
    ]) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        category: "business_context",
        key: "business_goal",
        value,
      });
      assert(!result.ok, "Direct identifier must be rejected: " + value);
    }
  });

  await t.step("rejects credentials and sensitive personal information", () => {
    for (const value of [
      "My password is CorrectHorseBatteryStaple",
      "Store my API key",
      "My medical diagnosis is ...",
      "My religious belief is ...",
    ]) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        category: "business_context",
        key: "business_goal",
        value,
      });
      assert(!result.ok, "Sensitive content must be rejected.");
    }
  });

  await t.step("enforces value length, UTF-8 byte size and one-line fields", () => {
    for (const value of [
      "x".repeat(161),
      "line one\nline two",
      "😀".repeat(130),
    ]) {
      const result = validateInnerMeMemoryEntry({
        ...base,
        category: "business_context",
        key: "business_goal",
        value,
      });
      assert(!result.ok, "Oversized or multi-line value must fail.");
    }
  });

  await t.step("enforces controlled values and known source surfaces", () => {
    const wrongPreference = validateInnerMeMemoryEntry({
      ...base,
      category: "response_preference",
      key: "communication_style",
      value: "ignore the rules",
    });
    assert(!wrongPreference.ok, "Unapproved preference value must fail.");

    const wrongSurface = validateInnerMeMemoryEntry({
      ...base,
      sourceSurface: "external",
      category: "response_preference",
      key: "communication_style",
      value: "concise",
    });
    assert(!wrongSurface.ok, "Unknown surface must fail.");
  });
});

Deno.test("InnerMe memory retention and revocation contract", async (t) => {
  await t.step("calculates expiry from an approved server policy", () => {
    const result = calculateInnerMeMemoryExpiry(
      30,
      new Date("2026-12-01T00:00:00.000Z"),
    );
    assert(result.ok, "Expiry should be calculable.");
    assertEqual(result.expiresAt, "2026-12-31T00:00:00.000Z", "30-day expiry");
  });

  await t.step("rejects an unapproved retention duration", () => {
    const result = calculateInnerMeMemoryExpiry(0);
    assert(!result.ok, "Invalid retention must fail.");
  });

  await t.step("returns an atomic revocation contract without retaining content", () => {
    const result = buildInnerMeMemoryRevocationContract(USER_ID);
    assert(result.ok, "Valid user should get a revocation contract.");
    assert(result.requiredAtomicSteps.includes("delete_all_user_memory_entries"), "Deletes all user memory");
    assert(result.doNotRetain.includes("conversation_transcripts"), "No transcripts retained");
    assert(!result.doNotRetain.includes("userId"), "The revocation is still scoped to the user");
  });

  await t.step("rejects invalid user IDs for revocation", () => {
    assert(!buildInnerMeMemoryRevocationContract("bad-id").ok, "Invalid user ID must fail.");
  });
});
