const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

test("restores the historical Phase 3 migration sources", () => {
  const assessment = read("supabase/migrations/20261126162735_business_opportunity_assessments.sql");
  const conversion = read("supabase/migrations/20261126181839_business_assessment_lead_conversion.sql");

  assert.match(assessment, /business_assessments/i);
  assert.match(assessment, /business_assessment_rate_limits/i);
  assert.match(assessment, /take_business_assessment_rate_limit/i);
  assert.doesNotMatch(assessment, /newsletter_ip|newsletter_email|testimonial_ip/i);
  assert.match(conversion, /create or replace function public\.convert_business_assessment_to_lead/i);
});

test("preserves the captured deployed submission handler rather than the #447 candidate", () => {
  const index = read("supabase/functions/submit-business-assessment/index.ts");
  const rules = read("supabase/functions/submit-business-assessment/rules.mjs");

  assert.match(index, /function getClientIp\s*\(/);
  assert.match(index, /x-forwarded-for/);
  assert.match(index, /request\.text\(\)/);
  assert.doesNotMatch(index, /request-security\.mjs|getTrustedClientIp|readBoundedRequestText/);
  assert.match(rules, /ASSESSMENT_VERSION/);
  assert.doesNotMatch(rules, /public_presence|business-assessment-evidence\.mjs/);
});

test("records the deployed public submission gateway JWT setting without changing other functions", () => {
  const config = read("supabase/config.toml");
  const marker = "[functions.submit-business-assessment]";

  assert.equal(config.split(marker).length - 1, 1,
    "the public BOF submission function must have exactly one config section");
  const section = config.split(marker)[1].split("\n[")[0];
  assert.match(section, /verify_jwt = false/,
    "the function gateway must defer to the handler's public-origin, payload and rate-limit checks");
});

test("documents the deployed function provenance and non-deployment boundary", () => {
  const baseline = read("docs/bof-phase3-production-source-baseline.md");

  assert.match(baseline, /Version \| 12/);
  assert.match(baseline, /Gateway JWT verification \| false/);
  assert.match(baseline, /1a448cddd6128a08060ca6fa959284b340811fb4ff281c56515c588e20b6ec74/);
  assert.match(baseline, /Do not replay either migration against production/);
});


test("keeps hardened v13 submission candidate separate from captured production v12 snapshot", () => {
 const candidate=read("supabase/functions/submit-business-assessment/candidate-v13/index.ts");
 const helper=read("supabase/functions/submit-business-assessment/candidate-v13/request-security.mjs");
 assert.match(candidate,/getTrustedClientIp/);assert.match(candidate,/readBoundedRequestText/);assert.match(candidate,/isJsonContentType/);
 assert.match(candidate,/npm:@supabase\/supabase-js@2\.120\.1/);assert.match(helper,/headers\.get\("cf-connecting-ip"\)/);assert.doesNotMatch(helper,/headers\\.get\\([\"']x-forwarded-for[\"']\\)/);assert.doesNotMatch(helper,/headers\\.get\\([\"']x-real-ip[\"']\\)/);
});
