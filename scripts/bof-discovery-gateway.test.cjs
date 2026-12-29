"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { webcrypto } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

let workerModule;
let gateModule;
test("load Worker handler and isolated crawler gate logic", async () => {
  workerModule = await import("../cloudflare/workers/bof-discovery-gateway/src/worker-handler.js");
  gateModule = await import("../cloudflare/workers/bof-discovery-gateway/src/crawler-concurrency-gate.js");
  assert.equal(typeof workerModule.default.fetch, "function");
  assert.equal(typeof gateModule.CrawlerConcurrencyGateLogic, "function");
});

const worker = (...args) => workerModule.default.fetch(...args);
const disabledEnv = { BOF_DISCOVERY_ENABLED: "false" };
const enabledEnv = {
  BOF_DISCOVERY_ENABLED: "true",
  SEARXNG_URL: "https://searxng.internal.example/",
  CRAWL4AI_URL: "https://crawl4ai.internal.example/",
  CRAWL4AI_TOKEN: "crawler-secret",
  CF_ACCESS_CLIENT_ID: "access-client-id",
  CF_ACCESS_CLIENT_SECRET: "access-client-secret",
  BOF_SIGNING_SECRET: "0123456789abcdef0123456789abcdef0123456789abcdef",
  BOF_RATE_LIMITER: {
    limit: async () => ({ success: true })
  },
  BOF_CRAWL_GATE: null
};

function createFakeCrawlerGate(env) {
  let lock = null;
  const sql = {
    exec(query, ...bindings) {
      if (query.includes("CREATE TABLE IF NOT EXISTS bof_crawler_gate_lock")) {
        return { toArray: () => [] };
      }
      if (query.includes("SELECT lease_expires_at FROM bof_crawler_gate_lock")) {
        return { toArray: () => lock ? [{ lease_expires_at: lock.lease_expires_at }] : [] };
      }
      if (query.includes("INSERT INTO bof_crawler_gate_lock")) {
        lock = { lease_token: bindings[0], lease_expires_at: bindings[1] };
        return { toArray: () => [] };
      }
      if (query.includes("DELETE FROM bof_crawler_gate_lock")) {
        if (lock && lock.lease_token === bindings[0]) lock = null;
        return { toArray: () => [] };
      }
      throw new Error("Unexpected fake SQLite statement: " + query);
    }
  };
  const ctx = {
    storage: {
      sql,
      transactionSync(callback) {
        return callback();
      }
    }
  };
  return {
    object: new gateModule.CrawlerConcurrencyGateLogic(ctx, env, {
      validPublicWebUrl: workerModule.validPublicWebUrl,
      crawlCandidate: workerModule.crawlCandidate
    }),
    get lock() { return lock; },
    setLock(value) { lock = value; }
  };
}

function createCrawlerGateBinding(envFactory) {
  let fake;
  return {
    getByName(name) {
      assert.equal(name, "bof-crawl4ai-global");
      if (!fake) fake = createFakeCrawlerGate(envFactory());
      return { fetch: (input, init) => fake.object.fetch(input instanceof Request ? input : new Request(input, init)) };
    }
  };
}

function makeGateRequest(candidate = { url: "https://example.org/", title: "Example business" }) {
  return new Request("https://bof-crawl-gate.internal/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ candidate })
  });
}

enabledEnv.BOF_CRAWL_GATE = createCrawlerGateBinding(() => enabledEnv);


async function makeCandidateToken(payload, secret) {
  const encoder = new TextEncoder();
  const data = encoder.encode(JSON.stringify(payload));
  const key = await webcrypto.subtle.importKey(
    "raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = new Uint8Array(await webcrypto.subtle.sign("HMAC", key, data));
  const encode = (bytes) => Buffer.from(bytes).toString("base64url");
  return encode(data) + "." + encode(signature);
}

test("health reports disabled status without provider credentials", async () => {
  const response = await worker(new Request("https://bof-api.example/health"), disabledEnv);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.live_discovery_enabled, false);
  assert.equal(body.provider_configuration_ready, false);
  assert.equal(body.rate_limit_binding_ready, false);
});

test("provider execution fails closed when the required rate-limit binding is absent", async () => {
  const env = { ...enabledEnv };
  delete env.BOF_RATE_LIMITER;
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error("provider must not be called"); };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/discover", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.7"
      },
      body: JSON.stringify({ query: "plumber", location: "Pretoria" })
    }), env);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "provider_configuration_missing");
    assert.equal(calls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("discovery is disabled by default", async () => {
  const response = await worker(new Request("https://bof-api.example/v1/discover", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: "plumber", location: "Pretoria" })
  }), disabledEnv);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "provider_execution_disabled");
});

test("rejects unapproved browser origins", async () => {
  const response = await worker(new Request("https://bof-api.example/health", {
    headers: { origin: "https://attacker.example" }
  }), disabledEnv);
  assert.equal(response.status, 403);
});

test("unknown routes are not exposed", async () => {
  const response = await worker(new Request("https://bof-api.example/admin"), disabledEnv);
  assert.equal(response.status, 404);
});

test("SearXNG discovery returns signed candidates but never invokes Crawl4AI", async () => {
  const originalFetch = global.fetch;
  const calls = [];
  const rateLimitCalls = [];
  const env = {
    ...enabledEnv,
    BOF_RATE_LIMITER: {
      limit: async (input) => {
        rateLimitCalls.push(input);
        return { success: true };
      }
    }
  };
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    assert.equal(String(url), "https://searxng.internal.example/search");
    assert.equal(init.method, "POST");
    assert.equal(init.headers["content-type"], "application/x-www-form-urlencoded");
    assert.match(init.body, /q=plumber(?:\+|%20)Pretoria/);
    assert.equal(init.headers["cf-access-client-id"], enabledEnv.CF_ACCESS_CLIENT_ID);
    return new Response(JSON.stringify({ results: [
      { title: "Example Plumbing", url: "https://example.org/", content: "Business profile" },
      { title: "Duplicate", url: "https://example.org/#duplicate", content: "Duplicate source" },
      { title: "Private address", url: "http://127.0.0.1/admin", content: "Must be rejected" }
    ] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/discover", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://swayphics.co.za",
        "cf-connecting-ip": "198.51.100.7"
      },
      body: JSON.stringify({ query: "plumber", location: "Pretoria" })
    }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.state, "candidates_found");
    assert.equal(body.discovery.candidates.length, 1);
    assert.equal(typeof body.discovery.candidates[0].candidate_token, "string");
    assert.equal(body.retrieval.state, "not_attempted");
    assert.equal(calls.length, 1);
    assert.equal(rateLimitCalls.length, 1);
    assert.equal(rateLimitCalls[0].delta, 1);
    assert.match(rateLimitCalls[0].key, /^ip:/);
    assert.equal(rateLimitCalls[0].key.includes("198.51.100.7"), false);
    assert.equal(calls[0].url.includes("127.0.0.1"), false);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("access-control-allow-origin"), "https://swayphics.co.za");
  } finally {
    global.fetch = originalFetch;
  }
});

test("rate-limited discovery returns 429 before contacting SearXNG", async () => {
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("SearXNG must not be called after a rate-limit denial");
  };
  const env = {
    ...enabledEnv,
    BOF_RATE_LIMITER: {
      limit: async ({ key, delta }) => {
        assert.match(key, /^ip:/);
        assert.equal(delta, 1);
        return { success: false };
      }
    }
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/discover", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.8"
      },
      body: JSON.stringify({ query: "plumber", location: "Pretoria" })
    }), env);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal((await response.json()).code, "request_rate_limited");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("rate-limiter failures fail closed before contacting SearXNG", async () => {
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("SearXNG must not be called when the limiter is unavailable");
  };
  const env = {
    ...enabledEnv,
    BOF_RATE_LIMITER: { limit: async () => { throw new Error("binding unavailable"); } }
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/discover", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.9"
      },
      body: JSON.stringify({ query: "plumber", location: "Pretoria" })
    }), env);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "request_protection_unavailable");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Crawl4AI is not called before explicit visitor confirmation", async () => {
  const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      candidate_token: "forged",
      confirmation_decision: "pending",
      identity_confirmation_id: ""
    })
  }), enabledEnv);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "explicit_confirmation_required");
});

test("retrieval accepts only a valid signed candidate after explicit confirmation", async () => {
  const expiry = Date.now() + 60_000;
  const rateLimitCalls = [];
  const env = {
    ...enabledEnv,
    BOF_RATE_LIMITER: {
      limit: async (input) => {
        rateLimitCalls.push(input);
        return { success: true };
      }
    }
  };
  const payload = {
    request_id: "request-1",
    candidate_id: "candidate-1",
    url: "https://example.org/",
    title: "Example business",
    domain: "example.org",
    snippet: "A sample public business page",
    expires_at: expiry
  };
  const token = await makeCandidateToken(payload, enabledEnv.BOF_SIGNING_SECRET);
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async (url, init) => {
    calls += 1;
    assert.equal(String(url), "https://crawl4ai.internal.example/crawl");
    assert.equal(init.headers.authorization, "Bearer crawler-secret");
    assert.equal(init.headers["cf-access-client-secret"], enabledEnv.CF_ACCESS_CLIENT_SECRET);
    const requestPayload = JSON.parse(init.body);
    assert.deepEqual(requestPayload.urls, ["https://example.org/"]);
    assert.equal(requestPayload.crawler_config.params.check_robots_txt, true);
    return new Response(JSON.stringify([{
      success: true,
      url: "https://example.org/",
      status_code: 200,
      metadata: { title: "Example business" },
      markdown: { raw_markdown: "# Example business\nPublic page content" }
    }]), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.10"
      },
      body: JSON.stringify({
        candidate_token: token,
        confirmation_decision: "confirm",
        identity_confirmation_id: "visitor-confirmation-1"
      })
    }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.state, "retrieved");
    assert.equal(body.retrieval.independently_verified, false);
    assert.match(body.retrieval.markdown, /Example business/);
    assert.equal(rateLimitCalls.length, 1);
    assert.equal(rateLimitCalls[0].delta, 3);
    assert.match(rateLimitCalls[0].key, /^ip:/);
    assert.equal(calls, 1);
  } finally {
    global.fetch = originalFetch;
  }
});

test("expired or tampered candidate tokens are rejected before Crawl4AI", async () => {
  const payload = {
    request_id: "request-2", candidate_id: "candidate-2",
    url: "https://example.org/", title: "Example", domain: "example.org",
    snippet: "Expired", expires_at: Date.now() - 1
  };
  const token = await makeCandidateToken(payload, enabledEnv.BOF_SIGNING_SECRET);
  const originalFetch = global.fetch;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error("must not call provider"); };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        candidate_token: token,
        confirmation_decision: "confirm",
        identity_confirmation_id: "visitor-confirmation-2"
      })
    }), enabledEnv);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "candidate_token_expired");
    assert.equal(calls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("SearXNG host config uses POST, strict search and the minimum upstream engine set", () => {
  const settings = fs.readFileSync(
    path.join(__dirname, "../deploy/bof-discovery/searxng/settings.yml"),
    "utf8"
  );
  assert.match(settings, /keep_only:\s*\n\s*- duckduckgo/);
  assert.match(settings, /safe_search:\s*2/);
  assert.match(settings, /formats:[\s\S]*?- json/);
  assert.match(settings, /method:\s*"POST"/);
  assert.match(settings, /secret_key:\s*"replace-this-at-install-time"/);
});


test("both private Tunnel origins require connector-side Access JWT validation", () => {
  const tunnelConfig = fs.readFileSync(
    path.join(__dirname, "../deploy/bof-discovery/cloudflared-config.example.yml"),
    "utf8"
  );
  const runbook = fs.readFileSync(
    path.join(__dirname, "../deploy/bof-discovery/oci-always-free-runbook.md"),
    "utf8"
  );
  const searxngStart = tunnelConfig.indexOf("- hostname: searxng-api.swayphics.co.za");
  const crawlerStart = tunnelConfig.indexOf("- hostname: crawl4ai-api.swayphics.co.za");
  const fallbackStart = tunnelConfig.indexOf("- service: http_status:404");
  assert.ok(searxngStart >= 0 && crawlerStart > searxngStart && fallbackStart > crawlerStart);

  const searxngRoute = tunnelConfig.slice(searxngStart, crawlerStart);
  const crawlerRoute = tunnelConfig.slice(crawlerStart, fallbackStart);
  for (const route of [searxngRoute, crawlerRoute]) {
    assert.match(route, /originRequest:\s*\n\s+access:\s*\n\s+required:\s*true/);
    assert.match(route, /teamName:\s*REPLACE_WITH_ACCESS_TEAM_NAME/);
  }
  assert.match(searxngRoute, /audTag:\s*\n\s+- REPLACE_WITH_SEARXNG_ACCESS_APP_AUD/);
  assert.match(crawlerRoute, /audTag:\s*\n\s+- REPLACE_WITH_CRAWL4AI_ACCESS_APP_AUD/);
  assert.match(tunnelConfig, /- service: http_status:404/);

  const accessAppsPosition = runbook.indexOf("Create two self-hosted Access applications");
  const dnsRoutePosition = runbook.indexOf('cloudflared tunnel route dns');
  const connectorStartPosition = runbook.indexOf("systemctl enable --now bof-cloudflared.service");
  assert.ok(accessAppsPosition >= 0 && dnsRoutePosition > accessAppsPosition);
  assert.ok(connectorStartPosition > dnsRoutePosition);
  assert.match(runbook, /Service Auth policies enforce authentication at Cloudflare's edge/);
  assert.match(runbook, /cloudflared.*validates the signed Access JWT/i);
});

test("Worker requires the weighted rate-limit binding in its deploy template", () => {
  const config = fs.readFileSync(
    path.join(__dirname, "../cloudflare/workers/bof-discovery-gateway/wrangler.toml.example"),
    "utf8"
  );
  const workerSource = fs.readFileSync(
    path.join(__dirname, "../cloudflare/workers/bof-discovery-gateway/src/worker-handler.js"),
    "utf8"
  );
  const gateSource = fs.readFileSync(
    path.join(__dirname, "../cloudflare/workers/bof-discovery-gateway/src/crawler-concurrency-gate.js"),
    "utf8"
  );
  const bindingSource = fs.readFileSync(
    path.join(__dirname, "../cloudflare/workers/bof-discovery-gateway/src/crawler-concurrency-gate-binding.js"),
    "utf8"
  );
  const entrypointSource = fs.readFileSync(
    path.join(__dirname, "../cloudflare/workers/bof-discovery-gateway/src/index.js"),
    "utf8"
  );
  assert.match(config, /workers_dev\s*=\s*false/);
  assert.match(config, /name\s*=\s*"BOF_RATE_LIMITER"/);
  assert.match(config, /limit\s*=\s*10/);
  assert.match(config, /period\s*=\s*60/);
  assert.match(config, /Replace namespace_id with a positive integer/);
  assert.match(config, /BOF_CRAWL_GATE/);
  assert.match(config, /CrawlerConcurrencyGate/);
  assert.match(config, /new_sqlite_classes/);
  assert.match(workerSource, /crawler_concurrency_limit: 1/);
  assert.match(workerSource, /crawler_waiting_queue_limit: 0/);
  assert.match(workerSource, /env\.BOF_RATE_LIMITER\.limit\(/);
  assert.match(workerSource, /enforceRateLimit\(request, env, 3, id\)/);
  assert.match(gateSource, /transactionSync/);
  assert.match(gateSource, /lease_expires_at/);
  assert.match(bindingSource, /extends DurableObject/);
  assert.ok(bindingSource.includes("super(ctx, env);"));
  assert.match(entrypointSource, /CrawlerConcurrencyGate/);
});


test("missing edge client identity fails closed before contacting SearXNG", async () => {
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("provider must not be called without an edge client identity");
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/discover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: "plumber", location: "Pretoria" })
    }), enabledEnv);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "request_protection_unavailable");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("rate-limited retrieval returns 429 before contacting Crawl4AI", async () => {
  const payload = {
    request_id: "request-3",
    candidate_id: "candidate-3",
    url: "https://example.org/",
    title: "Example business",
    domain: "example.org",
    snippet: "A sample public business page",
    expires_at: Date.now() + 60_000
  };
  const token = await makeCandidateToken(payload, enabledEnv.BOF_SIGNING_SECRET);
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("Crawl4AI must not be called after a rate-limit denial");
  };
  const env = {
    ...enabledEnv,
    BOF_RATE_LIMITER: {
      limit: async ({ key, delta }) => {
        assert.match(key, /^ip:/);
        assert.equal(delta, 3);
        return { success: false };
      }
    }
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.11"
      },
      body: JSON.stringify({
        candidate_token: token,
        confirmation_decision: "confirm",
        identity_confirmation_id: "visitor-confirmation-3"
      })
    }), env);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
    assert.equal((await response.json()).code, "request_rate_limited");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});


test("provider execution fails closed when the global crawler gate binding is missing", async () => {
  const env = { ...enabledEnv };
  delete env.BOF_CRAWL_GATE;
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => { providerCalls += 1; throw new Error("provider must not be called"); };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/discover", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.12"
      },
      body: JSON.stringify({ query: "plumber", location: "Pretoria" })
    }), env);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "provider_configuration_missing");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Durable Object gate rejects concurrent retrievals and releases its lease after completion", async () => {
  const fake = createFakeCrawlerGate(enabledEnv);
  const originalFetch = global.fetch;
  let providerCalls = 0;
  let signalStarted;
  let releaseProvider;
  const started = new Promise((resolve) => { signalStarted = resolve; });
  const pending = new Promise((resolve) => { releaseProvider = resolve; });
  global.fetch = async () => {
    providerCalls += 1;
    signalStarted();
    await pending;
    return new Response(JSON.stringify([{
      success: true,
      url: "https://example.org/",
      status_code: 200,
      metadata: { title: "Example business" },
      markdown: { raw_markdown: "Example content" }
    }]), { status: 200 });
  };
  try {
    const firstRequest = fake.object.fetch(makeGateRequest());
    await started;
    const overlapping = await fake.object.fetch(makeGateRequest());
    assert.equal(overlapping.status, 429);
    assert.equal(overlapping.headers.get("retry-after"), "15");
    assert.equal((await overlapping.json()).code, "crawler_busy");
    assert.equal(providerCalls, 1);

    releaseProvider();
    const completed = await firstRequest;
    assert.equal(completed.status, 200);
    assert.equal((await completed.json()).ok, true);
    assert.equal(fake.lock, null, "lease is released after the provider request completes");
  } finally {
    releaseProvider();
    global.fetch = originalFetch;
  }
});

test("Durable Object gate fails closed for an active lease and recovers an expired lease", async () => {
  const fake = createFakeCrawlerGate(enabledEnv);
  fake.setLock({ lease_token: "previous-request", lease_expires_at: Date.now() + 30_000 });
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    return new Response(JSON.stringify([{
      success: true,
      url: "https://example.org/",
      status_code: 200,
      metadata: { title: "Example business" },
      markdown: { raw_markdown: "Example content" }
    }]), { status: 200 });
  };
  try {
    const busy = await fake.object.fetch(makeGateRequest());
    assert.equal(busy.status, 429);
    assert.equal(providerCalls, 0);

    fake.setLock({ lease_token: "expired-request", lease_expires_at: Date.now() - 1 });
    const recovered = await fake.object.fetch(makeGateRequest());
    assert.equal(recovered.status, 200);
    assert.equal(providerCalls, 1);
    assert.equal(fake.lock, null);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Durable Object gate revalidates candidate URLs before contacting Crawl4AI", async () => {
  const fake = createFakeCrawlerGate(enabledEnv);
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => { providerCalls += 1; throw new Error("private URL must not be crawled"); };
  try {
    const response = await fake.object.fetch(makeGateRequest({
      url: "http://127.0.0.1/admin",
      title: "Invalid candidate"
    }));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "candidate_invalid");
    assert.equal(providerCalls, 0);
    assert.equal(fake.lock, null);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Worker returns a retry response when the global crawler gate is busy", async () => {
  const payload = {
    request_id: "request-busy", candidate_id: "candidate-busy",
    url: "https://example.org/", title: "Example", domain: "example.org",
    snippet: "Candidate", expires_at: Date.now() + 60_000
  };
  const token = await makeCandidateToken(payload, enabledEnv.BOF_SIGNING_SECRET);
  const env = {
    ...enabledEnv,
    BOF_CRAWL_GATE: {
      getByName: () => ({
        fetch: async () => new Response(
          JSON.stringify({ ok: false, state: "busy", code: "crawler_busy" }),
          { status: 429, headers: { "content-type": "application/json", "retry-after": "15" } }
        )
      })
    }
  };
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => { providerCalls += 1; throw new Error("busy gate must not call Crawl4AI"); };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.13"
      },
      body: JSON.stringify({
        candidate_token: token,
        confirmation_decision: "confirm",
        identity_confirmation_id: "visitor-confirmation-busy"
      })
    }), env);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "15");
    assert.equal((await response.json()).code, "crawler_busy");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});


test("Durable Object gate returns 503 without calling Crawl4AI when SQLite lock acquisition fails", async () => {
  const ctx = {
    storage: {
      sql: {
        exec(query) {
          if (query.includes("CREATE TABLE IF NOT EXISTS bof_crawler_gate_lock")) {
            return { toArray: () => [] };
          }
          throw new Error("unexpected SQL during simulated lock-acquisition failure");
        }
      },
      transactionSync() {
        throw new Error("simulated SQLite transaction failure");
      }
    }
  };
  const gate = new gateModule.CrawlerConcurrencyGateLogic(ctx, enabledEnv, {
    validPublicWebUrl: workerModule.validPublicWebUrl,
    crawlCandidate: workerModule.crawlCandidate
  });
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("Crawl4AI must not be called when the gate cannot persist its lock");
  };
  try {
    const response = await gate.fetch(makeGateRequest());
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "concurrency_gate_unavailable");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Worker maps Durable Object startup or transport failures to a fail-closed 503", async () => {
  const payload = {
    request_id: "request-gate-transport", candidate_id: "candidate-gate-transport",
    url: "https://example.org/", title: "Example", domain: "example.org",
    snippet: "Candidate", expires_at: Date.now() + 60_000
  };
  const token = await makeCandidateToken(payload, enabledEnv.BOF_SIGNING_SECRET);
  const env = {
    ...enabledEnv,
    BOF_CRAWL_GATE: {
      getByName: () => ({
        fetch: async () => { throw new Error("simulated Durable Object startup failure"); }
      })
    }
  };
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("Crawl4AI must not be called when the Durable Object is unavailable");
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.15"
      },
      body: JSON.stringify({
        candidate_token: token,
        confirmation_decision: "confirm",
        identity_confirmation_id: "visitor-confirmation-gate-transport"
      })
    }), env);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "15");
    assert.equal((await response.json()).code, "concurrency_gate_unavailable");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Worker distinguishes an unavailable crawler concurrency gate from a busy gate", async () => {
  const payload = {
    request_id: "request-gate-unavailable", candidate_id: "candidate-gate-unavailable",
    url: "https://example.org/", title: "Example", domain: "example.org",
    snippet: "Candidate", expires_at: Date.now() + 60_000
  };
  const token = await makeCandidateToken(payload, enabledEnv.BOF_SIGNING_SECRET);
  const env = {
    ...enabledEnv,
    BOF_CRAWL_GATE: {
      getByName: () => ({
        fetch: async () => new Response(
          JSON.stringify({ ok: false, code: "concurrency_gate_unavailable" }),
          { status: 503, headers: { "content-type": "application/json" } }
        )
      })
    }
  };
  const originalFetch = global.fetch;
  let providerCalls = 0;
  global.fetch = async () => {
    providerCalls += 1;
    throw new Error("unavailable gate must not call Crawl4AI");
  };
  try {
    const response = await worker(new Request("https://bof-api.example/v1/retrieve", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "198.51.100.14"
      },
      body: JSON.stringify({
        candidate_token: token,
        confirmation_decision: "confirm",
        identity_confirmation_id: "visitor-confirmation-gate-unavailable"
      })
    }), env);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "15");
    assert.equal((await response.json()).code, "concurrency_gate_unavailable");
    assert.equal(providerCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});
