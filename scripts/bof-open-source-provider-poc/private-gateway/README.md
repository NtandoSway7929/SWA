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


## Read-only host audits and synthetic regression tests

The following additional tools are carried over from the isolated provider proof of concept:

- `audit-host-readiness.sh`: combines the policy-manifest, Docker firewall backend, host subnet overlap, firewall-state and AppArmor checks. It is read-only. By default it suppresses raw network and firewall details; use `--show-details` only in a trusted terminal because the output can reveal sensitive host topology.
- `audit-host-apparmor.sh`, `audit-host-firewall-backend.sh`, `audit-host-firewall-state.sh` and `audit-host-network-overlap.py`: individual read-only checks. The network audit requires a verified local Docker context and refuses a remote endpoint or a `DOCKER_HOST` override.
- `validate-apparmor-profile.py`, `validate-chromium-seccomp.py`, `validate-compose-resources.py`, `validate-runtime-resources.py`, `validate-runtime-tmpfs.py` and `validate-host-egress-policy.cjs`: static or supplied-JSON validators. Runtime validators consume Docker inspection JSON; they do not start or inspect containers themselves.
- The `*.test.cjs` files use temporary synthetic fixtures and mocked host commands. They do not require a real host, create network namespaces, or call external providers.

Run the synthetic regression suite with:

```sh
node scripts/bof-open-source-provider-poc/private-gateway/audit-host-apparmor.test.cjs
node scripts/bof-open-source-provider-poc/private-gateway/host-readiness.test.cjs
node scripts/bof-open-source-provider-poc/private-gateway/validate-compose-resources.test.cjs
node scripts/bof-open-source-provider-poc/private-gateway/validate-runtime-resources.test.cjs
node scripts/bof-open-source-provider-poc/private-gateway/validate-runtime-tmpfs.test.cjs
python3 scripts/bof-open-source-provider-poc/private-gateway/validate-apparmor-profile.py
python3 scripts/bof-open-source-provider-poc/private-gateway/validate-chromium-seccomp.py
node scripts/bof-open-source-provider-poc/private-gateway/validate-host-egress-policy.cjs
```

These tests are designed for CI with synthetic data. Do not run the host audit scripts against a real machine until the owner explicitly requests a host assessment. A passing synthetic test does not establish that any real host is ready or safe for deployment.
