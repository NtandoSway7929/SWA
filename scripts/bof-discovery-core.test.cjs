"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const core = require("../business-opportunity-finder/bof-discovery-core.js");

const requestId = "synthetic-request-1";
const provenance = { request_id: requestId, source_class: "search_index", source_provider: "synthetic-test" };
const rawCandidate = {
  candidate_id: "candidate-1", display_name: "Example Cafe",
  location_label: "Johannesburg", source_url: "https://example.com",
  supporting_signals: []
};

test("validates a business name and location without performing discovery", () => {
  const result = core.validateIntake({ identifier: " The Example Cafe ", location: " Johannesburg " });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {
    identifier: "The Example Cafe", location: "Johannesburg", identifier_type: "business_name"
  });
});

test("accepts HTTP(S) URLs and rejects unsupported schemes or embedded credentials", () => {
  assert.equal(core.validateIntake({ identifier: "https://example.com", location: "Johannesburg" }).ok, true);
  assert.equal(core.validateIntake({ identifier: "javascript:alert(1)", location: "Johannesburg" }).ok, false);
  assert.equal(core.validateIntake({ identifier: "https://user:pass@example.com", location: "Johannesburg" }).ok, false);
});

test("requires both intake fields and rejects overlong values rather than truncating identity", () => {
  assert.equal(core.validateIntake({ identifier: "Cafe", location: "" }).state, "invalid_input");
  assert.equal(core.validateIntake({ identifier: "x".repeat(501), location: "Johannesburg" }).ok, false);
  assert.equal(core.validateIntake({ identifier: "Cafe", location: "y".repeat(161) }).ok, false);
});

test("normalises candidate provenance and leaves retrieval explicitly unattempted", () => {
  const result = core.normaliseCandidate(rawCandidate, provenance);
  assert.equal(result.ok, true);
  assert.equal(result.candidate.request_id, requestId);
  assert.equal(result.candidate.candidate_state, "awaiting_user_confirmation");
  assert.equal(result.candidate.retrieval_status, "not_attempted");
});

test("rejects candidates with missing scope, unsupported URLs or unknown provenance", () => {
  assert.equal(core.normaliseCandidate(rawCandidate, { ...provenance, request_id: "" }).ok, false);
  assert.equal(core.normaliseCandidate({ ...rawCandidate, source_url: "file:///etc/passwd" }, provenance).ok, false);
  assert.equal(core.normaliseCandidate(rawCandidate, { ...provenance, source_class: "made_up" }).ok, false);
});

test("bounds and filters candidate identity signals", () => {
  const signals = Array.from({ length: 12 }, (_, i) => ({
    kind: "link", value: "signal-" + i, source_url: "https://example.com/" + i
  }));
  const result = core.normaliseCandidate({ ...rawCandidate, supporting_signals: signals }, provenance);
  assert.equal(result.candidate.supporting_signals.length, 8);
});

test("candidate presentation is request-scoped and capped at twenty", () => {
  const foreign = { ...rawCandidate, request_id: "another-request", candidate_id: "foreign" };
  const candidates = [foreign, ...Array.from({ length: 25 }, (_, i) => ({
    ...rawCandidate, request_id: requestId, candidate_id: "candidate-" + i
  }))];
  const result = core.presentCandidates(candidates, requestId);
  assert.equal(result.length, 20);
  assert.equal(result[0].retrieval_status, "not_attempted");
  assert.equal(result.some((item) => item.candidate_id === "foreign"), false);
});

test("identity confirmation must reference a candidate in the same request", () => {
  const candidate = { ...rawCandidate, request_id: requestId, candidate_state: "awaiting_user_confirmation" };
  const confirmed = core.confirmIdentity(requestId, [candidate], "candidate-1", "confirm");
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.confirmation.candidate_state, "confirmed_by_user");
  assert.equal(confirmed.confirmation.request_id, requestId);
  assert.equal(confirmed.retrieval_status, "not_attempted");
  assert.equal(core.confirmIdentity("different-request", [candidate], "candidate-1", "confirm").ok, false);
  assert.equal(core.confirmIdentity(requestId, [{ ...candidate, candidate_state: "confirmed_by_user" }], "candidate-1", "confirm").ok, false);
  assert.equal(core.confirmIdentity(requestId, [candidate], "missing", "confirm").ok, false);
  assert.equal(core.confirmIdentity("", [candidate], "candidate-1", "confirm").ok, false);
  const prior = [{ request_id: requestId, candidate_id: "candidate-1", decision: "confirm" }];
  assert.equal(core.confirmIdentity(requestId, [candidate], "candidate-1", "reject", prior).state, "already_decided");
  assert.equal(core.confirmIdentity(requestId, [candidate], "candidate-1", "reject", [
    { request_id: "another-request", candidate_id: "candidate-1", decision: "confirm" }
  ]).ok, true);
});

test("records rejection distinctly and refuses unavailable candidates", () => {
  const candidate = { ...rawCandidate, request_id: requestId, candidate_state: "awaiting_user_confirmation" };
  assert.equal(core.confirmIdentity(requestId, [candidate], "candidate-1", "reject").confirmation.candidate_state, "rejected_by_user");
  assert.equal(core.confirmIdentity(requestId, [candidate], "candidate-1", "confirm", [
    { request_id: requestId, candidate_id: "candidate-1", decision: "reject" }
  ]).ok, false);
  assert.equal(core.confirmIdentity(requestId, [{ ...candidate, candidate_state: "unavailable" }], "candidate-1", "confirm").ok, false);
});

test("core module has no network, browser storage or DOM side effects", () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(require.resolve("../business-opportunity-finder/bof-discovery-core.js"), "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|document\./);
});
