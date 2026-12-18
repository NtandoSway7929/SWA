"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const handler = fs.readFileSync(
  path.join(root, "supabase/functions/swayphics-newsletter/index.ts"),
  "utf8",
);
const rateLimitMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261218103000_newsletter_rate_limit_scopes.sql"),
  "utf8",
);
const subscriberMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261218100000_swayphics_edit_newsletter.sql"),
  "utf8",
);

test("public newsletter submissions use the trusted Supabase ingress IP, not forwarded client headers", () => {
  assert.match(handler, /req\.headers\.get\("cf-connecting-ip"\)/);
  assert.doesNotMatch(handler, /req\.headers\.get\("x-forwarded-for"\)/i);
  assert.match(handler, /if\(!networkIdentifier\)return reply\(\{error:"Newsletter service is temporarily unavailable\."\},503,o\)/);
});

test("newsletter rate limits are keyed by HMAC hashes for both IP and email", () => {
  assert.match(handler, /crypto\.subtle\.importKey\("raw",new TextEncoder\(\)\.encode\(S\),\{name:"HMAC",hash:"SHA-256"\}/);
  assert.match(handler, /scope\+":"\+identifier/);
  assert.match(handler, /consumeRateLimit\(db,"newsletter_ip",networkIdentifier,RATE_LIMIT_IP_MAX,RATE_LIMIT_IP_WINDOW\)/);
  assert.match(handler, /consumeRateLimit\(db,"newsletter_email",email,RATE_LIMIT_EMAIL_MAX,RATE_LIMIT_EMAIL_WINDOW\)/);
  assert.match(handler, /p_identifier_hash:identifierHash/);
  assert.doesNotMatch(handler, /p_identifier_hash:networkIdentifier/);
  assert.doesNotMatch(handler, /p_identifier_hash:email/);
});

test("newsletter rate limits are bounded, atomic database checks and fail closed", () => {
  assert.match(handler, /RATE_LIMIT_IP_MAX=5,RATE_LIMIT_IP_WINDOW=3600,RATE_LIMIT_EMAIL_MAX=3,RATE_LIMIT_EMAIL_WINDOW=86400/);
  assert.match(handler, /db\.rpc\("take_business_assessment_rate_limit"/);
  assert.match(handler, /if\(error\|\|!Array\.isArray\(data\)\|\|!data\[0\]\)throw new Error/);
  assert.match(handler, /Too many subscription attempts\. Please try again later\./);
  assert.match(handler, /429,o,\{"Retry-After":String\(retryAfter\)\}/);
  assert.match(rateLimitMigration, /'newsletter_ip'::text/);
  assert.match(rateLimitMigration, /'newsletter_email'::text/);
});

test("newsletter accepts bounded JSON only for subscribe actions", () => {
  assert.match(handler, /MAX_REQUEST_BYTES=8192/);
  assert.match(handler, /contentLength>MAX_REQUEST_BYTES/);
  assert.match(handler, /new TextEncoder\(\)\.encode\(raw\)\.byteLength>MAX_REQUEST_BYTES/);
  assert.match(handler, /Array\.isArray\(parsed\)/);
});

test("one-click unsubscribe remains available and does not depend on subscription rate limits", () => {
  const unsubscribe = handler.indexOf('if(action==="unsubscribe")');
  const rateLimit = handler.indexOf('consumeRateLimit(db,"newsletter_ip"');
  assert.ok(unsubscribe >= 0 && rateLimit > unsubscribe);
  assert.match(handler, /"List-Unsubscribe-Post":"List-Unsubscribe=One-Click"/);
  assert.match(handler, /"List-Unsubscribe":/);
  assert.match(handler, /unsubscribe_token_hash/);
});

test("subscriber records and rate-limit records remain private to the server role", () => {
  assert.match(subscriberMigration, /alter table public\.newsletter_subscribers enable row level security/i);
  assert.match(subscriberMigration, /revoke all[^;]*newsletter_subscribers[^;]*public,\s*anon,\s*authenticated/i);
  assert.match(rateLimitMigration, /business_assessment_rate_limits/);
});
