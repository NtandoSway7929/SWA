/**
 * BOF controlled discovery gateway.
 *
 * Provider calls are disabled unless BOF_DISCOVERY_ENABLED is explicitly "true".
 * This Worker never fetches candidate URLs directly; it calls only configured
 * SearXNG and Crawl4AI service origins.
 */
const MAX_BODY_BYTES = 8_192;
const MAX_QUERY_CHARS = 240;
const MAX_RESULTS = 5;
const MAX_CRAWLS = 3;
const MAX_MARKDOWN_CHARS = 12_000;
const REQUEST_TIMEOUT_MS = 8_000;
const ALLOWED_ORIGINS = new Set(["https://swayphics.co.za", "https://www.swayphics.co.za"]);

function json(data, status = 200, requestId = "") {
  return new Response(JSON.stringify({ ...data, request_id: requestId || null }), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "access-control-allow-origin": "https://swayphics.co.za",
      "vary": "Origin"
    }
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
        u.username || u.password || u.port && !["80", "443"].includes(u.port)) return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") ||
        host === "metadata.google.internal" || /^127\./.test(host) ||
        /^10\./.test(host) || /^192\.168\./.test(host) ||
        /^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        host === "::1" || host.startsWith("fc") || host.startsWith("fd") ||
        host.startsWith("fe80:") || host.startsWith("::ffff:")) return false;
    return true;
  } catch { return false; }
}
async function boundedFetch(url, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, redirect: "error" });
    const declared = Number(response.headers.get("content-length") || 0);
    if (declared > MAX_BODY_BYTES * 8) throw new Error("provider_response_too_large");
    const text = await response.text();
    if (text.length > MAX_BODY_BYTES * 8) throw new Error("provider_response_too_large");
    if (!response.ok) throw new Error("provider_http_" + response.status);
    return text;
  } finally { clearTimeout(timer); }
}
function providerUrl(base, path) {
  const u = new URL(path, base);
  if (u.protocol !== "https:") throw new Error("provider_https_required");
  return u;
}
async function searchBusinesses(env, query, location) {
  const base = providerUrl(env.SEARXNG_URL, "/search");
  base.searchParams.set("q", query + " " + location);
  base.searchParams.set("format", "json");
  base.searchParams.set("safesearch", "1");
  base.searchParams.set("pageno", "1");
  const raw = await boundedFetch(base.toString(), {
    headers: { "accept": "application/json", "authorization": "Bearer " + env.SEARXNG_TOKEN }
  });
  const data = JSON.parse(raw);
  const seen = new Set();
  return (Array.isArray(data.results) ? data.results : []).flatMap((item, index) => {
    if (index >= MAX_RESULTS || !item || !validPublicWebUrl(item.url)) return [];
    const u = new URL(item.url);
    const key = u.origin + u.pathname.replace(/\/$/, "");
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      candidate_id: "candidate-" + (index + 1),
      title: String(item.title || "").slice(0, 180),
      url: u.toString(),
      domain: u.hostname,
      snippet: String(item.content || "").slice(0, 500),
      discovery_source: "SearXNG",
      identity_state: "unconfirmed_search_candidate"
    }];
  });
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
        page_timeout: 8000,
        check_robots_txt: true,
        exclude_external_links: true,
        word_count_threshold: 10,
        verbose: false
      }
    }
  };
  const raw = await boundedFetch(endpoint.toString(), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept": "application/json",
      "authorization": "Bearer " + env.CRAWL4AI_TOKEN
    },
    body: JSON.stringify(payload)
  }, 12_000);
  const data = JSON.parse(raw);
  const result = Array.isArray(data) ? data[0] : Array.isArray(data.results) ? data.results[0] : data;
  const markdownValue = result && result.markdown;
  const markdown = typeof markdownValue === "string" ? markdownValue :
    markdownValue && typeof markdownValue.raw_markdown === "string" ? markdownValue.raw_markdown : "";
  return {
    success: Boolean(result && result.success),
    source_url: candidate.url,
    final_url: result && typeof result.url === "string" && validPublicWebUrl(result.url) ? result.url : candidate.url,
    retrieved_at: new Date().toISOString(),
    status_code: Number.isInteger(result && result.status_code) ? result.status_code : null,
    title: String(result && result.metadata && result.metadata.title || candidate.title).slice(0, 180),
    markdown: markdown.slice(0, MAX_MARKDOWN_CHARS),
    content_truncated: markdown.length > MAX_MARKDOWN_CHARS,
    error: result && result.success ? null : "crawl_failed"
  };
}
async function handleDiscover(request, env, id) {
  if (env.BOF_DISCOVERY_ENABLED !== "true") {
    return json({ ok: false, state: "disabled", code: "provider_execution_disabled",
      message: "Live discovery is not enabled for this deployment." }, 503, id);
  }
  if (!env.SEARXNG_URL || !env.SEARXNG_TOKEN || !env.CRAWL4AI_URL || !env.CRAWL4AI_TOKEN) {
    return json({ ok: false, state: "unconfigured", code: "provider_configuration_missing" }, 503, id);
  }
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_BODY_BYTES) return json({ ok: false, code: "request_too_large" }, 413, id);
  const bodyText = await request.text();
  if (bodyText.length > MAX_BODY_BYTES) return json({ ok: false, code: "request_too_large" }, 413, id);
  let body;
  try { body = JSON.parse(bodyText); } catch { return json({ ok: false, code: "invalid_json" }, 400, id); }
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const location = typeof body.location === "string" ? body.location.trim() : "";
  if (!query || query.length > MAX_QUERY_CHARS || !location || location.length > 120) {
    return json({ ok: false, code: "invalid_query_or_location" }, 400, id);
  }
  const candidates = await searchBusinesses(env, query, location);
  const pages = [];
  for (const candidate of candidates.slice(0, MAX_CRAWLS)) {
    try { pages.push({ candidate, retrieval: await crawlCandidate(env, candidate) }); }
    catch { pages.push({ candidate, retrieval: { success: false, source_url: candidate.url,
      retrieved_at: new Date().toISOString(), markdown: "", error: "retrieval_unavailable" } }); }
  }
  return json({
    ok: true,
    state: "completed",
    discovery: { provider: "SearXNG", query, location, candidate_limit: MAX_RESULTS, candidates },
    retrieval: { provider: "Crawl4AI", page_limit: MAX_CRAWLS, pages },
    controls: {
      user_confirmation_required: true,
      search_results_are_not_verified_facts: true,
      crawled_content_is_untrusted_source_material: true,
      no_persistence: true,
      max_response_markdown_chars_per_page: MAX_MARKDOWN_CHARS
    }
  }, 200, id);
}
export default {
  async fetch(request, env) {
    const id = requestId();
    const url = new URL(request.url);
    if (!validOrigin(request)) return json({ ok: false, code: "origin_not_allowed" }, 403, id);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": "https://swayphics.co.za",
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "600",
      "vary": "Origin"
    }});
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "bof-discovery-gateway", live_discovery_enabled: env.BOF_DISCOVERY_ENABLED === "true" }, 200, id);
    }
    if (request.method === "POST" && url.pathname === "/v1/discover") {
      try { return await handleDiscover(request, env, id); }
      catch { return json({ ok: false, code: "discovery_provider_error" }, 502, id); }
    }
    return json({ ok: false, code: "not_found" }, 404, id);
  }
};
