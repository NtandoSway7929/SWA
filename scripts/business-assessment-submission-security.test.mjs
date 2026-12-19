import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const endpointPath = resolve(root, "supabase/functions/submit-business-assessment/candidate-v13/index.ts");
const helperPath = resolve(root, "supabase/functions/submit-business-assessment/candidate-v13/request-security.mjs");
const endpoint = readFileSync(endpointPath, "utf8");

const originBlock = endpoint.match(/const ALLOWED_ORIGINS = new Set\(\[([\s\S]*?)\]\);/);
assert.ok(originBlock, "the public endpoint must define an explicit CORS origin allowlist");
const allowedOrigins = [...originBlock[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
assert.deepEqual(
    allowedOrigins,
    ["https://swayphics.co.za", "https://www.swayphics.co.za"],
    "only the current Swayphics production domains may receive browser CORS access"
);
assert.ok(!endpoint.includes(".vercel.app"),
    "retired Vercel preview origins must not remain in the public endpoint allowlist");
const { getTrustedClientIp, readBoundedRequestText, isJsonContentType } = await import(pathToFileURL(helperPath).href);

function requestWithHeaders(headers) {
    return new Request("https://example.supabase.co/functions/v1/submit-business-assessment", {
        headers
    });
}

for (const validType of ["application/json", "Application/JSON", "application/json; charset=utf-8"]) {
    assert.equal(isJsonContentType(validType), true,
        "a JSON media type with optional parameters must be accepted");
}
for (const invalidType of [
    "",
    "text/plain",
    "text/plain; application/json",
    "application/jsonp",
    "application/x-www-form-urlencoded",
    null,
    42
]) {
    assert.equal(isJsonContentType(invalidType), false,
        "non-JSON media types must be rejected");
}

const boundedRequest = new Request(
    "https://example.supabase.co/functions/v1/submit-business-assessment",
    { method: "POST", body: '{"ok":true}' }
);
assert.equal(
    await readBoundedRequestText(boundedRequest, 32),
    '{"ok":true}',
    "a body within the byte limit is read successfully"
);

let oversizedStreamCancelled = false;
const oversizedStream = new ReadableStream({
    start(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(32)));
    },
    cancel() {
        oversizedStreamCancelled = true;
    }
});
const oversizedRequest = new Request(
    "https://example.supabase.co/functions/v1/submit-business-assessment",
    { method: "POST", body: oversizedStream, duplex: "half" }
);
await assert.rejects(
    () => readBoundedRequestText(oversizedRequest, 16),
    (error) => error.status === 413,
    "an oversized streamed body is rejected while it is being read"
);
assert.equal(
    oversizedStreamCancelled,
    true,
    "the request stream is cancelled immediately when it exceeds the byte limit"
);

const declaredOversizedRequest = {
    headers: new Headers({ "content-length": "16001" }),
    body: null
};
await assert.rejects(
    () => readBoundedRequestText(declaredOversizedRequest, 16000),
    (error) => error.status === 413,
    "an oversized declared content length is rejected before reading the body"
);

// The helper accepts only cf-connecting-ip; its provenance depends on the hosted ingress trust boundary.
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

const bodyParserStart = endpoint.indexOf("async function parseRequestBody(");
const bodyParserEnd = endpoint.indexOf("\n}", bodyParserStart);
const bodyParser = endpoint.slice(bodyParserStart, bodyParserEnd);
assert.ok(
    bodyParser.includes("readBoundedRequestText(request, MAX_BODY_BYTES)") &&
    bodyParser.indexOf("readBoundedRequestText") < bodyParser.indexOf("JSON.parse"),
    "the endpoint must enforce its byte limit in the stream reader before parsing JSON"
);
assert.match(endpoint, /isJsonContentType\(contentType\)/,
    "the public endpoint must use an exact JSON media type check");

assert.ok(!endpoint.includes("request.text()"),
    "the endpoint must not buffer the entire request body before enforcing the byte limit");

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

const corsStart = endpoint.indexOf("function corsHeaders(");
const corsEnd = endpoint.indexOf("\nfunction jsonResponse(", corsStart);
const corsBlock = endpoint.slice(corsStart, corsEnd);
assert.ok(corsBlock.includes('"Vary": "Origin"'),
    "CORS responses must vary by request origin");
assert.ok(corsBlock.includes('headers["Access-Control-Allow-Origin"] = origin'),
    "CORS may echo only an origin that passed the explicit allowlist");
assert.ok(!corsBlock.includes('"*"'),
    "the public assessment endpoint must not use wildcard CORS");
const optionsStart = endpoint.indexOf('if (request.method === "OPTIONS")');
const optionsEnd = endpoint.indexOf('if (request.method !== "POST")', optionsStart);
const optionsBlock = endpoint.slice(optionsStart, optionsEnd);
assert.ok(optionsBlock.includes("status: 403") && optionsBlock.includes("status: 204"),
    "preflight requests must reject unapproved origins and return 204 for approved origins");

const completeRateLimitFailure = completeHandler.slice(completeLimit);
assert.ok(completeRateLimitFailure.includes("Business assessment rate limiting failed."),
    "assessment rate-limit infrastructure errors must be logged");
assert.ok(completeRateLimitFailure.includes("}, 503, origin)"),
    "assessment rate-limit infrastructure errors must fail closed with HTTP 503");
const rateLimitResponse = endpoint.slice(
    endpoint.indexOf("function rateLimitedResponse("),
    endpoint.indexOf("\nasync function parseRequestBody(", endpoint.indexOf("function rateLimitedResponse("))
);
assert.ok(rateLimitResponse.includes("429") && rateLimitResponse.includes('"Retry-After"'),
    "rate-limit denials must return HTTP 429 with a Retry-After header");

console.log("Business assessment submission IP/rate-limit security tests passed.");
