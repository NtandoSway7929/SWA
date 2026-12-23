"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const gate = require("../business-opportunity-finder/bof-provider-approval.js");

test("provider execution is disabled by an immutable default", () => {
  assert.equal(gate.PROVIDER_EXECUTION_ENABLED, false);
  assert.equal(Object.isFrozen(gate), true);
});

test("readiness remains blocked without an approval record", () => {
  const result = gate.evaluateProviderReadiness();
  assert.equal(result.ok, false);
  assert.equal(result.state, "not_approved");
  assert.equal(result.provider_execution_enabled, false);
});

test("runtime-supplied approval flags cannot enable provider processing", () => {
  const hostileOrAccidentalInputs = [
    { approved: true },
    { owner_approved: true, provider_execution_enabled: true },
    { provider: "searxng", approved: true, environment: "production" },
    { approval: { status: "approved", signed: true } }
  ];

  for (const input of hostileOrAccidentalInputs) {
    assert.deepEqual(gate.evaluateProviderReadiness(input), gate.evaluateProviderReadiness());
  }
});

test("approval module exposes no provider adapter, fetcher or persistence API", () => {
  assert.equal("executeProvider" in gate, false);
  assert.equal("fetchUrl" in gate, false);
  assert.equal("persist" in gate, false);

  const source = fs.readFileSync(require.resolve("../business-opportunity-finder/bof-provider-approval.js"), "utf8");
  assert.doesNotMatch(source, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|\.connect\s*\(/);
});

test("decision output is immutable and contains no submitted business data", () => {
  const result = gate.evaluateProviderReadiness({ identifier: "Private Example Ltd", location: "Matsulu" });
  assert.equal(Object.isFrozen(result), true);
  assert.equal("identifier" in result, false);
  assert.equal("location" in result, false);
  assert.equal("request" in result, false);
});
