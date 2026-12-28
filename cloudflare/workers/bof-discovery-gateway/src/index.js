/**
 * BOF controlled discovery gateway.
 *
 * SearXNG discovery and Crawl4AI retrieval are separate API stages. Search
 * candidates are signed and remain unconfirmed; only a second request made
 * after the visitor selects a candidate can invoke Crawl4AI.
 *
 * Provider execution stays disabled unless BOF_DISCOVERY_ENABLED is "true".
 */
const MAX_BODY_BYTES = 8_192;
const MAX_PROVIDER_RESPONSE_BYTES = 65_536;
const MAX_QUERY_CHARS = 240;
const MAX_RESULTS = 5;
const MAX_MARKDOWN_CHARS = 12_000;
const REQUEST_TIMEOUT_MS = 8_000;
const CANDIDATE_TOKEN_TTL_MS = 15 * 60 * 1000;
// A stale lock expires after the provider's 12-second hard timeout plus margin.
const CRAWLER_GATE_LEASE_MS = 60_000;
const ALLOWED_ORIGINS = new Set([
  "https://swayphics.co.za",
  "https://www.swayphics.co.za"
]);

function corsHeaders(request) {
  const origin = request.headers.get("Origin");
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "vary": "Origin"
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["access-control-allow-origin"] = origin;
  }
  return headers;
}
function json(request, data, status = 200, id = "", extraHeaders = {}) {
  return new Response(JSON.stringify({ ...data, request_id: id || null }), {
    status,
    headers: { ...corsHeaders(request), ...extraHeaders }
  });
}
function requestId() {
  return crypto.randomUUID();
}
function validOrigin(request) {
  const origin = request.headers.get("Origin");
  return !origin || ALLOWED_ORIGINS.has(origin);
}
function validPublicWebUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const u = new URL(value);
    if (!["http:", "https:"].includes(u.protocol) || !u.hostname ||
        u.username || u.password || (u.port && !["80", "443"].includes(u.port))) return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    // IP-literal URLs are excluded. The crawler host must still enforce
    // DNS/IP/redirect egress controls because hostname checks here are not SSRF protection.
    const ipv4Literal = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
    if (ipv4Literal || host.includes(":") || host === "localhost" ||
        host.endsWith(".localhost") || host.endsWith(".local") ||
        host === "metadata.google.internal" || !host.includes(".")) return false;
    return true;
  } catch { return false; }
}
async function readBoundedText(stream, limit) {
  if (!stream) return "";
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel("body_limit_exceeded");
        throw new Error("body_limit_exceeded");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
async function readRequestBody(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) throw new Error("request_too_large");
  return readBoundedText(request.body, MAX_BODY_BYTES);
}
async function boundedFetch(url, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      redirect: "error"
    });
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_PROVIDER_RESPONSE_BYTES) {
      await response.body?.cancel("provider_response_too_large");
      throw new Error("provider_response_too_large");
    }
    if (!response.ok) {
      await response.body?.cancel("provider_error");
      throw new Error("provider_http_" + response.status);
    }
    return await readBoundedText(response.body, MAX_PROVIDER_RESPONSE_BYTES);
  } finally {
    clearTimeout(timer);
  }
}
function providerUrl(base, path) {
  const root = new URL(base);
  if (root.protocol !== "https:" || root.username || root.password ||
      root.search || root.hash || (root.port && root.port !== "443")) {
    throw new Error("provider_endpoint_invalid");
  }
  const url = new URL(path, root);
  if (url.origin !== root.origin) throw new Error("provider_origin_changed");
  return url;
}
function accessHeaders(env, extra = {}) {
  return {
    "cf-access-client-id": env.CF_ACCESS_CLIENT_ID,
    "cf-access-client-secret": env.CF_ACCESS_CLIENT_SECRET,
    ...extra
  };
}
function base64UrlEncode(bytes) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlDecode(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("candidate_token_invalid");
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
async function signingKey(env) {
  if (typeof env.BOF_SIGNING_SECRET !== "string" || env.BOF_SIGNING_SECRET.length < 32) {
    throw new Error("candidate_signing_not_configured");
  }
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.BOF_SIGNING_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}
async function signCandidate(env, candidate, id) {
  const payload = {
    request_id: id,
    candidate_id: candidate.candidate_id,
    url: candidate.url,
    title: candidate.title,
    domain: candidate.domain,
    snippet: candidate.snippet,
    expires_at: Date.now() + CANDIDATE_TOKEN_TTL_MS
  };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const key = await signingKey(env);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes));
  return base64UrlEncode(bytes) + "." + base64UrlEncode(signature);
}
async function verifyCandidateToken(env, token) {
  if (typeof token !== "string" || token.length > 5_000) {
    throw new Error("candidate_token_invalid");
  }
  const parts = token.split(".");
  if (parts.length !== 2) throw new Error("candidate_token_invalid");
  const bytes = base64UrlDecode(parts[0]);
  const signature = base64UrlDecode(parts[1]);
  const key = await signingKey(env);
  const valid = await crypto.subtle.verify("HMAC", key, signature, bytes);
  if (!valid) throw new Error("candidate_token_invalid");
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  if (!payload || typeof payload !== "object" ||
      typeof payload.request_id !== "string" ||
      typeof payload.candidate_id !== "string" ||
      !validPublicWebUrl(payload.url) ||
      !Number.isFinite(payload.expires_at) || payload.expires_at < Date.now()) {
    throw new Error("candidate_token_expired_or_invalid");
  }
  return payload;
}
function providerConfigReady(env) {
  return Boolean(env.SEARXNG_URL && env.CRAWL4AI_URL &&
    env.CRAWL4AI_TOKEN && env.CF_ACCESS_CLIENT_ID &&
    env.CF_ACCESS_CLIENT_SECRET && env.BOF_SIGNING_SECRET &&
    env.BOF_RATE_LIMITER && typeof env.BOF_RATE_LIMITER.limit === "function" &&
    env.BOF_CRAWL_GATE && typeof env.BOF_CRAWL_GATE.getByName === "function");
}
async function enforceRateLimit(request, env, delta, id) {
  try {
    const address = request.headers.get("cf-connecting-ip");
    if (!address || address.length > 64) throw new Error("rate_limit_identity_missing");
    // Hash the edge-provided address so the binding key is not a raw IP address.
    const key = await signingKey(env);
    const material = new TextEncoder().encode("bof-rate-limit-v1:" + address);
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, material));
    const result = await env.BOF_RATE_LIMITER.limit({
      key: "ip:" + base64UrlEncode(digest),
      delta
    });
    if (!result || typeof result.success !== "boolean") {
      throw new Error("rate_limit_response_invalid");
    }
    if (!result.success) {
      return json(request, {
        ok: false,
        state: "rate_limited",
        code: "request_rate_limited",
        message: "The request allowance has been reached. Try again later."
      }, 429, id, { "retry-after": "60" });
    }
    return null;
  } catch {
    // Never run a provider request when the required abuse-control binding fails.
    return json(request, {
      ok: false,
      state: "rate_limit_unavailable",
      code: "request_protection_unavailable"
    }, 503, id);
  }
}
async function searchBusinesses(env, query, location, id) {
  const endpoint = providerUrl(env.SEARXNG_URL, "/search");
  const body = new URLSearchParams({
    q: query + " " + location,
    format: "json",
    safesearch: "2",
    pageno: "1"
  }).toString();
  const raw = await boundedFetch(endpoint.toString(), {
    method: "POST",
    headers: accessHeaders(env, {
      "accept": "application/json",
      "content-type": "application/x-www-form-urlencoded"
    }),
    body
  });
  const data = JSON.parse(raw);
  if (!data || !Array.isArray(data.results)) {
    throw new Error("searxng_response_invalid");
  }
  const seen = new Set();
  const candidates = [];
  for (const item of data.results) {
    if (candidates.length >= MAX_RESULTS) break;
    if (!item || !validPublicWebUrl(item.url)) continue;
    const url = new URL(item.url);
    url.hash = "";
    const key = url.origin + url.pathname.replace(/\/$/, "");
    if (seen.has(key)) continue;
    seen.add(key);
    const candidate = {
      candidate_id: "candidate-" + (candidates.length + 1),
      title: String(item.title || "").slice(0, 180),
      url: url.toString(),
      domain: url.hostname,
      snippet: String(item.content || "").slice(0, 500),
      discovery_source: "SearXNG",
      identity_state: "awaiting_visitor_confirmation"
    };
    candidate.candidate_token = await signCandidate(env, candidate, id);
    candidates.push(candidate);
  }
  return candidates;
}
async function crawlCandidate(env, candidate) {
  const endpoint = providerUrl(env.CRAWL4AI_URL, "/crawl");
  const payload = {
    urls: [candidate.url],
    browser_config: { type: "BrowserConfig", params: { headless: true } },
    crawler_config: {
      type: "CrawlerRunConfig",
      params: {
        stream: false,
        cache_mode: "bypass",
        page_timeout: 8_000,
        check_robots_txt: true,
        exclude_external_links: true,
        word_count_threshold: 10,
        verbose: false
      }
    }
  };
  const raw = await boundedFetch(endpoint.toString(), {
    method: "POST",
    headers: accessHeaders(env, {
      "content-type": "application/json",
      "accept": "application/json",
      "authorization": "Bearer " + env.CRAWL4AI_TOKEN
    }),
    body: JSON.stringify(payload)
  }, 12_000);
  const data = JSON.parse(raw);
  const result = Array.isArray(data) ? data[0] :
    Array.isArray(data.results) ? data.results[0] : data;
  const markdownValue = result && result.markdown;
  const markdown = typeof markdownValue === "string" ? markdownValue :
    markdownValue && typeof markdownValue.raw_markdown === "string" ? markdownValue.raw_markdown : "";
  return {
    success: Boolean(result && result.success),
    source_url: candidate.url,
    final_url: result && typeof result.url === "string" &&
      validPublicWebUrl(result.url) ? result.url : candidate.url,
    retrieved_at: new Date().toISOString(),
    status_code: Number.isInteger(result && result.status_code) ? result.status_code : null,
    title: String(result && result.metadata && result.metadata.title || candidate.title).slice(0, 180),
    markdown: markdown.slice(0, MAX_MARKDOWN_CHARS),
    content_truncated: markdown.length > MAX_MARKDOWN_CHARS,
    error: result && result.success ? null : "crawl_failed"
  };
}

async function crawlThroughConcurrencyGate(env, candidate) {
  const gate = env.BOF_CRAWL_GATE.getByName("bof-crawl4ai-global");
  const response = await gate.fetch("https://bof-crawl-gate.internal/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      candidate: {
        url: candidate.url,
        title: candidate.title
      }
    })
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("crawler_gate_response_invalid");
  }
  if (response.status === 429 && payload && payload.state === "busy") {
    return { busy: true };
  }
  if (response.status === 503 && payload && payload.code === "concurrency_gate_unavailable") {
    return { unavailable: true };
  }
  if (!response.ok || !payload || payload.ok !== true || !payload.retrieval) {
    throw new Error("crawler_gate_unavailable");
  }
  return { busy: false, retrieval: payload.retrieval };
}

/**
 * Private Durable Object gate for the single Crawl4AI host.
 *
 * A SQLite lease is acquired synchronously before the provider request and
 * released in finally. The one-row lock survives an object restart; if a
 * request is terminated before cleanup, the lease expires after 60 seconds.
 * The object deliberately rejects overlap instead of accumulating a queue.
 */
export class CrawlerConcurrencyGate {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS bof_crawler_gate_lock (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        lease_token TEXT NOT NULL,
        lease_expires_at INTEGER NOT NULL
      )
    `);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/run") {
      return new Response(JSON.stringify({ ok: false, code: "not_found" }), {
        status: 404,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > 4_096) {
      return new Response(JSON.stringify({ ok: false, code: "request_too_large" }), {
        status: 413,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    let payload;
    try {
      const body = await request.text();
      if (new TextEncoder().encode(body).byteLength > 4_096) throw new Error("too_large");
      payload = JSON.parse(body);
    } catch {
      return new Response(JSON.stringify({ ok: false, code: "invalid_request_body" }), {
        status: 400,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    const candidate = payload && payload.candidate;
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) ||
        !validPublicWebUrl(candidate.url) ||
        typeof candidate.title !== "string" || candidate.title.length > 180) {
      return new Response(JSON.stringify({ ok: false, code: "candidate_invalid" }), {
        status: 400,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    const leaseToken = crypto.randomUUID();
    const now = Date.now();
    let acquired;
    try {
      acquired = this.ctx.storage.transactionSync(() => {
        const existing = this.ctx.storage.sql.exec(
          "SELECT lease_expires_at FROM bof_crawler_gate_lock WHERE singleton = 1"
        ).toArray()[0];
        if (existing && Number(existing.lease_expires_at) > now) return false;

        this.ctx.storage.sql.exec(
          "INSERT INTO bof_crawler_gate_lock (singleton, lease_token, lease_expires_at) " +
          "VALUES (1, ?, ?) ON CONFLICT(singleton) DO UPDATE SET " +
          "lease_token = excluded.lease_token, lease_expires_at = excluded.lease_expires_at",
          leaseToken,
          now + CRAWLER_GATE_LEASE_MS
        );
        return true;
      });
    } catch {
      return new Response(JSON.stringify({ ok: false, code: "concurrency_gate_unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    }

    if (!acquired) {
      return new Response(JSON.stringify({ ok: false, state: "busy", code: "crawler_busy" }), {
        status: 429,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
          "retry-after": "15"
        }
      });
    }

    try {
      const retrieval = await crawlCandidate(this.env, candidate);
      return new Response(JSON.stringify({ ok: true, retrieval }), {
        status: 200,
        headers: { "content-type": "application/json", "cache-control": "no-store" }
      });
    } finally {
      // The token condition prevents an expired lease holder from deleting a
      // newer request's lock if a provider request ever outlives its lease.
      this.ctx.storage.transactionSync(() => {
        this.ctx.storage.sql.exec(
          "DELETE FROM bof_crawler_gate_lock WHERE singleton = 1 AND lease_token = ?",
          leaseToken
        );
      });
    }
  }
}

async function parseRequestBody(request, id) {
  let bodyText;
  try { bodyText = await readRequestBody(request); }
  catch (error) {
    if (error && error.message === "request_too_large") {
      return { response: json(request, { ok: false, code: "request_too_large" }, 413, id) };
    }
    return { response: json(request, { ok: false, code: "invalid_request_body" }, 400, id) };
  }
  try {
    const value = JSON.parse(bodyText);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return { value };
  } catch {
    return { response: json(request, { ok: false, code: "invalid_json" }, 400, id) };
  }
}
function disabledResponse(request, id) {
  return json(request, {
    ok: false,
    state: "disabled",
    code: "provider_execution_disabled",
    message: "Live discovery is not enabled for this deployment."
  }, 503, id);
}
async function handleDiscover(request, env, id) {
  if (env.BOF_DISCOVERY_ENABLED !== "true") return disabledResponse(request, id);
  if (!providerConfigReady(env)) {
    return json(request, {
      ok: false, state: "unconfigured", code: "provider_configuration_missing"
    }, 503, id);
  }
  const parsed = await parseRequestBody(request, id);
  if (parsed.response) return parsed.response;
  const query = typeof parsed.value.query === "string" ? parsed.value.query.trim() : "";
  const location = typeof parsed.value.location === "string" ? parsed.value.location.trim() : "";
  if (!query || query.length > MAX_QUERY_CHARS || !location || location.length > 120) {
    return json(request, { ok: false, code: "invalid_query_or_location" }, 400, id);
  }
  const rateLimited = await enforceRateLimit(request, env, 1, id);
  if (rateLimited) return rateLimited;
  const candidates = await searchBusinesses(env, query, location, id);
  return json(request, {
    ok: true,
    state: candidates.length ? "candidates_found" : "no_candidates",
    discovery: {
      provider: "SearXNG",
      candidate_limit: MAX_RESULTS,
      candidates
    },
    retrieval: { state: "not_attempted", reason: "visitor_confirmation_required" },
    controls: {
      search_results_are_not_verified_facts: true,
      retrieval_requires_a_second_explicit_request: true,
      candidates_expire_after_minutes: 15,
      no_persistence: true
    }
  }, 200, id);
}
async function handleRetrieve(request, env, id) {
  if (env.BOF_DISCOVERY_ENABLED !== "true") return disabledResponse(request, id);
  if (!providerConfigReady(env)) {
    return json(request, {
      ok: false, state: "unconfigured", code: "provider_configuration_missing"
    }, 503, id);
  }
  const parsed = await parseRequestBody(request, id);
  if (parsed.response) return parsed.response;
  if (parsed.value.confirmation_decision !== "confirm" ||
      typeof parsed.value.identity_confirmation_id !== "string" ||
      !parsed.value.identity_confirmation_id.trim() ||
      parsed.value.identity_confirmation_id.length > 160) {
    return json(request, {
      ok: false,
      state: "identity_not_confirmed",
      code: "explicit_confirmation_required"
    }, 409, id);
  }
  let candidate;
  try {
    candidate = await verifyCandidateToken(env, parsed.value.candidate_token);
  } catch (error) {
    const expired = error && error.message === "candidate_token_expired_or_invalid";
    return json(request, {
      ok: false,
      state: expired ? "candidate_expired" : "candidate_invalid",
      code: expired ? "candidate_token_expired" : "candidate_token_invalid"
    }, 400, id);
  }
  const rateLimited = await enforceRateLimit(request, env, 3, id);
  if (rateLimited) return rateLimited;
  try {
    const gated = await crawlThroughConcurrencyGate(env, candidate);
    if (gated.busy) {
      return json(request, {
        ok: false,
        state: "crawler_busy",
        code: "crawler_busy",
        message: "Another retrieval is running. Please retry shortly."
      }, 429, id, { "retry-after": "15" });
    }
    if (gated.unavailable) {
      return json(request, {
        ok: false,
        state: "concurrency_gate_unavailable",
        code: "concurrency_gate_unavailable",
        message: "Retrieval protection is temporarily unavailable. Please retry shortly."
      }, 503, id, { "retry-after": "15" });
    }
    const retrieval = gated.retrieval;
    return json(request, {
      ok: true,
      state: retrieval.success ? "retrieved" : "retrieval_unavailable",
      candidate: {
        candidate_id: candidate.candidate_id,
        display_name: candidate.title,
        source_url: candidate.url,
        domain: candidate.domain,
        identity_state: "visitor_confirmed_for_this_review",
        identity_confirmation_id: parsed.value.identity_confirmation_id
      },
      retrieval: {
        provider: "Crawl4AI",
        status: retrieval.success ? "success" : "provider_error",
        source_url: retrieval.source_url,
        final_url: retrieval.final_url,
        retrieved_at: retrieval.retrieved_at,
        status_code: retrieval.status_code,
        title: retrieval.title,
        markdown: retrieval.markdown,
        content_truncated: retrieval.content_truncated,
        independently_verified: false,
        error: retrieval.error
      },
      controls: {
        one_visitor_selected_url_only: true,
        crawler_concurrency_limit: 1,
        crawler_waiting_queue_limit: 0,
        no_recursive_crawl: true,
        content_is_untrusted_source_material: true,
        no_candidate_or_page_content_persistence: true,
        concurrency_lock_stores_only_token_and_expiry: true
      }
    }, 200, id);
  } catch {
    return json(request, {
      ok: false, state: "provider_error", code: "retrieval_unavailable"
    }, 502, id);
  }
}
export default {
  async fetch(request, env) {
    const id = requestId();
    const url = new URL(request.url);
    if (!validOrigin(request)) {
      return json(request, { ok: false, code: "origin_not_allowed" }, 403, id);
    }
    if (request.method === "OPTIONS") {
      const headers = corsHeaders(request);
      headers["access-control-allow-methods"] = "GET, POST, OPTIONS";
      headers["access-control-allow-headers"] = "content-type";
      headers["access-control-max-age"] = "600";
      return new Response(null, { status: 204, headers });
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return json(request, {
        ok: true,
        service: "bof-discovery-gateway",
        live_discovery_enabled: env.BOF_DISCOVERY_ENABLED === "true",
        provider_configuration_ready: providerConfigReady(env),
        rate_limit_binding_ready: Boolean(env.BOF_RATE_LIMITER &&
          typeof env.BOF_RATE_LIMITER.limit === "function"),
        crawler_concurrency_gate_ready: Boolean(env.BOF_CRAWL_GATE &&
          typeof env.BOF_CRAWL_GATE.getByName === "function")
      }, 200, id);
    }
    if (request.method === "POST" && url.pathname === "/v1/discover") {
      try { return await handleDiscover(request, env, id); }
      catch { return json(request, { ok: false, code: "discovery_provider_error" }, 502, id); }
    }
    if (request.method === "POST" && url.pathname === "/v1/retrieve") {
      try { return await handleRetrieve(request, env, id); }
      catch { return json(request, { ok: false, code: "retrieval_provider_error" }, 502, id); }
    }
    return json(request, { ok: false, code: "not_found" }, 404, id);
  }
};
