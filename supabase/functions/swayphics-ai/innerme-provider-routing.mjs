/** Fixed Cloudflare Workers AI model selected for the zero-cost copywriting route. */
export const CLOUDFLARE_MODEL = "@cf/google/gemma-4-26b-a4b-it";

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
 * Conservative pattern screening for the low-risk copywriting route.
 *
 * This is not a full PII/DLP classifier: it catches selected contact and
 * identifier patterns, but cannot reliably detect names or unstructured
 * personal information. Never treat eligibility as proof that a prompt is
 * free of personal data.
 *
 * @param {string} value
 * @param {Array<{ role: "user" | "assistant", content: string }>} history
 * @param {unknown} focusedRecord
 * @returns {boolean}
 */
export function isCloudflareEligibleWritingRequest(value, history, focusedRecord) {
  if (focusedRecord || history.length > 0 || value.length > 1200) return false;

  const containsEmail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(value);
  const containsSouthAfricanPhone = /(?:\+?27|0)\s*\d(?:[\s()-]*\d){8,}/.test(value);
  const containsInternationalPhone = /(?:\+|00)\s?\d{1,3}(?:[\s().-]*\d){6,14}\b/.test(value);
  const containsNationalId = /\b\d{13}\b/.test(value);
  const containsPaymentCard = /\b(?:\d[ -]?){12,18}\d\b/.test(value);
  const containsSensitiveIdentifier = /\b(?:sa id|south african id|identity number|id number|passport|date of birth|dob|bank account|account number|card number|credit card|debit card|medical record|diagnosis|health information|salary|tax number|vat number)\b/i.test(value);
  const containsBusinessSensitiveTerm = /\b(?:R\s?\d|ZAR|invoice|payment|financial|lead|client|customer record|proposal|follow-up|strategy|analyse|analyze|forecast|calculate|roadmap|workspace|private|confidential)\b/i.test(value);

  if (
    containsEmail ||
    containsSouthAfricanPhone ||
    containsInternationalPhone ||
    containsNationalId ||
    containsPaymentCard ||
    containsSensitiveIdentifier ||
    containsBusinessSensitiveTerm
  ) return false;

  return /\b(?:rewrite|rephrase|polish|proofread|fix the grammar|improve the wording|write a caption|caption for|social media caption|tagline|slogan|headline|short bio|product description|meta description|call to action|CTA)\b/i.test(value);
}


/**
 * Permit the existing guarded Cloudflare workspace fallback only when Gemini's
 * own daily request budget is exhausted. Other guard failures must fail closed.
 *
 * The callback is injected so this decision can be tested without provider
 * credentials or network requests.
 *
 * @template T
 * @param {string | null | undefined} guardReason
 * @param {(reason: string) => Promise<T | null> | T | null} fallback
 * @returns {Promise<T | null>}
 */
export async function tryCloudflareFallbackForGeminiQuota(guardReason, fallback) {
  if (guardReason !== "daily_quota_reached") return null;
  return await fallback("gemini_daily_quota_reached");
}
