"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const expectedUrl =
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js";
const expectedIntegrity =
  "sha384-V+KTTH5qFQ2FKXkwDJbJkd5KhuoOBeWMCGwL6IS/ahG129RyLqS6OGJVfo2DPCyJ";
const pages = [
  "admin-dashboard/index.html",
  "insights/business-briefing/cash-flow-growth/index.html",
  "insights/google-business-profile-local-visibility/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html",
  "insights/website-checklist-for-small-business/index.html",
  "insights/why-branding-is-more-than-a-logo/index.html"
];

test("all browser Supabase SDK script tags share one pinned UMD asset and verified SRI", () => {
  for (const relativePath of pages) {
    const source = fs.readFileSync(path.resolve(__dirname, "..", relativePath), "utf8");
    const scripts = (source.match(/<script[^>]*>/gi) || [])
      .filter((tag) => tag.includes("supabase-js"));

    assert.equal(scripts.length, 1, `${relativePath} should load one Supabase browser SDK script`);
    assert.ok(scripts[0].includes(`src="${expectedUrl}"`),
      `${relativePath} must use the exact pinned UMD URL`);
    assert.ok(scripts[0].includes(`integrity="${expectedIntegrity}"`),
      `${relativePath} must declare the verified SHA-384 digest`);
    assert.ok(scripts[0].includes('crossorigin="anonymous"'),
      `${relativePath} must use anonymous CORS for SRI`);
    assert.ok(!scripts[0].includes("supabase-js@2\""),
      `${relativePath} must not use a floating Supabase SDK version`);
  }
});
