# BOF private SearXNG + Crawl4AI host

## Status

This is a deployment package for a small, private pilot. It is not deployed. The BOF gateway remains off until the Cloudflare Access applications, VM egress rules, privacy assessment and provider configuration have all been checked.

## Intended host

The first zero-monthly-compute option to investigate is an Oracle Cloud Infrastructure (OCI) Ampere A1 Always Free VM allocated at 2 OCPUs and 12 GB RAM. OCI Always Free compute is restricted to the tenancy's home region; capacity may be unavailable. Oracle may reclaim an instance if its CPU P95, network and (for A1) memory utilisation are all below 20% during a seven-day period. This is therefore a constrained pilot environment, not an availability guarantee.

Crawl4AI documents 4 GB minimum available RAM. The Compose profile limits it to 5 GB and 1.25 CPU, SearXNG to 2 GB and 0.5 CPU, leaving headroom for Linux and Docker. Run one crawler request at a time.

## Cost posture: no-NAT candidate, not yet account-verified

Use only the tenancy's home region and resources marked **Always Free Eligible**. Oracle's current Always Free allowance includes up to 1,500 A1 OCPU-hours and 9,000 GB-hours per month (equivalent to 2 OCPUs and 12 GB RAM), 200 GB total Block Volume storage, and 10 TB/month outbound data transfer. The 200 GB storage allowance is shared by boot and block volumes. The minimum boot volume is 47 GB. These published limits make the proposed A1 shape and a single minimum-size boot volume plausible candidates; they do not prove that every line item in this specific tenancy will be R0.

Prefer a **public-subnet instance with an ephemeral public IPv4 address and an Internet Gateway**, and do not create a NAT Gateway for this pilot. OCI documents that direct Internet Gateway access requires a public subnet, a public IP on the resource, and a route-table rule to the Internet Gateway. The public IP is for host-originated outbound access (OS updates, image pulls, SearXNG upstream requests and crawler targets); it does not require exposing the application ports. Cloudflare Tunnel connections originate outbound from the VM. Keep ports 8888 and 11235 bound to host loopback, and do not create inbound rules for them. This is a candidate design to avoid the uncertain NAT Gateway cost path, **not confirmation that the public IPv4 address or every networking line item is free**.

Before creating any resource, price the exact proposed configuration in the OCI Cost Estimator and the tenancy Console. Confirm the monthly estimate is R0 for the A1 shape, boot volume and performance setting, ephemeral public IPv4, Internet Gateway/VCN configuration, and expected outbound transfer. Confirm the instance and image are marked Always Free Eligible and that the tenancy has sufficient remaining A1 and storage allowance. The Always Free outbound transfer allowance is 10 TB/month; traffic above the applicable free allowance can incur charges. If the estimate is unavailable, ambiguous, or shows any recurring charge, stop. Do not create a paid shape, paid storage, NAT Gateway, paid support, or upgrade the tenancy to Pay As You Go for this pilot.

A public IP makes the VM internet-routable, so ingress must be deliberately closed. Use a dedicated subnet and NSG. Allow inbound SSH (TCP 22) only from a known, trusted administrator CIDR (prefer a single stable IPv4 address as /32); add no other inbound service rules. Do not use 0.0.0.0/0 or ::/0 as the source for an inbound allow rule. Remove or replace any broad inbound rule from **every** Security List associated with the subnet, including the default Security List; attaching a restrictive NSG does not override a permissive Security List. OCI combines the applicable Security List and NSG rules as a union: if any associated rule allows a packet, it can pass. If a trusted admin source CIDR is not available, do not open SSH to the world; pause and design a separately reviewed management path before provisioning. Do not assign an IPv6 address or add an IPv6 Internet Gateway route until an equivalent IPv6 host/container egress policy is implemented and tested.

OCI sign-up generally needs phone and card verification for most new users; a temporary verification authorisation may appear. Do not proceed unless that is acceptable to the account owner.

## Files

- `docker-compose.yml`: SearXNG and Crawl4AI only; no database, no LLM provider and no public port binding.
- `searxng/settings.yml`: JSON search response enabled, POST search method, one upstream engine configured, debug/metrics/image proxy disabled. The Worker sends the query in an `application/x-www-form-urlencoded` body rather than placing the business name/location in the URL.
- `.env.example`: names only; copy to `.env` and generate secrets on the server.
- `apply-egress-firewall.sh`: installs IPv4 egress rules into Docker's `DOCKER-USER` chain for the fixed container IPs. It refuses to proceed unless the active IPv4 `FORWARD` chain actually jumps to `DOCKER-USER`, and always puts the source-scoped BOF jumps at the top of that chain.
- `security-tests/`: host-side adversarial packet-path test lab, disposable namespace canary and Playwright browser probes.
- `cloudflared-config.example.yml`: routes two loopback-only services through one Cloudflare Tunnel.

## Deployment outline

1. Validate the R0 estimate described above before provisioning. If the exact estimate is R0 and the A1 capacity is available, create an OCI Ampere A1 VM in the tenancy's home region using only the Always Free allocation (maximum 2 OCPUs and 12 GB RAM total). Use an Always Free-eligible Ubuntu ARM64 image and a boot volume within the shared 200 GB Always Free Block Volume allowance (the minimum is 47 GB). Create a public subnet, attach an ephemeral public IPv4 address to the VM, create an Internet Gateway and add the public-subnet route `0.0.0.0/0 -> Internet Gateway`. Do not create a NAT Gateway. Associate a custom restrictive Security List and a dedicated NSG. Review all Security Lists associated with the subnet and all NSGs attached to the VNIC: OCI evaluates the union of their allow rules, so remove any broad/default SSH ingress rule rather than assuming the NSG overrides it. Permit TCP 22 only from the trusted administrator's known CIDR (prefer /32); no inbound rules for application ports, and no broad IPv4 or IPv6 ingress. If this source CIDR or the exact R0 estimate is not available, stop before creating the VM. Tunnel traffic is outbound from the VM; do not open ports 8888 or 11235 to the internet.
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

   The lab tests direct 10/8 and 172.16/12 private IPv4 navigation, non-standard hexadecimal IPv4 notation, browser resolution of a test hostname to a private answer, an image subrequest, a real HTTP 302 response from a controlled redirect server, a link-local metadata-range canary and direct access to the Docker host gateway. The redirect server is bound inside the disposable namespace on synthetic public-routed address `8.8.8.8/32`; a temporary host route pins that destination to the test veth, and the runner verifies the route before any browser probe. The browser follows the actual HTTP response to `10.77.77.2:443`, where the private-destination DROP rule must increment. The test route shadows that destination only for the duration of the lab and is removed during cleanup. No request is sent to the public Internet address. All forwarded private/link-local canary probes use TCP port 443, which the crawler's general egress allowlist would otherwise permit; this ensures the destination-range DROP rules, not the fallback port deny, are what stop them. Each case must increment the expected firewall DROP counter; reaching the private canary causes failure. It never requests the real cloud metadata endpoint at `169.254.169.254`.

   The DNS test simulates a browser hostname resolving to a private address; it is not a timed, changing-answer DNS rebinding exercise. The redirect case exercises one actual controlled HTTP redirect, not third-party redirect infrastructure, redirect chains or alternate redirect schemes. The IPv6 check confirms Docker IPv6 is disabled and the crawler has no IPv6 default route; it does not prove a working IPv6 firewall. Externally translated host-public-IP paths are not tested because the VM's actual public address/NAT mapping has not been provisioned. Record these as outstanding before live enablement.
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
- Dynamic DNS-rebinding tests where a hostname changes from a public address to a private/reserved address; the included lab only simulates a private DNS answer.
- Third-party redirect infrastructure, redirect chains and alternate redirect schemes; the included lab follows one real HTTP 302 from a controlled server pinned to a disposable local route.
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

`node --test scripts/bof-egress-firewall.test.cjs` runs mocked-command regression checks for the active hook, fail-closed behaviour, top-of-chain ordering, host INPUT blocking, blocked destination ranges and allowed DNS/application ports. `sudo bash security-tests/run-crawler-egress-tests.sh` performs live host packet-path checks through disposable local canaries. The live lab does not contact actual cloud metadata endpoints and does not replace independent penetration testing or the outstanding public-IP/dynamic-DNS/IPv6 checks.

The package is a deployment plan and configuration baseline, not evidence of a secure live host. No OCI account, VM, Tunnel, Access policy, provider or DNS record is created by these files.
