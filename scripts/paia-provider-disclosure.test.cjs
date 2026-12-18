"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const paia = fs.readFileSync(path.join(root, "paia-manual/index.html"), "utf8");
const privacy = fs.readFileSync(path.join(root, "privacy-policy/index.html"), "utf8");

test("PAIA Manual provider inventory reflects the current website integrations", () => {
  assert.match(paia, /Last updated: 18 December 2026/);
  assert.match(paia, /Supabase for certain database and backend functions/);
  assert.match(paia, /Google Gemini API technology/);
  assert.match(paia, /Google Calendar API/);
  assert.match(
    paia,
    /Google Analytics 4 may also process website-usage information when a visitor has accepted optional analytics cookies/
  );
  assert.match(
    paia,
    /If The Swayphics Edit newsletter subscription is enabled, Supabase will store subscription and consent records and Resend will process email addresses/
  );
  assert.match(paia, /A subscription remains pending until the recipient confirms by email/);
  assert.match(paia, /confirmation links expire after 24 hours/);
  assert.match(paia, /Confirmation and unsubscribe tokens are stored as cryptographic hashes/);
  assert.match(paia, /HMAC-hashed email and network identifiers/);
});

test("Privacy Policy continues to explain the corresponding live integrations", () => {
  assert.match(privacy, /Supabase for database and backend functions/);
  assert.match(privacy, /Google Gemini API technology/);
  assert.match(privacy, /Google Calendar API/);
  assert.match(privacy, /Optional Google Analytics 4/);
});
