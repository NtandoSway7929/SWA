# BOF SearXNG + Crawl4AI controlled discovery gateway

## Current status

The Worker adapter implements the approved division of roles: SearXNG finds possible business candidates; Crawl4AI inspects only a candidate after an explicit second request from the visitor. It is not live until the Worker is deployed, private provider endpoints and secrets are provisioned, and the privacy/security release gates are approved. `BOF_DISCOVERY_ENABLED` remains disabled by default.

## Two-stage request flow

1. Browser sends `POST /v1/discover` with a business search phrase and coarse location.
2. Worker sends the minimum search phrase and coarse location to the configured private SearXNG origin in a POST body and requests one JSON results page. This keeps the query out of the request URL, although SearXNG and its configured upstream search engine still receive the search phrase.
3. Worker keeps at most five unique, domain-based public HTTP(S) candidates. Each candidate includes a short-lived signed token (15 minutes).
4. The browser displays candidate names, domains, URLs and snippets as *unconfirmed search results*. The visitor selects the correct business.
5. Only after that selection does the browser send `POST /v1/retrieve` with the signed candidate token, a confirm decision and a request-scoped confirmation ID.
6. Worker verifies the signature and expiry, then asks Crawl4AI to retrieve exactly one URL. It returns bounded content, provenance, timestamp and limitations.
7. The report layer must keep crawler output untrusted until findings are independently evaluated and identity/evidence conditions are met. No raw output is persisted by this Worker.

The confirmation field records a user-interface decision; without a BOF user account it is not an authentication credential or proof of business ownership. The signed token prevents a client from changing the discovered URL after search, but it does not prove the visitor is authorised to represent the business. A candidate token is reusable until its 15-minute expiry; the current stateless Worker does not claim one-time retrieval semantics.

## Request rate limit and abuse boundary

The gateway now requires a Cloudflare Workers Rate Limiting binding named `BOF_RATE_LIMITER` before it considers provider configuration ready. The example binding configuration is in `cloudflare/workers/bof-discovery-gateway/wrangler.toml.example`; assign a positive namespace ID that is unique within the Cloudflare account before creating a real Wrangler configuration. Cloudflare's current documentation requires Wrangler CLI 4.36.0 or later for this binding. The template intentionally sets `workers_dev = false` and must not be copied into a deployable configuration until the account plan, unique namespace ID, custom route and approval gates have been checked.

- One weighted unit is charged for a discovery request.
- Three weighted units are charged for a one-page retrieval request.
- The example allowance is 10 weighted units per 60 seconds, keyed by an HMAC-SHA-256 digest of the Cloudflare edge-provided client IP. The raw address is not used as the rate-limit key.
- A denied request returns HTTP 429 with `Retry-After: 60`. A missing binding, missing edge address or binding error fails closed with HTTP 503 before the provider call.
- Search and retrieval share the same IP allowance, preventing the two paths from having independent full budgets.

**Important limitation:** Cloudflare documents this binding as approximate and separately counted in each Cloudflare location. It is not a strict global quota or complete abuse defence. Shared public/mobile network IPs can also share an allowance. Before activation, add and test edge-level controls and an appropriate authenticated or otherwise abuse-resistant user identity. The current binding must also be tested against the actual account plan; no deployment or plan entitlement is assumed.

## Global crawler concurrency boundary

The per-IP rate limiter is an abuse-control measure, not a global concurrency limit. Every Crawl4AI retrieval now passes through the named SQLite-backed Durable Object binding BOF_CRAWL_GATE using the deterministic object name bof-crawl4ai-global. All Worker isolates therefore coordinate through the same single slot for this one-host pilot.

- Maximum active Crawl4AI retrievals: **1 globally**.
- Waiting queue: **0**. If the slot is occupied, the gate rejects the attempt with HTTP 429 and Retry-After: 15; the browser should let the visitor retry.
- A lease is acquired in a synchronous SQLite transaction before any Crawl4AI request. The gate revalidates the selected public URL before it calls the provider.
- The lease is released in a finally path after provider success or failure. A 60-second lease expiry recovers a stale lock if an invocation is terminated before cleanup; the provider request itself has a 12-second timeout.
- SQLite stores only a random lock token and its expiry time. It does not store the query, visitor identity, candidate URL, retrieved page content or report.
- If the Durable Object binding or its storage is unavailable, retrieval fails closed and Crawl4AI is not called. A missing binding also prevents the provider configuration from being considered ready.
- The single named object is deliberately a global coordination point for the single Crawl4AI host, not a scale-out pattern. A future multi-host crawler design would need explicit per-host capacity and routing rather than silently increasing this limit.

Cloudflare documents SQLite-backed Durable Objects on Workers Free, subject to the Free plan's daily request, compute-duration and storage-operation allowances. Exceeding a Free allowance can cause operations or object startup to fail; this design must be monitored against the actual account's usage and must not be treated as an unlimited free resource. See [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/).

## Worker variables and secrets

- `BOF_DISCOVERY_ENABLED`: `false` until all release gates pass; never turn on for a preview deployment.
- `SEARXNG_URL`: private HTTPS URL for the SearXNG service, preferably reached through a Cloudflare Tunnel protected by Access.
- `CRAWL4AI_URL`: private HTTPS URL for the self-hosted Crawl4AI REST service, preferably reached through the same private Tunnel/Access boundary.
- `CRAWL4AI_TOKEN`: secret bearer token for the Crawl4AI API.
- `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`: Cloudflare Access service-token credentials accepted by both private service endpoints.
- `BOF_SIGNING_SECRET`: at least 32 random characters, used to sign candidate tokens and derive non-reversible rate-limit keys.
- `BOF_RATE_LIMITER`: required Cloudflare Workers Rate Limiting binding; provider requests fail closed if it is missing or unavailable.
- `BOF_CRAWL_GATE`: required SQLite-backed Durable Object binding; overlapping retrievals are rejected and no waiting queue is maintained.

Keep all credentials in Worker Secrets, never in Git, the browser, request responses or logs. SearXNG itself should not be exposed as a public unauthenticated endpoint; protect it behind Cloudflare Access or an authenticated reverse proxy.

## Bounded request and retrieval controls

- Request body: at most 8 KiB, streamed and rejected when the byte limit is exceeded.
- Business query: at most 240 characters; coarse location: at most 120 characters.
- Search: one SearXNG results page using POST form data (not query-string parameters), five unique candidate maximum.
- Candidate token: HMAC-signed and expires after 15 minutes.
- Retrieval: one visitor-selected candidate URL per request; no candidate URL is accepted as an unsigned request field.
- Crawl4AI response: at most 64 KiB read by the Worker; streamed response is cancelled once the limit is exceeded.
- Retrieval timeout: 12 seconds; search timeout: 8 seconds.
- Extracted Markdown: at most 12,000 characters.
- Crawl config enables `check_robots_txt`, disables streaming, sets an 8-second page timeout and does not request deep crawling.
- Provider redirects are rejected. Candidate URL checks reject IP-literal URLs, but are only syntax/input hygiene.
- Provider calls require the weighted rate-limit binding: discovery costs one unit and retrieval costs three units against a shared 10-unit / 60-second allowance in the example configuration. The allowance is approximate and per Cloudflare location, not a strict global quota.
- The rate-limit key is an HMAC digest of `CF-Connecting-IP`; requests with no edge address or unavailable rate-limit binding fail closed.

## Hosting options reviewed (28 December 2026)

### Preferred no-monthly-fee pilot: Oracle Cloud Infrastructure Always Free

Oracle's current Always Free allowance includes one Ampere A1 instance allocation equivalent to 2 OCPUs and 12 GB RAM in the tenancy's home region, with up to 200 GB block volume shared across boot/data volumes. Compute must be created in the home region; capacity can be unavailable at a given time. Oracle can reclaim an Always Free instance if CPU P95, network and (for A1) memory utilisation all remain below 20% over a seven-day window. This makes it a candidate for a small controlled pilot, **not a guaranteed production SLA**.

Crawl4AI's current self-hosting guide recommends at least 4 GB of available RAM and its 0.9.7 images support linux/amd64 and linux/arm64. A 2-OCPU/12-GB A1 instance should therefore be large enough for a single low-concurrency crawler plus SearXNG, Valkey, Cloudflared and the OS, provided container memory/CPU limits and one-page-at-a-time execution are enforced. Confirm available capacity in the account's chosen home region before relying on it.

Relevant current documentation:
- [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- [Crawl4AI self-hosting requirements and image versions](https://docs.crawl4ai.com/core/self-hosting/)

Oracle sign-up generally requires phone and payment-card verification for most users, and a temporary verification authorisation may appear. It is not appropriate to proceed unless the account owner is comfortable with that verification and has strict spending controls. **The Always Free compute allocation does not prove that public IPv4/NAT connectivity for this stack is also free.** Verify the complete configuration in Oracle's cost estimator before provisioning; if the expected recurring cost is not R0, do not deploy. Do not upgrade to Pay As You Go for this BOF pilot.

### Rejected for this crawler workload: Render Free

Render Free web services spin down after 15 minutes without inbound traffic, have ephemeral filesystems and are explicitly positioned for previews/hobby projects rather than production. Current Render Free compute is not a suitable home for a browser crawler requiring 4 GB RAM. It is not the recommended architecture.

### Rejected: Hugging Face Spaces Free compute

Hugging Face's current Spaces documentation states that running a Docker/Gradio compute Space requires a paid plan, even though it lists CPU Basic hardware as zero hourly price. Static Spaces are free but cannot host the crawler runtime. Not suitable for a free private crawler deployment.

## Required private-host topology

Recommended deployment topology:

```
Public BOF browser
    -> Cloudflare Worker (Swayphics origin allowlist, request caps, weighted rate limit, signed candidate tokens)
         -> Cloudflare Access service-token protected Tunnel
              -> SearXNG (private; query only)
         -> SQLite-backed Durable Object (one global retrieval lease; no queue)
              -> Cloudflare Access service-token protected Tunnel
                   -> Crawl4AI (private; selected URL only)
```

Do not publish SearXNG or Crawl4AI ports directly to the internet. Cloudflare Access must protect both private service hostnames. SearXNG should use a fixed, reviewed upstream engine allowlist and minimal logs. Crawl4AI must run with its API token and a dedicated isolated network.

The Compose deployment must also enforce host/network egress controls on crawler traffic. URL validation by the Worker is not sufficient: crawler egress must block loopback, RFC1918, link-local, multicast, reserved, IPv4-mapped/IPv6 private and cloud-metadata destinations; validate DNS at connection time; and reapply controls across redirects and browser subrequests. Disable IPv6 on the crawler egress path unless equivalent IPv6 controls are proven. The browser must not be able to access the Docker host, SearXNG, Valkey, Cloudflared admin/control sockets, OCI metadata or any other internal service.

## Release gates still outstanding

- Confirm that the complete compute + public network egress configuration has a R0 estimate; only then create and harden the VM and Docker runtime, with budget alarms/quotas and a verified shutdown procedure.
- Pin exact SearXNG image digest/commit and Crawl4AI 0.9.7 (or later reviewed patched release); review AGPL-3.0 obligations for SearXNG and lock dependencies.
- Configure private Tunnel routes and Access service-token policies.
- Implement and test host-level SSRF/egress isolation against DNS rebinding, redirects, IPv4 and IPv6 private ranges, metadata endpoints and alternate IP encodings.
- Verify the weighted rate-limit and SQLite-backed Durable Object bindings on the chosen Workers plan and against account quotas; add and test complementary edge-level rate limiting / abuse controls. The rate-limit binding remains approximate and per-location; the Durable Object is the separate global one-at-a-time crawler gate.
- Update BOF privacy policy and complete POPIA, retention, subprocessors and transfer assessments.
- Complete actual UI integration, accessibility checks, staging smoke tests, abuse tests and a rollback/kill-switch drill.
- Obtain explicit approval before setting `BOF_DISCOVERY_ENABLED=true`.

## Validation

Run:

```sh
node --check cloudflare/workers/bof-discovery-gateway/src/index.js
node --test scripts/bof-discovery-gateway.test.cjs
```

Tests verify that discovery itself does not crawl, a second explicit confirm request is required, candidate tokens are signed and expire, private/invalid result URLs are filtered, and the crawler gate rejects overlapping work and recovers an expired lease. They do not prove provider security, live Durable Object configuration, crawler egress controls or production deployment.
