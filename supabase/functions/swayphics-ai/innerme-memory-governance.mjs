/**
 * Fail-closed governance primitives for future cross-surface InnerMe memory.
 *
 * This module does not store data and is not a replacement for database RLS,
 * consent UI, retention jobs, or deletion controls. Callers must provide
 * server-read consent and operations-readiness evidence. Do not pass
 * client-supplied booleans as proof that a governance control exists.
 */

export const INNERME_MEMORY_POLICY_VERSION = "2026-12-v1";
/**
 * Persistent memory remains unreleased until an approved notice, RLS-backed
 * storage, retention cleanup, user deletion and consent revocation are live.
 */
export const INNERME_MEMORY_PERSISTENCE_RELEASED = false;
export const INNERME_MEMORY_MAX_ENTRIES_PER_USER = 40;
export const INNERME_MEMORY_MAX_VALUE_CHARS = 160;
export const INNERME_MEMORY_MAX_VALUE_BYTES = 512;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MEMORY_FIELDS = Object.freeze({
  communication_style: new Set([
    "concise",
    "detailed",
    "formal",
    "conversational",
    "practical",
  ]),
  preferred_format: new Set([
    "plain_text",
    "bullets",
    "steps",
    "tables",
    "narrative",
  ]),
  response_length: new Set([
    "brief",
    "balanced",
    "detailed",
  ]),
  preferred_language: new Set([
    "English",
    "isiZulu",
    "isiXhosa",
    "Sesotho",
    "Setswana",
    "Afrikaans",
    "Sepedi",
    "Xitsonga",
    "Tshivenda",
    "siSwati",
    "isiNdebele",
  ]),
  preferred_currency: new Set(["ZAR"]),
  business_stage: new Set([
    "idea",
    "pre_launch",
    "operating",
    "growing",
    "established",
  ]),
});

const BUSINESS_CONTEXT_FIELDS = Object.freeze({
  business_industry: new Set([
    "agriculture",
    "beauty_wellness",
    "construction_property",
    "education_training",
    "financial_services",
    "food_hospitality",
    "healthcare",
    "manufacturing",
    "professional_services",
    "retail_ecommerce",
    "technology",
    "transport_logistics",
    "creative_media",
    "other",
  ]),
  business_goal: new Set([
    "launch_business",
    "increase_sales",
    "find_customers",
    "improve_digital_presence",
    "improve_operations",
    "secure_funding",
    "manage_cash_flow",
    "hire_staff",
    "expand_market",
    "other",
  ]),
  primary_market: new Set([
    "local_area",
    "city_or_metro",
    "province",
    "south_africa",
    "southern_africa",
    "africa",
    "international",
  ]),
});

const SENSITIVE_CONTENT_PATTERN =
  /\b(?:password|passphrase|security answer|api[ _-]?key|secret key|access token|refresh token|bearer token|credit card|debit card|cvv|cvc|bank account|account number|identity number|passport number|medical diagnosis|medical condition|medication|mental health|sexual orientation|religious belief|political affiliation|trade union|racial origin|ethnicity|biometric)\b/i;

const EMAIL_PATTERN =
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PHONE_PATTERN =
  /(?:\+?\d[\d\s().-]{7,}\d)/;
const LONG_DIGIT_PATTERN = /\b\d{8,}\b/;

/**
 * @param {string} code
 * @returns {{ ok: false, code: string }}
 */
function fail(code) {
  return { ok: false, code };
}

function utf8Length(value) {
  return new TextEncoder().encode(value).byteLength;
}

function isSafeShortText(value) {
  if (typeof value !== "string") return false;
  const text = value.trim();
  if (!text || text.length > INNERME_MEMORY_MAX_VALUE_CHARS) return false;
  if (utf8Length(text) > INNERME_MEMORY_MAX_VALUE_BYTES) return false;
  if (/[\u0000-\u001f\u007f]/.test(text)) return false;
  if (EMAIL_PATTERN.test(text) || PHONE_PATTERN.test(text) || LONG_DIGIT_PATTERN.test(text)) {
    return false;
  }
  if (SENSITIVE_CONTENT_PATTERN.test(text)) return false;
  return true;
}

/**
 * Enablement requires a server-read, user-bound, purpose-specific consent row
 * and evidence of every independent operational control. The release switch
 * is currently false, so even a complete synthetic row remains session-only.
 *
 * @param {{
 *   principalKind?: string,
 *   userId?: string,
 *   consentRecord?: unknown,
 *   noticeVersionFromApprovedPolicy?: string,
 *   nowMs?: number,
 *   retentionPolicyApproved?: boolean,
 *   retentionDaysFromApprovedPolicy?: number,
 *   automatedExpiryCleanupAvailable?: boolean,
 *   userDeletionControlAvailable?: boolean,
 *   consentRevocationControlAvailable?: boolean
 * }} input
 * @returns {{
 *   ok: true,
 *   enabled: boolean,
 *   mode: "session_only" | "persistent_user",
 *   missingRequirements: string[],
 *   policyVersion: string,
 *   retentionDays?: number
 * }}
 */
export function evaluateInnerMeMemoryEnablement(input = {}) {
  const missing = [];
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  const consent = input.consentRecord && typeof input.consentRecord === "object" &&
      !Array.isArray(input.consentRecord)
    ? /** @type {Record<string, unknown>} */ (input.consentRecord)
    : null;
  const nowMs = typeof input.nowMs === "number" && Number.isFinite(input.nowMs)
    ? input.nowMs
    : Date.now();

  if (input.principalKind !== "authenticated_user") {
    missing.push("authenticated_user_required");
  }
  if (!UUID_PATTERN.test(userId)) {
    missing.push("valid_user_id_required");
  }
  const approvedNoticeVersion = typeof input.noticeVersionFromApprovedPolicy === "string"
    ? input.noticeVersionFromApprovedPolicy.trim()
    : "";
  if (!approvedNoticeVersion) {
    missing.push("approved_notice_version_required");
  }

  if (!consent) {
    missing.push("explicit_persisted_consent_required");
  } else {
    if (consent.user_id !== userId) missing.push("memory_consent_owner_mismatch");
    if (consent.purpose !== "persistent_innerme_memory") {
      missing.push("memory_consent_purpose_mismatch");
    }
    if (consent.status !== "granted" || consent.revoked_at !== null) {
      missing.push("active_memory_consent_required");
    }
    if (consent.policy_version !== INNERME_MEMORY_POLICY_VERSION) {
      missing.push("current_consent_version_required");
    }
    if (consent.notice_version !== approvedNoticeVersion) {
      missing.push("current_notice_version_required");
    }

    const grantedAtMs = typeof consent.granted_at === "string"
      ? Date.parse(consent.granted_at)
      : NaN;
    const expiresAtMs = typeof consent.expires_at === "string"
      ? Date.parse(consent.expires_at)
      : NaN;

    if (
      !Number.isFinite(grantedAtMs) ||
      grantedAtMs > nowMs + 5 * 60 * 1000
    ) {
      missing.push("valid_consent_grant_timestamp_required");
    }
    if (
      !Number.isFinite(expiresAtMs) ||
      expiresAtMs <= nowMs ||
      (Number.isFinite(grantedAtMs) && expiresAtMs <= grantedAtMs)
    ) {
      missing.push("active_consent_expiry_required");
    }
  }

  if (input.retentionPolicyApproved !== true) {
    missing.push("approved_retention_policy_required");
  }
  if (
    !Number.isSafeInteger(input.retentionDaysFromApprovedPolicy) ||
    input.retentionDaysFromApprovedPolicy < 1 ||
    input.retentionDaysFromApprovedPolicy > 365
  ) {
    missing.push("valid_retention_period_required");
  }
  if (input.automatedExpiryCleanupAvailable !== true) {
    missing.push("automated_expiry_cleanup_required");
  }
  if (input.userDeletionControlAvailable !== true) {
    missing.push("user_deletion_control_required");
  }
  if (input.consentRevocationControlAvailable !== true) {
    missing.push("consent_revocation_control_required");
  }
  if (!INNERME_MEMORY_PERSISTENCE_RELEASED) {
    missing.push("persistent_memory_release_not_authorised");
  }

  if (missing.length) {
    return {
      ok: true,
      enabled: false,
      mode: "session_only",
      missingRequirements: [...new Set(missing)],
      policyVersion: INNERME_MEMORY_POLICY_VERSION,
    };
  }

  return {
    ok: true,
    enabled: true,
    mode: "persistent_user",
    retentionDays: input.retentionDaysFromApprovedPolicy,
    policyVersion: INNERME_MEMORY_POLICY_VERSION,
    missingRequirements: [],
  };
}

/**
 * Validate one explicitly user-confirmed structured memory item.
 * Business context values are finite selections, not free-form text. Transcripts
 * and model-generated summaries are never accepted.
 *
 * @param {{
 *   principalKind?: string,
 *   userId?: string,
 *   memoryPolicyFromServer?: unknown,
 *   explicitUserConfirmation?: boolean,
 *   category?: string,
 *   key?: string,
 *   value?: unknown,
 *   sourceSurface?: string
 * }} input
 */
/**
 * @param {object} [input]
 * @returns {{
 *   ok: true,
 *   entry: {
 *     userId: string,
 *     category: string,
 *     key: string,
 *     value: string,
 *     sourceSurface: string,
 *     policyVersion: string
 *   }
 * } | { ok: false, code: string }}
 */
export function validateInnerMeMemoryEntry(input = {}) {
  if (input.principalKind !== "authenticated_user") {
    return fail("authenticated_user_required");
  }

  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  if (!UUID_PATTERN.test(userId)) return fail("valid_user_id_required");

  const memoryPolicy = input.memoryPolicyFromServer &&
      typeof input.memoryPolicyFromServer === "object" &&
      !Array.isArray(input.memoryPolicyFromServer)
    ? /** @type {Record<string, unknown>} */ (input.memoryPolicyFromServer)
    : null;
  if (
    !memoryPolicy ||
    memoryPolicy.ok !== true ||
    memoryPolicy.enabled !== true ||
    memoryPolicy.mode !== "persistent_user" ||
    memoryPolicy.scope !== userId ||
    memoryPolicy.policyVersion !== INNERME_MEMORY_POLICY_VERSION
  ) {
    return fail("persistent_memory_not_enabled");
  }
  if (input.explicitUserConfirmation !== true) {
    return fail("explicit_user_confirmation_required");
  }

  const category = typeof input.category === "string"
    ? input.category.trim().toLowerCase()
    : "";
  const key = typeof input.key === "string"
    ? input.key.trim().toLowerCase()
    : "";
  const value = typeof input.value === "string" ? input.value.trim() : "";

  if (!["response_preference", "business_context"].includes(category)) {
    return fail("memory_category_not_allowed");
  }

  if (category === "response_preference" && !Object.hasOwn(MEMORY_FIELDS, key)) {
    return fail("memory_key_not_allowed");
  }
  if (category === "business_context" && !Object.hasOwn(BUSINESS_CONTEXT_FIELDS, key)) {
    return fail("memory_key_not_allowed");
  }

  if (!isSafeShortText(value)) {
    return fail("memory_value_rejected");
  }

  if (category === "response_preference") {
    const values = MEMORY_FIELDS[key];
    if (!values.has(value)) return fail("memory_value_not_in_allowlist");
  }

  if (category === "business_context") {
    const values = BUSINESS_CONTEXT_FIELDS[key];
    if (!values.has(value)) return fail("memory_value_not_in_allowlist");
  }

  const sourceSurface = typeof input.sourceSurface === "string"
    ? input.sourceSurface.trim().toLowerCase()
    : "";
  if (!["website", "insights", "booking", "admin"].includes(sourceSurface)) {
    return fail("invalid_memory_source_surface");
  }

  return {
    ok: true,
    entry: Object.freeze({
      userId,
      category,
      key,
      value,
      sourceSurface,
      policyVersion: INNERME_MEMORY_POLICY_VERSION,
    }),
  };
}

/**
 * Derive expiry from an approved server-side policy, never a request value.
 *
 * @param {number} retentionDaysFromApprovedPolicy
 * @param {Date} [now]
 */
/**
 * @param {number} retentionDaysFromApprovedPolicy
 * @param {Date} [now]
 * @returns {{ ok: true, expiresAt: string } | { ok: false, code: string }}
 */
export function calculateInnerMeMemoryExpiry(retentionDaysFromApprovedPolicy, now = new Date()) {
  if (
    !Number.isSafeInteger(retentionDaysFromApprovedPolicy) ||
    retentionDaysFromApprovedPolicy < 1 ||
    retentionDaysFromApprovedPolicy > 365
  ) {
    return fail("valid_retention_period_required");
  }
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    return fail("valid_reference_time_required");
  }

  const expiresAt = new Date(
    now.getTime() + retentionDaysFromApprovedPolicy * 24 * 60 * 60 * 1000,
  );

  return {
    ok: true,
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Describe the required atomic revocation operation for a persistence layer.
 * The implementation must disable consent and delete all user memory in one
 * database transaction; logging is content-free and must not retain entries.
 *
 * @param {string} userId
 */
/**
 * @param {string} userId
 * @returns {{
 *   ok: true,
 *   operation: "revoke_and_delete",
 *   userId: string,
 *   policyVersion: string,
 *   requiredAtomicSteps: string[],
 *   doNotRetain: string[]
 * } | { ok: false, code: string }}
 */
export function buildInnerMeMemoryRevocationContract(userId) {
  const value = typeof userId === "string" ? userId.trim() : "";
  if (!UUID_PATTERN.test(value)) return fail("valid_user_id_required");

  return {
    ok: true,
    operation: "revoke_and_delete",
    userId: value,
    policyVersion: INNERME_MEMORY_POLICY_VERSION,
    requiredAtomicSteps: [
      "disable_persistent_memory_consent",
      "delete_all_user_memory_entries",
      "record_content_free_revocation_timestamp",
    ],
    doNotRetain: [
      "memory_values",
      "conversation_transcripts",
      "model_prompts",
      "model_completions",
    ],
  };
}
