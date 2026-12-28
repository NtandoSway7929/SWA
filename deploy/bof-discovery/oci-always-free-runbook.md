# BOF private SearXNG + Crawl4AI host

## Status

This is a deployment package for a small, private pilot. It is not deployed. The BOF gateway remains off until the Cloudflare Access applications, VM egress rules, privacy assessment and provider configuration have all been checked.

## Intended host

The first zero-monthly-compute option to investigate is an Oracle Cloud Infrastructure (OCI) Ampere A1 Always Free VM allocated at 2 OCPUs and 12 GB RAM. OCI Always Free compute is restricted to the tenancy's home region; capacity may be unavailable. Oracle may reclaim an instance if its CPU P95, network and (for A1) memory utilisation are all below 20% during a seven-day period. This is therefore a constrained pilot environment, not an availability guarantee.

Crawl4AI documents 4 GB minimum available RAM. The Compose profile limits it to 5 GB and 1.25 CPU, SearXNG to 2 GB and 0.5 CPU, leaving headroom for Linux and Docker. Run one crawler request at a time.

Do not select a paid shape, add paid storage, create a paid NAT gateway, or upgrade to Pay As You Go for this pilot. **The Always Free compute allowance does not by itself prove the complete deployment costs R0.** OCI networking requires an internet path for image pulls, SearXNG upstream queries and crawler targets. A public IPv4 address or NAT gateway may introduce charges; this review has not verified that the required IPv4 networking is free. Before creating anything, use the OCI Cost Estimator/Console estimate for the exact VM, IP, gateway, storage and egress configuration. Stop if the estimated recurring cost is not R0. A private VM without public IPv4 is only acceptable if IPv6-only egress is proven to support Cloudflare Tunnel, image registries, DuckDuckGo and the target sites; do not assume it does. OCI sign-up generally needs phone and card verification for most new users; a temporary verification authorisation may appear. Do not proceed unless that is acceptable to the account owner.

## Files

- `docker-compose.yml`: SearXNG and Crawl4AI only; no database, no LLM provider and no public port binding.
- `searxng/settings.yml`: JSON search response enabled, POST search method, one upstream engine configured, debug/metrics/image proxy disabled. The Worker sends the query in an `application/x-www-form-urlencoded` body rather than placing the business name/location in the URL.
- `.env.example`: names only; copy to `.env` and generate secrets on the server.
- `apply-egress-firewall.sh`: installs IPv4 egress rules into Docker's `DOCKER-USER` chain for the fixed container IPs. It refuses to proceed unless the active IPv4 `FORWARD` chain actually jumps to `DOCKER-USER`, and always puts the source-scoped BOF jumps at the top of that chain.
- `cloudflared-config.example.yml`: routes two loopback-only services through one Cloudflare Tunnel.

## Deployment outline

1. First produce a R0 OCI estimate for the entire required path, including public IP or NAT. If that cannot be proven, stop before provisioning. If it is R0, create an OCI Ampere A1 VM in the home region using only the Always Free allocation (2 OCPUs, 12 GB RAM). Use Ubuntu ARM64 and a boot volume within the Always Free volume allowance. Apply an OCI network security group that allows SSH only from a trusted administrative IP range and denies unsolicited inbound service traffic. Tunnel traffic is outbound from the VM; do not open ports 8888 or 11235 to the internet.
2. Install Docker Engine and the Docker Compose plugin from their official repositories. Install `cloudflared` on the host, not as a container, so it can reach the services through host loopback only.
3. Build SearXNG from the reviewed upstream source commit `34c191342322802232b0769e07c3bf5c48e22a93` (26 December 2026). The upstream Docker guide describes `make container`; use that exact checkout, then tag the built image locally and record its image digest.
4. Resolve the Crawl4AI `0.9.7` multi-architecture image to an immutable digest with `docker buildx imagetools inspect unclecode/crawl4ai:0.9.7`. Save the digest in `.env`; do not use `latest`.
5. Copy `.env.example` to `.env`. Generate independent values with `openssl rand -hex 32` for `SEARXNG_SECRET` and `CRAWL4AI_API_TOKEN`. Set `SEARXNG_IMAGE` and `CRAWL4AI_IMAGE` to the exact local image name/digest. Keep `.env` owner-readable only.
6. Create the networks and containers without starting them, then install egress rules:
   ```sh
   docker compose create
   sudo ./apply-egress-firewall.sh
   docker compose up -d
   ```
   The script requires Docker's **iptables firewall backend**: the IPv4 `FORWARD` chain must contain an active jump to `DOCKER-USER`. Docker's nftables backend does not provide the same `DOCKER-USER` hook, so this script exits before changing any BOF rules when that hook is absent. Do not create a standalone `DOCKER-USER` chain to bypass this check; use a separately reviewed nftables policy instead.

   The installer removes any existing exact BOF source jump and reinserts it at position 1, ahead of broader `DOCKER-USER` rules. It then blocks crawler/SearXNG packets to private, loopback, link-local, metadata, reserved and multicast IPv4 destinations; it permits DNS only to 1.1.1.1/1.0.0.1 and the relevant public HTTP(S) ports. The per-container source match applies to forwarded packets leaving those containers. Return packets do not match that source-scoped jump and continue through Docker's own established-connection handling.

   IPv6 is disabled on both Docker networks. This is a starting IPv4 policy and still requires verification on the actual host and independent adversarial tests before live retrieval. The automated tests use a mocked `iptables` executable; they do not prove that the host kernel, Docker backend, bridge networks or DNS/browser traffic behave exactly as modelled.
7. Test the two services locally on the host:
   ```sh
   curl -fsS -X POST http://127.0.0.1:8888/search -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'q=site:example.org' --data 'format=json'
   curl -fsS http://127.0.0.1:11235/health
   ```
   For the Crawl4AI protected test, include its bearer token only in a local shell request; never paste it into a ticket, chat or browser.
8. Create a named Cloudflare Tunnel and configure the host with `cloudflared-config.example.yml`. Create Access applications for both hostnames and require a Cloudflare Access Service Auth policy. Create a service token and store its ID/secret only in the BOF Worker Secrets. Do not publish direct DNS records to the VM or expose the origin ports.
9. Check that both hostnames reject requests without Access credentials and that the BOF Worker can reach them with the service token. Apply rate limiting or equivalent abuse protection to the public BOF gateway before enabling its providers.

## SearXNG upstream disclosure

The starter configuration keeps only DuckDuckGo as an upstream search engine to avoid enabling a broad, unreviewed engine list. That provider still receives query text through SearXNG. The exact provider terms, logging, jurisdiction and data transfer must be checked before BOF sends identifiable sole-trader/business-owner data. Add other engines only after recording the extra recipients in the BOF data-flow/POPIA assessment.

## Crawler network policy

The crawler must never be able to reach internal services, the host, the Docker daemon, the VM metadata endpoint, SearXNG or Cloudflared. The firewall script is source-IP based and must be installed before containers start. It is not a substitute for:
- DNS-rebinding tests where public DNS answers change to private/reserved addresses.
- Redirect and browser subrequest tests.
- Cloud metadata and alternate IP notation tests.
- An independent review of all routes exposed by the crawler image.

The VM must use Docker's iptables firewall backend with an active IPv4 `FORWARD -> DOCKER-USER` jump. If the check fails, or if the VM uses Docker's nftables backend, deployment must stop until a separately reviewed and tested policy is provided. Never run the crawler without the egress policy.

## Stop / rollback

- Disable provider execution in the Worker by setting `BOF_DISCOVERY_ENABLED=false`.
- Stop services with `docker compose down`.
- Stop the tunnel service and remove its DNS/Access routes only after checking other applications do not use it.
- Keep logs free of submitted business names, query strings, page bodies, Access tokens and crawler bearer tokens.

## Validation

`bash -n apply-egress-firewall.sh`

`node --test scripts/bof-egress-firewall.test.cjs` runs mocked-command regression checks for the active hook, fail-closed behaviour, top-of-chain ordering, blocked destination ranges and allowed DNS/application ports. These tests do not replace host-level packet-path verification.

The package is a deployment plan and configuration baseline, not evidence of a secure live host. No OCI account, VM, Tunnel, Access policy, provider or DNS record is created by these files.
