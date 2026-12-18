"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("homepage exposes BOF from desktop and mobile navigation and Explore footer", () => {
    const homepage = read("index.html");
    assert.match(homepage, /<a href="business-opportunity-finder\/">Business Assessment<\/a>/);
    assert.match(homepage, /<a href="business-opportunity-finder\/">Business Opportunity Finder<\/a>/);
    assert.equal((homepage.match(/href="business-opportunity-finder\/">Business Assessment<\/a>/g) || []).length, 2);
});

test("BOF is a canonical main-site page and is indexable for launch", () => {
    const page = read("business-opportunity-finder/index.html");
    assert.match(page, /<link rel="canonical" href="https:\/\/swayphics\.co\.za\/business-opportunity-finder\/">/);
    assert.match(page, /<meta name="robots" content="index, follow">/);
    assert.doesNotMatch(page, /https:\/\/insights\.swayphics\.co\.za\/(?:business-opportunity-finder|bof)/i);
});

test("BOF loads its own assets and uses valid main-site navigation destinations", () => {
    const page = read("business-opportunity-finder/index.html");
    assert.match(page, /href="business-opportunity-finder\.css/);
    assert.match(page, /src="business-opportunity-finder\.js/);
    assert.match(page, /href="\.\.\/#about"/);
    assert.match(page, /href="\.\.\/#contact"/);
    assert.doesNotMatch(page, /\.\.\/#why-swayphics/);
});

test("BOF uses the Swayphics typography system", () => {
    const page = read("business-opportunity-finder/index.html");
    const styles = read("business-opportunity-finder/business-opportunity-finder.css");
    assert.match(page, /family=Plus\+Jakarta\+Sans/);
    assert.match(page, /family=Raleway/);
    assert.match(styles, /--bof-font:\s*"Plus Jakarta Sans"/);
    assert.match(styles, /--bof-heading:\s*"Raleway"/);
});

test("BOF submits to the existing production Swayphics backend, not inactive staging", () => {
    const script = read("business-opportunity-finder/business-opportunity-finder.js");
    assert.ok(script.includes("https://sqifhribgsqfaxgtobsa.supabase.co"));
    assert.ok(script.includes("sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB"));
    assert.ok(!script.includes("rmulofpvoxsezydqvfoq"));
    assert.ok(script.includes("/functions/v1/submit-business-assessment"));
});

test("admin dashboard links to the core BOF assessment workspace", () => {
    const dashboard = read("admin-dashboard/index.html");
    const page = read("admin-dashboard/business-assessments.html");
    const script = read("admin-dashboard/business-assessments.js");
    assert.ok(dashboard.includes('href="business-assessments.html"'));
    assert.ok(page.includes("business-assessments.css"));
    assert.ok(page.includes("business-assessments.js"));
    assert.ok(!page.includes("admin-session-guard.js"));
    assert.ok(script.includes("https://sqifhribgsqfaxgtobsa.supabase.co"));
    assert.ok(script.includes("/rest/v1/business_assessments"));
    assert.ok(!script.includes("await renderPrivacyRequestSection(detailContent, item)"));
    assert.ok(!script.includes("await renderManualEvidenceSection(detailContent, item)"));
});
