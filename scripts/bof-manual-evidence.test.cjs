"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const core = require("../business-opportunity-finder/bof-manual-evidence.js");
const active = { request_id: "request-1", candidate_id: "candidate-1", candidate: { candidate_state: "confirmed_by_user" } };
const input = { claim: "The website displays an appointment enquiry form.", source_url: "https://example.com/services", evidence_type: "visitor_observed", context: "Seen by the visitor on the supplied public page." };

test("records a scoped manual note without claiming independent verification", () => {
  const result = core.add(input, active, []);
  assert.equal(result.ok, true);
  assert.equal(result.note.request_id, "request-1");
  assert.equal(result.note.candidate_id, "candidate-1");
  assert.equal(result.note.provenance, "visitor_entered");
  assert.equal(result.note.verification_status, "not_independently_verified");
  assert.equal(Object.isFrozen(result.note), true);
});

test("requires a user-confirmed candidate", () => {
  const result = core.add(input, { ...active, candidate: { candidate_state: "awaiting_user_confirmation" } }, []);
  assert.equal(result.state, "identity_not_confirmed");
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

test("does not mutate the supplied note collection", () => {
  const existing = [];
  core.add(input, active, existing);
  assert.equal(existing.length, 0);
});


test("does not reuse evidence identifiers after a note has been removed", () => {
  const existing = [{ evidence_id: "manual-evidence-2" }];
  const result = core.add(input, active, existing);
  assert.equal(result.ok, true);
  assert.equal(result.note.evidence_id, "manual-evidence-3");
});
