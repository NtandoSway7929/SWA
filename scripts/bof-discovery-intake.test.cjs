"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const page = fs.readFileSync(path.join(root, "business-opportunity-finder/index.html"), "utf8");
const script = fs.readFileSync(path.join(root, "business-opportunity-finder/business-opportunity-finder.js"), "utf8");
const core = require("../business-opportunity-finder/bof-discovery-core.js");
const styles = fs.readFileSync(path.join(root, "business-opportunity-finder/business-opportunity-finder.css"), "utf8");

test("BOF starts with business discovery inputs rather than an assessment questionnaire", () => {
  assert.match(page, /id="business-identifier"/);
  assert.match(page, /id="business-location"/);
  assert.match(page, /business name or a public link/i);
  assert.doesNotMatch(page, /Start your assessment|Question 1 of/i);
});

test("the browser loads the local discovery core before the intake controller", () => {
  const coreScript = page.indexOf('src="./bof-discovery-core.js');
  const intakeScript = page.indexOf('src="./business-opportunity-finder.js');
  assert.ok(coreScript >= 0, "The discovery core script must be loaded.");
  assert.ok(intakeScript > coreScript, "The core must load before the controller.");
  assert.match(script, /window\.BOFDiscoveryCore/);
  assert.match(script, /discoveryCore\.validateIntake/);
});

test("the browser uses the shared core to validate a synthetic business name and public URL", () => {
  assert.equal(core.validateIntake({
    identifier: "Example Cafe",
    location: "Johannesburg"
  }).ok, true);
  assert.equal(core.validateIntake({
    identifier: "https://example.com",
    location: "Johannesburg"
  }).value.identifier_type, "public_url");
  assert.equal(core.validateIntake({
    identifier: "javascript:alert(1)",
    location: "Johannesburg"
  }).ok, false);
});

test("the prototype clearly discloses that discovery is not connected", () => {
  assert.match(page, /Local review only\\. No search is performed\\./);
  assert.match(page, /does not search, fetch, transmit or save/i);
  assert.match(page, /Automated discovery remains disabled pending provider and privacy approval/i);
  assert.match(script, /No search or public-source inspection has taken place/);
  assert.match(script, /passed local validation/);
});

test("the preview interaction does not transmit, persist or render user input as HTML", () => {
  assert.doesNotMatch(script, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|innerHTML/);
  assert.match(script, /textContent/);
  assert.match(script, /replaceChildren/);
  assert.match(script, /addEventListener\("click"/);
});

test("the discovery journey requires identity confirmation before reporting", () => {
  assert.match(page, /confirm the correct business before findings are attributed/i);
  assert.match(page, /accessible sources are checked/i);
  assert.match(page, /blocked or unavailable sources clearly disclosed/i);
});

test("the intake fields have programmatic labels and status updates are announced", () => {
  assert.match(page, /<label for="business-identifier">/);
  assert.match(page, /<label for="business-location">/);
  assert.match(page, /id="discovery-status" class="status-panel" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(script, /if \(!identifier\.value\.trim\(\) \|\| identifier\.value\.trim\(\)\.length > 500\)/);
  assert.match(script, /location\.focus\(\)/);
});

test("keyboard focus remains visible for fields, buttons and links", () => {
  assert.match(styles, /\.field input:focus-visible, button:focus-visible, a:focus-visible/);
  assert.match(styles, /outline: 3px solid #77c1fc/);
  assert.match(styles, /outline-offset: 3px/);
});

test("the page provides responsive and reduced-motion styling", () => {
  assert.match(page, /business-opportunity-finder\.css/);
  assert.match(page, /business-opportunity-finder\.js/);
  assert.match(styles, /@media \(max-width: 620px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /\.field input::placeholder \{ color: #68758c; \}/);
});

test("the proposed architecture records privacy, evidence and SSRF release gates", () => {
  const architecture = fs.readFileSync(path.join(root, "docs/bof-discovery-architecture.md"), "utf8");
  for (const requirement of [
    "OBSERVED", "SELF-REPORTED", "INFERRED", "UNVERIFIED",
    "DNS rebinding", "network/egress layer", "POPIA",
    "upstream search engine", "retention/deletion",
    "provider-processing guard remains disabled",
    "example.com", "Do not circumvent access controls",
    "Current privacy-policy baseline review",
    "does not describe a BOF discovery/search provider",
    "rolling-release model", "AGPL-3.0", "upstream search engines",
    "v0.9.6", "Apache-2.0", "eleven coordinated-disclosure security fixes",
    "Neither provider is approved or enabled",
    "Candidate source and evidence contracts",
    "user_supplied", "search_index", "business_listing",
    "official_website_candidate", "public_social_profile", "public_directory",
    "confirmed_by_user", "identity_confirmation_id",
    "An `OBSERVED` claim is valid only",
    "Never convert a retrieval failure into a claim"
  ]) {
    assert.ok(architecture.includes(requirement), "Missing architecture requirement: " + requirement);
  }
});

test("the provider-neutral pipeline contract fails closed and preserves typed coverage states", () => {
  const contract = fs.readFileSync(path.join(root, "docs/bof-discovery-pipeline-contract.md"), "utf8");
  for (const requirement of [
    "validateIntake(input)", "discoverCandidates(request, adapter)",
    "normaliseCandidate(raw, provenance)", "confirmIdentity(candidateId, visitorDecision)",
    "retrievePublicSource(confirmedCandidate, retrievalPolicy)",
    "extractEvidence(retrievalResult, identityConfirmation)",
    "synthesiseFindings(evidence, coverage)", "buildReport(findings, coverage, limitations)",
    "no_candidates", "not_attempted", "safety_rejected", "provider_error",
    "Changing the business name, location or candidate set invalidates prior confirmation",
    "Defend against DNS rebinding", "network egress restrictions",
    "request-scoped transient processing", "Approval gate false",
    "No storage configured", "historical provider-processing guard remains disabled"
  ]) {
    assert.ok(contract.includes(requirement), "Missing pipeline contract requirement: " + requirement);
  }
});


test("the local identity review exposes labelled candidate inputs and explicit decisions", () => {
  assert.match(page, /id="candidate-panel"/);
  assert.match(page, /id="candidate-name"/);
  assert.match(page, /id="candidate-url"/);
  assert.match(page, /id="add-candidate"/);
  assert.match(script, /discoveryCore\.normaliseCandidate/);
  assert.match(script, /discoveryCore\.presentCandidates/);
  assert.match(script, /discoveryCore\.confirmIdentity/);
  assert.match(script, /"confirm"/);
  assert.match(script, /"reject"/);
  assert.match(page, /BOF will not open or inspect it/);
});

test("manual candidate review uses visitor-supplied provenance and remains request-scoped", () => {
  assert.match(script, /source_class: "user_supplied"/);
  assert.match(script, /source_provider: "visitor-submitted"/);
  assert.match(script, /currentRequestId/);
  assert.match(script, /decisions = \[\]/);
  assert.match(script, /cleared when you select Clear or leave the page/);
});

test("candidate confirmation does not claim independent identity or ownership verification", () => {
  assert.match(script, /not proof of ownership, domain control or independently verified identity/);
  assert.match(script, /No website was fetched/);
  assert.match(script, /No search was performed/);
});

test("candidate review styling remains responsive and keeps visible keyboard focus", () => {
  assert.match(styles, /\.candidate-card/);
  assert.match(styles, /\.candidate-actions/);
  assert.match(styles, /button:disabled/);
  assert.match(styles, /@media \(max-width: 620px\)/);
  assert.match(styles, /focus-visible/);
});

test("the shared core scopes candidate decisions to the originating request", () => {
  const raw = {
    candidate_id: "candidate-a",
    display_name: "Example Studio",
    location_label: "Matsulu",
    source_url: "https://example.com",
    supporting_signals: []
  };
  const provenance = {
    request_id: "request-a",
    source_class: "user_supplied",
    source_provider: "visitor-submitted"
  };
  const result = core.normaliseCandidate(raw, provenance);
  assert.equal(result.ok, true);
  assert.equal(result.candidate.retrieval_status, "not_attempted");
  assert.equal(core.presentCandidates([result.candidate], "request-b").length, 0);
  assert.equal(core.presentCandidates([result.candidate], "request-a").length, 1);
  const confirmed = core.confirmIdentity("request-a", [result.candidate], "candidate-a", "confirm");
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.confirmation.candidate_state, "confirmed_by_user");
  assert.equal(confirmed.retrieval_status, "not_attempted");
  assert.equal(core.confirmIdentity("request-a", [result.candidate], "candidate-a", "confirm").ok, true);
  const rejected = core.confirmIdentity("request-b", [result.candidate], "candidate-a", "reject");
  assert.equal(rejected.ok, false);
});
