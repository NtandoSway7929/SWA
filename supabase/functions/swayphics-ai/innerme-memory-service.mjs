/**
 * Member-facing InnerMe memory service actions.
 *
 * All database access is injected from the Edge Function using a server-only
 * service-role client. The caller must first validate the Supabase bearer
 * token and derive the principal from Auth; this module never trusts a user ID
 * or role from the request body.
 *
 * Persistent memory is intentionally locked while the release switch is false.
 */

import {
  evaluateInnerMeMemoryEnablement,
  INNERME_MEMORY_PERSISTENCE_RELEASED,
  validateInnerMeMemoryEntry,
} from "./innerme-memory-governance.mjs";

const MEMORY_ACTIONS = new Set([
  "innerme_memory_state",
  "innerme_memory_grant_consent",
  "innerme_memory_save_entry",
  "innerme_memory_read_entries",
  "innerme_memory_revoke_and_delete",
]);

function result(status, payload) {
  return { status, payload };
}

function failure(status, code, message) {
  return result(status, { ok: false, error: { code, message } });
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readStateFromPayload(value) {
  if (!isObject(value)) return null;
  const policy = isObject(value.policy) ? value.policy : null;
  const consent = value.consent === null || isObject(value.consent) ? value.consent : null;
  if (!policy) return null;
  return {
    policy,
    consent,
    activeEntryCount: Number.isSafeInteger(value.active_entry_count) &&
        value.active_entry_count >= 0
      ? value.active_entry_count
      : 0,
  };
}

function evaluateState(principal, state) {
  return evaluateInnerMeMemoryEnablement({
    principalKind: principal.kind,
    userId: principal.userId,
    consentRecord: state.consent,
    noticeVersionFromApprovedPolicy: state.policy.notice_version,
    nowMs: Date.now(),
    retentionPolicyApproved: state.policy.approved === true,
    retentionDaysFromApprovedPolicy: state.policy.retention_days,
    automatedExpiryCleanupAvailable: state.policy.expiry_cleanup_scheduled === true,
    userDeletionControlAvailable: true,
    consentRevocationControlAvailable: true,
  });
}

function memberConsentSummary(consent) {
  if (!isObject(consent)) return null;

  // Return only the consent facts the member needs to review. Database row IDs,
  // owner UUIDs and internal policy metadata stay inside the service boundary.
  return {
    purpose: typeof consent.purpose === "string" ? consent.purpose : null,
    notice_version: typeof consent.notice_version === "string" ? consent.notice_version : null,
    status: typeof consent.status === "string" ? consent.status : null,
    granted_at: typeof consent.granted_at === "string" ? consent.granted_at : null,
    expires_at: typeof consent.expires_at === "string" ? consent.expires_at : null,
    revoked_at: typeof consent.revoked_at === "string" ? consent.revoked_at : null,
  };
}

function memoryStateResponse(state, memoryPolicy) {
  return result(200, {
    ok: true,
    persistent_memory: {
      enabled: memoryPolicy.enabled,
      mode: memoryPolicy.mode,
      policy_version: memoryPolicy.policyVersion,
      missing_requirements: memoryPolicy.missingRequirements,
    },
    consent: memberConsentSummary(state.consent),
    active_entry_count: state.activeEntryCount,
  });
}

/**
 * @param {{
 *   action: string,
 *   principal: { kind: string, userId: string | null, role?: string },
 *   context: { surface: string, task: string } | null,
 *   origin: string,
 *   body: Record<string, unknown>,
 *   memoryClient: { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{data?: unknown, error?: unknown}> }
 * }} input
 */
export async function processInnerMeMemoryAction(input) {
  const { action, principal, context, origin, body, memoryClient } = input ?? {};

  if (!MEMORY_ACTIONS.has(action)) {
    return failure(400, "unknown_memory_action", "The requested memory action is not supported.");
  }

  if (
    principal?.kind !== "authenticated_user" ||
    typeof principal.userId !== "string" ||
    !principal.userId.trim()
  ) {
    return failure(401, "authenticated_user_required", "Sign in to manage InnerMe memory.");
  }

  if (
    !context ||
    !["website", "insights", "booking"].includes(context.surface) ||
    context.task !== "memory_management" ||
    typeof origin !== "string" ||
    !origin.trim()
  ) {
    return failure(400, "invalid_memory_context", "Memory management must be requested from a supported signed-in member surface.");
  }

  if (!memoryClient || typeof memoryClient.rpc !== "function") {
    return failure(503, "memory_storage_unavailable", "InnerMe memory services are temporarily unavailable.");
  }

  const userId = principal.userId;

  async function callRpc(name, args) {
    try {
      const response = await memoryClient.rpc(name, args);
      if (response?.error) {
        return { ok: false, error: response.error };
      }
      return { ok: true, data: response?.data };
    } catch {
      return { ok: false, error: new Error("memory_rpc_unavailable") };
    }
  }

  async function loadState() {
    const response = await callRpc("innerme_memory_get_state", {
      p_user_id: userId,
    });
    if (!response.ok) return null;
    return readStateFromPayload(response.data);
  }

  if (action === "innerme_memory_revoke_and_delete") {
    if (body?.explicit_user_confirmation !== true) {
      return failure(400, "explicit_user_confirmation_required", "Confirm that you want to revoke consent and delete your saved InnerMe memory.");
    }

    const revoked = await callRpc("innerme_memory_revoke_and_delete", {
      p_user_id: userId,
      p_explicit_user_confirmation: true,
    });
    if (!revoked.ok || !isObject(revoked.data)) {
      return failure(503, "memory_revocation_failed", "InnerMe could not complete the memory deletion. Please try again.");
    }

    return result(200, {
      ok: true,
      revoked: true,
      deleted_entries: Number.isSafeInteger(revoked.data.deleted_entries)
        ? revoked.data.deleted_entries
        : 0,
      revoked_consents: Number.isSafeInteger(revoked.data.revoked_consents)
        ? revoked.data.revoked_consents
        : 0,
      revoked_at: typeof revoked.data.revoked_at === "string" ? revoked.data.revoked_at : null,
    });
  }

  const state = await loadState();
  if (!state) {
    return failure(503, "memory_state_unavailable", "InnerMe could not verify your memory settings. Please try again.");
  }

  const memoryPolicy = evaluateState(principal, state);

  if (action === "innerme_memory_state") {
    return memoryStateResponse(state, memoryPolicy);
  }

  if (action === "innerme_memory_grant_consent") {
    if (body?.explicit_user_confirmation !== true) {
      return failure(400, "explicit_user_confirmation_required", "Consent requires your explicit confirmation.");
    }
    if (!INNERME_MEMORY_PERSISTENCE_RELEASED || !memoryPolicy.enabled) {
      return result(423, {
        ok: false,
        error: {
          code: "memory_release_not_authorised",
          message: "Persistent InnerMe memory is not available yet. Your conversations remain session-only.",
        },
        persistent_memory: {
          enabled: false,
          mode: "session_only",
          missing_requirements: memoryPolicy.missingRequirements,
        },
      });
    }

    const granted = await callRpc("innerme_memory_grant_consent", {
      p_user_id: userId,
      p_explicit_user_confirmation: true,
    });
    if (!granted.ok) {
      return failure(503, "memory_consent_unavailable", "InnerMe could not save your consent. Please try again.");
    }

    return result(200, { ok: true, consent: granted.data });
  }

  if (action === "innerme_memory_save_entry") {
    if (body?.explicit_user_confirmation !== true) {
      return failure(400, "explicit_user_confirmation_required", "Saving a memory requires your explicit confirmation.");
    }
    if (!INNERME_MEMORY_PERSISTENCE_RELEASED || !memoryPolicy.enabled) {
      return result(423, {
        ok: false,
        error: {
          code: "memory_release_not_authorised",
          message: "Persistent InnerMe memory is not available yet. No memory was saved.",
        },
        persistent_memory: {
          enabled: false,
          mode: "session_only",
          missing_requirements: memoryPolicy.missingRequirements,
        },
      });
    }

    const entry = validateInnerMeMemoryEntry({
      principalKind: principal.kind,
      userId,
      memoryPolicyFromServer: {
        ok: memoryPolicy.ok,
        enabled: memoryPolicy.enabled,
        mode: memoryPolicy.mode,
        scope: userId,
        policyVersion: memoryPolicy.policyVersion,
      },
      explicitUserConfirmation: true,
      category: body?.category,
      key: body?.key,
      value: body?.value,
      sourceSurface: context.surface,
    });

    if (!entry.ok) {
      return failure(400, entry.code, "This memory item is not permitted.");
    }

    const saved = await callRpc("innerme_memory_upsert_entry", {
      p_user_id: userId,
      p_category: entry.entry.category,
      p_memory_key: entry.entry.key,
      p_memory_value: entry.entry.value,
      p_source_surface: entry.entry.sourceSurface,
      p_explicit_user_confirmation: true,
    });

    if (!saved.ok) {
      return failure(503, "memory_save_failed", "InnerMe could not save this memory. Please try again.");
    }

    return result(200, { ok: true, entry: saved.data });
  }

  if (action === "innerme_memory_read_entries") {
    if (!INNERME_MEMORY_PERSISTENCE_RELEASED || !memoryPolicy.enabled) {
      return result(423, {
        ok: false,
        error: {
          code: "memory_release_not_authorised",
          message: "Persistent InnerMe memory is not available yet.",
        },
        entries: [],
      });
    }

    const read = await callRpc("innerme_memory_read_entries", {
      p_user_id: userId,
    });
    if (!read.ok || !Array.isArray(read.data)) {
      return failure(503, "memory_read_failed", "InnerMe could not retrieve your saved memory. Please try again.");
    }

    return result(200, { ok: true, entries: read.data });
  }

  return failure(400, "unknown_memory_action", "The requested memory action is not supported.");
}

export function isInnerMeMemoryAction(action) {
  return MEMORY_ACTIONS.has(String(action ?? "").trim());
}
