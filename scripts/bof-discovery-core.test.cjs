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

test("normalises valid signals without mutating their data and freezes the result", () => {
  const signals = [
    { kind: "link", value: "Official contact page", source_url: "https://example.com/contact" },
    { kind: "profile", value: "Public business listing", source_url: "https://example.org/listing" }
  ];
  const result = core.normaliseCandidate({ ...rawCandidate, supporting_signals: signals }, provenance);
  assert.equal(result.ok, true);
  assert.equal(result.candidate.supporting_signals.length, 2);
  assert.equal(result.candidate.supporting_signals[0].value, "Official contact page");
  assert.equal(Object.isFrozen(result.candidate), true);
  assert.equal(Object.isFrozen(result.candidate.supporting_signals), true);
  assert.equal(Object.isFrozen(result.candidate.supporting_signals[0]), true);
});

test("rejects excess, malformed, incomplete and unsupported candidate signals", () => {
  const signal = { kind: "link", value: "signal", source_url: "https://example.com" };
  assert.equal(core.normaliseCandidate({
    ...rawCandidate, supporting_signals: Array.from({ length: 9 }, () => signal)
  }, provenance).state, "limit_reached");
  for (const supporting_signals of [
    {},
    [null],
    [{ ...signal, source_url: "javascript:alert(1)" }],
    [{ ...signal, value: "v".repeat(241) }],
    [{ ...signal, extra_metadata: "unexpected" }]
  ]) {
    assert.equal(core.normaliseCandidate({ ...rawCandidate, supporting_signals }, provenance).ok, false);
  }
});

test("rejects overlong identity fields and unknown candidate or provenance fields instead of truncating", () => {
  assert.equal(core.normaliseCandidate({ ...rawCandidate, candidate_id: "x".repeat(101) }, provenance).ok, false);
  assert.equal(core.normaliseCandidate({ ...rawCandidate, display_name: "x".repeat(161) }, provenance).ok, false);
  assert.equal(core.normaliseCandidate({ ...rawCandidate, location_label: "x".repeat(161) }, provenance).ok, false);
  assert.equal(core.normaliseCandidate({ ...rawCandidate, hidden_email: "private@example.com" }, provenance).ok, false);
  assert.equal(core.normaliseCandidate(rawCandidate, { ...provenance, hidden_metadata: true }).ok, false);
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

test("allows only one confirmed candidate per request until the review is reset", () => {
  const first = { ...rawCandidate, candidate_id: "candidate-1", request_id: requestId, candidate_state: "awaiting_user_confirmation" };
  const second = { ...rawCandidate, candidate_id: "candidate-2", source_url: "https://example.org", request_id: requestId, candidate_state: "awaiting_user_confirmation" };
  const firstConfirmation = core.confirmIdentity(requestId, [first, second], "candidate-1", "confirm");
  assert.equal(firstConfirmation.ok, true);

  const secondConfirmation = core.confirmIdentity(
    requestId, [first, second], "candidate-2", "confirm", [firstConfirmation.confirmation]
  );
  assert.equal(secondConfirmation.ok, false);
  assert.equal(secondConfirmation.state, "review_already_confirmed");

  const rejectionAfterConfirmation = core.confirmIdentity(
    requestId, [first, second], "candidate-2", "reject", [firstConfirmation.confirmation]
  );
  assert.equal(rejectionAfterConfirmation.ok, false);
  assert.equal(rejectionAfterConfirmation.state, "review_already_confirmed");

  const otherRequest = core.confirmIdentity(
    "another-request",
    [{ ...second, request_id: "another-request" }],
    "candidate-2",
    "confirm",
    [firstConfirmation.confirmation]
  );
  assert.equal(otherRequest.ok, true);
});

test("confirmation rejects overlong identifiers instead of matching truncated prefixes", () => {
  const candidate = { ...rawCandidate, request_id: "r".repeat(120), candidate_state: "awaiting_user_confirmation" };
  assert.equal(
    core.confirmIdentity("r".repeat(121), [candidate], "candidate-1", "confirm").state,
    "invalid_input"
  );

  const longCandidateId = "c".repeat(101);
  const oversizedCandidate = {
    ...candidate,
    request_id: requestId,
    candidate_id: longCandidateId
  };
  assert.equal(
    core.confirmIdentity(requestId, [oversizedCandidate], longCandidateId, "confirm").state,
    "invalid_input"
  );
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
