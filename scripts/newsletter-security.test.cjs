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
const doubleOptInMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/20261218110000_newsletter_double_opt_in.sql"),
  "utf8",
);
const newsletterBrowser = fs.readFileSync(
  path.join(root, "insights/newsletter.js"),
  "utf8",
);
const privacyPolicy = fs.readFileSync(
  path.join(root, "privacy-policy/index.html"),
  "utf8",
);

test("public newsletter submissions use the trusted Supabase ingress IP, not forwarded client headers", () => {
  assert.match(handler, /request\.headers\.get\("cf-connecting-ip"\)/);
  assert.doesNotMatch(handler, /request\.headers\.get\("x-forwarded-for"\)/i);
  assert.match(handler, /if \(!networkIdentifier\)/);
});

test("newsletter rate limits are keyed by HMAC hashes for both IP and email", () => {
  assert.match(
    handler,
    /crypto\.subtle\.importKey\(\s*"raw",\s*new TextEncoder\(\)\.encode\(SERVICE_ROLE_KEY\)/,
  );
  assert.match(handler, /scope \+ ":" \+ identifier/);
  assert.match(
    handler,
    /consumeRateLimit\(\s*db,\s*"newsletter_ip",\s*networkIdentifier/,
  );
  assert.match(
    handler,
    /consumeRateLimit\(\s*db,\s*"newsletter_email",\s*email/,
  );
  assert.match(handler, /p_identifier_hash:\s*identifierHash/);
  assert.doesNotMatch(handler, /p_identifier_hash:\s*networkIdentifier/);
  assert.doesNotMatch(handler, /p_identifier_hash:\s*email/);
});

test("newsletter rate limits are bounded, atomic database checks and fail closed", () => {
  assert.match(handler, /newsletter_ip:\s*\{ attempts: 5, windowSeconds: 60 \* 60 \}/);
  assert.match(handler, /newsletter_email:\s*\{ attempts: 3, windowSeconds: 24 \* 60 \* 60 \}/);
  assert.match(handler, /db\.rpc\(\s*"take_business_assessment_rate_limit"/);
  assert.match(handler, /if \(error \|\| !Array\.isArray\(data\) \|\| !data\[0\]\)/);
  assert.match(handler, /Too many subscription attempts\. Please try again later\./);
  assert.match(handler, /}, 429, origin, \{ "Retry-After": String\(retryAfter\) \}\);/);
  assert.match(rateLimitMigration, /'newsletter_ip'::text/);
  assert.match(rateLimitMigration, /'newsletter_email'::text/);
});

test("newsletter accepts bounded JSON objects for submission actions", () => {
  assert.match(handler, /MAX_REQUEST_BYTES = 8 \* 1024/);
  assert.match(handler, /contentLength > MAX_REQUEST_BYTES/);
  assert.match(handler, /new TextEncoder\(\)\.encode\(raw\)\.byteLength > MAX_REQUEST_BYTES/);
  assert.match(handler, /Array\.isArray\(parsed\)/);
});

test("newsletter activation requires a 24-hour email confirmation", () => {
  assert.match(handler, /CONFIRMATION_WINDOW_SECONDS = 24 \* 60 \* 60/);
  assert.match(handler, /confirmation_token_hash/);
  assert.match(handler, /confirmation_expires_at/);
  assert.match(handler, /sendConfirmationEmail\(email, rawToken\)/);
  assert.match(handler, /if \(action === "confirm"\)/);
  assert.match(handler, /\.eq\("status", "pending"\)/);
  assert.match(handler, /\.gt\("confirmation_expires_at", now\)/);
  assert.match(handler, /status: "active",\s*confirmation_token_hash: null/);
  assert.match(doubleOptInMigration, /newsletter_confirmation_state_check/);
  assert.match(
    doubleOptInMigration,
    /status = 'pending'[\s\S]*confirmation_token_hash is not null/,
  );
  assert.match(
    doubleOptInMigration,
    /status = 'active'[\s\S]*confirmed_at is not null/,
  );
});

test("the confirmation email has a deliberate confirmation link and expiry notice", () => {
  assert.match(handler, /#newsletter-confirm=/);
  assert.match(handler, /Confirm subscription/);
  assert.match(handler, /This confirmation link expires in 24 hours/);
  assert.match(handler, /No newsletter issues will be sent unless you confirm/);
  assert.match(newsletterBrowser, /newsletter_action.*confirm/);
  assert.match(newsletterBrowser, /button\.addEventListener\("click"/);
  assert.match(newsletterBrowser, /call\(\{ action: "confirm", token: token \}\)/);
});

test("one-click unsubscribe remains available for pending and active requests", () => {
  const unsubscribe = handler.indexOf('if (action === "unsubscribe")');
  const rateLimit = handler.indexOf('consumeRateLimit(db, "newsletter_ip"');
  assert.ok(unsubscribe >= 0 && rateLimit > unsubscribe);
  assert.match(handler, /"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"/);
  assert.match(handler, /"List-Unsubscribe":/);
  assert.match(handler, /\.in\("status", \["pending", "active"\]\)/);
  assert.match(handler, /confirmation_token_hash: null,[\s\S]*unsubscribe_token_hash: null/);
});

test("the confirmation screen is not activated by a page load alone", () => {
  const confirmationStart = newsletterBrowser.indexOf("function showConfirmation()");
  const unsubscribeStart = newsletterBrowser.indexOf("function showUnsubscribe()");
  assert.ok(confirmationStart >= 0 && unsubscribeStart > confirmationStart);
  const confirmation = newsletterBrowser.slice(confirmationStart, unsubscribeStart);
  assert.match(confirmation, /button\.addEventListener\("click"/);
  assert.match(confirmation, /call\(\{ action: "confirm", token: token \}\)/);
});


test("confirmation email uses the active Insights browser page for manual unsubscribe and the endpoint for one-click", () => {
  assert.match(handler, /#newsletter-unsubscribe=/);
  assert.match(handler, /oneClickUnsubscribeUrl = SUPABASE_URL/);
  assert.match(handler, /"List-Unsubscribe": "<" \+ oneClickUnsubscribeUrl \+ ">"/);
  assert.match(handler, /"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"/);
  assert.match(handler, /safeUnsubscribeUrl = escapeHtml\(unsubscribePageUrl\)/);
  assert.match(handler, /unsubscribePageUrl\s*=\s*"https:\/\/insights\.swayphics\.co\.za\//);
});

test("Privacy Policy describes confirmation, expiry, hashed tokens and rate-limit processing", () => {
  assert.match(privacyPolicy, /subscription remains pending/);
  assert.match(privacyPolicy, /expires after 24 hours/);
  assert.match(privacyPolicy, /cryptographic hashes are stored/);
  assert.match(privacyPolicy, /HMAC-hashed network and email identifiers/);
});

test("subscriber records and rate-limit records remain private to the server role", () => {
  assert.match(subscriberMigration, /alter table public\.newsletter_subscribers enable row level security/i);
  assert.match(
    subscriberMigration,
    /revoke all[^;]*newsletter_subscribers[^;]*public,\s*anon,\s*authenticated/i,
  );
  assert.match(rateLimitMigration, /business_assessment_rate_limits/);
  assert.match(rateLimitMigration, /create or replace function public\.take_business_assessment_rate_limit/i);
  assert.match(rateLimitMigration, /p_scope not in \([\s\S]*newsletter_ip[\s\S]*newsletter_email[\s\S]*\)/);
  assert.doesNotMatch(rateLimitMigration, /security definer/i);
});


test("confirmation email uses the Swayphics Insights logo and brand palette without the former blue top strip", () => {
  assert.ok(handler.includes("Confirm your email to complete your subscription to The Swayphics Edit"));
  assert.ok(handler.includes('cellpadding="0" cellspacing="0" border="0"'));
  assert.ok(handler.includes("@media screen and (max-width: 600px)"));
  assert.ok(handler.includes("assets/swayphics-insights-logo.webp"));
  assert.ok(handler.includes('alt="Swayphics Insights"'));
  assert.ok(handler.includes("#8C52FF"));
  assert.ok(handler.includes("rgba(92,225,230,.14)"));
  assert.ok(handler.includes("#8550E8"));
  assert.ok(handler.includes("#646A75"));
  assert.ok(handler.includes('subject: "Confirm your email for The Swayphics Edit"'));
  assert.ok(!handler.includes("#0152F4"));
  assert.ok(!handler.includes("#002096"));
  assert.ok(!handler.includes("swayphics-logo-320.webp"));
  assert.ok(!handler.includes('height="5" style="height:5px;background-color:#0152F4'));
  assert.ok(handler.includes('href="${safeConfirmationUrl}"'));
  assert.ok(handler.includes('href="${safeUnsubscribeUrl}"'));
});


test("confirmation email communicates the weekly Monday newsletter cadence in HTML and plain text", () => {
  assert.equal((handler.match(/One thoughtful email every Monday/g) || []).length, 2);
  assert.doesNotMatch(handler, /One thoughtful email each month|Sent monthly/i);
});
