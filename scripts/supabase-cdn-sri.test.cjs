"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const expectedUrl =
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js";
const pages = [
  "admin-dashboard/index.html",
  "insights/business-briefing/cash-flow-growth/index.html",
  "insights/google-business-profile-local-visibility/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html",
  "insights/website-checklist-for-small-business/index.html",
  "insights/why-branding-is-more-than-a-logo/index.html"
];

test("all browser Supabase SDK script tags use one explicit, immutable UMD asset", () => {
  for (const relativePath of pages) {
    const source = fs.readFileSync(path.resolve(__dirname, "..", relativePath), "utf8");
    const scripts = [...source.matchAll(/<script\\b[^>]*src="([^"]*supabase-js[^"]*)"[^>]*>/gi)];

    assert.equal(scripts.length, 1, `${relativePath} should load one Supabase browser SDK script`);
    assert.equal(scripts[0][1], expectedUrl, `${relativePath} must use the exact pinned UMD URL`);
    assert.doesNotMatch(scripts[0][0], /@supabase\\/supabase-js@2(?:["/]|$)/,
      `${relativePath} must not use a floating Supabase SDK version`);
  }
});
