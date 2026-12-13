import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const endpointPath = resolve(root, "supabase/functions/submit-business-assessment/index.ts");
const helperPath = resolve(root, "supabase/functions/submit-business-assessment/request-security.mjs");
const endpoint = readFileSync(endpointPath, "utf8");

const originBlock = endpoint.match(/const ALLOWED_ORIGINS = new Set\\(\\[([\\s\\S]*?)\\]\\);/);
assert.ok(originBlock, "the public endpoint must define an explicit CORS origin allowlist");
const allowedOrigins = [...originBlock[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
assert.deepEqual(
    allowedOrigins,
    ["https://swayphics.co.za", "https://www.swayphics.co.za"],
    "only the current Swayphics production domains may receive browser CORS access"
);
assert.ok(!endpoint.includes(".vercel.app"),
    "retired Vercel preview origins must not remain in the public endpoint allowlist");
const { getTrustedClientIp } = await import(pathToFileURL(helperPath).href);

function requestWithHeaders(headers) {
    return new Request("https://example.supabase.co/functions/v1/submit-business-assessment", {
        headers
    });
}

// Only the Supabase platform-controlled cf-connecting-ip value is accepted.
assert.equal(
    getTrustedClientIp(requestWithHeaders({
        "cf-connecting-ip": "203.0.113.19",
        "x-forwarded-for": "198.51.100.42",
        "x-real-ip": "192.0.2.5"
    })),
    "203.0.113.19",
    "the platform client IP wins even when other forwarding headers are present"
);

assert.equal(
    getTrustedClientIp(requestWithHeaders({
        "x-forwarded-for": "198.51.100.42",
        "x-real-ip": "192.0.2.5"
    })),
    null,
    "caller-controlled forwarding headers cannot supply the rate-limit identity"
);

assert.equal(
    getTrustedClientIp(requestWithHeaders({
        "cf-connecting-ip": "2001:db8::1"
    })),
    "2001:db8::1",
    "a valid IPv6 client address is accepted"
);

for (const invalidAddress of [
    "not-an-ip",
    "256.1.1.1",
    "203.0.113.999",
    "203.0.113.19:443",
    "01.2.3.4",
    "2001:db8:::1"
]) {
    assert.equal(
        getTrustedClientIp(requestWithHeaders({
            "cf-connecting-ip": invalidAddress
        })),
        null,
        `an invalid IP address is rejected: ${invalidAddress}`
    );
}

assert.equal(
    getTrustedClientIp(requestWithHeaders({
        "cf-connecting-ip": " "
    })),
    null,
    "an empty platform IP is treated as unavailable"
);

assert.equal(
    getTrustedClientIp(requestWithHeaders({
        "cf-connecting-ip": "203.0.113.19, 198.51.100.42"
    })),
    null,
    "a multi-value IP header is rejected rather than ambiguously keyed"
);

assert.equal(
    getTrustedClientIp(requestWithHeaders({
        "cf-connecting-ip": "x".repeat(81)
    })),
    null,
    "oversized IP header values are rejected"
);

assert.equal(getTrustedClientIp(null), null, "missing request objects fail closed");

const completeStart = endpoint.indexOf("async function completeAssessment(");
const contactStart = endpoint.indexOf("async function requestContact(", completeStart);
const serveStart = endpoint.indexOf("Deno.serve(", contactStart);
assert.ok(completeStart >= 0 && contactStart > completeStart && serveStart > contactStart,
    "the endpoint must retain the expected handler boundaries");

const completeHandler = endpoint.slice(completeStart, contactStart);
const completeNormalize = completeHandler.indexOf("normalizeAssessmentPayload(body)");
const completeIp = completeHandler.indexOf("getTrustedClientIp(request)");
const completeMissingIp = completeHandler.indexOf("if (!clientIp)");
const completeLimit = completeHandler.indexOf('enforceRateLimit(supabase, "assessment_ip"');
const idempotencyLookup = completeHandler.indexOf('const existingResult = await supabase');

assert.ok(
    completeNormalize >= 0 &&
    completeNormalize < completeIp &&
    completeIp < completeMissingIp &&
    completeMissingIp < completeLimit &&
    completeLimit < idempotencyLookup,
    "assessment IP rate limiting must fail closed and run before idempotency replay lookup"
);
assert.doesNotMatch(completeHandler, /if\s*\(clientIp\)\s*\{/,
    "assessment rate limiting must never be skipped when the IP is absent");

const contactHandler = endpoint.slice(contactStart, serveStart);
const contactIp = contactHandler.indexOf("getTrustedClientIp(request)");
const contactMissingIp = contactHandler.indexOf("if (!clientIp)");
const contactIpLimit = contactHandler.indexOf('enforceRateLimit(supabase, "contact_ip"');
const contactEmailLimit = contactHandler.indexOf('enforceRateLimit(supabase, "contact_email"');
const contactRpc = contactHandler.indexOf('supabase.rpc("request_business_assessment_contact"');

assert.ok(
    contactIp >= 0 &&
    contactIp < contactMissingIp &&
    contactMissingIp < contactIpLimit &&
    contactIpLimit < contactRpc &&
    contactEmailLimit > contactIpLimit &&
    contactEmailLimit < contactRpc,
    "contact requests must require and enforce the trusted IP limit before the contact RPC"
);
assert.doesNotMatch(contactHandler, /if\s*\(clientIp\)\s*\{/,
    "contact IP rate limiting must never be optional");

assert.match(contactHandler, /Business assessment contact rate limiting failed\.[\s\S]*?temporarily unavailable[\s\S]*?503/,
    "contact rate-limit infrastructure failures must return 503, not a validation error");
assert.ok(!endpoint.includes('headers.get("x-forwarded-for")') &&
    !endpoint.includes('headers.get("x-real-ip")'),
    "the endpoint must not read caller-controlled forwarding headers");
const helperSource = readFileSync(helperPath, "utf8");
assert.ok(helperSource.includes('request.headers.get("cf-connecting-ip")'),
    "the IP helper must read the Supabase platform-controlled header");
assert.ok(!helperSource.includes('headers.get("x-forwarded-for")') &&
    !helperSource.includes('headers.get("x-real-ip")'),
    "the IP helper must not read caller-controlled forwarding headers");

console.log("Business assessment submission IP/rate-limit security tests passed.");
