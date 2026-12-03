# BOF private provider gateway (design and test configuration)

This directory contains a selectively reused copy of the isolated SearXNG/Crawl4AI gateway configuration from the earlier `poc/bof-open-source-inspection-providers` branch.

**Status: configuration only. Not deployed. Not approved for live assessment data.**

## Components

- SearXNG: search API restricted to the DuckDuckGo engine and POST requests.
- Crawl4AI: bounded crawler API, pinned image, non-root runtime, read-only root filesystem, resource limits, Chromium seccomp and AppArmor profiles.
- Caddy: private reverse proxy. It exposes only POST `/search` and POST `/crawl`, requires a Cloudflare-provided client-IP header, and strips Cloudflare Access headers before forwarding.
- Valkey: internal SearXNG limiter state.
- cloudflared: optional Compose profile; no tunnel token or Access application is provisioned by this repository.

## Network design

Provider containers have separate internal and outbound networks. Caddy has no outbound network and no host ports are published. The optional Tunnel connector is isolated from the provider egress networks.

The accompanying `host-egress-policy.json` is a declarative design manifest only. It is explicitly marked `design-only-not-host-validated`. It does not install firewall rules and does not enforce SSRF protection by itself. The selected Linux Docker host still needs a read-only inventory, host-specific policy design, controlled installation, rollback plan and real IPv4/IPv6 enforcement tests before deployment.

## Local static validation

Run:

```sh
node scripts/bof-open-source-provider-poc/private-gateway/config.test.cjs
```

This checks repository configuration invariants only. It does not start containers, call external providers, prove the host firewall, validate a live Cloudflare Access policy, or certify deployment security.

## Before any deployment

1. Review pinned image digests and upstream security advisories.
2. Select and approve a Linux Docker host; confirm its network ranges do not overlap the Compose subnets.
3. Load and validate the AppArmor profile and verify Chromium sandbox support on that host without disabling host protections.
4. Design and test host-specific IPv4 and IPv6 egress enforcement, including metadata, private destinations, DNS rebinding and redirects.
5. Configure Cloudflare Tunnel and Access out of band. Verify service authentication, trusted client-IP forwarding, denial cases and rate-limit behaviour.
6. Store generated secrets outside Git in a managed secret store or protected files. Never copy real tokens into `.env`, CI logs or assessment payloads.
7. Complete privacy/data-flow, search-engine recipient, retention, credential rotation, licence, SBOM, vulnerability, monitoring, backup and recovery reviews.
8. Connect only through a separate staging Supabase Edge Function using synthetic inputs, after explicit approval.
9. Obtain separate owner approval before any external processing, production configuration, deployment or merge.

Do not run the historical real-business benchmark scripts. The current test policy is synthetic-only; the provider smoke test must remain manually gated and use only the generic query and reserved `https://example.com/` destination.
