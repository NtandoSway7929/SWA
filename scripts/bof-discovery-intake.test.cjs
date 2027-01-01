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

test("public BOF delivers a guided 5-step diagnostic working with or without a website", () => {
  assert.match(page, /id="bof-start-btn"/);
  assert.match(page, /data-bof-step="1"/);
  assert.match(page, /data-bof-step="5"/);
  assert.match(page, /value="no_website"/);
  assert.match(page, /with or without a website/i);
});

test("the browser loads the shared discovery core before the diagnostic controller", () => {
  const coreScript = page.indexOf('src="./bof-discovery-core.js');
  const controllerScript = page.indexOf('src="./business-opportunity-finder.js');
  assert.ok(coreScript >= 0, "The discovery core script must be loaded.");
  assert.ok(controllerScript > coreScript, "The core must load before the controller.");
  assert.match(script, /window\.BOFDiscoveryCore/);
  assert.match(script, /validateIntake/);
});

test("the shared discovery core validates synthetic business names and public URLs safely", () => {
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

test("public BOF clearly separates self-reported diagnostics from automated crawling", () => {
  assert.match(page, /Automated crawling is currently disabled/i);
  assert.match(page, /Optional separate permission/i);
  assert.match(script, /No automated website, Google Business Profile or social-media crawl was performed/i);
});

test("public BOF renders all dynamic report data via textContent without innerHTML", () => {
  assert.doesNotMatch(script, /\binnerHTML\b|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(script, /textContent/);
  assert.match(script, /replaceChildren/);
});

test("public BOF supports print/PDF, summary copy, revisit link and optional follow-up", () => {
  assert.match(page, /id="bof-copy-report"/);
  assert.match(page, /id="bof-copy-link"/);
  assert.match(page, /id="bof-print-report"/);
  assert.match(page, /id="bof-contact-form"/);
  assert.match(styles, /@media print/);
  assert.match(styles, /@media \(max-width: 620px\)/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /:focus-visible/);
});
