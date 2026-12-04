import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "../src/index.js";

const ORIGINAL_FETCH = globalThis.fetch;
const VALID_DSN =
  "https://053e32b61ce722dd31d64ec27cbd613a@o4512540092923904.ingest.us.sentry.io/4512540160425984";
const ENVELOPE =
  JSON.stringify({ dsn: VALID_DSN }) +
  "\n" +
  JSON.stringify({ type: "event" }) +
  "\n" +
  JSON.stringify({ message: "worker tunnel test" }) +
  "\n";
const LOCAL_ORIGIN = "http://127.0.0.1:5500";

function makeRequest({
  method = "POST",
  body = ENVELOPE,
  origin = LOCAL_ORIGIN,
  contentType = "application/x-sentry-envelope"
} = {}) {
  const headers = new Headers();
  if (origin) headers.set("Origin", origin);
  if (contentType) headers.set("Content-Type", contentType);
  if (body !== undefined && body !== null) {
    return new Request("https://swayphics.co.za/18gn2xp", {
      method,
      headers,
      body
    });
  }
  return new Request("https://swayphics.co.za/18gn2xp", { method, headers });
}

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

test("forwards an allowlisted envelope without forwarding cookies or auth", async () => {
  let forwarded;
  globalThis.fetch = async (url, init) => {
    forwarded = { url: String(url), init };
    return new Response(null, {
      status: 200,
      headers: {
        "Retry-After": "0",
        "X-Sentry-Rate-Limits": ""
      }
    });
  };

  const request = makeRequest();
  const response = await worker.fetch(request);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), LOCAL_ORIGIN);
  assert.equal(
    forwarded.url,
    "https://o4512540092923904.ingest.us.sentry.io/api/4512540160425984/envelope/?sentry_version=7&sentry_key=053e32b61ce722dd31d64ec27cbd613a"
  );
  assert.equal(forwarded.init.method, "POST");
  assert.equal(forwarded.init.headers["Content-Type"], "application/x-sentry-envelope");
  assert.equal(new TextDecoder().decode(forwarded.init.body), ENVELOPE);
  assert.equal("Authorization" in forwarded.init.headers, false);
  assert.equal("Cookie" in forwarded.init.headers, false);
});

test("accepts the browser SDK cross-origin text/plain envelope and normalises it upstream", async () => {
  let forwarded;
  globalThis.fetch = async (url, init) => {
    forwarded = { url: String(url), init };
    return new Response(null, { status: 200 });
  };

  const response = await worker.fetch(
    makeRequest({ contentType: "text/plain;charset=UTF-8" })
  );

  assert.equal(response.status, 200);
  assert.equal(
    forwarded.url,
    "https://o4512540092923904.ingest.us.sentry.io/api/4512540160425984/envelope/?sentry_version=7&sentry_key=053e32b61ce722dd31d64ec27cbd613a"
  );
  assert.equal(forwarded.init.headers["Content-Type"], "application/x-sentry-envelope");
  assert.equal(new TextDecoder().decode(forwarded.init.body), ENVELOPE);
});

test("rejects an unapproved origin before making an upstream request", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response(null, { status: 200 });
  };

  const response = await worker.fetch(makeRequest({ origin: "https://attacker.example" }));
  assert.equal(response.status, 403);
  assert.equal(upstreamCalled, false);
});

test("rejects a different Sentry DSN before forwarding", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response(null, { status: 200 });
  };

  const invalidEnvelope =
    JSON.stringify({
      dsn: "https://otherkey@o4512540092923904.ingest.us.sentry.io/4512540160425984"
    }) +
    "\n{}\n";
  const response = await worker.fetch(makeRequest({ body: invalidEnvelope }));

  assert.equal(response.status, 403);
  assert.equal(upstreamCalled, false);
});

test("answers an approved local CORS preflight without forwarding", async () => {
  let upstreamCalled = false;
  globalThis.fetch = async () => {
    upstreamCalled = true;
    return new Response(null, { status: 200 });
  };

  const response = await worker.fetch(makeRequest({ method: "OPTIONS", body: null }));
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), LOCAL_ORIGIN);
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");
  assert.equal(upstreamCalled, false);
});

test("rejects non-tunnel paths and unsupported content types", async () => {
  const wrongPath = new Request("https://swayphics.co.za/other", {
    method: "POST",
    headers: { Origin: LOCAL_ORIGIN, "Content-Type": "application/x-sentry-envelope" },
    body: ENVELOPE
  });
  assert.equal((await worker.fetch(wrongPath)).status, 404);

  assert.equal(
    (await worker.fetch(makeRequest({ contentType: "application/json" }))).status,
    415
  );
});
