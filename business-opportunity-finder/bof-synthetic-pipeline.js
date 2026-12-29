"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFSyntheticPipeline = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  // This module is a test fixture harness only. It is not loaded by the BOF page.
  // It accepts reserved example domains and synthetic fixtures only.
  const RESERVED_HOSTS = new Set(["example.com", "example.org", "example.net"]);
  const CLASSIFICATIONS = new Set(["OBSERVED", "SELF-REPORTED", "INFERRED", "UNVERIFIED"]);
  const REPORT_CATEGORIES = new Set([
    "discoverability", "conversion", "trust_credibility", "customer_experience",
    "accessibility", "operations", "revenue_partnerships"
  ]);
  const REPORT_ASSESSMENTS = new Set(["opportunity_signal", "strength_signal", "context", "validation_needed"]);
  const COVERAGE_STATES = new Set([
    "success", "no_candidates", "not_attempted", "blocked", "timeout",
    "unsupported", "invalid_input", "safety_rejected", "provider_error"
  ]);
  const MAX_CANDIDATES = 20;
  const MAX_EVIDENCE = 50;

  function clean(value, max) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
  }

  function fixtureUrl(value) {
    if (typeof value !== "string" || value.length > 2048) return null;
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
      if (!RESERVED_HOSTS.has(url.hostname.toLowerCase())) return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function fail(state, reason) {
    return Object.freeze({ ok: false, state, reason });
  }

  function createSession(input) {
    if (!input || input.fixture !== true || clean(input.request_id, 120).indexOf("synthetic-") !== 0) {
      return fail("synthetic_fixture_required", "Only explicitly marked synthetic test sessions are accepted.");
    }
    const businessName = clean(input.business_name, 160);
    const location = clean(input.location, 160);
    if (!businessName || !location) return fail("invalid_input", "Synthetic business name and location are required.");
    return Object.freeze({
      ok: true,
      session: {
        request_id: clean(input.request_id, 120),
        business_name: businessName,
        location,
        mode: "synthetic_fixture_only",
        provider_execution_enabled: false,
        retrieval_execution_enabled: false,
        candidates: [],
        confirmation: null,
        evidence: [],
        coverage: [],
        report: null
      }
    });
  }

  function addCandidate(session, input) {
    if (!session || session.mode !== "synthetic_fixture_only" || session.provider_execution_enabled !== false) {
      return fail("invalid_session", "A synthetic-only session is required.");
    }
    if (!input || input.fixture !== true) return fail("synthetic_fixture_required", "Candidate must be a marked synthetic fixture.");
    if (session.candidates.length >= MAX_CANDIDATES) return fail("limit_reached", "Candidate limit reached.");
    const candidateId = clean(input.candidate_id, 100);
    const displayName = clean(input.display_name, 160);
    const sourceUrl = fixtureUrl(input.source_url);
    const sourceProvider = clean(input.source_provider, 80);
    if (!candidateId || !displayName || !sourceUrl || !sourceProvider) {
      return fail("invalid_candidate", "Candidate ID, display name, synthetic example URL and fixture provenance are required.");
    }
    if (session.candidates.some((item) => item.candidate_id === candidateId || item.source_url === sourceUrl)) {
      return fail("duplicate_candidate", "Candidate ID or source URL already exists in this session.");
    }
    const candidate = Object.freeze({
      request_id: session.request_id,
      candidate_id: candidateId,
      display_name: displayName,
      location_label: clean(input.location_label, 160),
      source_url: sourceUrl,
      source_class: "synthetic_fixture",
      source_provider: sourceProvider,
      state: "awaiting_user_confirmation",
      retrieval_status: "not_attempted"
    });
    return Object.freeze({ ok: true, session: { ...session, candidates: [...session.candidates, candidate], confirmation: null, evidence: [], report: null } });
  }

  function confirmCandidate(session, candidateId, decision) {
    if (!session || session.mode !== "synthetic_fixture_only") return fail("invalid_session", "A synthetic-only session is required.");
    if (!["confirm", "reject"].includes(decision)) return fail("invalid_decision", "Decision must be confirm or reject.");
    if (session.confirmation) return fail("already_decided", "This session already has an identity decision.");
    const candidate = session.candidates.find((item) => item.candidate_id === candidateId);
    if (!candidate || candidate.state !== "awaiting_user_confirmation") return fail("candidate_unavailable", "Candidate is not available in this session.");
    const confirmation = Object.freeze({
      identity_confirmation_id: "synthetic-confirmation-" + session.request_id,
      request_id: session.request_id,
      candidate_id: candidateId,
      decision,
      state: decision === "confirm" ? "confirmed_by_user" : "rejected_by_user",
      confirmed_at: "2000-01-01T00:00:00.000Z",
      verification_limit: "Synthetic test decision only; not proof of ownership or real-world identity."
    });
    const candidates = session.candidates.map((item) => item.candidate_id === candidateId
      ? Object.freeze({ ...item, state: confirmation.state })
      : item);
    return Object.freeze({ ok: true, session: { ...session, candidates, confirmation, evidence: [], report: null } });
  }

  function addEvidence(session, input) {
    if (!session || session.mode !== "synthetic_fixture_only") return fail("invalid_session", "A synthetic-only session is required.");
    if (!session.confirmation || session.confirmation.state !== "confirmed_by_user") {
      return fail("identity_not_confirmed", "Evidence cannot be attributed before a candidate is confirmed.");
    }
    if (!input || input.fixture !== true) return fail("synthetic_fixture_required", "Evidence must be a marked synthetic fixture.");
    if (session.evidence.length >= MAX_EVIDENCE) return fail("limit_reached", "Evidence limit reached.");
    const candidateId = clean(input.candidate_id, 100);
    const sourceUrl = fixtureUrl(input.source_url);
    const evidenceId = clean(input.evidence_id, 100);
    const claim = clean(input.claim, 240);
    const classification = input.classification;
    if (candidateId !== session.confirmation.candidate_id || !evidenceId || !sourceUrl || !claim || !CLASSIFICATIONS.has(classification)) {
      return fail("invalid_evidence", "Evidence must reference the confirmed candidate, a fixture URL, an ID, a claim and a supported classification.");
    }
    if (session.evidence.some((item) => item.evidence_id === evidenceId)) return fail("duplicate_evidence", "Evidence ID already exists.");
    if (classification === "OBSERVED" && input.retrieval_status !== "fixture_success") {
      return fail("observed_requires_accessible_fixture", "OBSERVED requires a successful synthetic retrieval fixture and cannot be produced by a visitor note.");
    }
    const supportingEvidenceIds = Array.isArray(input.supporting_evidence_ids)
      ? input.supporting_evidence_ids.map((id) => clean(id, 100)).filter(Boolean)
      : [];
    if (classification === "INFERRED" && !supportingEvidenceIds.length) {
      return fail("inference_requires_support", "INFERRED evidence must reference supporting evidence IDs.");
    }

    const category = input.category == null ? null : input.category;
    const assessment = input.assessment == null ? null : input.assessment;
    const findingId = clean(input.finding_id, 100);
    if ((category == null) !== (assessment == null) ||
        (category != null && (!REPORT_CATEGORIES.has(category) || !REPORT_ASSESSMENTS.has(assessment)))) {
      return fail("invalid_report_annotation", "Report category and assessment must be supplied together using supported values.");
    }
    if (category != null && input.finding_id != null && !findingId) {
      return fail("invalid_report_annotation", "A supplied finding ID must contain valid text.");
    }

    const evidence = Object.freeze({
      evidence_id: evidenceId,
      request_id: session.request_id,
      candidate_id: candidateId,
      identity_confirmation_id: session.confirmation.identity_confirmation_id,
      classification,
      claim,
      source_url: sourceUrl,
      extraction_status: classification === "OBSERVED" ? "fixture_complete" : "not_applicable",
      supporting_evidence_ids: supportingEvidenceIds,
      category,
      assessment,
      finding_id: category == null ? null : (findingId || "finding-" + evidenceId),
      provenance: "synthetic_test_fixture",
      independently_verified: false
    });
    return Object.freeze({ ok: true, session: { ...session, evidence: [...session.evidence, evidence], report: null } });
  }

  function setCoverage(session, entries) {
    if (!session || session.mode !== "synthetic_fixture_only" || !Array.isArray(entries)) {
      return fail("invalid_coverage", "A synthetic session and coverage array are required.");
    }
    const coverage = [];
    for (const entry of entries) {
      if (!entry || entry.fixture !== true || !COVERAGE_STATES.has(entry.state)) {
        return fail("invalid_coverage", "Every coverage item must be a recognised synthetic fixture state.");
      }
      coverage.push(Object.freeze({
        source_id: clean(entry.source_id, 80),
        state: entry.state,
        note: clean(entry.note, 240),
        provenance: "synthetic_test_fixture"
      }));
    }
    return Object.freeze({ ok: true, session: { ...session, coverage, report: null } });
  }

  function buildReport(session) {
    if (!session || session.mode !== "synthetic_fixture_only") return fail("invalid_session", "A synthetic-only session is required.");
    if (!session.confirmation || session.confirmation.state !== "confirmed_by_user") {
      return fail("identity_not_confirmed", "A report cannot attribute findings before identity confirmation.");
    }
    const evidenceById = new Map(session.evidence.map((item) => [item.evidence_id, item]));
    const visits = new Map();

    // Validate the full support graph, not just whether referenced IDs exist.
    // A self-reference or multi-record cycle would otherwise let evidence
    // ultimately justify itself.
    function inspectEvidence(id) {
      const visitState = visits.get(id);
      if (visitState === "visiting") return { state: "cycle" };
      if (visitState === "done") return null;

      const item = evidenceById.get(id);
      if (!item) return { state: "missing" };

      visits.set(id, "visiting");
      const references = Array.isArray(item.supporting_evidence_ids)
        ? item.supporting_evidence_ids
        : [];
      for (const referenceId of references) {
        if (!evidenceById.has(referenceId)) {
          return { state: "missing", item };
        }
        const issue = inspectEvidence(referenceId);
        if (issue) return issue;
      }
      visits.set(id, "done");
      return null;
    }

    for (const item of session.evidence) {
      if (item.classification === "INFERRED" &&
          (!Array.isArray(item.supporting_evidence_ids) || item.supporting_evidence_ids.length === 0)) {
        return fail("inference_requires_support", "Every inference must reference at least one supporting evidence record.");
      }

      const issue = inspectEvidence(item.evidence_id);
      if (issue && issue.state === "missing") {
        return fail(
          issue.item && issue.item.classification === "INFERRED"
            ? "missing_inference_support"
            : "missing_evidence_reference",
          issue.item && issue.item.classification === "INFERRED"
            ? "An inference references evidence that is not present in this session."
            : "Evidence references a record that is not present in this session."
        );
      }
      if (issue && issue.state === "cycle") {
        return fail("cyclic_evidence_reference", "Evidence support references must not contain self-references or cycles.");
      }
    }
    const coverageCounts = Object.fromEntries([...COVERAGE_STATES].map((state) => [
      state, session.coverage.filter((item) => item.state === state).length
    ]));
    const report = Object.freeze({
      request_id: session.request_id,
      candidate_id: session.confirmation.candidate_id,
      identity_confirmation_id: session.confirmation.identity_confirmation_id,
      mode: "synthetic_fixture_only",
      provider_execution_enabled: false,
      retrieval_execution_enabled: false,
      claims: session.evidence.map((item) => ({
        evidence_id: item.evidence_id,
        classification: item.classification,
        claim: item.claim,
        source_url: item.source_url,
        supporting_evidence_ids: item.supporting_evidence_ids
      })),
      coverage_counts: Object.freeze(coverageCounts),
      limitations: Object.freeze([
        "All records are synthetic test fixtures, not observations about a real business.",
        "No search provider or public page was contacted.",
        "No independent identity, ownership or evidence verification occurred.",
        "No score, benchmark or commercial recommendation is generated by this prototype."
      ])
    });
    return Object.freeze({ ok: true, report });
  }

  return Object.freeze({
    COVERAGE_STATES: Object.freeze([...COVERAGE_STATES]),
    createSession,
    addCandidate,
    confirmCandidate,
    addEvidence,
    setCoverage,
    buildReport
  });
});
