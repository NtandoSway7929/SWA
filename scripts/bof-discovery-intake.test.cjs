"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const page = fs.readFileSync(path.join(root, "business-opportunity-finder/index.html"), "utf8");
const script = fs.readFileSync(path.join(root, "business-opportunity-finder/business-opportunity-finder.js"), "utf8");
const core = fs.readFileSync(path.join(root, "business-opportunity-finder/bof-discovery-core.js"), "utf8");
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
  assert.match(page, /Preview only\. No search is performed\./);
  assert.match(page, /does not send, save or search/i);
  assert.match(page, /provider and privacy review are not yet approved/i);
  assert.match(script, /No candidate search or public-source inspection has taken place/);
  assert.match(script, /passed local input validation/);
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
