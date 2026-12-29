"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const pipeline = require("../business-opportunity-finder/bof-synthetic-pipeline.js");
const generator = require("../business-opportunity-finder/bof-report-generator.js");

function confirmedSession() {
  const created = pipeline.createSession({
    fixture: true,
    request_id: "synthetic-report-001",
    business_name: "Example Test Studio",
    location: "Matsulu"
  });
  assert.equal(created.ok, true);
  const candidate = pipeline.addCandidate(created.session, {
    fixture: true,
    candidate_id: "candidate-report-001",
    display_name: "Example Test Studio",
    source_url: "https://example.com/studio",
    source_provider: "fixture-search"
  });
  assert.equal(candidate.ok, true);
  const confirmation = pipeline.confirmCandidate(candidate.session, "candidate-report-001", "confirm");
  assert.equal(confirmation.ok, true);
  return confirmation.session;
}

function add(session, input) {
  const result = pipeline.addEvidence(session, {
    fixture: true,
    candidate_id: "candidate-report-001",
    source_url: "https://example.com/evidence",
    ...input
  });
  assert.equal(result.ok, true, result.reason);
  return result.session;
}

test("report generator creates category findings and evidence-linked recommendations", () => {
  let session = confirmedSession();
  session = add(session, {
    evidence_id: "listing-1",
    claim: "Synthetic listing fixture has no contact telephone field.",
    classification: "OBSERVED",
    retrieval_status: "fixture_success",
    category: "discoverability",
    assessment: "opportunity_signal",
    finding_id: "discoverability-1"
  });
  session = add(session, {
    evidence_id: "listing-2",
    claim: "Synthetic test participant reports difficulty locating the telephone number.",
    classification: "SELF-REPORTED",
    category: "discoverability",
    assessment: "opportunity_signal",
    finding_id: "discoverability-1"
  });

  const result = generator.generateReport(session);
  assert.equal(result.ok, true);
  const finding = result.report.findings[0];
  assert.equal(finding.category, "discoverability");
  assert.equal(finding.finding_type, "opportunity_hypothesis");
  assert.deepEqual(finding.evidence.map((item) => item.classification), ["OBSERVED", "SELF-REPORTED"]);
  assert.equal(finding.confidence.label, "mixed");
  assert.equal(finding.confidence.independently_verified, false);
  assert.deepEqual(finding.recommendation.evidence_ids, ["listing-1", "listing-2"]);
  assert.deepEqual(finding.recommendation.supporting_evidence_ids, []);
  assert.equal(finding.recommendation.impact_estimate, "not_estimated");
  assert.match(finding.recommendation.action, /Audit and reconcile/);
  assert.equal(result.report.report_controls.opportunity_scoring, false);
  assert.equal(result.report.score, undefined);
});

test("inferences remain inferences and confidence explanation never promotes them to facts", () => {
  let session = confirmedSession();
  session = add(session, {
    evidence_id: "report-1",
    claim: "Synthetic visitor says the business receives enquiries by messaging.",
    classification: "SELF-REPORTED",
    category: "conversion",
    assessment: "context"
  });
  session = add(session, {
    evidence_id: "inference-1",
    claim: "Messaging may be an important enquiry route.",
    classification: "INFERRED",
    supporting_evidence_ids: ["report-1"],
    category: "conversion",
    assessment: "opportunity_signal"
  });
  const result = generator.generateReport(session);
  assert.equal(result.ok, true);
  const finding = result.report.findings.find((item) =>
    item.evidence.some((record) => record.evidence_id === "inference-1")
  );
  assert.ok(finding);
  assert.equal(finding.evidence[0].classification, "INFERRED");
  assert.equal(finding.confidence.label, "limited");
  assert.match(finding.confidence.explanation, /inference/);
  assert.match(result.report.limitations.join(" "), /never promoted to observed facts/);
});

test("unclassified evidence remains visible but does not produce a category recommendation", () => {
  const session = add(confirmedSession(), {
    evidence_id: "unclassified-1",
    claim: "Synthetic note awaiting review.",
    classification: "UNVERIFIED"
  });
  const result = generator.generateReport(session);
  assert.equal(result.ok, true);
  assert.equal(result.report.findings[0].category, "unclassified");
  assert.equal(result.report.findings[0].finding_type, "unclassified_evidence");
  assert.equal(result.report.findings[0].recommendation, null);
  assert.equal(result.report.findings[0].confidence.label, "insufficient");
});

test("unverified opportunity signals produce validation-first guidance", () => {
  const session = add(confirmedSession(), {
    evidence_id: "unverified-opp-1",
    claim: "Synthetic unverified note suggests a possible operations bottleneck.",
    classification: "UNVERIFIED",
    category: "operations",
    assessment: "opportunity_signal"
  });
  const result = generator.generateReport(session);
  assert.equal(result.ok, true);
  assert.equal(result.report.findings[0].recommendation.mode, "validate_first");
  assert.equal(result.report.findings[0].recommendation.impact_estimate, "not_estimated");
});

test("category-specific annotation must be complete and valid at evidence intake", () => {
  const base = confirmedSession();
  assert.equal(pipeline.addEvidence(base, {
    fixture: true, evidence_id: "bad-1", candidate_id: "candidate-report-001",
    source_url: "https://example.com", claim: "Bad annotation", classification: "SELF-REPORTED",
    category: "made_up_category", assessment: "opportunity_signal"
  }).state, "invalid_report_annotation");
  assert.equal(pipeline.addEvidence(base, {
    fixture: true, evidence_id: "bad-2", candidate_id: "candidate-report-001",
    source_url: "https://example.com", claim: "Incomplete annotation", classification: "SELF-REPORTED",
    category: "conversion"
  }).state, "invalid_report_annotation");
});

test("incompatible metadata cannot be grouped into one finding", () => {
  let session = confirmedSession();
  session = add(session, {
    evidence_id: "group-1", claim: "Synthetic conversion signal.", classification: "SELF-REPORTED",
    category: "conversion", assessment: "opportunity_signal", finding_id: "shared"
  });
  session = add(session, {
    evidence_id: "group-2", claim: "Synthetic trust signal.", classification: "SELF-REPORTED",
    category: "trust_credibility", assessment: "opportunity_signal", finding_id: "shared"
  });
  const result = generator.generateReport(session);
  assert.equal(result.state, "conflicting_finding_group");
});

test("local manual findings reject colliding IDs with different exact reviewer labels", () => {
  const result = generator.generateReport(localManualSession([
    {
      evidence_id: "manual-group-a",
      claim: "A booking journey observation.",
      source_url: "https://example.com/booking",
      classification: "UNVERIFIED",
      assertion_basis: "unverified",
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "manual-group-collision",
      finding_label: "Booking journey"
    },
    {
      evidence_id: "manual-group-b",
      claim: "A distinct pricing observation.",
      source_url: "https://example.com/pricing",
      classification: "UNVERIFIED",
      assertion_basis: "unverified",
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "manual-group-collision",
      finding_label: "Pricing information"
    }
  ]));
  assert.equal(result.state, "conflicting_finding_group");
});

test("missing and cyclic evidence references block report generation", () => {
  let missing = confirmedSession();
  missing = add(missing, {
    evidence_id: "infer-missing", claim: "Synthetic inference.",
    classification: "INFERRED", supporting_evidence_ids: ["absent"]
  });
  assert.equal(generator.generateReport(missing).state, "missing_evidence_reference");

  let cyclic = confirmedSession();
  cyclic = add(cyclic, {
    evidence_id: "cycle-1", claim: "Synthetic inference one.",
    classification: "INFERRED", supporting_evidence_ids: ["cycle-2"]
  });
  cyclic = add(cyclic, {
    evidence_id: "cycle-2", claim: "Synthetic inference two.",
    classification: "INFERRED", supporting_evidence_ids: ["cycle-1"]
  });
  assert.equal(generator.generateReport(cyclic).state, "cyclic_evidence_reference");
});

test("a report cannot be generated for a rejected or unconfirmed candidate", () => {
  const created = pipeline.createSession({
    fixture: true, request_id: "synthetic-report-002",
    business_name: "Example", location: "Matsulu"
  });
  const candidate = pipeline.addCandidate(created.session, {
    fixture: true, candidate_id: "candidate-x", display_name: "Example",
    source_url: "https://example.com", source_provider: "fixture"
  });
  const rejected = pipeline.confirmCandidate(candidate.session, "candidate-x", "reject").session;
  assert.equal(generator.generateReport(rejected).state, "identity_not_confirmed");
});

test("synthetic reports independently enforce fixture provenance and reserved example sources", () => {
  const base = add(confirmedSession(), {
    evidence_id: "fixture-observation",
    claim: "Synthetic fixture contains a contact field.",
    classification: "OBSERVED",
    retrieval_status: "fixture_success"
  });

  const wrongProvenance = {
    ...base,
    evidence: base.evidence.map(item => ({ ...item, provenance: "visitor_entered" }))
  };
  assert.equal(generator.generateReport(wrongProvenance).state, "invalid_evidence");

  const externalSource = {
    ...base,
    evidence: base.evidence.map(item => ({ ...item, source_url: "https://real-business.example/contact" }))
  };
  assert.equal(generator.generateReport(externalSource).state, "invalid_evidence");

  const missingFixtureStatus = {
    ...base,
    evidence: base.evidence.map(item => ({ ...item, extraction_status: "not_applicable" }))
  };
  assert.equal(generator.generateReport(missingFixtureStatus).state, "invalid_evidence");

  const wrongCandidate = {
    ...base,
    candidates: base.candidates.map(item => ({ ...item, state: "awaiting_user_confirmation" }))
  };
  assert.equal(generator.generateReport(wrongCandidate).state, "invalid_confirmation");

  const wrongDecision = {
    ...base,
    confirmation: { ...base.confirmation, decision: "reject" }
  };
  assert.equal(generator.generateReport(wrongDecision).state, "invalid_confirmation");
});

test("report taxonomy includes all supported opportunity categories and no rankings", () => {
  assert.deepEqual(generator.CATEGORIES, [
    "discoverability", "conversion", "trust_credibility", "customer_experience",
    "accessibility", "operations", "revenue_partnerships"
  ]);
  const result = generator.generateReport(confirmedSession());
  assert.equal(result.ok, true);
  assert.equal(result.report.report_controls.ranking, false);
  assert.equal(result.report.report_controls.numerical_confidence, false);
  assert.equal(result.report.report_controls.commercial_impact_claims, false);
});


function localManualSession(evidence) {
  return {
    mode: "local_manual_review",
    request_id: "local-review-001",
    confirmation: {
      state: "confirmed_by_user",
      request_id: "local-review-001",
      decision: "confirm",
      candidate_id: "manual-candidate-1",
      identity_confirmation_id: "local-confirmation-1"
    },
    candidate: {
      request_id: "local-review-001",
      candidate_id: "manual-candidate-1",
      source_class: "user_supplied",
      source_provider: "visitor-submitted",
      source_url: "https://example.com/selected-business",
      display_name: "Example Test Studio",
      location_label: "Matsulu",
      supporting_signals: [{
        kind: "directory reference",
        value: "Candidate source listing",
        source_url: "https://example.com/directory-entry"
      }],
      retrieval_status: "not_attempted",
      candidate_state: "confirmed_by_user"
    },
    provider_execution_enabled: false,
    retrieval_execution_enabled: false,
    evidence: evidence.map((item) => ({
      request_id: "local-review-001",
      candidate_id: "manual-candidate-1",
      identity_confirmation_id: "local-confirmation-1",
      independently_verified: false,
      provenance: "visitor_entered",
      supporting_evidence_ids: [],
      ...item
    })),
    coverage: [
      { source_id: "discovery", state: "not_attempted" },
      { source_id: "retrieval", state: "not_attempted" }
    ]
  };
}

test("local manual reports require an explicit request-scoped confirmation with bounded identifiers", () => {
  const valid = localManualSession([{
    evidence_id: "manual-scope-1",
    claim: "Visitor-entered note for confirmation-scope testing.",
    source_url: "https://example.com/review",
    classification: "UNVERIFIED",
    assertion_basis: "unverified"
  }]);

  const mismatchedRequest = {
    ...valid,
    confirmation: { ...valid.confirmation, request_id: "another-request" }
  };
  assert.equal(generator.generateReport(mismatchedRequest).state, "invalid_confirmation");

  const missingDecision = {
    ...valid,
    confirmation: { ...valid.confirmation, decision: undefined }
  };
  assert.equal(generator.generateReport(missingDecision).state, "invalid_confirmation");

  const rejectedDecision = {
    ...valid,
    confirmation: { ...valid.confirmation, decision: "reject" }
  };
  assert.equal(generator.generateReport(rejectedDecision).state, "invalid_confirmation");

  const oversizedRequest = { ...valid, request_id: "r".repeat(121) };
  assert.equal(generator.generateReport(oversizedRequest).state, "invalid_session");

  const oversizedCandidate = {
    ...valid,
    confirmation: { ...valid.confirmation, candidate_id: "c".repeat(101) }
  };
  assert.equal(generator.generateReport(oversizedCandidate).state, "invalid_confirmation");

  const oversizedConfirmation = {
    ...valid,
    confirmation: { ...valid.confirmation, identity_confirmation_id: "i".repeat(161) }
  };
  assert.equal(generator.generateReport(oversizedConfirmation).state, "invalid_confirmation");
});

test("report generation independently bounds evidence fields before export", () => {
  const validSource = {
    evidence_id: "manual-source",
    claim: "A bounded source note.",
    source_url: "https://example.com/source",
    classification: "SELF-REPORTED",
    assertion_basis: "visitor_direct_observation"
  };
  const inference = {
    evidence_id: "manual-inference",
    claim: "A supported inference.",
    source_url: "https://example.com/inference",
    classification: "INFERRED",
    assertion_basis: "inference",
    supporting_evidence_ids: ["manual-source"],
  };

  const tooManyReferences = localManualSession([{
    ...inference,
    supporting_evidence_ids: Array.from({ length: 11 }, (_, index) => "evidence-" + index)
  }]);
  assert.equal(generator.generateReport(tooManyReferences).state, "invalid_evidence");

  const duplicateReferences = localManualSession([
    validSource,
    { ...inference, supporting_evidence_ids: ["manual-source", "manual-source"] }
  ]);
  assert.equal(generator.generateReport(duplicateReferences).state, "invalid_evidence");

  const oversizedReference = localManualSession([
    validSource,
    { ...inference, supporting_evidence_ids: ["e".repeat(101)] }
  ]);
  assert.equal(generator.generateReport(oversizedReference).state, "invalid_evidence");

  const oversizedEvidenceId = localManualSession([{
    ...validSource,
    evidence_id: "e".repeat(101)
  }]);
  assert.equal(generator.generateReport(oversizedEvidenceId).state, "invalid_evidence");

  const oversizedContext = localManualSession([{
    ...validSource,
    context: "c".repeat(801)
  }]);
  assert.equal(generator.generateReport(oversizedContext).state, "invalid_evidence");

  const invalidContextType = localManualSession([{
    ...validSource,
    context: { unexpected: "object" }
  }]);
  assert.equal(generator.generateReport(invalidContextType).state, "invalid_evidence");

  const oversizedFindingId = localManualSession([{
    ...validSource,
    finding_id: "f".repeat(101),
    category: "conversion",
    assessment: "context"
  }]);
  assert.equal(generator.generateReport(oversizedFindingId).state, "invalid_evidence");

  const oversizedFindingLabel = localManualSession([{
    ...validSource,
    finding_label: "l".repeat(81)
  }]);
  assert.equal(generator.generateReport(oversizedFindingLabel).state, "invalid_evidence");

  const invalidFindingLabelType = localManualSession([{
    ...validSource,
    finding_label: { label: "not a string" }
  }]);
  assert.equal(generator.generateReport(invalidFindingLabelType).state, "invalid_evidence");
});

test("local manual reports reject supporting evidence that appears later in the record", () => {
  const inference = {
    evidence_id: "manual-inference",
    claim: "A supported inference.",
    source_url: "https://example.com/inference",
    classification: "INFERRED",
    assertion_basis: "inference",
    supporting_evidence_ids: ["manual-source"]
  };
  const source = {
    evidence_id: "manual-source",
    claim: "A visitor-reported source note.",
    source_url: "https://example.com/source",
    classification: "SELF-REPORTED",
    assertion_basis: "visitor_direct_observation"
  };
  const forward = localManualSession([inference, source]);
  assert.equal(generator.generateReport(forward).state, "invalid_evidence_reference_order");

  const correctlyOrdered = localManualSession([source, inference]);
  assert.equal(generator.generateReport(correctlyOrdered).ok, true);
});

test("local reports preserve request-scoped candidate provenance separately from evidence sources", () => {
  const result = generator.generateReport(localManualSession([{
    evidence_id: "manual-source-1",
    claim: "Visitor reports a booking route on the selected page.",
    source_url: "https://example.com/evidence-page",
    classification: "SELF-REPORTED",
    assertion_basis: "visitor_direct_observation"
  }]));
  assert.equal(result.ok, true);
  assert.equal(result.report.subject.display_name, "Example Test Studio");
  assert.equal(result.report.subject.location_label, "Matsulu");
  assert.equal(result.report.schema_version, "1.2.0");
  assert.equal(result.report.subject.identity_status, "visitor_selected_not_independently_verified");
  assert.deepEqual(result.report.subject.supporting_signals, [{
    kind: "directory reference",
    value: "Candidate source listing",
    source_url: "https://example.com/directory-entry",
    verification_status: "not_independently_verified"
  }]);
  assert.deepEqual(result.report.subject.candidate_reference, {
    source_class: "user_supplied",
    source_provider: "visitor-submitted",
    source_url: "https://example.com/selected-business",
    retrieval_status: "not_attempted",
    verification_status: "not_independently_verified"
  });
  assert.equal(result.report.findings[0].evidence[0].source_url, "https://example.com/evidence-page");
  assert.equal(result.report.findings[0].evidence[0].provenance, "visitor_entered");
  assert.notEqual(
    result.report.subject.candidate_reference.source_url,
    result.report.findings[0].evidence[0].source_url
  );
});

test("local reports reject candidate provenance that does not match the confirmed review", () => {
  const valid = localManualSession([{
    evidence_id: "manual-scope-source",
    claim: "Visitor-entered source note.",
    source_url: "https://example.com/source",
    classification: "UNVERIFIED",
    assertion_basis: "unverified"
  }]);
  const cases = [
    { ...valid, candidate: { ...valid.candidate, request_id: "another-request" } },
    { ...valid, candidate: { ...valid.candidate, candidate_id: "another-candidate" } },
    { ...valid, candidate: { ...valid.candidate, candidate_state: "awaiting_user_confirmation" } },
    { ...valid, candidate: { ...valid.candidate, source_class: "unknown_source" } },
    { ...valid, candidate: { ...valid.candidate, source_url: "javascript:alert(1)" } },
    { ...valid, candidate: { ...valid.candidate, source_provider: "p".repeat(81) } },
    { ...valid, candidate: { ...valid.candidate, supporting_signals: Array.from({ length: 9 }, () => ({
      kind: "signal", value: "bounded", source_url: "https://example.com/signal"
    })) } }
  ];
  for (const session of cases) {
    assert.equal(generator.generateReport(session).state, "invalid_candidate_reference");
  }
});

test("recommendations expose direct evidence and linked supporting evidence separately", () => {
  const result = generator.generateReport(localManualSession([
    {
      evidence_id: "manual-source-note",
      claim: "The visitor says customers use messaging to enquire.",
      source_url: "https://example.com/contact",
      classification: "SELF-REPORTED",
      assertion_basis: "self_reported_statement"
    },
    {
      evidence_id: "manual-booking-inference",
      claim: "Messaging may be an important enquiry route.",
      source_url: "https://example.com/contact",
      classification: "INFERRED",
      assertion_basis: "inference",
      supporting_evidence_ids: ["manual-source-note"],
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "manual-group-booking-journey",
      finding_label: "Booking journey"
    }
  ]));
  assert.equal(result.ok, true);
  const finding = result.report.findings.find(item =>
    item.evidence.some(record => record.evidence_id === "manual-booking-inference")
  );
  assert.ok(finding);
  assert.deepEqual(finding.recommendation.evidence_ids, ["manual-booking-inference"]);
  assert.deepEqual(finding.recommendation.supporting_evidence_ids, ["manual-source-note"]);
  assert.deepEqual(
    finding.evidence.map(record => record.evidence_id),
    finding.recommendation.evidence_ids
  );
  assert.ok(result.report.findings.some(item =>
    item.evidence.some(record => record.evidence_id === "manual-source-note")
  ));
});

test("local manual reports preserve visitor-reported observations and explain their provenance", () => {
  const result = generator.generateReport(localManualSession([{
    evidence_id: "manual-1",
    claim: "Visitor says the page displayed a booking link.",
    source_url: "https://example.com/booking",
    classification: "SELF-REPORTED",
    assertion_basis: "visitor_direct_observation",
    category: "conversion",
    assessment: "opportunity_signal",
    finding_id: "booking",
    context: "Visitor entered this note after opening the source independently."
  }]));
  assert.equal(result.ok, true);
  assert.equal(result.report.mode, "local_manual_review");
  assert.equal(result.report.generated_from, "visitor_entered_local_evidence");
  assert.equal(result.report.findings[0].evidence[0].classification, "SELF-REPORTED");
  assert.equal(result.report.findings[0].evidence[0].assertion_basis, "visitor_direct_observation");
  assert.match(result.report.findings[0].confidence.explanation, /visitor reports personally observing/);
  assert.match(result.report.limitations.join(" "), /BOF did not search for, open, fetch or inspect/);
  assert.equal(result.report.findings[0].evidence[0].independently_verified, false);
});

test("local manual reports retain inference labels and supporting evidence references", () => {
  const result = generator.generateReport(localManualSession([
    {
      evidence_id: "manual-source",
      claim: "The visitor says messaging is used for enquiries.",
      source_url: "https://example.com/contact",
      classification: "SELF-REPORTED",
      assertion_basis: "self_reported_statement",
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "enquiry-route"
    },
    {
      evidence_id: "manual-inference",
      claim: "Messaging may be an important enquiry route.",
      source_url: "https://example.com/contact",
      classification: "INFERRED",
      assertion_basis: "inference",
      supporting_evidence_ids: ["manual-source"],
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "enquiry-route"
    }
  ]));
  assert.equal(result.ok, true);
  const finding = result.report.findings[0];
  assert.deepEqual(finding.evidence.map((item) => item.classification), ["SELF-REPORTED", "INFERRED"]);
  assert.deepEqual(finding.evidence[1].supporting_evidence_ids, ["manual-source"]);
  assert.match(finding.confidence.explanation, /inferred parts remain interpretations/);
  assert.equal(finding.recommendation.mode, "validate_then_pilot");
});

test("local manual mode rejects OBSERVED because it has not retrieved or independently checked a source", () => {
  const result = generator.generateReport(localManualSession([{
    evidence_id: "false-observation",
    claim: "Unverified visitor assertion.",
    source_url: "https://example.com",
    classification: "OBSERVED",
    assertion_basis: "visitor_direct_observation",
    supporting_evidence_ids: [],
    category: "discoverability",
    assessment: "opportunity_signal",
    finding_id: "discovery"
  }]));
  assert.equal(result.ok, false);
  assert.equal(result.state, "invalid_evidence");
});
