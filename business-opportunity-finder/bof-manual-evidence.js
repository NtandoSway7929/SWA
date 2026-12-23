"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFManualEvidence = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  const labels = Object.freeze({
    visitor_observed: "Visitor says they personally observed this",
    self_reported: "Self-reported statement",
    inferred: "Inference",
    unverified: "Unverified item"
  });
  const allowed = Object.keys(labels);
  function add(input, active, existing) {
    if (!active || typeof active.request_id !== "string" || !active.request_id ||
        typeof active.candidate_id !== "string" || !active.candidate_id ||
        !active.candidate || active.candidate.candidate_state !== "confirmed_by_user") {
      return { ok: false, state: "identity_not_confirmed", reason: "Confirm a candidate in this review before recording evidence." };
    }
    if (!Array.isArray(existing) || existing.length >= 50) {
      return { ok: false, state: "limit_reached", reason: "A maximum of 50 notes is allowed for one local review." };
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { ok: false, state: "invalid_input", reason: "Evidence details are required." };
    }
    const claim = typeof input.claim === "string" ? input.claim.trim() : "";
    const context = typeof input.context === "string" ? input.context.trim() : "";
    const evidenceType = input.evidence_type;
    let url;
    try {
      const parsed = new URL(input.source_url);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || !parsed.hostname) throw new Error();
      url = parsed.href;
    } catch { return { ok: false, state: "invalid_source", reason: "Enter a valid public HTTP or HTTPS source URL without embedded credentials." }; }
    if (!claim || claim.length > 240) return { ok: false, state: "invalid_claim", reason: "Enter a specific note of 1 to 240 characters." };
    if (context.length > 800) return { ok: false, state: "invalid_context", reason: "Context must be 800 characters or fewer." };
    if (!allowed.includes(evidenceType)) return { ok: false, state: "invalid_type", reason: "Choose a recognised evidence classification." };
    let sequence = existing.length + 1;
    while (existing.some((item) => item && item.evidence_id === "manual-evidence-" + sequence)) sequence += 1;
    const note = Object.freeze({
      request_id: active.request_id, candidate_id: active.candidate_id,
      evidence_id: "manual-evidence-" + sequence, claim,
      source_url: url, evidence_type: evidenceType, context,
      provenance: "visitor_entered", verification_status: "not_independently_verified",
      recorded_at: new Date().toISOString()
    });
    return { ok: true, state: "success", note };
  }
  return Object.freeze({ labels, add });
});
