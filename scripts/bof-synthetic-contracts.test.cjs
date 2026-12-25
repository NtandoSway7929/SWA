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
  assert.equal(contracts.validateConfirmation(fixture.confirmation, fixture.candidate).ok, true);
  for (const item of fixture.evidence) {
    assert.equal(contracts.validateEvidence(item, fixture.candidate, fixture.confirmation).ok, true);
  }
  assert.equal(contracts.validateReport(fixture.report, fixture.candidate, fixture.confirmation, fixture.evidence).ok, true);
});

test("discovery contract rejects unnecessary personal and sensitive fields", () => {
  for (const key of ["email", "phone", "visitor_id", "ip_address", "password", "payment_details", "evidence_notes", "precise_location"]) {
    const request = { ...fixture.request, [key]: "must-not-be-sent" };
    assert.equal(contracts.validateDiscoveryRequest(request).ok, false, key);
  }
});

test("candidate contract rejects live provider provenance and retrieval states", () => {
  assert.equal(contracts.validateCandidate({ ...fixture.candidate, source_provider: "searxng" }, fixture.request.request_id).ok, false);
  assert.equal(contracts.validateCandidate({ ...fixture.candidate, retrieval_status: "complete" }, fixture.request.request_id).ok, false);
  assert.equal(contracts.validateCandidate({ ...fixture.candidate, candidate_state: "confirmed_by_user" }, fixture.request.request_id).ok, false);
});

test("candidate contract rejects unsafe URL schemes and credential-bearing URLs", () => {
  for (const source_url of ["javascript:alert(1)", "file:///etc/passwd", "https://user:pass@example.com/path"]) {
    assert.equal(contracts.validateCandidate({ ...fixture.candidate, source_url }, fixture.request.request_id).ok, false, source_url);
  }
});

test("confirmation is a human decision and never starts retrieval", () => {
  assert.equal(contracts.validateConfirmation({ ...fixture.confirmation, decision: "auto_confirm" }, fixture.candidate).ok, false);
  assert.equal(contracts.validateConfirmation({ ...fixture.confirmation, retrieval_status: "queued" }, fixture.candidate).ok, false);
  assert.equal(contracts.validateConfirmation({ ...fixture.confirmation, candidate_id: "different-candidate" }, fixture.candidate).ok, false);
});

test("evidence remains visitor-entered and explicitly unverified", () => {
  assert.equal(contracts.validateEvidence({ ...fixture.evidence[0], verification_status: "verified" }, fixture.candidate, fixture.confirmation).ok, false);
  assert.equal(contracts.validateEvidence({ ...fixture.evidence[0], provenance: "crawler" }, fixture.candidate, fixture.confirmation).ok, false);
  const rejected = { ...fixture.confirmation, decision: "reject", candidate_state: "rejected_by_user" };
  assert.equal(contracts.validateEvidence(fixture.evidence[0], fixture.candidate, rejected).ok, false);
});

test("report claims must cite known evidence and remain synthetic-only", () => {
  assert.equal(contracts.validateReport({ ...fixture.report, claims: [{ ...fixture.report.claims[0], evidence_ids: ["missing"] }] }, fixture.candidate, fixture.confirmation, fixture.evidence).ok, false);
  assert.equal(contracts.validateReport({ ...fixture.report, provider_execution: true }, fixture.candidate, fixture.confirmation, fixture.evidence).ok, false);
  assert.equal(contracts.validateReport({ ...fixture.report, processing_mode: "live" }, fixture.candidate, fixture.confirmation, fixture.evidence).ok, false);
});

test("contract limits are explicit and bounded", () => {
  assert.equal(contracts.MAX_CANDIDATES, 20);
  assert.equal(contracts.MAX_EVIDENCE, 50);
  assert.equal(contracts.MAX_REPORT_CLAIMS, 40);
});
