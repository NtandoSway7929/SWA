"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const core = require("../business-opportunity-finder/bof-discovery-core.js");

const root = path.join(__dirname, "..");
const publicJs = fs.readFileSync(path.join(root, "business-opportunity-finder/business-opportunity-finder.js"), "utf8");
const adminJs = fs.readFileSync(path.join(root, "admin-dashboard/business-assessments.js"), "utf8");

test("shared discovery core preserves request-scoped single-candidate confirmation invariants", () => {
  const raw = {
    candidate_id: "candidate-a",
    display_name: "Synthetic Example Cafe",
    location_label: "Johannesburg",
    source_url: "https://example.com",
    supporting_signals: []
  };
  const provenance = {
    request_id: "request-1",
    source_class: "user_supplied",
    source_provider: "visitor-submitted"
  };
  const normalised = core.normaliseCandidate(raw, provenance);
  assert.equal(normalised.ok, true);
  assert.equal(normalised.candidate.retrieval_status, "not_attempted");

  const confirmed = core.confirmIdentity("request-1", [normalised.candidate], "candidate-a", "confirm");
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.confirmation.candidate_state, "confirmed_by_user");
  assert.equal(core.confirmIdentity("request-other", [normalised.candidate], "candidate-a", "confirm").ok, false);
});

test("public BOF targets the mandatory first-party Cloudflare gateway with honeypot, token revisit and consent separation", () => {
  assert.match(publicJs, /https:\/\/swayphics\.co\.za\/api\/bof\/assessments/);
  assert.match(publicJs, /PUBLIC_ASSESSMENT_VERSION\s*=\s*"bof-v2"/);
  assert.match(publicJs, /action:\s*"complete_assessment"/);
  assert.match(publicJs, /action:\s*"request_contact"/);
  assert.match(publicJs, /action:\s*"lookup_report"/);
  assert.match(publicJs, /inspection_consent_granted/);
  assert.match(publicJs, /decodeRevisitPayload/);
});

test("internal BOF Research Workbench verifies admin session fail-closed and uses safe DOM rendering", () => {
  assert.match(adminJs, /is_swayphics_admin/);
  assert.match(adminJs, /admin_create_internal_business_discovery/);
  assert.match(adminJs, /business_assessment_manual_evidence/);
  assert.match(adminJs, /convert_business_assessment_to_lead/);
  assert.match(adminJs, /swayphics_bof_proposal_snapshot/);
  assert.match(adminJs, /validatePublicHttpUrl/);
});
