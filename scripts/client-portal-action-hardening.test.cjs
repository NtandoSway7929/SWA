"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

const portal = read("client-portal/index.html");
const upload = read("supabase/functions/upload-client-onboarding-assets/index.ts");
const documents = read("supabase/functions/client-portal-documents/index.ts");
const migration = read("supabase/migrations/20261217180000_client_portal_action_rate_limits.sql");

test("portal token is removed from the address bar before subsequent page work", () => {
  assert.match(portal, /<meta name="referrer" content="no-referrer">/i);
  assert.match(portal, /cleanUrl\.searchParams\.delete\("token"\)/);
  assert.match(portal, /history\.replaceState/);
  assert.match(portal, /sessionStorage\.setItem\("swayphics_portal_token",urlToken\)/);
});

test("onboarding uploads are body-bounded, rate-limited and signature-checked", () => {
  assert.match(upload, /MAX_REQUEST_BODY_BYTES = MAX_BATCH_BYTES \+ 2 \* 1024 \* 1024/);
  assert.match(upload, /readLimitedBody\(req, MAX_REQUEST_BODY_BYTES\)/);
  assert.match(upload, /consume_client_portal_action_rate_limit/);
  assert.match(upload, /p_limit: 5/);
  assert.match(upload, /hasValidFileSignature/);
  assert.doesNotMatch(upload, /image\/svg\+xml/);
});

test("client document operations are bounded and rate-limited", () => {
  assert.match(documents, /MAX_REQUEST_BODY_BYTES = 16 \* 1024/);
  assert.match(documents, /readLimitedBody\(req, MAX_REQUEST_BODY_BYTES\)/);
  assert.match(documents, /consume_client_portal_action_rate_limit/);
  assert.match(documents, /p_limit: 30/);
  assert.match(documents, /Retry-After/);
});

test("rate limit records contain only token hashes and are service-role-only", () => {
  assert.match(migration, /token_hash text not null check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.client_portal_action_rate_limits from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.consume_client_portal_action_rate_limit[\s\S]*to service_role/i);
  assert.match(migration, /for update/i.test(migration) ? /on conflict/ : /on conflict/);
  assert.match(migration, /file_size_limit = 15728640/);
  assert.doesNotMatch(migration, /image\/svg\+xml/);
});
