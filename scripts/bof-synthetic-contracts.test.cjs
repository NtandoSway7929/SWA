"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const contracts = require("../business-opportunity-finder/bof-contracts.js");
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/bof-synthetic-contracts.json"), "utf8"));

test("synthetic fixture satisfies every BOF hand-off contract", () => {
  assert.equal(contracts.validateDiscoveryRequest(fixture.request).ok, true);
  assert.equal(contracts.validateCandidate(fixture.candidate, fixture.request.request_id).ok, true);
  assert.equal(
    contracts.validateCandidateCollection([fixture.candidate], fixture.request.request_id).ok,
    true
  );
  assert.equal(contracts.validateConfirmation(fixture.confirmation, fixture.candidate).ok, true);
  for (const item of fixture.evidence) {
    assert.equal(contracts.validateEvidence(item, fixture.candidate, fixture.confirmation).ok, true);
  }
  assert.equal(
    contracts.validateReport(fixture.report, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    true
  );
});

test("discovery contract rejects personal, sensitive and unknown fields", () => {
  for (const key of [
    "email", "phone", "visitor_id", "ip_address", "password",
    "payment_details", "evidence_notes", "precise_location", "unreviewed_metadata"
  ]) {
    const request = { ...fixture.request, [key]: "must-not-be-sent" };
    assert.equal(contracts.validateDiscoveryRequest(request).ok, false, key);
  }
});

test("request timestamps and public URL identifiers use bounded syntax", () => {
  assert.equal(
    contracts.validateDiscoveryRequest({ ...fixture.request, requested_at: "not-a-date" }).ok,
    false
  );
  assert.equal(
    contracts.validateDiscoveryRequest({
      ...fixture.request,
      identifier_type: "public_url",
      business_identifier: "javascript:alert(1)"
    }).ok,
    false
  );
  assert.equal(
    contracts.validateDiscoveryRequest({
      ...fixture.request,
      identifier_type: "public_url",
      business_identifier: "https://example.com/business"
    }).ok,
    true
  );
});

test("candidate collection enforces its limit and unique candidate IDs", () => {
  const tooMany = Array.from({ length: contracts.MAX_CANDIDATES + 1 }, (_, index) => ({
    ...fixture.candidate,
    candidate_id: "synthetic-candidate-" + index
  }));
  assert.equal(
    contracts.validateCandidateCollection(tooMany, fixture.request.request_id).ok,
    false
  );
  assert.equal(
    contracts.validateCandidateCollection(
      [fixture.candidate, fixture.candidate],
      fixture.request.request_id
    ).ok,
    false
  );
  assert.equal(contracts.validateCandidateCollection([], fixture.request.request_id).ok, true);
});

test("candidate contract rejects live provenance, retrieval, unknown fields and unsafe URL syntax", () => {
  assert.equal(
    contracts.validateCandidate({ ...fixture.candidate, source_provider: "searxng" }, fixture.request.request_id).ok,
    false
  );
  assert.equal(
    contracts.validateCandidate({ ...fixture.candidate, retrieval_status: "complete" }, fixture.request.request_id).ok,
    false
  );
  assert.equal(
    contracts.validateCandidate({ ...fixture.candidate, candidate_state: "confirmed_by_user" }, fixture.request.request_id).ok,
    false
  );
  assert.equal(
    contracts.validateCandidate({ ...fixture.candidate, hidden_metadata: true }, fixture.request.request_id).ok,
    false
  );
  for (const source_url of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://user:pass@example.com/path"
  ]) {
    assert.equal(
      contracts.validateCandidate({ ...fixture.candidate, source_url }, fixture.request.request_id).ok,
      false,
      source_url
    );
  }
});

test("confirmation is human-controlled and never starts retrieval for either decision", () => {
  assert.equal(
    contracts.validateConfirmation({ ...fixture.confirmation, decision: "auto_confirm" }, fixture.candidate).ok,
    false
  );
  assert.equal(
    contracts.validateConfirmation({ ...fixture.confirmation, retrieval_status: "queued" }, fixture.candidate).ok,
    false
  );
  const rejected = {
    ...fixture.confirmation,
    decision: "reject",
    candidate_state: "rejected_by_user"
  };
  assert.equal(contracts.validateConfirmation(rejected, fixture.candidate).ok, true);
  assert.equal(
    contracts.validateConfirmation({ ...rejected, retrieval_status: "queued" }, fixture.candidate).ok,
    false
  );
  assert.equal(
    contracts.validateConfirmation({ ...fixture.confirmation, candidate_id: "different-candidate" }, fixture.candidate).ok,
    false
  );
});

test("evidence requires a valid confirmed candidate and remains unverified", () => {
  assert.equal(
    contracts.validateEvidence(
      { ...fixture.evidence[0], verification_status: "verified" },
      fixture.candidate,
      fixture.confirmation
    ).ok,
    false
  );
  assert.equal(
    contracts.validateEvidence(
      { ...fixture.evidence[0], provenance: "crawler" },
      fixture.candidate,
      fixture.confirmation
    ).ok,
    false
  );
  const rejected = {
    ...fixture.confirmation,
    decision: "reject",
    candidate_state: "rejected_by_user"
  };
  assert.equal(contracts.validateEvidence(fixture.evidence[0], fixture.candidate, rejected).ok, false);
  const queued = { ...fixture.confirmation, retrieval_status: "queued" };
  assert.equal(contracts.validateEvidence(fixture.evidence[0], fixture.candidate, queued).ok, false);
});

test("report claims cite valid, unique evidence and remain synthetic-only", () => {
  const unknown = {
    ...fixture.report,
    claims: [{ ...fixture.report.claims[0], evidence_ids: ["missing"] }]
  };
  assert.equal(
    contracts.validateReport(unknown, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );
  const providerExecution = { ...fixture.report, provider_execution: true };
  assert.equal(
    contracts.validateReport(providerExecution, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );
  const liveMode = { ...fixture.report, processing_mode: "live" };
  assert.equal(
    contracts.validateReport(liveMode, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );
  const malformedEvidence = [{ ...fixture.evidence[0], verification_status: "verified" }];
  assert.equal(
    contracts.validateReport(fixture.report, fixture.candidate, fixture.confirmation, malformedEvidence).ok,
    false
  );
  const duplicateEvidence = [fixture.evidence[0], fixture.evidence[0]];
  assert.equal(
    contracts.validateReport(fixture.report, fixture.candidate, fixture.confirmation, duplicateEvidence).ok,
    false
  );
  const duplicateClaimIds = {
    ...fixture.report,
    claims: [{ ...fixture.report.claims[0], evidence_ids: ["synthetic-evidence-001", "synthetic-evidence-001"] }]
  };
  assert.equal(
    contracts.validateReport(duplicateClaimIds, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );
});

test("contract limits are explicit and enforced", () => {
  assert.equal(contracts.MAX_CANDIDATES, 20);
  assert.equal(contracts.MAX_SUPPORTING_SIGNALS, 8);
  assert.equal(contracts.MAX_EVIDENCE, 50);
  assert.equal(contracts.MAX_REPORT_CLAIMS, 40);
  assert.equal(contracts.MAX_CLAIM_EVIDENCE_IDS, 10);

  const signal = fixture.candidate.supporting_signals[0];
  assert.equal(
    contracts.validateCandidate({
      ...fixture.candidate,
      supporting_signals: Array.from({ length: 9 }, () => signal)
    }, fixture.request.request_id).ok,
    false
  );

  const tooManyEvidence = Array.from({ length: 51 }, (_, index) => ({
    ...fixture.evidence[0],
    evidence_id: "evidence-" + index
  }));
  assert.equal(
    contracts.validateReport(fixture.report, fixture.candidate, fixture.confirmation, tooManyEvidence).ok,
    false
  );

  const tooManyClaims = Array.from({ length: 41 }, (_, index) => ({
    statement: "Synthetic claim " + index,
    confidence: "low",
    evidence_ids: ["synthetic-evidence-001"]
  }));
  assert.equal(
    contracts.validateReport({
      ...fixture.report,
      claims: tooManyClaims
    }, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );

  const tooManyEvidenceIds = {
    ...fixture.report,
    claims: [{
      ...fixture.report.claims[0],
      evidence_ids: Array.from({ length: 11 }, (_, index) => "evidence-" + index)
    }]
  };
  assert.equal(
    contracts.validateReport(tooManyEvidenceIds, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );
  assert.equal(
    contracts.validateReport({ ...fixture.report, claims: [] }, fixture.candidate, fixture.confirmation, fixture.evidence).ok,
    false
  );
  assert.equal(
    contracts.validateReport(fixture.report, fixture.candidate, fixture.confirmation, []).ok,
    false
  );
});
