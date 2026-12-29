"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const pipeline = require("../business-opportunity-finder/bof-synthetic-pipeline.js");

function baseSession() {
  const result = pipeline.createSession({
    fixture: true,
    request_id: "synthetic-request-001",
    business_name: "Example Test Cafe",
    location: "Matsulu"
  });
  assert.equal(result.ok, true);
  return result.session;
}

function withCandidate(session) {
  const result = pipeline.addCandidate(session, {
    fixture: true,
    candidate_id: "candidate-001",
    display_name: "Example Test Cafe",
    location_label: "Matsulu",
    source_url: "https://example.com/business",
    source_provider: "fixture-search"
  });
  assert.equal(result.ok, true);
  return result.session;
}

function confirmedSession() {
  const session = withCandidate(baseSession());
  const result = pipeline.confirmCandidate(session, "candidate-001", "confirm");
  assert.equal(result.ok, true);
  return result.session;
}

test("only explicitly marked synthetic sessions can be created", () => {
  assert.equal(pipeline.createSession({ request_id: "real-request", business_name: "Real Ltd", location: "Cape Town" }).state, "synthetic_fixture_required");
  assert.equal(pipeline.createSession({ fixture: true, request_id: "real-request", business_name: "Real Ltd", location: "Cape Town" }).state, "synthetic_fixture_required");
  assert.equal(baseSession().provider_execution_enabled, false);
  assert.equal(baseSession().retrieval_execution_enabled, false);
});

test("candidate intake accepts reserved example domains only and records provenance", () => {
  const session = baseSession();
  assert.equal(pipeline.addCandidate(session, {
    fixture: true, candidate_id: "c1", display_name: "Example",
    source_url: "https://example.com", source_provider: "fixture"
  }).ok, true);
  for (const url of ["https://google.com", "http://127.0.0.1", "file:///etc/passwd", "https://user:pass@example.com"]) {
    assert.equal(pipeline.addCandidate(session, {
      fixture: true, candidate_id: "bad-" + url, display_name: "Bad",
      source_url: url, source_provider: "fixture"
    }).ok, false, url);
  }
});

test("unmarked candidate input, duplicate candidates and candidate overflow are rejected", () => {
  const session = baseSession();
  assert.equal(pipeline.addCandidate(session, {
    candidate_id: "c1", display_name: "Example", source_url: "https://example.com", source_provider: "fixture"
  }).state, "synthetic_fixture_required");
  let current = session;
  for (let i = 0; i < 20; i += 1) {
    const result = pipeline.addCandidate(current, {
      fixture: true, candidate_id: "c" + i, display_name: "Example " + i,
      source_url: "https://example.com/" + i, source_provider: "fixture"
    });
    assert.equal(result.ok, true);
    current = result.session;
  }
  assert.equal(pipeline.addCandidate(current, {
    fixture: true, candidate_id: "overflow", display_name: "Overflow",
    source_url: "https://example.org", source_provider: "fixture"
  }).state, "limit_reached");
});

test("identity confirmation is request-scoped, explicit and single-use", () => {
  const session = withCandidate(baseSession());
  assert.equal(pipeline.confirmCandidate(session, "missing", "confirm").state, "candidate_unavailable");
  assert.equal(pipeline.confirmCandidate(session, "candidate-001", "maybe").state, "invalid_decision");
  const confirmed = pipeline.confirmCandidate(session, "candidate-001", "confirm");
  assert.equal(confirmed.session.confirmation.state, "confirmed_by_user");
  assert.equal(confirmed.session.confirmation.verification_limit.includes("not proof"), true);
  assert.equal(pipeline.confirmCandidate(confirmed.session, "candidate-001", "reject").state, "already_decided");
});

test("rejected candidate cannot generate a report or accept evidence", () => {
  const session = withCandidate(baseSession());
  const rejected = pipeline.confirmCandidate(session, "candidate-001", "reject").session;
  assert.equal(pipeline.addEvidence(rejected, { fixture: true }).state, "identity_not_confirmed");
  assert.equal(pipeline.buildReport(rejected).state, "identity_not_confirmed");
});

test("evidence requires confirmed identity and synthetic fixture provenance", () => {
  const session = confirmedSession();
  assert.equal(pipeline.addEvidence(session, { claim: "Real page content" }).state, "synthetic_fixture_required");
  assert.equal(pipeline.addEvidence(session, {
    fixture: true, evidence_id: "e1", candidate_id: "other", claim: "Wrong subject",
    classification: "SELF-REPORTED", source_url: "https://example.com"
  }).state, "invalid_evidence");
});

test("OBSERVED evidence requires successful fixture retrieval and never claims independent verification", () => {
  const session = confirmedSession();
  const denied = pipeline.addEvidence(session, {
    fixture: true, evidence_id: "e1", candidate_id: "candidate-001",
    claim: "Synthetic page displays a contact link", classification: "OBSERVED",
    source_url: "https://example.com", retrieval_status: "not_attempted"
  });
  assert.equal(denied.state, "observed_requires_accessible_fixture");
  const accepted = pipeline.addEvidence(session, {
    fixture: true, evidence_id: "e1", candidate_id: "candidate-001",
    claim: "Synthetic fixture represents a visible contact link", classification: "OBSERVED",
    source_url: "https://example.com", retrieval_status: "fixture_success"
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.session.evidence[0].independently_verified, false);
});

test("inferences require supporting evidence IDs and cannot refer to missing evidence", () => {
  const session = confirmedSession();
  assert.equal(pipeline.addEvidence(session, {
    fixture: true, evidence_id: "inference-1", candidate_id: "candidate-001",
    claim: "Synthetic inference", classification: "INFERRED",
    source_url: "https://example.com"
  }).state, "inference_requires_support");
  const first = pipeline.addEvidence(session, {
    fixture: true, evidence_id: "source-1", candidate_id: "candidate-001",
    claim: "Synthetic visitor supplied a stated opening time", classification: "SELF-REPORTED",
    source_url: "https://example.com"
  }).session;
  const second = pipeline.addEvidence(first, {
    fixture: true, evidence_id: "inference-1", candidate_id: "candidate-001",
    claim: "Synthetic inference based on source-1", classification: "INFERRED",
    source_url: "https://example.org", supporting_evidence_ids: ["missing-id"]
  }).session;
  assert.equal(pipeline.buildReport(second).state, "missing_inference_support");
});

test("evidence support graphs reject self-references and cyclic inference chains", () => {
  const session = confirmedSession();
  const selfReference = pipeline.addEvidence(session, {
    fixture: true, evidence_id: "self-reference", candidate_id: "candidate-001",
    claim: "Synthetic inference that refers to itself", classification: "INFERRED",
    source_url: "https://example.com", supporting_evidence_ids: ["self-reference"]
  });
  assert.equal(selfReference.ok, true);
  assert.equal(pipeline.buildReport(selfReference.session).state, "cyclic_evidence_reference");

  const first = pipeline.addEvidence(session, {
    fixture: true, evidence_id: "inference-a", candidate_id: "candidate-001",
    claim: "First synthetic inference", classification: "INFERRED",
    source_url: "https://example.com", supporting_evidence_ids: ["inference-b"]
  });
  assert.equal(first.ok, true);
  const second = pipeline.addEvidence(first.session, {
    fixture: true, evidence_id: "inference-b", candidate_id: "candidate-001",
    claim: "Second synthetic inference", classification: "INFERRED",
    source_url: "https://example.org", supporting_evidence_ids: ["inference-a"]
  });
  assert.equal(second.ok, true);
  assert.equal(pipeline.buildReport(second.session).state, "cyclic_evidence_reference");
});

test("coverage preserves distinct success, failure and not-attempted states", () => {
  const session = confirmedSession();
  const result = pipeline.setCoverage(session, [
    { fixture: true, source_id: "a", state: "success" },
    { fixture: true, source_id: "b", state: "blocked" },
    { fixture: true, source_id: "c", state: "timeout" },
    { fixture: true, source_id: "d", state: "not_attempted" }
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.session.coverage.length, 4);
  assert.equal(pipeline.setCoverage(session, [{ fixture: true, source_id: "x", state: "unknown" }]).state, "invalid_coverage");
});

test("report is evidence-linked, request-scoped, unscored and clearly synthetic", () => {
  const session = confirmedSession();
  const withEvidence = pipeline.addEvidence(session, {
    fixture: true, evidence_id: "source-1", candidate_id: "candidate-001",
    claim: "Synthetic visitor reported that a website exists", classification: "SELF-REPORTED",
    source_url: "https://example.com"
  }).session;
  const withCoverage = pipeline.setCoverage(withEvidence, [
    { fixture: true, source_id: "search", state: "not_attempted", note: "No provider was called." },
    { fixture: true, source_id: "page", state: "not_attempted", note: "No page was retrieved." }
  ]).session;
  const result = pipeline.buildReport(withCoverage);
  assert.equal(result.ok, true);
  assert.equal(result.report.mode, "synthetic_fixture_only");
  assert.equal(result.report.claims[0].classification, "SELF-REPORTED");
  assert.equal(result.report.coverage_counts.not_attempted, 2);
  assert.equal(result.report.provider_execution_enabled, false);
  assert.equal(result.report.retrieval_execution_enabled, false);
  assert.equal(result.report.score, undefined);
  assert.match(result.report.limitations.join(" "), /No search provider or public page was contacted/);
});

test("module contains no network, browser storage, filesystem or database execution APIs", () => {
  const source = fs.readFileSync(require.resolve("../business-opportunity-finder/bof-synthetic-pipeline.js"), "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie|require\(["'](?:fs|http|https|net|tls|child_process|pg|@supabase)/);
  assert.match(source, /RESERVED_HOSTS/);
  assert.match(source, /synthetic_fixture_only/);
});
