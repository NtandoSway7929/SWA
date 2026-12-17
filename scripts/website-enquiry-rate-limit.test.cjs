"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

const endpoint = read("supabase/functions/submit-enquiry/index.ts");
const migration = read("supabase/migrations/20261217160000_swayphics_enquiry_atomic_rate_limit.sql");
const workflow = read(".github/workflows/validate-site.yml");

test("enquiry handler consumes the database rate-limit RPC instead of counting enquiry rows", () => {
  assert.match(endpoint, /consume_swayphics_enquiry_rate_limit/);
  assert.doesNotMatch(endpoint, /\.from\(["']website_enquiries["']\)[\s\S]{0,300}\.select\(/);
  assert.match(endpoint, /permitted !== true/);
  assert.match(endpoint, /rateLimitError/);
  assert.match(endpoint, /errorResponse\([\s\S]{0,180},\s*429,\s*origin/);
  assert.match(endpoint, /,\s*503,\s*origin/);
});

test("email and IP identifiers are HMACed with a server-only key", () => {
  assert.match(endpoint, /crypto\.subtle\.importKey\(/);
  assert.match(endpoint, /new TextEncoder\(\)\.encode\(SERVICE_ROLE_KEY\)/);
  assert.match(endpoint, /hash\("email", email\)/);
  assert.match(endpoint, /hash\("ip", ip\)/);
  assert.match(endpoint, /cf-connecting-ip/);
  assert.doesNotMatch(endpoint, /x-forwarded-for|x-real-ip/i, "do not trust caller-controlled forwarding headers for rate limits");
  assert.doesNotMatch(endpoint, /console\.(?:log|error)\([^\n]*(?:email|clientIp)/i);
});

test("request body is bounded before JSON parsing", () => {
  assert.match(endpoint, /MAX_REQUEST_BODY_BYTES = 16 \* 1024/);
  assert.match(endpoint, /request\.body\?\.getReader\(\)/);
  assert.match(endpoint, /totalBytes > MAX_REQUEST_BODY_BYTES/);
  assert.match(endpoint, /rawBody === null/);
});

test("database buckets are private, short-lived and service-role-only", () => {
  assert.match(migration, /create table public\.swayphics_enquiry_rate_limits/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.swayphics_enquiry_rate_limits\s+from public, anon, authenticated/i);
  assert.match(migration, /grant all on table public\.swayphics_enquiry_rate_limits to service_role/i);
  assert.match(migration, /revoke all on function public\.consume_swayphics_enquiry_rate_limit\(text, text\)\s+from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.consume_swayphics_enquiry_rate_limit\(text, text\)\s+to service_role/i);
  assert.match(migration, /window_started_at < v_now - interval '24 hours'/i);
});

test("database RPC atomically enforces the agreed email ceiling and the added IP ceiling", () => {
  assert.match(migration, /security invoker\s+set search_path = ''/i);
  assert.match(migration, /on conflict \(identifier_kind, identifier_hash\)\s+do update set/i);
  assert.match(migration, /interval '10 minutes'/i);
  assert.match(migration, /v_email_attempts <= 3/);
  assert.match(migration, /v_ip_attempts <= 10/);
  assert.match(migration, /p_email_hash is null or v_email_attempts <= 3/);
});

test("site validation workflow runs the enquiry limiter regression suite", () => {
  assert.match(
    workflow,
    /node --test scripts\/website-enquiry-rate-limit\.test\.cjs/,
  );
});
