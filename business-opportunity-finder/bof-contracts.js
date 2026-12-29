"use strict";

// Synthetic-only BOF hand-off contracts.
// This module deliberately performs no network access, persistence, telemetry,
// provider execution, or browser integration.
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFContracts = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  const MAX_CANDIDATES = 20;
  const MAX_SUPPORTING_SIGNALS = 8;
  const MAX_EVIDENCE = 50;
  const MAX_REPORT_CLAIMS = 40;
  const MAX_CLAIM_EVIDENCE_IDS = 10;

  const SOURCE_CLASSES = Object.freeze([
    "user_supplied",
    "search_index",
    "business_listing",
    "official_website_candidate",
    "public_social_profile",
    "public_directory"
  ]);
  const EVIDENCE_TYPES = Object.freeze([
    "visitor_observed",
    "self_reported",
    "inferred",
    "unverified"
  ]);
  const CONFIDENCE = Object.freeze(["low", "medium", "high"]);

  const REQUEST_KEYS = Object.freeze([
    "request_id",
    "business_identifier",
    "identifier_type",
    "coarse_location",
    "requested_at"
  ]);
  const CANDIDATE_KEYS = Object.freeze([
    "request_id",
    "candidate_id",
    "display_name",
    "location_label",
    "source_url",
    "source_class",
    "source_provider",
    "supporting_signals",
    "retrieval_status",
    "candidate_state"
  ]);
  const SIGNAL_KEYS = Object.freeze(["kind", "value", "source_url"]);
  const CONFIRMATION_KEYS = Object.freeze([
    "request_id",
    "candidate_id",
    "decision",
    "candidate_state",
    "decided_at",
    "retrieval_status"
  ]);
  const EVIDENCE_KEYS = Object.freeze([
    "request_id",
    "candidate_id",
    "evidence_id",
    "claim",
    "source_url",
    "evidence_type",
    "provenance",
    "verification_status",
    "recorded_at"
  ]);
  const REPORT_KEYS = Object.freeze([
    "report_id",
    "request_id",
    "candidate_id",
    "processing_mode",
    "provider_execution",
    "claims"
  ]);
  const CLAIM_KEYS = Object.freeze(["statement", "confidence", "evidence_ids"]);

  function isRecord(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  function boundedText(value, max) {
    return typeof value === "string" &&
      value.trim().length > 0 &&
      value.length <= max;
  }

  function hasOnlyKeys(value, allowed, label, errors) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) errors.push(label + " contains unsupported field: " + key);
    }
  }

  function validTimestamp(value) {
    if (!boundedText(value, 40)) return false;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
      return false;
    }
    return Number.isFinite(Date.parse(value));
  }

  // Syntax-only URL check. This does not resolve DNS, classify IP addresses,
  // prove routability, or provide SSRF protection.
  function httpUrlSyntax(value) {
    if (typeof value !== "string" || value.length > 2048) return false;
    try {
      const url = new URL(value);
      return (url.protocol === "http:" || url.protocol === "https:") &&
        !!url.hostname &&
        !url.username &&
        !url.password;
    } catch {
      return false;
    }
  }

  function result(errors) {
    return Object.freeze({
      ok: errors.length === 0,
      errors: Object.freeze(errors)
    });
  }

  function appendValidationError(errors, validation, label) {
    if (!validation.ok) errors.push(label + " is not valid");
  }

  function validateDiscoveryRequest(value) {
    const errors = [];
    if (!isRecord(value)) return result(["request must be a plain object"]);
    hasOnlyKeys(value, REQUEST_KEYS, "request", errors);

    if (!boundedText(value.request_id, 100)) {
      errors.push("request_id is required (max 100 characters)");
    }
    if (!boundedText(value.business_identifier, 160)) {
      errors.push("business_identifier is required (max 160 characters)");
    }
    if (!boundedText(value.coarse_location, 120)) {
      errors.push("coarse_location is required (max 120 characters)");
    }
    if (value.identifier_type !== "business_name" &&
        value.identifier_type !== "public_url") {
      errors.push("identifier_type must be business_name or public_url");
    }
    if (value.identifier_type === "public_url" &&
        !httpUrlSyntax(value.business_identifier)) {
      errors.push("public_url identifier must use HTTP or HTTPS URL syntax");
    }
    if (value.requested_at !== undefined && !validTimestamp(value.requested_at)) {
      errors.push("requested_at must be an ISO 8601 timestamp");
    }
    return result(errors);
  }

  function validateSupportingSignal(value, index) {
    const errors = [];
    if (!isRecord(value)) {
      return result(["supporting_signals[" + index + "] must be a plain object"]);
    }
    hasOnlyKeys(value, SIGNAL_KEYS, "supporting_signals[" + index + "]", errors);
    if (!boundedText(value.kind, 60)) errors.push("signal kind is required (max 60 characters)");
    if (!boundedText(value.value, 240)) errors.push("signal value is required (max 240 characters)");
    if (!httpUrlSyntax(value.source_url)) errors.push("signal source_url must use HTTP or HTTPS URL syntax");
    return result(errors);
  }

  function validateCandidate(value, requestId) {
    const errors = [];
    if (!isRecord(value)) return result(["candidate must be a plain object"]);
    hasOnlyKeys(value, CANDIDATE_KEYS, "candidate", errors);

    if (!boundedText(requestId, 100) || value.request_id !== requestId) {
      errors.push("candidate must belong to the active request");
    }
    if (!boundedText(value.candidate_id, 100)) errors.push("candidate_id is required");
    if (!boundedText(value.display_name, 160)) errors.push("display_name is required (max 160 characters)");
    if (!boundedText(value.location_label, 120)) errors.push("location_label is required (max 120 characters)");
    if (!httpUrlSyntax(value.source_url)) errors.push("source_url must use HTTP or HTTPS URL syntax");
    if (!SOURCE_CLASSES.includes(value.source_class)) errors.push("source_class is not recognised");

    // This contract accepts fixture provenance only. Live providers are not enabled.
    if (value.source_provider !== "synthetic_fixture") {
      errors.push("prototype accepts synthetic_fixture provenance only");
    }
    if (value.retrieval_status !== "not_attempted") {
      errors.push("prototype does not permit retrieval");
    }
    if (value.candidate_state !== "awaiting_user_confirmation") {
      errors.push("candidate must await user confirmation");
    }

    if (value.supporting_signals !== undefined) {
      if (!Array.isArray(value.supporting_signals) ||
          value.supporting_signals.length > MAX_SUPPORTING_SIGNALS) {
        errors.push("supporting_signals must be an array of at most 8 entries");
      } else {
        value.supporting_signals.forEach((signal, index) => {
          const validation = validateSupportingSignal(signal, index);
          if (!validation.ok) errors.push.apply(errors, validation.errors);
        });
      }
    }
    return result(errors);
  }

  function validateCandidateCollection(value, requestId) {
    const errors = [];
    if (!Array.isArray(value)) return result(["candidate collection must be an array"]);
    if (value.length > MAX_CANDIDATES) {
      errors.push("candidate collection cannot exceed 20 candidates");
    }

    const seen = new Set();
    value.forEach((candidate, index) => {
      const validation = validateCandidate(candidate, requestId);
      if (!validation.ok) {
        errors.push("candidate collection entry " + index + " is invalid");
      }
      if (isRecord(candidate) && boundedText(candidate.candidate_id, 100)) {
        if (seen.has(candidate.candidate_id)) {
          errors.push("candidate_id values must be unique within a request");
        }
        seen.add(candidate.candidate_id);
      }
    });
    return result(errors);
  }

  function validateConfirmation(value, candidate) {
    const errors = [];
    if (!isRecord(value)) return result(["confirmation must be a plain object"]);
    hasOnlyKeys(value, CONFIRMATION_KEYS, "confirmation", errors);

    if (!isRecord(candidate)) {
      errors.push("confirmation requires a candidate");
    } else {
      appendValidationError(
        errors,
        validateCandidate(candidate, candidate.request_id),
        "candidate"
      );
      if (value.request_id !== candidate.request_id ||
          value.candidate_id !== candidate.candidate_id) {
        errors.push("confirmation must reference the selected candidate");
      }
    }

    if (value.decision !== "confirm" && value.decision !== "reject") {
      errors.push("decision must be confirm or reject");
    }
    const expectedState = value.decision === "confirm"
      ? "confirmed_by_user"
      : "rejected_by_user";
    if (value.candidate_state !== expectedState) {
      errors.push("candidate_state does not match the decision");
    }
    if (!validTimestamp(value.decided_at)) {
      errors.push("decided_at must be an ISO 8601 timestamp");
    }
    if (value.retrieval_status !== "not_attempted") {
      errors.push("confirmation must never queue or perform retrieval");
    }
    return result(errors);
  }

  function validateEvidence(value, candidate, confirmation) {
    const errors = [];
    if (!isRecord(value)) return result(["evidence must be a plain object"]);
    hasOnlyKeys(value, EVIDENCE_KEYS, "evidence", errors);

    if (!isRecord(candidate)) {
      errors.push("evidence requires a candidate");
    } else {
      appendValidationError(
        errors,
        validateCandidate(candidate, candidate.request_id),
        "candidate"
      );
    }

    const confirmationValidation = validateConfirmation(confirmation, candidate);
    appendValidationError(errors, confirmationValidation, "confirmation");
    if (!isRecord(confirmation) || confirmation.decision !== "confirm") {
      errors.push("evidence must belong to a user-confirmed candidate");
    }
    if (isRecord(candidate) &&
        (value.request_id !== candidate.request_id ||
         value.candidate_id !== candidate.candidate_id)) {
      errors.push("evidence must reference the selected candidate");
    }

    if (!boundedText(value.evidence_id, 100)) errors.push("evidence_id is required");
    if (!boundedText(value.claim, 240)) errors.push("claim is required (max 240 characters)");
    if (!httpUrlSyntax(value.source_url)) errors.push("source_url must use HTTP or HTTPS URL syntax");
    if (!EVIDENCE_TYPES.includes(value.evidence_type)) errors.push("evidence_type is not recognised");
    if (value.provenance !== "visitor_entered") errors.push("prototype evidence must be visitor_entered");
    if (value.verification_status !== "not_independently_verified") {
      errors.push("prototype evidence must remain unverified");
    }
    if (!validTimestamp(value.recorded_at)) errors.push("recorded_at must be an ISO 8601 timestamp");
    return result(errors);
  }

  function validateReport(value, candidate, confirmation, evidenceItems) {
    const errors = [];
    if (!isRecord(value)) return result(["report must be a plain object"]);
    hasOnlyKeys(value, REPORT_KEYS, "report", errors);

    if (!isRecord(candidate)) {
      errors.push("report requires a candidate");
    } else {
      appendValidationError(
        errors,
        validateCandidate(candidate, candidate.request_id),
        "candidate"
      );
      if (value.request_id !== candidate.request_id ||
          value.candidate_id !== candidate.candidate_id) {
        errors.push("report must reference the selected candidate");
      }
    }

    const confirmationValidation = validateConfirmation(confirmation, candidate);
    appendValidationError(errors, confirmationValidation, "confirmation");
    if (!isRecord(confirmation) || confirmation.decision !== "confirm") {
      errors.push("report must belong to a user-confirmed candidate");
    }

    if (!boundedText(value.report_id, 100)) errors.push("report_id is required");
    if (!Array.isArray(evidenceItems) || evidenceItems.length === 0 || evidenceItems.length > MAX_EVIDENCE) {
      errors.push("evidenceItems must be an array of 1 to 50 items");
    }

    const knownEvidence = new Set();
    if (Array.isArray(evidenceItems)) {
      evidenceItems.forEach((item, index) => {
        const validation = validateEvidence(item, candidate, confirmation);
        if (!validation.ok) errors.push("evidenceItems entry " + index + " is invalid");
        if (isRecord(item) && boundedText(item.evidence_id, 100)) {
          if (knownEvidence.has(item.evidence_id)) {
            errors.push("evidence_id values must be unique within a report");
          }
          knownEvidence.add(item.evidence_id);
        }
      });
    }

    if (!Array.isArray(value.claims) || value.claims.length === 0 || value.claims.length > MAX_REPORT_CLAIMS) {
      errors.push("claims must be an array of 1 to 40 items");
    } else {
      value.claims.forEach((claim, index) => {
        if (!isRecord(claim)) {
          errors.push("claims[" + index + "] must be a plain object");
          return;
        }
        hasOnlyKeys(claim, CLAIM_KEYS, "claims[" + index + "]", errors);
        if (!boundedText(claim.statement, 400)) {
          errors.push("claims[" + index + "] statement is required (max 400 characters)");
        }
        if (!CONFIDENCE.includes(claim.confidence)) {
          errors.push("claims[" + index + "] confidence is not recognised");
        }
        if (!Array.isArray(claim.evidence_ids) ||
            claim.evidence_ids.length === 0 ||
            claim.evidence_ids.length > MAX_CLAIM_EVIDENCE_IDS) {
          errors.push("claims[" + index + "] must cite between 1 and 10 evidence IDs");
        } else {
          const claimEvidence = new Set();
          for (const evidenceId of claim.evidence_ids) {
            if (!boundedText(evidenceId, 100) || !knownEvidence.has(evidenceId)) {
              errors.push("claims[" + index + "] cites unknown or invalid evidence");
            }
            if (claimEvidence.has(evidenceId)) {
              errors.push("claims[" + index + "] contains duplicate evidence IDs");
            }
            claimEvidence.add(evidenceId);
          }
        }
      });
    }

    if (value.processing_mode !== "synthetic_only") {
      errors.push("processing_mode must be synthetic_only");
    }
    if (value.provider_execution !== false) {
      errors.push("provider_execution must be false");
    }
    return result(errors);
  }

  return Object.freeze({
    MAX_CANDIDATES,
    MAX_SUPPORTING_SIGNALS,
    MAX_EVIDENCE,
    MAX_REPORT_CLAIMS,
    MAX_CLAIM_EVIDENCE_IDS,
    SOURCE_CLASSES,
    EVIDENCE_TYPES,
    CONFIDENCE,
    validateDiscoveryRequest,
    validateCandidate,
    validateCandidateCollection,
    validateConfirmation,
    validateEvidence,
    validateReport
  });
});
