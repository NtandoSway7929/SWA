"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const core = require("../business-opportunity-finder/bof-manual-evidence.js");
const active = {
  request_id: "request-1",
  candidate_id: "candidate-1",
  identity_confirmation_id: "confirmation-1",
  candidate: {
    request_id: "request-1",
    candidate_id: "candidate-1",
    source_class: "user_supplied",
    source_provider: "visitor-submitted",
    source_url: "https://example.com/studio",
    display_name: "Example Studio",
    location_label: "Matsulu",
    supporting_signals: [],
    retrieval_status: "not_attempted",
    candidate_state: "confirmed_by_user"
  }
};
const input = {
  claim: "The website displays an appointment enquiry form.",
  source_url: "https://example.com/services",
  evidence_type: "visitor_observed",
  context: "Seen by the visitor on the supplied public page."
};

test("records a scoped visitor-reported observation without claiming independent verification", () => {
  const result = core.add(input, active, []);
  assert.equal(result.ok, true);
  assert.equal(result.note.request_id, "request-1");
  assert.equal(result.note.candidate_id, "candidate-1");
  assert.equal(result.note.identity_confirmation_id, "confirmation-1");
  assert.equal(result.note.classification, "SELF-REPORTED");
  assert.equal(result.note.assertion_basis, "visitor_direct_observation");
  assert.equal(result.note.provenance, "visitor_entered");
  assert.equal(result.note.independently_verified, false);
  assert.equal(result.note.verification_status, "not_independently_verified");
  assert.equal(Object.isFrozen(result.note), true);
});

test("requires a user-confirmed candidate and a local confirmation identifier", () => {
  const result = core.add(input, { ...active, candidate: { candidate_state: "awaiting_user_confirmation" } }, []);
  assert.equal(result.state, "identity_not_confirmed");
  assert.equal(core.add(input, { ...active, identity_confirmation_id: "" }, []).state, "identity_not_confirmed");
});

test("requires candidate source provenance to match the active review identity", () => {
  const mismatchedRequest = {
    ...active,
    candidate: { ...active.candidate, request_id: "another-request" }
  };
  assert.equal(core.add(input, mismatchedRequest, []).state, "invalid_candidate_reference");

  const mismatchedCandidate = {
    ...active,
    candidate: { ...active.candidate, candidate_id: "another-candidate" }
  };
  assert.equal(core.add(input, mismatchedCandidate, []).state, "invalid_candidate_reference");

  const unknownSourceClass = {
    ...active,
    candidate: { ...active.candidate, source_class: "unverified_scrape" }
  };
  assert.equal(core.add(input, unknownSourceClass, []).state, "invalid_candidate_reference");

  const unsafeCandidateUrl = {
    ...active,
    candidate: { ...active.candidate, source_url: "javascript:alert(1)" }
  };
  assert.equal(core.add(input, unsafeCandidateUrl, []).state, "invalid_candidate_reference");

  const oversizedProvider = {
    ...active,
    candidate: { ...active.candidate, source_provider: "p".repeat(81) }
  };
  assert.equal(core.add(input, oversizedProvider, []).state, "invalid_candidate_reference");

  const excessiveSignals = {
    ...active,
    candidate: {
      ...active.candidate,
      supporting_signals: Array.from({ length: 9 }, (_, index) => ({
        kind: "listing", value: "Signal " + index, source_url: "https://example.com/" + index
      }))
    }
  };
  assert.equal(core.add(input, excessiveSignals, []).state, "invalid_candidate_reference");
});

test("rejects invalid URLs, credentials, schemes and oversized claims", () => {
  assert.equal(core.add({ ...input, source_url: "javascript:alert(1)" }, active, []).ok, false);
  assert.equal(core.add({ ...input, source_url: "https://user:pass@example.com" }, active, []).ok, false);
  assert.equal(core.add({ ...input, claim: "x".repeat(241) }, active, []).ok, false);
});

test("rejects unknown evidence classifications and enforces the per-review cap", () => {
  assert.equal(core.add({ ...input, evidence_type: "verified" }, active, []).ok, false);
  assert.equal(core.add(input, active, Array.from({ length: 50 }, (_, i) => ({ evidence_id: String(i) }))).state, "limit_reached");
});

test("enforces the source URL length limit in the core validation layer", () => {
  const tooLong = "https://example.com/" + "a".repeat(2048);
  assert.equal(core.add({ ...input, source_url: tooLong }, active, []).state, "invalid_source");
  assert.equal(core.MAX_SOURCE_URL_LENGTH, 2048);
});

test("rejects malformed, excessive, duplicate and unknown supporting evidence references", () => {
  const earlier = core.add(input, active, []).note;
  assert.equal(core.add({ ...input, supporting_evidence_ids: "not-an-array" }, active, [earlier]).state, "invalid_evidence_reference");
  assert.equal(core.add({ ...input, supporting_evidence_ids: [null] }, active, [earlier]).state, "invalid_evidence_reference");
  assert.equal(core.add({ ...input, supporting_evidence_ids: ["x".repeat(101)] }, active, [earlier]).state, "invalid_evidence_reference");
  assert.equal(core.add({
    ...input, supporting_evidence_ids: Array.from({ length: 11 }, (_, i) => "manual-evidence-" + i)
  }, active, [earlier]).state, "limit_reached");
  assert.equal(core.add({
    ...input, supporting_evidence_ids: [earlier.evidence_id, earlier.evidence_id]
  }, active, [earlier]).state, "duplicate_evidence_reference");
  assert.equal(core.add({ ...input, extra_private_field: "not allowed" }, active, []).state, "invalid_input");
});

test("rejects earlier evidence notes from a different request, candidate or confirmation", () => {
  const earlier = core.add(input, active, []).note;
  assert.equal(core.add(input, active, [earlier]).ok, true);

  assert.equal(core.add(input, active, [
    { ...earlier, request_id: "another-request" }
  ]).state, "invalid_existing_evidence");
  assert.equal(core.add(input, active, [
    { ...earlier, candidate_id: "another-candidate" }
  ]).state, "invalid_existing_evidence");
  assert.equal(core.add(input, active, [
    { ...earlier, identity_confirmation_id: "another-confirmation" }
  ]).state, "invalid_existing_evidence");
  assert.equal(core.add(input, active, [earlier, earlier]).state, "invalid_existing_evidence");

  assert.equal(core.add({
    ...input,
    evidence_type: "inferred",
    supporting_evidence_ids: [earlier.evidence_id]
  }, active, [{ ...earlier, candidate_id: "another-candidate" }]).state, "invalid_existing_evidence");
});

test("rejects oversized active review identifiers instead of copying them into evidence notes", () => {
  assert.equal(core.add(input, { ...active, request_id: "r".repeat(121) }, []).state, "identity_not_confirmed");
  assert.equal(core.add(input, { ...active, candidate_id: "c".repeat(101) }, []).state, "identity_not_confirmed");
  assert.equal(core.add(input, { ...active, identity_confirmation_id: "i".repeat(161) }, []).state, "identity_not_confirmed");
});

test("requires category and assessment together and accepts only supported annotations", () => {
  assert.equal(core.add({ ...input, category: "conversion" }, active, []).state, "incomplete_annotation");
  assert.equal(core.add({ ...input, assessment: "opportunity_signal" }, active, []).state, "incomplete_annotation");
  assert.equal(core.add({ ...input, category: "other", assessment: "opportunity_signal" }, active, []).state, "invalid_category");
  const result = core.add({ ...input, category: "conversion", assessment: "opportunity_signal" }, active, []);
  assert.equal(result.ok, true);
  assert.equal(result.note.category, "conversion");
  assert.equal(result.note.assessment, "opportunity_signal");
});

test("inferences require references to earlier evidence notes", () => {
  assert.equal(core.add({ ...input, evidence_type: "inferred" }, active, []).state, "inference_requires_support");
  const earlier = core.add(input, active, []).note;
  const inference = core.add({
    ...input,
    evidence_type: "inferred",
    supporting_evidence_ids: [earlier.evidence_id]
  }, active, [earlier]);
  assert.equal(inference.ok, true);
  assert.equal(inference.note.classification, "INFERRED");
  assert.deepEqual(inference.note.supporting_evidence_ids, [earlier.evidence_id]);
  assert.equal(core.add({
    ...input, evidence_type: "inferred", supporting_evidence_ids: ["missing-id"]
  }, active, [earlier]).state, "missing_evidence_reference");
});

test("group labels create stable group identifiers while unlabelled notes remain separate", () => {
  const first = core.add({ ...input, finding_label: "Booking friction" }, active, []);
  const second = core.add({ ...input, claim: "Customers ask for help booking.", finding_label: "Booking friction" }, active, [first.note]);
  const separate = core.add({ ...input, claim: "Different issue" }, active, [first.note, second.note]);
  assert.equal(first.note.finding_id, second.note.finding_id);
  assert.notEqual(first.note.finding_id, separate.note.finding_id);
});

test("finding group IDs distinguish labels with colliding slugs or truncated prefixes", () => {
  const longPrefix = "a".repeat(64);
  const firstLabel = longPrefix + " First issue";
  const secondLabel = longPrefix + " Second issue";
  const first = core.add({ ...input, finding_label: firstLabel }, active, []);
  const second = core.add({ ...input, finding_label: secondLabel }, active, [first.note]);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.notEqual(first.note.finding_id, second.note.finding_id);

  const punctuationOne = core.add({ ...input, finding_label: "Booking & journey" }, active, []);
  const punctuationTwo = core.add({ ...input, finding_label: "Booking journey" }, active, [punctuationOne.note]);
  assert.equal(punctuationOne.ok, true);
  assert.equal(punctuationTwo.ok, true);
  assert.notEqual(punctuationOne.note.finding_id, punctuationTwo.note.finding_id);

  const sameLabel = core.add({ ...input, finding_label: "Booking journey" }, active, [punctuationTwo.note]);
  assert.equal(sameLabel.ok, true);
  assert.equal(sameLabel.note.finding_id, punctuationTwo.note.finding_id);
});

test("does not mutate the supplied note collection or collide with existing scoped identifiers", () => {
  const existing = [];
  const first = core.add(input, active, existing);
  assert.equal(first.ok, true);
  assert.equal(existing.length, 0);
  const result = core.add(input, active, [
    { ...first.note, evidence_id: "manual-evidence-2" }
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.note.evidence_id, "manual-evidence-3");
});
