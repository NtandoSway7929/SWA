"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFDiscoveryCore = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  const SOURCE_CLASSES = Object.freeze([
    "user_supplied", "search_index", "business_listing",
    "official_website_candidate", "public_social_profile", "public_directory"
  ]);
  const DECISIONS = Object.freeze(["confirm", "reject"]);
  const MAX_CANDIDATES = 20;
  const MAX_SIGNALS = 8;

  function text(value, maxLength) {
    return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
  }

  // Syntax and scheme validation only. This is not an SSRF or network-egress control.
  function publicHttpUrl(value) {
    if (typeof value !== "string" || value.length > 2048) return null;
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) return null;
      if (url.username || url.password || !url.hostname) return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function validateIntake(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return { ok: false, state: "invalid_input", errors: ["Enter a business name or public URL and its location."] };
    }

    const rawIdentifier = typeof input.identifier === "string" ? input.identifier.trim() : "";
    const rawLocation = typeof input.location === "string" ? input.location.trim() : "";
    const errors = [];
    if (!rawIdentifier) errors.push("A business name or public URL is required.");
    if (!rawLocation) errors.push("A town, city or area is required.");
    if (rawIdentifier.length > 500) errors.push("The business name or URL must be 500 characters or fewer.");
    if (rawLocation.length > 160) errors.push("The location must be 160 characters or fewer.");

    const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(rawIdentifier);
    const isHttpUrl = /^https?:\/\//i.test(rawIdentifier);
    if (hasScheme && (!isHttpUrl || !publicHttpUrl(rawIdentifier))) {
      errors.push("Use a valid public HTTP or HTTPS URL without embedded credentials.");
    }

    if (errors.length) return { ok: false, state: "invalid_input", errors };
    return {
      ok: true,
      state: "success",
      value: {
        identifier: rawIdentifier,
        location: rawLocation,
        identifier_type: isHttpUrl ? "public_url" : "business_name"
      }
    };
  }

  function normaliseCandidate(raw, provenance) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        !provenance || typeof provenance !== "object" || Array.isArray(provenance)) {
      return { ok: false, state: "invalid_input", reason: "Candidate and provenance records are required." };
    }

    const requestId = text(provenance.request_id, 120);
    const candidateId = text(raw.candidate_id, 100);
    const displayName = text(raw.display_name, 160);
    const sourceUrl = publicHttpUrl(raw.source_url);
    const sourceClass = text(provenance.source_class, 40);
    const sourceProvider = text(provenance.source_provider, 80);
    const locationLabel = text(raw.location_label, 160);

    if (!requestId || !candidateId || !displayName || !sourceUrl ||
        !SOURCE_CLASSES.includes(sourceClass) || !sourceProvider) {
      return { ok: false, state: "invalid_input", reason: "Request scope, candidate identity, public source URL and recognised provenance are required." };
    }

    const signals = Array.isArray(raw.supporting_signals)
      ? raw.supporting_signals.slice(0, MAX_SIGNALS).map((signal) => ({
          kind: text(signal && signal.kind, 60),
          value: text(signal && signal.value, 240),
          source_url: publicHttpUrl(signal && signal.source_url)
        })).filter((signal) => signal.kind && signal.value && signal.source_url)
      : [];

    return {
      ok: true,
      state: "success",
      candidate: Object.freeze({
        request_id: requestId,
        candidate_id: candidateId,
        source_class: sourceClass,
        source_provider: sourceProvider,
        source_url: sourceUrl,
        display_name: displayName,
        location_label: locationLabel,
        supporting_signals: signals,
        retrieval_status: "not_attempted",
        candidate_state: "awaiting_user_confirmation"
      })
    };
  }

  function presentCandidates(candidates, requestId) {
    if (!Array.isArray(candidates) || !text(requestId, 120)) return [];
    return candidates
      .filter((candidate) => candidate && candidate.request_id === requestId)
      .slice(0, MAX_CANDIDATES)
      .map((candidate) => ({
        candidate_id: candidate.candidate_id,
        display_name: candidate.display_name,
        location_label: candidate.location_label,
        source_class: candidate.source_class,
        source_url: candidate.source_url,
        supporting_signals: Array.isArray(candidate.supporting_signals)
          ? candidate.supporting_signals.map((signal) => ({
              kind: signal.kind, value: signal.value, source_url: signal.source_url
            }))
          : [],
        retrieval_status: candidate.retrieval_status || "not_attempted",
        candidate_state: candidate.candidate_state || "awaiting_user_confirmation"
      }));
  }

  function confirmIdentity(requestId, candidates, candidateId, decision, priorDecisions = []) {
    const scope = text(requestId, 120);
    if (!scope || !Array.isArray(candidates) || !Array.isArray(priorDecisions) ||
        !text(candidateId, 100) || !DECISIONS.includes(decision)) {
      return { ok: false, state: "invalid_input" };
    }

    const alreadyDecided = priorDecisions.some((item) =>
      item && item.request_id === scope && item.candidate_id === candidateId &&
      DECISIONS.includes(item.decision)
    );
    if (alreadyDecided) return { ok: false, state: "already_decided" };

    const candidate = candidates.find((item) =>
      item && item.request_id === scope && item.candidate_id === candidateId
    );
    if (!candidate || candidate.candidate_state !== "awaiting_user_confirmation") {
      return { ok: false, state: "invalid_input" };
    }

    return {
      ok: true,
      state: "success",
      confirmation: Object.freeze({
        request_id: scope,
        candidate_id: candidate.candidate_id,
        decision,
        candidate_state: decision === "confirm" ? "confirmed_by_user" : "rejected_by_user",
        confirmed_at: new Date().toISOString()
      }),
      retrieval_status: "not_attempted"
    };
  }

  return Object.freeze({ SOURCE_CLASSES, validateIntake, normaliseCandidate, presentCandidates, confirmIdentity });
});
