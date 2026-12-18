"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "homepage-public-experience.js"),
  "utf8"
);
const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");

const ORIGINAL_INLINE_HASH =
  "sha256-+o8zs09n7M49HgRlq4jq8DRtmnRzNwDpZdi+T38R2K0=";

test("the external public-experience asset preserves the original inline block exactly", () => {
  const hash = "sha256-" + crypto.createHash("sha256")
    .update(source, "utf8")
    .digest("base64");

  assert.equal(hash, ORIGINAL_INLINE_HASH);
  assert.equal(Buffer.byteLength(source, "utf8"), 45066);
  assert.ok(source.includes("async function loadPublicAnnouncements()"));
  assert.ok(source.includes("async function loadTestimonials()"));
  assert.ok(source.includes("async function loadSelectedWorkPortfolio()"));
  assert.ok(source.includes("function openPortfolioLightbox("));
  assert.ok(source.includes('projectForm.addEventListener('));
  assert.ok(source.includes("/functions/v1/submit-enquiry"));
});

test("homepage public-experience asset remains a classic parser-blocking script in its original position", () => {
  const tag = '<script id="sway-homepage-public-experience" src="/homepage-public-experience.js?v=20261218-csp-public-experience-1"></script>';
  const anchorTag = '<script id="sway-homepage-anchor-navigation" src="/homepage-anchor-navigation.js?v=20261218-csp-anchor-navigation-1"></script>';
  const mobileTag = '<script id="sway-homepage-mobile-navigation" src="/homepage-mobile-navigation.js?v=20261218-csp-mobile-nav-1"></script>';
  const position = homepage.indexOf(tag);
  const anchorPosition = homepage.indexOf(anchorTag);
  const mobilePosition = homepage.indexOf(mobileTag);
  const navigationHelper = homepage.indexOf('<script id="sway-homepage-navigation-helper" src="/homepage-navigation-helper.js?v=20261218-csp-navigation-helper-1"></script>', position);
  const cookieConsent = homepage.indexOf('const CONSENT_KEY = "swayphics_cookie_consent";', position);
  const analyticsTracker = homepage.indexOf("window.swayphicsTrack = track;", position);

  assert.ok(position >= 0, "the named external asset should be present");
  assert.ok(anchorPosition >= 0 && anchorPosition < mobilePosition);
  assert.ok(mobilePosition < position, "public experience should remain after mobile navigation");
  assert.ok(navigationHelper > position, "the existing navigation helper should remain after public experience");
  assert.ok(cookieConsent > position, "the later cookie-consent script should retain its order");
  assert.ok(analyticsTracker > position, "the later analytics tracker should retain its order");
  assert.equal(homepage.includes('<script id="sway-homepage-public-experience">'), false);
  assert.doesNotMatch(tag, /\b(?:async|defer|type\s*=)/i);
});

test("later homepage integrations retain their ordering and shared runtime dependencies", () => {
  const publicExperienceTag = homepage.indexOf("sway-homepage-public-experience");
  const cookieScript = homepage.indexOf('const CONSENT_KEY = "swayphics_cookie_consent";');
  const trackerScript = homepage.indexOf("window.swayphicsTrack = track;");

  assert.ok(source.includes("const SUPABASE_URL ="));
  assert.ok(source.includes("const SUPABASE_PUBLISHABLE_KEY ="));
  assert.ok(source.includes('typeof window.swayphicsTrack ==='));
  assert.ok(publicExperienceTag < cookieScript);
  assert.ok(publicExperienceTag < trackerScript);
});
