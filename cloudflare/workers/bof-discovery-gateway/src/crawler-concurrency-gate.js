/**
 * Storage and request logic for the BOF crawler concurrency Durable Object.
 * Kept separate from the Cloudflare base-class wrapper so Node regression
 * tests can exercise lock acquisition/release without mocking workerd modules.
 */
/**
 * Private Durable Object gate for the single Crawl4AI host.
 *
 * A SQLite lease is acquired synchronously before the provider request and
 * released in finally. The one-row lock survives an object restart; if a
 * request is terminated before cleanup, the lease expires after 60 seconds.
 * The object deliberately rejects overlap instead of accumulating a queue.
 */
export class CrawlerConcurrencyGateLogic {
  constructor(ctx, env, { validPublicWebUrl, crawlCandidate, leaseMs = 60_000 } = {}) {
    this.ctx = ctx;
    this.env = env;
    this.validPublicWebUrl = validPublicWebUrl;
    this.crawlCandidate = crawlCandidate;
    this.leaseMs = leaseMs;
    if (typeof this.validPublicWebUrl !== "function" || typeof this.crawlCandidate !== "function") {
      throw new TypeError("crawler_gate_dependencies_required");
    }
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
        !this.validPublicWebUrl(candidate.url) ||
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
          now + this.leaseMs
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
      const retrieval = await this.crawlCandidate(this.env, candidate);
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

