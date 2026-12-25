"use strict";

// Pure data-contract validators for synthetic BOF architecture tests.
// This module performs no network access, persistence, telemetry or provider execution.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFContracts = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  const MAX_CANDIDATES = 20;
  const MAX_EVIDENCE = 50;
  const MAX_REPORT_CLAIMS = 40;
  const SOURCE_CLASSES = Object.freeze([
    "user_supplied", "search_index", "business_listing",
    "official_website_candidate", "public_social_profile", "public_directory"
  ]);
  const EVIDENCE_TYPES = Object.freeze([
    "visitor_observed", "self_reported", "inferred", "unverified"
  ]);
  const CONFIDENCE = Object.freeze(["low", "medium", "high"]);

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }
  function boundedText(value, max) {
    return typeof value === "string" && value.trim().length > 0 && value.length <= max;
  }
  function publicHttpUrl(value) {
    if (typeof value !== "string" || value.length > 2048) return false;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) &&
        !!url.hostname && !url.username && !url.password;
    } catch {
      return false;
    }
  }
  function result(errors) {
    return Object.freeze({ ok: errors.length === 0, errors: Object.freeze(errors) });
  }

  function validateDiscoveryRequest(value) {
    const errors = [];
    if (!isRecord(value)) return result(["request must be an object"]);
    if (!boundedText(value.request_id, 100)) errors.push("request_id is required (max 100 characters)");
    if (!boundedText(value.business_identifier, 160)) errors.push("business_identifier is required (max 160 characters)");
    if (!boundedText(value.coarse_location, 120)) errors.push("coarse_location is required (max 120 characters)");
    if (value.identifier_type !== "business_name" && value.identifier_type !== "public_url") errors.push("identifier_type must be business_name or public_url");
    if (value.identifier_type === "public_url" && !publicHttpUrl(value.business_identifier)) errors.push("public_url identifier must be a public HTTP(S) URL");
    if (value.requested_at !== undefined && !boundedText(value.requested_at, 40)) errors.push("requested_at must be a bounded timestamp string");
    for (const forbidden of ["email", "phone", "visitor_id", "ip_address", "password", "payment_details", "evidence_notes", "precise_location"]) {
      if (Object.prototype.hasOwnProperty.call(value, forbidden)) errors.push(forbidden + " is not an allowed discovery field");
    }
    return result(errors);
  }

  function validateCandidate(value, requestId) {
    const errors = [];
    if (!isRecord(value)) return result(["candidate must be an object"]);
    if (value.request_id !== requestId || !boundedText(requestId, 100)) errors.push("candidate must belong to the active request");
    if (!boundedText(value.candidate_id, 100)) errors.push("candidate_id is required");
    if (!boundedText(value.display_name, 160)) errors.push("display_name is required (max 160 characters)");
    if (!boundedText(value.location_label, 120)) errors.push("location_label is required (max 120 characters)");
    if (!publicHttpUrl(value.source_url)) errors.push("source_url must be public HTTP(S) syntax");
    if (!SOURCE_CLASSES.includes(value.source_class)) errors.push("source_class is not recognised");
    if (value.source_provider !== "synthetic_fixture") errors.push("prototype accepts synthetic_fixture provenance only");
    if (value.retrieval_status !== "not_attempted") errors.push("prototype does not permit retrieval");
    if (value.candidate_state !== "awaiting_user_confirmation") errors.push("candidate must await user confirmation");
    if (value.supporting_signals !== undefined) {
      if (!Array.isArray(value.supporting_signals) || value.supporting_signals.length > 8) errors.push("supporting_signals must contain at most 8 entries");
      else value.supporting_signals.forEach((signal, index) => {
        if (!isRecord(signal) || !boundedText(signal.kind, 60) || !boundedText(signal.value, 240) || !publicHttpUrl(signal.source_url)) {
          errors.push("supporting_signals[" + index + "] is invalid");
        }
      });
    }
    return result(errors);
  }

  function validateConfirmation(value, candidate) {
    const errors = [];
    if (!isRecord(value)) return result(["confirmation must be an object"]);
    if (!candidate || value.request_id !== candidate.request_id || value.candidate_id !== candidate.candidate_id) errors.push("confirmation must reference the selected candidate");
    if (!["confirm", "reject"].includes(value.decision)) errors.push("decision must be confirm or reject");
    const expected = value.decision === "confirm" ? "confirmed_by_user" : "rejected_by_user";
    if (value.candidate_state !== expected) errors.push("candidate_state does not match the decision");
    if (!boundedText(value.decided_at, 40)) errors.push("decided_at timestamp is required");
    if (value.decision === "confirm" && value.retrieval_status !== "not_attempted") errors.push("confirmation must not trigger retrieval");
    return result(errors);
  }

  function validateEvidence(value, candidate, confirmation) {
    const errors = [];
    if (!isRecord(value)) return result(["evidence must be an object"]);
    if (!candidate || !confirmation || confirmation.decision !== "confirm" ||
        value.request_id !== candidate.request_id || value.candidate_id !== candidate.candidate_id) {
      errors.push("evidence must belong to a user-confirmed candidate");
    }
    if (!boundedText(value.evidence_id, 100)) errors.push("evidence_id is required");
    if (!boundedText(value.claim, 240)) errors.push("claim is required (max 240 characters)");
    if (!publicHttpUrl(value.source_url)) errors.push("source_url must be public HTTP(S) syntax");
    if (!EVIDENCE_TYPES.includes(value.evidence_type)) errors.push("evidence_type is not recognised");
    if (value.provenance !== "visitor_entered") errors.push("prototype evidence must be visitor_entered");
    if (value.verification_status !== "not_independently_verified") errors.push("prototype evidence must remain unverified");
    if (!boundedText(value.recorded_at, 40)) errors.push("recorded_at timestamp is required");
    return result(errors);
  }

  function validateReport(value, candidate, confirmation, evidenceItems) {
    const errors = [];
    if (!isRecord(value)) return result(["report must be an object"]);
    if (!candidate || !confirmation || confirmation.decision !== "confirm" ||
        value.request_id !== candidate.request_id || value.candidate_id !== candidate.candidate_id) {
      errors.push("report must belong to a user-confirmed candidate");
    }
    if (!boundedText(value.report_id, 100)) errors.push("report_id is required");
    if (!Array.isArray(evidenceItems) || evidenceItems.length > MAX_EVIDENCE) errors.push("evidenceItems must be an array of at most 50 items");
    const knownEvidence = new Set((Array.isArray(evidenceItems) ? evidenceItems : []).map((item) => item && item.evidence_id));
    if (!Array.isArray(value.claims) || value.claims.length > MAX_REPORT_CLAIMS) errors.push("claims must be an array of at most 40 items");
    else value.claims.forEach((claim, index) => {
      if (!isRecord(claim) || !boundedText(claim.statement, 400) ||
          !CONFIDENCE.includes(claim.confidence) || !Array.isArray(claim.evidence_ids) ||
          claim.evidence_ids.length === 0 ||
          claim.evidence_ids.some((id) => !knownEvidence.has(id))) {
        errors.push("claims[" + index + "] must cite known evidence and include a confidence label");
      }
    });
    if (value.processing_mode !== "synthetic_only") errors.push("processing_mode must be synthetic_only");
    if (value.provider_execution !== false) errors.push("provider_execution must be false");
    return result(errors);
  }

  return Object.freeze({
    MAX_CANDIDATES, MAX_EVIDENCE, MAX_REPORT_CLAIMS,
    SOURCE_CLASSES, EVIDENCE_TYPES, CONFIDENCE,
    validateDiscoveryRequest, validateCandidate, validateConfirmation,
    validateEvidence, validateReport
  });
});
