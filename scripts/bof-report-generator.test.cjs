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
