"use strict";

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BOFReportGenerator = api;
})(typeof globalThis === "object" ? globalThis : this, function () {
  // Pure report transformation for synthetic fixtures and visitor-entered local reviews.
  // This module never performs retrieval, transmission or persistence.
  const CLASSIFICATIONS = new Set(["OBSERVED", "SELF-REPORTED", "INFERRED", "UNVERIFIED"]);
  const LOCAL_ASSERTION_BASES = new Set([
    "visitor_direct_observation", "self_reported_statement", "inference", "unverified"
  ]);
  const ASSESSMENTS = new Set(["opportunity_signal", "strength_signal", "context", "validation_needed"]);
  const CATEGORIES = Object.freeze({
    discoverability: {
      title: "Discoverability",
      focus: "Whether intended customers can find accurate information about the business.",
      validate: [
        "Check the business name, category, location and contact details on the primary public profiles it controls.",
        "Compare those details for consistency and record any missing or outdated fields.",
        "Use available profile-visit and enquiry records to establish a baseline before changing channels."
      ],
      action: "Audit and reconcile the business's core public listings before investing in additional acquisition channels.",
      risk: "A listing being absent from the evidence set does not prove that it is absent from the wider web."
    },
    conversion: {
      title: "Enquiry and conversion",
      focus: "How easily an interested person can take the next step.",
      validate: [
        "Walk through the enquiry, booking or purchase journey on a mobile device.",
        "Ask a small number of intended customers to complete the task and note where they hesitate or stop.",
        "Review existing enquiry and completion records to establish a baseline."
      ],
      action: "Test the enquiry or booking journey and simplify only the friction that can be reproduced or confirmed.",
      risk: "Do not assume that a visible call to action or a reported usability issue represents a measured conversion problem."
    },
    trust_credibility: {
      title: "Trust and credibility",
      focus: "Whether customers can find clear, accurate reasons to trust the business.",
      validate: [
        "Check that contact information, service descriptions, policies and credentials are accurate and current.",
        "Ask customers which information they need before making a decision.",
        "Use genuine, permissioned customer feedback; do not create or imply reviews that do not exist."
      ],
      action: "Make verifiable business information easier to assess and collect authentic customer feedback with permission.",
      risk: "Do not invent testimonials, qualifications, guarantees, awards or customer outcomes."
    },
    customer_experience: {
      title: "Customer experience",
      focus: "The customer's experience before, during and after receiving the service.",
      validate: [
        "Map the customer journey from first contact through fulfilment and follow-up.",
        "Ask customers about one specific point of friction and compare responses with operational records.",
        "Pilot one change on a limited basis and review the resulting feedback."
      ],
      action: "Map the customer journey and pilot a targeted improvement against a confirmed point of friction.",
      risk: "A single comment or isolated interaction is not enough to establish a widespread customer-experience issue."
    },
    accessibility: {
      title: "Accessibility and usability",
      focus: "Whether people with different access needs can use the business's digital touchpoints.",
      validate: [
        "Review keyboard navigation, focus visibility, colour contrast, text alternatives and mobile layout.",
        "Test key tasks with appropriate accessibility checks and assistive technology where available.",
        "Record reproducible barriers before prioritising remediation."
      ],
      action: "Run an accessibility review of the key customer tasks and remediate verified barriers.",
      risk: "Automated checks alone cannot establish that a digital experience is fully accessible."
    },
    operations: {
      title: "Operations",
      focus: "Internal processes that affect service delivery, time, quality or administrative effort.",
      validate: [
        "Map the current workflow and identify hand-offs, repeated steps and common exceptions.",
        "Measure current frequency, handling time and error/rework using records the business is authorised to use.",
        "Pilot a documented process change before automating or scaling it."
      ],
      action: "Document and measure the relevant workflow, then pilot a low-risk process improvement.",
      risk: "Do not automate a process until its owner, controls, exceptions and data-handling requirements are understood."
    },
    revenue_partnerships: {
      title: "Revenue and partnerships",
      focus: "Potential customer segments, offer extensions, referral channels or partnerships.",
      validate: [
        "Interview potential customers or partners to test the need and willingness to participate.",
        "Estimate direct costs, delivery capacity, contribution margin and acquisition effort before committing resources.",
        "Run a small, reversible pilot with an explicit success measure."
      ],
      action: "Validate the proposed customer segment or partnership with interviews and a small pilot before committing budget.",
      risk: "Treat revenue potential as unproven until demand, delivery capacity and unit economics are tested."
    }
  });

  function fail(state, reason) {
    return Object.freeze({ ok: false, state, reason });
  }

  function sameArray(values) {
    return Array.from(new Set(values));
  }

  function boundedIdentifier(value, maxLength) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed && trimmed.length <= maxLength && trimmed === value ? trimmed : null;
  }

  const MAX_EVIDENCE_PER_REPORT = 50;
  const MAX_EVIDENCE_ID_LENGTH = 100;
  const MAX_SUPPORTING_EVIDENCE_IDS = 10;
  const MAX_CONTEXT_LENGTH = 800;
  const MAX_FINDING_ID_LENGTH = 100;
  const MAX_CANDIDATE_SIGNALS = 8;
  const MANUAL_CANDIDATE_SOURCE_CLASSES = new Set([
    "user_supplied", "search_index", "business_listing",
    "official_website_candidate", "public_social_profile", "public_directory"
  ]);

  const SYNTHETIC_FIXTURE_HOSTS = new Set(["example.com", "example.org", "example.net"]);

  function isSafeHttpSource(value) {
    if (typeof value !== "string" || value.length > 2048) return false;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) &&
        Boolean(url.hostname) && !url.username && !url.password;
    } catch {
      return false;
    }
  }

  function isSyntheticFixtureSource(value) {
    if (!isSafeHttpSource(value)) return false;
    try {
      return SYNTHETIC_FIXTURE_HOSTS.has(new URL(value).hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  function inspectLocalCandidate(candidate, requestId, candidateId) {
    const allowedKeys = [
      "request_id", "candidate_id", "source_class", "source_provider",
      "source_url", "display_name", "location_label", "supporting_signals",
      "retrieval_status", "candidate_state"
    ];
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) ||
        Object.keys(candidate).some((key) => !allowedKeys.includes(key)) ||
        candidate.request_id !== requestId ||
        candidate.candidate_id !== candidateId ||
        candidate.candidate_state !== "confirmed_by_user" ||
        candidate.retrieval_status !== "not_attempted" ||
        !MANUAL_CANDIDATE_SOURCE_CLASSES.has(candidate.source_class) ||
        !boundedIdentifier(candidate.source_provider, 80) ||
        !boundedIdentifier(candidate.display_name, 160) ||
        !boundedIdentifier(candidate.location_label, 160) ||
        !isSafeHttpSource(candidate.source_url) ||
        !Array.isArray(candidate.supporting_signals) ||
        candidate.supporting_signals.length > MAX_CANDIDATE_SIGNALS) {
      return null;
    }

    const signals = [];
    for (const signal of candidate.supporting_signals) {
      if (!signal || typeof signal !== "object" || Array.isArray(signal) ||
          Object.keys(signal).some((key) => !["kind", "value", "source_url"].includes(key))) {
        return null;
      }
      const kind = boundedIdentifier(signal.kind, 60);
      const value = boundedIdentifier(signal.value, 240);
      if (!kind || !value || !isSafeHttpSource(signal.source_url)) return null;
      signals.push(Object.freeze({ kind, value, source_url: signal.source_url }));
    }

    return Object.freeze({
      request_id: requestId,
      candidate_id: candidateId,
      source_class: candidate.source_class,
      source_provider: candidate.source_provider,
      source_url: candidate.source_url,
      display_name: candidate.display_name,
      location_label: candidate.location_label,
      supporting_signals: Object.freeze(signals),
      retrieval_status: "not_attempted",
      candidate_state: "confirmed_by_user"
    });
  }

  function inspectEvidence(session) {
    if (!session || !["synthetic_fixture_only", "local_manual_review"].includes(session.mode) ||
        session.provider_execution_enabled !== false ||
        session.retrieval_execution_enabled !== false ||
        !boundedIdentifier(session.request_id, 120)) {
      return fail("invalid_session", "A supported local-only session with a valid request identifier and provider and retrieval execution disabled is required.");
    }
    if (!session.confirmation || session.confirmation.state !== "confirmed_by_user") {
      return fail("identity_not_confirmed", "A report cannot attribute findings before the candidate is explicitly confirmed.");
    }
    const requestId = boundedIdentifier(session.request_id, 120);
    const confirmedRequestId = boundedIdentifier(session.confirmation.request_id, 120);
    const candidateId = boundedIdentifier(session.confirmation.candidate_id, 100);
    const confirmationId = boundedIdentifier(session.confirmation.identity_confirmation_id, 160);
    if (!candidateId || !confirmationId ||
        confirmedRequestId !== requestId ||
        session.confirmation.decision !== "confirm") {
      return fail("invalid_confirmation", "The confirmation must explicitly confirm a candidate and match the active request, using valid bounded identifiers.");
    }
    let reportCandidate = null;
    if (session.mode === "local_manual_review") {
      reportCandidate = inspectLocalCandidate(session.candidate, requestId, candidateId);
      if (!reportCandidate) {
        return fail("invalid_candidate_reference", "Local reports require a confirmed, request-scoped candidate with bounded source and provenance metadata.");
      }
    }
    if (session.mode === "synthetic_fixture_only") {
      const confirmation = session.confirmation;
      const selectedCandidate = Array.isArray(session.candidates)
        ? session.candidates.find((candidate) =>
            candidate &&
            candidate.request_id === session.request_id &&
            candidate.candidate_id === confirmation.candidate_id
          )
        : null;
      if (!selectedCandidate ||
          selectedCandidate.state !== "confirmed_by_user" ||
          selectedCandidate.source_class !== "synthetic_fixture" ||
          selectedCandidate.retrieval_status !== "not_attempted" ||
          !isSyntheticFixtureSource(selectedCandidate.source_url)) {
        return fail("invalid_confirmation", "Synthetic reports require a request-scoped, explicitly confirmed fixture candidate with retrieval not attempted.");
      }
      reportCandidate = Object.freeze({
        request_id: requestId,
        candidate_id: candidateId,
        source_class: "synthetic_fixture",
        source_provider: selectedCandidate.source_provider,
        source_url: selectedCandidate.source_url,
        display_name: selectedCandidate.display_name,
        location_label: selectedCandidate.location_label || null,
        supporting_signals: Object.freeze([]),
        retrieval_status: "not_attempted",
        candidate_state: "confirmed_by_user"
      });
    }
    if (!Array.isArray(session.evidence) || session.evidence.length > MAX_EVIDENCE_PER_REPORT) {
      return fail("invalid_evidence", "The session evidence collection must contain no more than 50 records.");
    }

    const byId = new Map();
    const earlierEvidenceIds = new Set();
    for (const item of session.evidence) {
      if (!item || !boundedIdentifier(item.evidence_id, MAX_EVIDENCE_ID_LENGTH) ||
          byId.has(item.evidence_id) ||
          item.request_id !== session.request_id ||
          item.candidate_id !== session.confirmation.candidate_id ||
          item.identity_confirmation_id !== session.confirmation.identity_confirmation_id ||
          !CLASSIFICATIONS.has(item.classification) ||
          (item.context != null && (typeof item.context !== "string" || item.context.length > MAX_CONTEXT_LENGTH)) ||
          (item.finding_id != null && !boundedIdentifier(item.finding_id, MAX_FINDING_ID_LENGTH)) ||
          (session.mode === "local_manual_review" && (
            item.classification === "OBSERVED" ||
            item.provenance !== "visitor_entered" ||
            !LOCAL_ASSERTION_BASES.has(item.assertion_basis) ||
            (item.classification === "SELF-REPORTED" && !["visitor_direct_observation", "self_reported_statement"].includes(item.assertion_basis)) ||
            (item.classification === "INFERRED" && item.assertion_basis !== "inference") ||
            (item.classification === "UNVERIFIED" && item.assertion_basis !== "unverified") ||
            !isSafeHttpSource(item.source_url)
          )) ||
          (session.mode === "synthetic_fixture_only" && (
            item.provenance !== "synthetic_test_fixture" ||
            !isSyntheticFixtureSource(item.source_url) ||
            (item.classification === "OBSERVED" && item.extraction_status !== "fixture_complete") ||
            (item.classification !== "OBSERVED" && item.extraction_status !== "not_applicable")
          )) ||
          typeof item.claim !== "string" || !item.claim.trim() ||
          item.claim.length > 240 ||
          (session.mode === "local_manual_review" && item.finding_label != null &&
            (typeof item.finding_label !== "string" ||
             item.finding_label.length > 80 ||
             item.finding_label.trim() !== item.finding_label)) ||
          item.independently_verified !== false) {
        return fail("invalid_evidence", "Evidence must be unique, request-scoped, candidate-scoped, classified and explicitly marked not independently verified. Local visitor-entered evidence cannot be classified as independently observed.");
      }
      if (!Array.isArray(item.supporting_evidence_ids) ||
          item.supporting_evidence_ids.length > MAX_SUPPORTING_EVIDENCE_IDS) {
        return fail("invalid_evidence", "Evidence support references must be an array containing no more than 10 identifiers.");
      }
      const seenReferences = new Set();
      for (const referenceId of item.supporting_evidence_ids) {
        if (!boundedIdentifier(referenceId, MAX_EVIDENCE_ID_LENGTH) || seenReferences.has(referenceId)) {
          return fail("invalid_evidence", "Evidence support references must be unique, non-empty identifiers of no more than 100 characters.");
        }
        if (session.mode === "local_manual_review" && !earlierEvidenceIds.has(referenceId)) {
          return fail("invalid_evidence_reference_order", "Local manual evidence may reference only notes recorded earlier in the same review.");
        }
        seenReferences.add(referenceId);
      }
      byId.set(item.evidence_id, item);
      earlierEvidenceIds.add(item.evidence_id);
    }

    // Resolve the evidence-reference graph and reject missing references and cycles.
    const visits = new Map();
    function visit(id) {
      const state = visits.get(id);
      if (state === "visiting") return "cycle";
      if (state === "done") return null;
      const item = byId.get(id);
      if (!item) return "missing";
      visits.set(id, "visiting");
      for (const ref of item.supporting_evidence_ids) {
        if (typeof ref !== "string" || !byId.has(ref)) return "missing";
        if (ref === id) return "cycle";
        const result = visit(ref);
        if (result) return result;
      }
      visits.set(id, "done");
      return null;
    }
    for (const item of session.evidence) {
      if (item.classification === "INFERRED" && item.supporting_evidence_ids.length === 0) {
        return fail("inference_requires_support", "Every inference must reference at least one supporting evidence record.");
      }
      const result = visit(item.evidence_id);
      if (result === "missing") return fail("missing_evidence_reference", "An evidence record references a missing supporting record.");
      if (result === "cycle") return fail("cyclic_evidence_reference", "Evidence support references must not contain cycles.");
    }
    return { ok: true, byId, candidate: reportCandidate };
  }

  function confidenceFor(items) {
    const kinds = sameArray(items.map((item) => item.classification));
    let label = "mixed";
    let explanation = "The finding combines different evidence types. Review each evidence item separately; one type does not upgrade another.";
    if (kinds.length === 1 && kinds[0] === "OBSERVED") {
      label = "provisional";
      explanation = "The claim is represented by a successful synthetic retrieval fixture. The record is still not independently verified, so this is not confirmation of real-world truth.";
    } else if (kinds.length === 1 && kinds[0] === "SELF-REPORTED") {
      label = "limited";
      const bases = sameArray(items.map((item) => item.assertion_basis).filter(Boolean));
      explanation = bases.length === 1 && bases[0] === "visitor_direct_observation"
        ? "The visitor reports personally observing this condition on the supplied page. BOF has not inspected that page or independently corroborated the note; treat it as visitor-reported evidence."
        : "The claim is self-reported and has not been independently corroborated. Treat it as context to validate, not an established external fact.";
    } else if (kinds.length === 1 && kinds[0] === "INFERRED") {
      label = "limited";
      explanation = "The claim is an inference linked to supporting evidence. It remains an interpretation, not an observed fact, even when its references are present.";
    } else if (kinds.length === 1 && kinds[0] === "UNVERIFIED") {
      label = "insufficient";
      explanation = "The claim is explicitly unverified. Do not rely on it as a factual basis for a business decision until it has been checked.";
    } else if (kinds.includes("UNVERIFIED")) {
      label = "mixed";
      explanation = "The finding includes unverified material alongside other evidence types. The unverified parts remain unresolved and must not be treated as confirmed.";
    } else if (kinds.includes("INFERRED")) {
      label = "mixed";
      explanation = "The finding combines direct or reported material with inference. The inferred parts remain interpretations and must not be presented as observed facts.";
    }
    return Object.freeze({
      label,
      explanation,
      evidence_types: kinds,
      independently_verified: false,
      probability_or_percentage: null
    });
  }

  function recommendationFor(category, assessment, confidence, evidenceItems) {
    const definition = CATEGORIES[category];
    if (!definition || !["opportunity_signal", "validation_needed"].includes(assessment)) return null;

    const evidenceIds = evidenceItems.map((item) => item.evidence_id);
    const directEvidenceIdSet = new Set(evidenceIds);
    const supportingEvidenceIds = Array.from(new Set(
      evidenceItems.flatMap((item) => Array.isArray(item.supporting_evidence_ids)
        ? item.supporting_evidence_ids
        : [])
    )).filter((id) => !directEvidenceIdSet.has(id));
    const validationOnly = assessment === "validation_needed" || confidence.label === "insufficient";
    return Object.freeze({
      mode: validationOnly ? "validate_first" : "validate_then_pilot",
      title: validationOnly ? "Validate this signal before acting" : "Test a focused improvement",
      action: validationOnly
        ? "Confirm whether the underlying condition exists before allocating resources or changing the business."
        : definition.action,
      rationale: "This is a practical next step associated with the evidence category, not proof that a commercial problem or opportunity exists.",
      steps: Object.freeze(definition.validate.slice()),
      evidence_ids: Object.freeze(evidenceIds),
      supporting_evidence_ids: Object.freeze(supportingEvidenceIds),
      impact_estimate: "not_estimated",
      effort_estimate: "not_estimated",
      risk_and_caveat: definition.risk,
      measurement_guidance: "Define a baseline and a measurable test before implementation; no uplift, savings or revenue outcome is assumed."
    });
  }

  function generateReport(session) {
    const checked = inspectEvidence(session);
    if (!checked.ok) return checked;

    const groups = new Map();
    for (const item of session.evidence) {
      const category = item.category || "unclassified";
      const assessment = item.assessment || "unclassified";
      const findingId = item.finding_id || ("evidence-" + item.evidence_id);
      const findingLabel = session.mode === "local_manual_review"
        ? (item.finding_label || "")
        : null;
      if (category !== "unclassified" && !Object.prototype.hasOwnProperty.call(CATEGORIES, category)) {
        return fail("invalid_category", "An evidence record uses an unsupported business opportunity category.");
      }
      if (assessment !== "unclassified" && !ASSESSMENTS.has(assessment)) {
        return fail("invalid_assessment", "An evidence record uses an unsupported finding assessment.");
      }
      if ((category === "unclassified") !== (assessment === "unclassified")) {
        return fail("incomplete_annotation", "Category and assessment must either both be supplied or both be unclassified.");
      }
      if (typeof findingId !== "string" || !findingId.trim()) {
        return fail("invalid_finding_id", "Every grouped finding must have a non-empty identifier.");
      }
      const current = groups.get(findingId);
      if (current && (current.category !== category || current.assessment !== assessment ||
          (session.mode === "local_manual_review" && current.finding_label !== findingLabel))) {
        return fail("conflicting_finding_group", "Evidence grouped into one finding must use the same category, assessment and exact reviewer grouping label.");
      }
      if (current) current.items.push(item);
      else groups.set(findingId, {
        finding_id: findingId, category, assessment, finding_label: findingLabel, items: [item]
      });
    }

    const findings = Array.from(groups.values()).map((group) => {
      const evidenceIds = group.items.map((item) => item.evidence_id);
      const confidence = confidenceFor(group.items);
      const categoryDefinition = CATEGORIES[group.category];
      const classification = group.assessment === "opportunity_signal"
        ? "opportunity_hypothesis"
        : group.assessment === "strength_signal"
          ? "strength_signal"
          : group.assessment === "validation_needed"
            ? "validation_required"
            : group.assessment === "context"
              ? "business_context"
              : "unclassified_evidence";
      return Object.freeze({
        finding_id: group.finding_id,
        category: group.category,
        category_title: categoryDefinition ? categoryDefinition.title : "Unclassified evidence",
        assessment: group.assessment,
        finding_type: classification,
        statement: "Evidence records are listed individually; no new factual claim has been inferred by the report generator.",
        evidence: Object.freeze(group.items.map((item) => Object.freeze({
          evidence_id: item.evidence_id,
          finding_label: item.finding_label || null,
          classification: item.classification,
          claim: item.claim,
          source_url: item.source_url,
          supporting_evidence_ids: Object.freeze(item.supporting_evidence_ids.slice()),
          assertion_basis: item.assertion_basis || null,
          context: item.context || "",
          provenance: item.provenance,
          verification_status: item.verification_status || "not_independently_verified",
          independently_verified: false
        }))),
        confidence,
        recommendation: recommendationFor(group.category, group.assessment, confidence, group.items)
      });
    });

    const coverageStates = ["success", "no_candidates", "not_attempted", "blocked", "timeout", "unsupported", "invalid_input", "safety_rejected", "provider_error"];
    const coverageCounts = Object.fromEntries(coverageStates.map((state) => [
      state,
      Array.isArray(session.coverage) ? session.coverage.filter((item) => item && item.state === state).length : 0
    ]));

    const report = Object.freeze({
      schema_version: "1.2.0",
      request_id: session.request_id,
      candidate_id: session.confirmation.candidate_id,
      identity_confirmation_id: session.confirmation.identity_confirmation_id,
      subject: Object.freeze({
        display_name: checked.candidate.display_name,
        location_label: checked.candidate.location_label || null,
        identity_status: session.mode === "local_manual_review"
          ? "visitor_selected_not_independently_verified"
          : "synthetic_fixture_only_not_a_real_business",
        candidate_reference: Object.freeze({
          source_class: checked.candidate.source_class,
          source_provider: checked.candidate.source_provider,
          source_url: checked.candidate.source_url,
          retrieval_status: checked.candidate.retrieval_status,
          verification_status: "not_independently_verified"
        }),
        supporting_signals: Object.freeze(checked.candidate.supporting_signals.map((signal) => Object.freeze({
          kind: signal.kind,
          value: signal.value,
          source_url: signal.source_url,
          verification_status: "not_independently_verified"
        })))
      }),
      mode: session.mode,
      provider_execution_enabled: false,
      retrieval_execution_enabled: false,
      generated_from: session.mode === "local_manual_review" ? "visitor_entered_local_evidence" : "session.evidence",
      findings: Object.freeze(findings),
      opportunity_categories: Object.freeze(Object.keys(CATEGORIES).map((key) => Object.freeze({
        category: key,
        title: CATEGORIES[key].title,
        finding_count: findings.filter((item) => item.category === key).length
      }))),
      coverage_counts: Object.freeze(coverageCounts),
      report_controls: Object.freeze({
        numerical_confidence: false,
        opportunity_scoring: false,
        ranking: false,
        commercial_impact_claims: false,
        independent_verification: false
      }),
      limitations: Object.freeze(session.mode === "local_manual_review" ? [
        "All evidence was entered by a visitor and has not been independently verified by BOF.",
        "Selecting a business confirms only the visitor's choice; it does not prove ownership, control or legal identity.",
        "The candidate reference records the source attached to the selected candidate; BOF did not inspect or independently verify it.",
        "Evidence source URLs are visitor-entered references and are separate from the candidate source reference.",
        "BOF did not search for, open, fetch or inspect any public page or source URL.",
        "A visitor-reported direct observation remains self-reported evidence; it is not an independently observed fact.",
        "INFERRED records remain interpretations and are never promoted to observed facts.",
        "Recommendations are validation or testing suggestions, not promises of revenue, savings or conversion improvement.",
        "Unclassified evidence is retained but does not generate a category-specific recommendation.",
        "No numerical confidence, opportunity score, benchmark or automatic ranking is produced."
      ] : [
        "All inputs are synthetic test fixtures and do not describe a real business.",
        "No search provider, crawler or public page was contacted by this report generator.",
        "OBSERVED means represented by a successful synthetic retrieval fixture; it does not mean independently verified.",
        "INFERRED records remain interpretations and are never promoted to observed facts.",
        "Recommendations are validation or testing suggestions, not promises of revenue, savings or conversion improvement.",
        "Unclassified evidence is retained but does not generate a category-specific recommendation.",
        "No numerical confidence, opportunity score, benchmark or automatic ranking is produced."
      ])
    });
    return Object.freeze({ ok: true, report });
  }

  return Object.freeze({
    CATEGORIES: Object.freeze(Object.keys(CATEGORIES)),
    ASSESSMENTS: Object.freeze(Array.from(ASSESSMENTS)),
    generateReport
  });
});
