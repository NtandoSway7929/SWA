import assert from "node:assert/strict";

const stagingUrl = process.env.SWAYPHICS_STAGING_SUPABASE_URL;
const publishableKey = process.env.SWAYPHICS_STAGING_PUBLISHABLE_KEY;
const allowedOrigin = "https://swayphics.co.za";

if (!stagingUrl || !publishableKey) {
  console.error(
    "Set SWAYPHICS_STAGING_SUPABASE_URL and SWAYPHICS_STAGING_PUBLISHABLE_KEY before running this smoke test.",
  );
  process.exit(1);
}

if (!/^https:\/\//i.test(stagingUrl)) {
  throw new Error("The staging Supabase URL must use HTTPS.");
}

if (publishableKey === process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("Do not use a service-role key for this smoke test.");
}

const endpoint = stagingUrl.replace(/\/+$/, "") +
  "/functions/v1/submit-testimonial";

const headers = {
  "apikey": publishableKey,
  "Origin": allowedOrigin,
};

async function request(path, init = {}) {
  return fetch(endpoint + path, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
    signal: AbortSignal.timeout(15000),
  });
}

function report(label, response, expectedStatus) {
  assert.equal(
    response.status,
    expectedStatus,
    label + ": unexpected HTTP status",
  );
  console.log("PASS " + label + " (" + response.status + ")");
}

const preflight = await request("", {
  method: "OPTIONS",
  headers: {
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "apikey,content-type",
  },
});
report("CORS preflight", preflight, 204);
assert.equal(
  preflight.headers.get("access-control-allow-origin"),
  allowedOrigin,
  "CORS must allow the Swayphics production origin",
);
assert.match(
  preflight.headers.get("access-control-allow-methods") || "",
  /POST/,
  "CORS must allow POST",
);

const methodCheck = await request("", { method: "GET" });
report("Reject unsupported method", methodCheck, 405);

const wrongContentType = await request("", {
  method: "POST",
  headers: { "Content-Type": "text/plain" },
  body: "not-json",
});
report("Reject non-JSON body", wrongContentType, 415);

const missingConsent = await request("", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "Staging Smoke Test",
    quote: "This invalid request must not create a testimonial row.",
    rating: 5,
    publication_consent: false,
  }),
});
report("Reject missing publication consent", missingConsent, 400);

const disallowedOrigin = await fetch(endpoint, {
  method: "POST",
  headers: {
    "apikey": publishableKey,
    "Origin": "https://example.invalid",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ website: "" }),
  signal: AbortSignal.timeout(15000),
});
report("Reject unapproved origin", disallowedOrigin, 403);

const honeypot = await request("", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ website: "automated-smoke-test" }),
});
report("Accept honeypot without storing", honeypot, 200);
const honeypotBody = await honeypot.json();
assert.equal(honeypotBody.ok, true);

console.log(
  "All staging HTTP smoke checks passed. No testimonial records were submitted.",
);
