"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.join(__dirname, "..");

test("BOF backend rules engine evaluates all six opportunity categories and live Swayphics Investment catalogue", async () => {
  const rules = await import(pathToFileURL(path.join(root, "supabase/functions/submit-business-assessment/rules.mjs")).href);
  assert.equal(Object.keys(rules.OPPORTUNITY_CATEGORIES).length, 6);
  assert.equal(rules.SWAYPHICS_SERVICES.starter_package.investment, "R3,499");
  assert.equal(rules.SWAYPHICS_SERVICES.launch_package.investment, "R9,499");
  assert.equal(rules.SWAYPHICS_SERVICES.growth_package.investment, "R15,499");

  const normalized = rules.normalizeAssessmentPayload({
    assessment_version: "bof-v2",
    submission_key: "11111111-1111-4111-8111-111111111111",
    business_profile: { business_name: "Example Trades", location: "Mbombela" },
    responses: [
      { question_id: "industry", answer: "trades_home" },
      { question_id: "discovery", answer: ["word_of_mouth", "no_website"] },
      { question_id: "contactMethods", answer: ["whatsapp", "phone"] },
      { question_id: "friction", answer: ["hard_to_find", "missed_followups", "offer_clarity"] },
      { question_id: "priority", answer: "enquiries" }
    ]
  });

  const out = rules.buildBusinessOpportunityReport(normalized);
  assert.ok(out.report.strengths.length >= 1, "Working word-of-mouth channel should be preserved as a strength");
  assert.ok(out.findings.length >= 2, "Should identify multiple concrete opportunities");
  assert.ok(out.report.recommended_services.some((s) => s.key === "website"));
  assert.ok(out.report.recommended_services.some((s) => s.key === "google"));
});

test("BOF request-security enforces strict cf-connecting-ip and rejects spoofed headers", async () => {
  const sec = await import(pathToFileURL(path.join(root, "supabase/functions/submit-business-assessment/request-security.mjs")).href);
  const forgedOnly = new Request("https://example.com", {
    headers: { "x-forwarded-for": "1.2.3.4", "x-real-ip": "1.2.3.4" }
  });
  assert.equal(sec.getTrustedClientIp(forgedOnly), null);

  const validCf = new Request("https://example.com", {
    headers: { "cf-connecting-ip": "196.25.1.1" }
  });
  assert.equal(sec.getTrustedClientIp(validCf), "196.25.1.1");
  assert.equal(sec.isJsonContentType("application/json; charset=utf-8"), true);
  assert.equal(sec.isJsonContentType("text/plain"), false);
});

test("BOF public Cloudflare Worker gateway rejects unconfigured secrets and disallowed origins", async () => {
  const gw = await import(pathToFileURL(path.join(root, "cloudflare/workers/bof-public-gateway/src/index.js")).href);
  const badOrigin = await gw.handlePublicBofRequest(
    new Request("https://swayphics.co.za/api/bof/assessments", {
      method: "POST",
      headers: { Origin: "https://evil.example" }
    }),
    {}
  );
  assert.equal(badOrigin.status, 403);

  const unconfigured = await gw.handlePublicBofRequest(
    new Request("https://swayphics.co.za/api/bof/assessments", {
      method: "POST",
      headers: { Origin: "https://swayphics.co.za", "CF-Connecting-IP": "196.25.1.1" },
      body: "{}"
    }),
    {}
  );
  assert.equal(unconfigured.status, 503);
});

test("main website navigation, footer, sitemap and Admin Dashboard link to BOF cleanly", () => {
  const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");
  const adminIndex = fs.readFileSync(path.join(root, "admin-dashboard/index.html"), "utf8");
  const nativeInstaller = fs.readFileSync(path.join(root, "deploy/bof-discovery/native/install-native-host.sh"), "utf8");

  assert.match(homepage, /href="business-opportunity-finder\/"/);
  assert.match(sitemap, /https:\/\/swayphics\.co\.za\/business-opportunity-finder\//);
  assert.match(adminIndex, /business-assessment-lead-history\.js/);
  assert.match(
    fs.readFileSync(path.join(root, "admin-dashboard/business-assessment-lead-history.js"), "utf8"),
    /business-assessments\.html/
  );
  assert.match(nativeInstaller, /amd64/);
  assert.match(nativeInstaller, /arm64/);
});
