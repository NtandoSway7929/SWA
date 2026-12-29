"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFManualEvidence = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  const labels = Object.freeze({
    visitor_observed: "Visitor-reported direct observation",
    self_reported: "Self-reported statement",
    inferred: "Inference from supporting evidence",
    unverified: "Unverified item"
  });
  const classifications = Object.freeze({
    visitor_observed: "SELF-REPORTED",
    self_reported: "SELF-REPORTED",
    inferred: "INFERRED",
    unverified: "UNVERIFIED"
  });
  const assertionBases = Object.freeze({
    visitor_observed: "visitor_direct_observation",
    self_reported: "self_reported_statement",
    inferred: "inference",
    unverified: "unverified"
  });
  const categories = Object.freeze([
    "discoverability", "conversion", "trust_credibility", "customer_experience",
    "accessibility", "operations", "revenue_partnerships"
  ]);
  const assessments = Object.freeze([
    "opportunity_signal", "strength_signal", "context", "validation_needed"
  ]);
  const allowed = Object.keys(labels);

  function fail(state, reason) {
    return { ok: false, state, reason };
  }

  function findingId(label, evidenceId) {
    if (!label) return "manual-finding-" + evidenceId;
    const exactLabel = label.trim();
    const slug = exactLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "group";
    // Keep group IDs stable for identical labels, while distinguishing labels
    // that would otherwise collide after slug normalisation or truncation.
    let first = 2166136261;
    let second = 0x9e3779b9;
    for (let index = 0; index < exactLabel.length; index += 1) {
      const code = exactLabel.charCodeAt(index);
      first = Math.imul(first ^ code, 16777619) >>> 0;
      second = Math.imul(second ^ code, 2246822519) >>> 0;
    }
    const fingerprint = first.toString(16).padStart(8, "0") +
      second.toString(16).padStart(8, "0");
    return "manual-group-" + slug + "-" + fingerprint;
  }

  const MAX_EVIDENCE_PER_REVIEW = 50;
  const MAX_SUPPORTING_EVIDENCE_IDS = 10;
  const MAX_SOURCE_URL_LENGTH = 2048;
  const CANDIDATE_SOURCE_CLASSES = new Set([
    "user_supplied", "search_index", "business_listing",
    "official_website_candidate", "public_social_profile", "public_directory"
  ]);
  const MAX_CANDIDATE_SIGNALS = 8;
  const INPUT_KEYS = Object.freeze([
    "claim", "source_url", "evidence_type", "context",
    "category", "assessment", "finding_label", "supporting_evidence_ids"
  ]);

  function boundedText(value, maxLength) {
    if (typeof value !== "string") return null;
    const result = value.trim();
    return result && result.length <= maxLength ? result : null;
  }

  function hasOnlyKeys(value, allowedKeys) {
    return Object.keys(value).every((key) => allowedKeys.includes(key));
  }

  function isValidHttpSource(value) {
    if (typeof value !== "string" || value.length > MAX_SOURCE_URL_LENGTH) return false;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) &&
        Boolean(url.hostname) && !url.username && !url.password &&
        url.href.length <= MAX_SOURCE_URL_LENGTH;
    } catch {
      return false;
    }
  }

  function hasValidCandidateReference(candidate, requestId, candidateId) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) ||
        !hasOnlyKeys(candidate, [
          "request_id", "candidate_id", "source_class", "source_provider",
          "source_url", "display_name", "location_label", "supporting_signals",
          "retrieval_status", "candidate_state"
        ])) return false;

    if (candidate.request_id !== requestId || candidate.candidate_id !== candidateId ||
        candidate.candidate_state !== "confirmed_by_user" ||
        candidate.retrieval_status !== "not_attempted" ||
        !CANDIDATE_SOURCE_CLASSES.has(candidate.source_class) ||
        !boundedText(candidate.source_provider, 80) ||
        !boundedText(candidate.display_name, 160) ||
        !boundedText(candidate.location_label, 160) ||
        !isValidHttpSource(candidate.source_url) ||
        !Array.isArray(candidate.supporting_signals) ||
        candidate.supporting_signals.length > MAX_CANDIDATE_SIGNALS) return false;

    return candidate.supporting_signals.every((signal) =>
      signal && typeof signal === "object" && !Array.isArray(signal) &&
      hasOnlyKeys(signal, ["kind", "value", "source_url"]) &&
      Boolean(boundedText(signal.kind, 60)) &&
      Boolean(boundedText(signal.value, 240)) &&
      isValidHttpSource(signal.source_url)
    );
  }

  function add(input, active, existing) {
    const requestId = active && boundedText(active.request_id, 120);
    const candidateId = active && boundedText(active.candidate_id, 100);
    const confirmationId = active && boundedText(active.identity_confirmation_id, 160);
    if (!requestId || !candidateId || !confirmationId ||
        !active.candidate || active.candidate.candidate_state !== "confirmed_by_user") {
      return fail("identity_not_confirmed", "Confirm a candidate in this review before recording evidence.");
    }
    if (!hasValidCandidateReference(active.candidate, requestId, candidateId)) {
      return fail("invalid_candidate_reference", "The selected candidate's request, identity, source reference or provenance is invalid.");
    }
    if (!Array.isArray(existing) || existing.length >= MAX_EVIDENCE_PER_REVIEW) {
      return fail("limit_reached", "A maximum of 50 notes is allowed for one local review.");
    }

    const existingIds = new Set();
    for (const item of existing) {
      const existingId = item && boundedText(item.evidence_id, 100);
      if (!item || existingId !== item.evidence_id ||
          item.request_id !== requestId ||
          item.candidate_id !== candidateId ||
          item.identity_confirmation_id !== confirmationId) {
        return fail("invalid_existing_evidence", "All earlier evidence notes must belong to the same request, candidate and confirmation as the active review.");
      }
      if (existingIds.has(existingId)) {
        return fail("invalid_existing_evidence", "Earlier evidence note IDs must be unique within the active review.");
      }
      existingIds.add(existingId);
    }
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return fail("invalid_input", "Evidence details are required.");
    }
    if (!hasOnlyKeys(input, INPUT_KEYS)) {
      return fail("invalid_input", "Evidence details contain unsupported fields.");
    }

    const claim = typeof input.claim === "string" ? input.claim.trim() : "";
    const context = typeof input.context === "string" ? input.context.trim() : "";
    const evidenceType = input.evidence_type;
    const category = typeof input.category === "string" && input.category ? input.category : "unclassified";
    const assessment = typeof input.assessment === "string" && input.assessment ? input.assessment : "unclassified";
    const findingLabel = typeof input.finding_label === "string" ? input.finding_label.trim() : "";
    const rawSourceUrl = typeof input.source_url === "string" ? input.source_url.trim() : "";

    if (!rawSourceUrl || rawSourceUrl.length > MAX_SOURCE_URL_LENGTH) {
      return fail("invalid_source", "Enter a source URL of no more than 2,048 characters.");
    }

    let url;
    try {
      const parsed = new URL(rawSourceUrl);
      if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password ||
          !parsed.hostname || parsed.href.length > MAX_SOURCE_URL_LENGTH) throw new Error();
      url = parsed.href;
    } catch { return fail("invalid_source", "Enter a valid public HTTP or HTTPS source URL without embedded credentials."); }

    if (!claim || claim.length > 240) return fail("invalid_claim", "Enter a specific note of 1 to 240 characters.");
    if (context.length > 800) return fail("invalid_context", "Context must be 800 characters or fewer.");
    if (!allowed.includes(evidenceType)) return fail("invalid_type", "Choose a recognised evidence classification.");
    if (findingLabel.length > 80) return fail("invalid_finding_label", "Finding group labels must be 80 characters or fewer.");
    if ((category === "unclassified") !== (assessment === "unclassified")) {
      return fail("incomplete_annotation", "Choose both a finding category and assessment, or leave both unclassified.");
    }
    if (category !== "unclassified" && !categories.includes(category)) {
      return fail("invalid_category", "Choose a recognised business opportunity category.");
    }
    if (assessment !== "unclassified" && !assessments.includes(assessment)) {
      return fail("invalid_assessment", "Choose a recognised business opportunity category assessment.");
    }

    const rawSourceIds = input.supporting_evidence_ids === undefined
      ? []
      : input.supporting_evidence_ids;
    if (!Array.isArray(rawSourceIds)) {
      return fail("invalid_evidence_reference", "Supporting evidence IDs must be supplied as a list.");
    }
    if (rawSourceIds.length > MAX_SUPPORTING_EVIDENCE_IDS) {
      return fail("limit_reached", "An evidence note may reference no more than 10 earlier evidence notes.");
    }
    const sourceIds = [];
    const seenSourceIds = new Set();
    for (const rawId of rawSourceIds) {
      const id = boundedText(rawId, 100);
      if (!id) {
        return fail("invalid_evidence_reference", "Each supporting evidence ID must be a non-empty string of no more than 100 characters.");
      }
      if (seenSourceIds.has(id)) {
        return fail("duplicate_evidence_reference", "Supporting evidence IDs must be unique.");
      }
      seenSourceIds.add(id);
      sourceIds.push(id);
    }

    if (evidenceType === "inferred" && sourceIds.length === 0) {
      return fail("inference_requires_support", "An inference must reference at least one earlier evidence note.");
    }
    if (sourceIds.some((id) => !existingIds.has(id))) {
      return fail("missing_evidence_reference", "Supporting evidence IDs must refer to notes already recorded in this review.");
    }

    let sequence = existing.length + 1;
    while (existing.some((item) => item && item.evidence_id === "manual-evidence-" + sequence)) sequence += 1;
    const evidenceId = "manual-evidence-" + sequence;
    const note = Object.freeze({
      request_id: requestId,
      candidate_id: candidateId,
      identity_confirmation_id: confirmationId,
      evidence_id: evidenceId,
      claim,
      source_url: url,
      evidence_type: evidenceType,
      classification: classifications[evidenceType],
      assertion_basis: assertionBases[evidenceType],
      category,
      assessment,
      finding_label: findingLabel,
      finding_id: findingId(findingLabel, evidenceId),
      supporting_evidence_ids: Object.freeze(sourceIds),
      context,
      provenance: "visitor_entered",
      independently_verified: false,
      verification_status: "not_independently_verified",
      recorded_at: new Date().toISOString()
    });
    return { ok: true, state: "success", note };
  }

  return Object.freeze({
    labels,
    categories,
    assessments,
    MAX_EVIDENCE_PER_REVIEW,
    MAX_SUPPORTING_EVIDENCE_IDS,
    MAX_SOURCE_URL_LENGTH,
    add
  });
});
