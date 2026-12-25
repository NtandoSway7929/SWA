"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const bofDir = path.join(root, "business-opportunity-finder");
const page = fs.readFileSync(path.join(bofDir, "index.html"), "utf8");
const policy = fs.readFileSync(path.join(root, "privacy-policy/index.html"), "utf8");
const register = fs.readFileSync(path.join(root, "docs/bof-privacy-security-gate-register.md"), "utf8");
const scripts = [
  "bof-discovery-core.js",
  "business-opportunity-finder.js",
  "bof-manual-evidence.js",
  "bof-manual-evidence-ui.js",
  "bof-provider-approval.js"
].map((file) => ({ file, source: fs.readFileSync(path.join(bofDir, file), "utf8") }));

test("BOF application scripts contain no outbound request or browser-persistence APIs", () => {
  const forbidden = /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie|navigator\.sendBeacon/;
  for (const { file, source } of scripts) {
    assert.doesNotMatch(source, forbidden, file + " must remain local-only");
  }
});

test("the provider execution guard remains immutable and fail-closed", () => {
  const source = scripts.find((item) => item.file === "bof-provider-approval.js").source;
  assert.match(source, /const PROVIDER_EXECUTION_ENABLED = false/);
  assert.match(source, /const BLOCKED_STATE = "not_approved"/);
  assert.doesNotMatch(source, /PROVIDER_EXECUTION_ENABLED\s*=\s*true/);
});

test("the BOF page loads local scripts only and does not submit its forms", () => {
  const scriptTags = [...page.matchAll(/<script\b([^>]*)>/gi)].map((match) => match[1]);
  for (const attrs of scriptTags) {
    const src = attrs.match(/\bsrc=["']([^"']+)["']/i);
    if (src) assert.match(src[1], /^\.\//, "BOF executable scripts must be same-page assets");
  }
  assert.doesNotMatch(page, /<form[^>]+\baction\s*=/i);
  assert.doesNotMatch(page, /<form[^>]+\bmethod\s*=\s*["\x27]?post/i);
  assert.match(page, /fonts\.googleapis\.com/);
  assert.match(page, /font files from Google Fonts/);
  assert.match(page, /href="\/privacy-policy\/"/);
});

test("visitor-opened candidate and evidence links are isolated from the opener", () => {
  const intake = scripts.find((item) => item.file === "business-opportunity-finder.js").source;
  const evidenceUi = scripts.find((item) => item.file === "bof-manual-evidence-ui.js").source;
  for (const source of [intake, evidenceUi]) {
    assert.match(source, /target\s*=\s*"_blank"/);
    assert.match(source, /rel\s*=\s*"noopener noreferrer"/);
  }
});

test("the public privacy policy accurately describes BOF's current local-only scope", () => {
  assert.match(policy, /<section id="bof">/);
  assert.match(policy, /local-only prototype/i);
  assert.match(policy, /does not submit them to Swayphics servers, Supabase, analytics, a search provider, a crawler or another external API/i);
  assert.match(policy, /Google Fonts/i);
  assert.match(policy, /Candidate confirmation is not consent/i);
  assert.match(policy, /<a href="#bof">20 · Business Opportunity Finder<\/a>/);
});

test("the gate register distinguishes verified controls from blocked approval and retrieval gates", () => {
  for (const phrase of [
    "PASS for current BOF scripts",
    "immutable",
    "NOT APPLICABLE YET / REQUIRED BEFORE RETRIEVAL",
    "Provider and subprocessor due diligence",
    "POPIA lawful-basis and cross-border assessment",
    "Independent security / legal review",
    "Current release conclusion"
  ]) assert.ok(register.includes(phrase), "Missing gate register item: " + phrase);
});
