/** Fixed Cloudflare Workers AI model selected for the isolated copywriting route. */
export const CLOUDFLARE_MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** Existing direct Cloudflare workspace failover remains disabled pending privacy approval. */
export const CLOUDFLARE_WORKSPACE_FALLBACK_ENABLED = false;

/** Approved Gemini models for the interactive chat routing experiment. */
export const INNERME_CHAT_ROUTINE_MODEL = "gemini-3.5-flash-lite";
export const INNERME_CHAT_REASONING_MODEL = "gemini-3.8-flash";

const INNERME_COMPLEX_CHAT_PATTERN = /\b(?:analyse|analyze|analysis|architecture|audit|benchmark|causal|compare|counterfactual|diagnos(?:e|is|tic)|evaluate|forecast|governance|financial|revenue|profit|cash|invoice|payment|collection|money|outstanding|confidential|send(?:ing)?\s+(?:an?\s+)?(?:email|message)|create|delete|update|approve|modify|optim(?:ise|ize|isation|ization)|policy|priorit(?:ise|ize|isation|ization)|predict|root cause|security|strateg(?:y|ic|ies)|trade.?off|trust calibration|verify|verification|execute|execution|automation|action proposal|phase\s*\d+)\b/i;

/**
 * Select a model tier for the primary interactive chat request.
 *
 * Routine, stateless questions use Flash-Lite. Stateful conversations, focused
 * records, long messages, and explicitly complex/high-consequence questions
 * retain the stronger model. The caller uses the returned fallback for one
 * bounded retry, subject to the existing quota guard.
 *
 * @param {string} message
 * @param {Array<{ role: "user" | "assistant", content: string }>} history
 * @param {unknown} focusedRecord
 */
export function selectInnerMeChatRoute(message, history = [], focusedRecord = null) {
  const value = String(message ?? "").trim();
  const hasHistory = Array.isArray(history) && history.length > 0;
  const hasFocusedRecord = focusedRecord !== null && focusedRecord !== undefined;

  const reason = hasHistory
    ? "conversation_history"
    : hasFocusedRecord
    ? "focused_record"
    : value.length > 700
    ? "long_request"
    : INNERME_COMPLEX_CHAT_PATTERN.test(value)
    ? "complex_request"
    : "routine_request";

  if (reason !== "routine_request") {
    return {
      tier: "reasoning",
      reason,
      primaryModel: INNERME_CHAT_REASONING_MODEL,
      fallbackModel: INNERME_CHAT_ROUTINE_MODEL,
    };
  }

  return {
    tier: "routine",
    reason,
    primaryModel: INNERME_CHAT_ROUTINE_MODEL,
    fallbackModel: INNERME_CHAT_REASONING_MODEL,
  };
}


/**
 * Cloudflare copywriting routing is disabled until the request contract can
 * distinguish generic instructions from arbitrary pasted source text.
 *
 * Pattern matching cannot establish that free-form prose is free of personal
 * information. Reject every request here rather than treating keyword or
 * contact-pattern screening as a privacy boundary. Re-enable only alongside a
 * constrained, separately validated input contract and privacy approval.
 *
 * @param {string} _value
 * @param {Array<{ role: "user" | "assistant", content: string }>} _history
 * @param {unknown} _focusedRecord
 * @returns {boolean}
 */
export function isCloudflareEligibleWritingRequest(_value, _history, _focusedRecord) {
  return false;
}

/**
 * Keep the existing direct Cloudflare workspace failover disabled while its
 * workspace-record payload and provider privacy arrangements remain unapproved.
 * The callback remains injectable for regression coverage, but is never invoked.
 *
 * @template T
 * @param {string | null | undefined} _guardReason
 * @param {(reason: string) => Promise<T | null> | T | null} _fallback
 * @returns {Promise<null>}
 */
export async function tryCloudflareFallbackForGeminiQuota(_guardReason, _fallback) {
  return null;
}
