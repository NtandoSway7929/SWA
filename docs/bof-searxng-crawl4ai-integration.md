# BOF SearXNG + Crawl4AI controlled discovery gateway

## Current status

This is a Worker API adapter for the approved SearXNG (candidate discovery) + Crawl4AI (public-page retrieval) architecture. It is not live until the Worker is deployed, provider endpoints and secrets are provisioned, and the security/privacy gates below are signed off. The feature flag defaults to off.

## Request flow

1. Browser sends a small JSON request to `POST /v1/discover` containing a search phrase and location.
2. Worker calls only the configured SearXNG origin and asks for JSON results.
3. It keeps at most five unique public HTTP(S) candidate URLs.
4. It submits at most three URLs, one at a time, to the configured Crawl4AI `POST /crawl` endpoint.
5. It returns the candidate records and bounded Markdown evidence with provenance and a timestamp. It does not save results.
6. The BOF UI must show candidates as unconfirmed and require the visitor to select/confirm one before evidence can enter a report. A search result or crawl output is not proof of identity or ownership.

## Worker bindings

Set these as Worker variables/secrets:

- `BOF_DISCOVERY_ENABLED`: `false` until all gates pass; set to `true` only after explicit production approval.
- `SEARXNG_URL`: private HTTPS base URL for the SearXNG instance.
- `SEARXNG_TOKEN`: secret token if the instance is protected.
- `CRAWL4AI_URL`: private HTTPS base URL for the self-hosted Crawl4AI REST service.
- `CRAWL4AI_TOKEN`: secret bearer token for Crawl4AI.

No provider URL or secret is hard-coded. The Worker rejects non-HTTPS provider endpoints and never fetches a visitor-supplied URL directly.

## Hard limits in this adapter

- Request body: 8 KiB.
- Search phrase: 240 characters.
- Search results: 5 maximum.
- Crawl operations: 3 maximum, sequential.
- Provider response: 64 KiB maximum.
- Crawl timeout: 12 seconds; search timeout: 8 seconds.
- Extracted Markdown: 12,000 characters per page.
- One SearXNG page; one crawl URL per request; no recursive crawl, no forms, no authentication or cookie reuse.
- Redirects are rejected at the Worker-to-provider layer; provider output URLs are validated before they are returned.
- CORS is restricted to the Swayphics production origin; no-store response headers.

## Mandatory deployment/security controls

The Worker URL allowlist is only input hygiene, not an SSRF defence. Before enabling provider execution, the Crawl4AI host MUST enforce network egress restrictions independently: resolve and block loopback, private, link-local, multicast, reserved and cloud-metadata IPv4/IPv6 ranges; revalidate DNS at connection time; block redirects to disallowed destinations; permit only HTTP/HTTPS; disable access to internal services; use a dedicated isolated runtime with no credentials other than its crawler token. Do not expose the crawler's port publicly without authentication and ingress restrictions.

Also required before production enablement:

- Private SearXNG instance with JSON output enabled and configured engine allowlist; do not use a public instance.
- Crawl4AI self-hosted endpoint with authenticated ingress, robots.txt checks enabled, browser network egress policy, no session/cookie reuse and no anti-bot bypass.
- Per-IP and per-account rate limiting at the edge; the current adapter's per-request caps do not replace rate limiting.
- POPIA review, privacy notice update, retention/logging review, data processor/vendor review and cross-border transfer assessment where applicable.
- Abuse monitoring, provider health checks, request budget and kill switch.
- UI integration that displays source URLs, retrieval timestamps, crawl failures and unconfirmed identity state; no automatic ranking or numerical opportunity score.

## Local test

Run:

`node --test scripts/bof-discovery-gateway.test.cjs`

The tests cover the disabled-by-default state, health route, origin rejection and unknown route handling. They do not prove provider security or live integration.
