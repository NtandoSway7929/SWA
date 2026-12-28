# BOF private SearXNG + Crawl4AI host

## Status

This is a deployment package for a small, private pilot. It is not deployed. The BOF gateway remains off until the Cloudflare Access applications, VM egress rules, privacy assessment and provider configuration have all been checked.

## Intended host

The first zero-monthly-compute option to investigate is an Oracle Cloud Infrastructure (OCI) Ampere A1 Always Free VM allocated at 2 OCPUs and 12 GB RAM. OCI Always Free compute is restricted to the tenancy's home region; capacity may be unavailable. Oracle may reclaim an instance if its CPU P95, network and (for A1) memory utilisation are all below 20% during a seven-day period. This is therefore a constrained pilot environment, not an availability guarantee.

Crawl4AI documents 4 GB minimum available RAM. The Compose profile limits it to 5 GB and 1.25 CPU, SearXNG to 2 GB and 0.5 CPU, leaving headroom for Linux and Docker. Run one crawler request at a time.

### Zero-cost networking check (28 December 2026)

Oracle's published Always Free allowance includes 1,500 A1 OCPU-hours and 9,000 GB-hours of memory per month, with up to 2 OCPUs and 12 GB RAM. At a constant 2 OCPUs and 12 GB for a 31-day month, the instance consumes 1,488 OCPU-hours and 8,928 GB-hours, within those monthly allowances. The published Always Free block-volume allowance is 200 GB. These are usage ceilings, not a promise of capacity in the tenancy's home region.

Oracle's current public price list states that inbound internet data transfer is free and that the first 10 TB/month of outbound internet transfer is free in every listed region grouping, including Middle East and Africa. Its current networking price schedule does not show a separate NAT Gateway or ephemeral compute public-IPv4 line item. Oracle's public-IP documentation confirms the supported ephemeral/reserved address types and the networking prerequisites for direct IPv4 connectivity, but public documentation alone is not a tenancy-specific bill estimate. Do not infer a total R0 bill solely from a missing line item.

The simplest IPv4 topology to price first is one A1 instance in a public subnet with one ephemeral public IPv4 address and an internet gateway. A public address does not require opening inbound service ports: the network security group/security list must deny unsolicited inbound traffic, except for an explicitly approved administrative SSH source range if SSH is retained. Keep the BOF service ports unexposed and use the outbound Cloudflare Tunnel for application access. Do not create a reserved public IP, load balancer or NAT gateway unless the exact cost estimate shows that it is needed and remains R0. NAT is IPv4-only.

Before provisioning, calculate the exact selected configuration in the OCI Cost Estimator and verify the resulting estimate in the tenancy Console: A1 2 OCPUs/12 GB, boot and any block volumes totalling no more than 200 GB, one ephemeral public IPv4 if selected, VCN/subnet, internet gateway, any NAT gateway if genuinely required, and expected outbound data. Proceed only when the estimate and billing view confirm R0 recurring cost and no paid resources are selected. If any networking line item is unclear, stop and obtain confirmation from Oracle/account billing rather than guessing. The tenancy's home region and current A1 capacity must also be checked; neither is known from this repository. A private VM without public IPv4 is only acceptable if IPv6-only egress is proven to support Cloudflare Tunnel, image registries, DuckDuckGo and target sites; do not assume it does. OCI sign-up generally needs phone and card verification for most new users; a temporary verification authorisation may appear. Do not proceed unless that is acceptable to the account owner.

Pricing references used for this check:
- [OCI Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- [Oracle Cloud price list](https://www.oracle.com/cloud/price-list/)
- [OCI Virtual Cloud Network pricing](https://www.oracle.com/cloud/networking/virtual-cloud-network/pricing/)
- [OCI public IPv4 address documentation](https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingpublicIPs.htm)
- [OCI NAT Gateway documentation](https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/NATgateway.htm)
- [OCI Cost Estimator](https://www.oracle.com/cloud/costestimator/)

## Files

- `docker-compose.yml`: SearXNG and Crawl4AI only; no database, no LLM provider and no public port binding.
- `searxng/settings.yml`: JSON search response enabled, POST search method, one upstream engine configured, debug/metrics/image proxy disabled. The Worker sends the query in an `application/x-www-form-urlencoded` body rather than placing the business name/location in the URL.
- `.env.example`: names only; copy to `.env` and generate secrets on the server.
- `apply-egress-firewall.sh`: installs IPv4 egress rules into Docker's `DOCKER-USER` chain for the fixed container IPs. It refuses to proceed unless the active IPv4 `FORWARD` chain actually jumps to `DOCKER-USER`, and always puts the source-scoped BOF jumps at the top of that chain.
- `security-tests/`: host-side adversarial packet-path test lab, disposable namespace canary and Playwright browser probes.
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

   The installer removes any existing exact BOF source jump and reinserts it at position 1, ahead of broader `DOCKER-USER` rules. It then blocks crawler/SearXNG packets to private, loopback, link-local, metadata, reserved and multicast IPv4 destinations; it permits DNS only to 1.1.1.1/1.0.0.1 and the relevant public HTTP(S) ports. The per-container source match applies to forwarded packets leaving those containers. Return packets do not match that source-scoped jump and continue through Docker's own established-connection handling. Packets addressed to the host itself do not traverse `DOCKER-USER`; the separate `BOF-HOST-ACCESS` chain in the host's `INPUT` path drops packets sourced from either BOF container address.

   IPv6 is disabled on both Docker networks. This is a starting IPv4 policy and still requires verification on the actual host and independent adversarial tests before live retrieval. The mocked installer tests do not prove that the host kernel, Docker backend, bridge networks or DNS/browser traffic behave exactly as modelled.
7. Run the host-side adversarial crawler egress lab **after** the firewall is installed and Crawl4AI is running:
   ```sh
   sudo bash security-tests/run-crawler-egress-tests.sh
   ```
   Run it from `deploy/bof-discovery` or invoke the script by absolute path. It requires root, Docker's iptables backend, `iproute2` network namespaces/veth support, Python 3 and Playwright/Chromium inside the Crawl4AI image. It creates a disposable network namespace with a harmless HTTP canary at `10.77.77.2` and `169.254.169.253`; traffic that bypasses a firewall rule is delivered only to that local canary. It also starts a harmless listener on the crawler bridge gateway to verify the host `INPUT` deny rule.

   The lab tests direct 10/8 and 172.16/12 private IPv4 navigation, non-standard hexadecimal IPv4 notation, a static private DNS answer mapping, a timed controlled DNS A-answer change from a public-routed test address to a private canary, an image subrequest, a single-hop HTTP 302 and a cross-host two-hop HTTP 302 redirect chain, a link-local metadata-range canary and direct access to the Docker host gateway. The redirect server is bound inside the disposable namespace on synthetic public-routed address `8.8.8.8/32`; a temporary host route pins that destination to the test veth, and the runner verifies the route before any browser probe. The browser follows the actual HTTP response to `10.77.77.2:443`, where the private-destination DROP rule must increment. The test route shadows that destination only for the duration of the lab and is removed during cleanup. No request is sent to the public Internet address. All forwarded private/link-local canary probes use TCP port 443, which the crawler's general egress allowlist would otherwise permit; this ensures the destination-range DROP rules, not the fallback port deny, are what stop them. Each case must increment the expected firewall DROP counter; reaching the private canary causes failure. It never requests the real cloud metadata endpoint at `169.254.169.254`.

   The cross-host redirect-chain test sends `8.8.8.8:80/redirect-chain-start` to `8.8.4.4:80/redirect-chain-middle`, then toward `10.77.77.2:443`. Both public-looking test addresses are installed as /32 routes to the disposable namespace and verified before browser probes, so the requests do not reach public Internet hosts. The runner requires each redirect hop to appear in order and a positive 10/8 DROP-counter delta for the final private destination. This validates a controlled two-hop HTTP chain across distinct hosts; it does not validate third-party redirect infrastructure, alternate schemes, HSTS or arbitrary redirect depth. The timed DNS test temporarily backs up the crawler container's `/etc/resolv.conf`, points it at a loopback-only DNS stub and serves the same test hostname with TTL-zero A records. The first browser process receives the synthetic public-routed address `8.8.8.8` and reaches the controlled listener on port 80. Only after that request succeeds does the DNS stub switch the hostname to private canary address `10.77.77.2`; a fresh Chromium process performs the second lookup and attempts port 443. The runner requires both DNS answers in that order, the public-phase listener log, a positive 10/8 firewall DROP-counter delta, and byte-for-byte restoration of the original resolver file. The host EXIT trap also restores the backup if the probe process is interrupted. The temporary resolver and route are local to this disposable test; no external DNS provider, public endpoint or real metadata service is contacted. This verifies a controlled A-record answer change across two fresh browser resolver instances, not every real-world DNS cache, CNAME, AAAA, DNSSEC, DoH or upstream-provider behavior. The redirect probes use controlled HTTP 302 responses, not third-party redirect infrastructure or alternate redirect schemes. The IPv6 check confirms Docker IPv6 is disabled and the crawler has no IPv6 default route; it does not prove a working IPv6 firewall. Externally translated host-public-IP paths are not tested because the VM's actual public address/NAT mapping has not been provisioned. Record these as outstanding before live enablement.
8. Test the two services locally on the host:
   ```sh
   curl -fsS -X POST http://127.0.0.1:8888/search -H 'Content-Type: application/x-www-form-urlencoded' --data-urlencode 'q=site:example.org' --data 'format=json'
   curl -fsS http://127.0.0.1:11235/health
   ```
   For the Crawl4AI protected test, include its bearer token only in a local shell request; never paste it into a ticket, chat or browser.
9. Create a named Cloudflare Tunnel and configure the host with `cloudflared-config.example.yml`. Create Access applications for both hostnames and require a Cloudflare Access Service Auth policy. Create a service token and store its ID/secret only in the BOF Worker Secrets. Do not publish direct DNS records to the VM or expose the origin ports.
10. Check that both hostnames reject requests without Access credentials and that the BOF Worker can reach them with the service token. Apply rate limiting or equivalent abuse protection to the public BOF gateway before enabling its providers.

## SearXNG upstream disclosure

The starter configuration keeps only DuckDuckGo as an upstream search engine to avoid enabling a broad, unreviewed engine list. That provider still receives query text through SearXNG. The exact provider terms, logging, jurisdiction and data transfer must be checked before BOF sends identifiable sole-trader/business-owner data. Add other engines only after recording the extra recipients in the BOF data-flow/POPIA assessment.

## Crawler network policy

The crawler must never be able to reach internal services, the host, the Docker daemon, the VM metadata endpoint, SearXNG or Cloudflared. The firewall blocks forwarded crawler traffic in `DOCKER-USER` and separately blocks packets from the BOF container IPs in the host's `INPUT` chain; `DOCKER-USER` alone does not protect host-bound traffic. The firewall script is source-IP based and must be installed before containers start. It is not a substitute for:
- External resolver/cache behavior, CNAME/AAAA/DNSSEC/DoH and third-party DNS provider behavior; the included lab changes a controlled local A answer between two fresh browser processes.
- Third-party redirect infrastructure and alternate redirect schemes; the included lab follows single- and two-hop HTTP 302 redirects between controlled hosts pinned to disposable local routes, with the final private hop pinned to a local canary.
- A test using the VM's actual externally translated public IPv4 address, once provisioned and safely mapped to a controlled listener.
- IPv6 firewall tests if IPv6 is ever enabled; the included lab instead requires IPv6 to remain disabled.
- A separate review of Cloudflared, SearXNG, Docker socket, host services and all routes exposed by the crawler image.

The VM must use Docker's iptables firewall backend with an active IPv4 `FORWARD -> DOCKER-USER` jump. If the check fails, or if the VM uses Docker's nftables backend, deployment must stop until a separately reviewed and tested policy is provided. Never run the crawler without the egress policy.

## Stop / rollback

- Disable provider execution in the Worker by setting `BOF_DISCOVERY_ENABLED=false`.
- Stop services with `docker compose down`.
- Stop the tunnel service and remove its DNS/Access routes only after checking other applications do not use it.
- Keep logs free of submitted business names, query strings, page bodies, Access tokens and crawler bearer tokens.

## Validation

`bash -n apply-egress-firewall.sh`

`node --test scripts/bof-egress-firewall.test.cjs` runs mocked-command regression checks for the active hook, fail-closed behaviour, top-of-chain ordering, host INPUT blocking, blocked destination ranges and allowed DNS/application ports. `sudo bash security-tests/run-crawler-egress-tests.sh` performs live host packet-path checks through disposable local canaries. The live lab does not contact actual cloud metadata endpoints and does not replace independent penetration testing or the outstanding public-IP, external-resolver/cache and IPv6 checks.

The package is a deployment plan and configuration baseline, not evidence of a secure live host. No OCI account, VM, Tunnel, Access policy, provider or DNS record is created by these files.
