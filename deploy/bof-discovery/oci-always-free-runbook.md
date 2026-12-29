# BOF private SearXNG + Crawl4AI host (native Linux services)

## Status and scope

This is a native, no-Docker deployment package for a private BOF pilot. It is not deployed. The Cloudflare Worker provider switch must remain `BOF_DISCOVERY_ENABLED=false` until the VM is reachable through Cloudflare Access, the host security tests pass, and the POPIA/data-flow review is complete.

The native architecture uses separate unprivileged Linux accounts and `systemd` services. It does not use Docker or Docker Compose.

## Intended host and cost gate

The first zero-monthly-compute option to investigate is an Oracle Cloud Infrastructure (OCI) Ampere A1 Always Free VM in the tenancy's home region, at no more than 2 OCPUs and 12 GB RAM. Capacity may be unavailable. Oracle's Always Free compute allowance does not guarantee that the complete network path, public IPv4, NAT, storage or other selected resources cost R0. Do not create a paid shape, paid storage, paid NAT gateway, or upgrade to Pay As You Go for this pilot.

Before provisioning, price the exact VM, boot volume, public IP or NAT path, Tunnel egress and expected traffic in the OCI Console/Cost Estimator. Stop if recurring costs are not R0 or the account owner does not accept the estimate. Do not assume a NAT gateway is free. A VM without a public IPv4 is only acceptable if a tested, supported outbound route is available for Cloudflare Tunnel, package installation, the SearXNG upstream and target sites.

For this baseline use Ubuntu 24.04 LTS on ARM64 (OCI Ampere A1). The VM needs enough memory for the Chromium process; the crawler is deliberately limited to one active retrieval, with a 5 GB systemd memory ceiling.

## Native architecture

| Service | Runtime | Local listener |
|---|---|---|
| SearXNG | Pinned upstream source, Python virtual environment, uWSGI and systemd | `127.0.0.1:8888` |
| Crawl4AI | `crawl4ai==0.9.7`, Python virtual environment, Chromium and systemd | `127.0.0.1:11235` |
| Crawler API | Small Python adapter exposing only `/health` and `/crawl` | Same Crawl4AI listener |
| Egress controls | nftables rules scoped to the two service UIDs | Host kernel |
| Remote access | Cloudflare Tunnel and Access Service Auth | Outbound Tunnel only |

SearXNG is installed from the reviewed source commit `34c191342322802232b0769e07c3bf5c48e22a93`, not a moving branch. uWSGI listens on loopback only. The search configuration keeps DuckDuckGo as the only upstream engine and sends the search query using POST.

Crawl4AI is installed as a Python package and called through `AsyncWebCrawler`. The custom adapter preserves the Worker-facing `GET /health` and `POST /crawl` interface. It requires a bearer token, accepts exactly one URL, ignores caller-supplied browser/crawler configuration, disables hooks and deep crawling by omission, imposes a hard timeout and content limit, and permits one active crawl with no waiting queue.

Chromium sandboxing is mandatory: the adapter explicitly sets `no_sandbox=False`. The installer does not disable Chromium's sandbox. If Chromium cannot run sandboxed on the actual OCI host, stop and resolve the host's user-namespace/AppArmor configuration through a separately reviewed approach. Do not work around the problem by running Chromium unsandboxed or as root.

## Host isolation and egress policy

The installer creates distinct unprivileged users named `searxng` and `bof-crawler`, root-owned application code, private service state directories, systemd sandboxing and resource limits. Each service receives a root-owned resolver file bind-mounted read-only over `/etc/resolv.conf`; the host resolver configuration is not changed.

The nftables output policy is matched by process UID. It:
- denies IPv6 for both services;
- blocks private, loopback, link-local, carrier-grade NAT, reserved, documentation, multicast and future-use IPv4 ranges, plus globally reachable special-purpose service ranges (AS112-v4, AMT and Direct Delegation AS112);
- blocks a configured public IPv4 address mapped to this VM, including NAT-mapped addresses that might not appear in the host routing table;
- blocks other host-local destination addresses using the kernel FIB lookup;
- gives both services a service-scoped, read-only `/etc/resolv.conf` containing only `1.1.1.1` and `1.0.0.1`; DNS packets leave under the service UID and the firewall permits only those two resolvers;
- permits SearXNG outbound TCP 443 only, and Crawl4AI outbound TCP 80/443 only;
- permits only established response traffic to `127.0.0.1` so Cloudflared can receive local origin responses.

This is host-level, UID-based egress filtering and systemd process isolation. It is not a network namespace: it does not provide the same boundary as a dedicated container/network namespace. The firewall is an additional barrier and must be tested on the actual host. It cannot replace Chromium's sandbox or application-level URL validation.

The installer refuses to create the firewall policy unless `BOF_VM_PUBLIC_IPV4` is explicitly set. Use the exact globally routable public IPv4 mapped to the VM. Use the literal `none` only after confirming there is no public IP or NAT mapping to the VM. Never guess this value.

## Install

1. Provision only after the R0 cost gate is satisfied. Use Ubuntu 24.04 LTS ARM64 in the OCI home region, with the smallest supported boot volume within the Always Free allowance. Apply OCI network security rules that allow SSH only from a trusted administrator IP range and do not expose ports 8888 or 11235. Keep a secure administrative SSH path.
2. Transfer this repository's `deploy/bof-discovery` directory to the VM using the secured administrative connection. Do not put keys, passwords or API tokens into Git or chat.
3. From `deploy/bof-discovery/native`, run the installer with the VM's confirmed public address:
   ```sh
   sudo BOF_VM_PUBLIC_IPV4=<actual-public-ip-or-none> bash install-native-host.sh
   ```
   Replace the value with the actual public IPv4 or the verified literal `none`. The script supports only Ubuntu 24.04 ARM64 and stops on a different OS or architecture.
4. The installer pins SearXNG to the reviewed commit, creates Python virtual environments, installs Crawl4AI and Chromium, installs the official Cloudflare `cloudflared` package from Cloudflare's signed Ubuntu 24.04 APT repository, creates separate service accounts, installs hardened systemd units, creates the nftables rules and generates independent secrets locally.
5. The installer writes `/etc/bof/resolv.conf` with only the approved Cloudflare DNS resolver addresses; each BOF systemd service bind-mounts this file read-only at `/etc/resolv.conf`. The host's resolver configuration is left unchanged.
6. `bof-cloudflared.service` is installed but deliberately left disabled until its Tunnel UUID, credentials file, ingress configuration and Access applications have been created. The `cloudflared` user can read `/etc/cloudflared` but cannot modify the configuration or credentials.
7. The generated SearXNG secret and Crawl4AI bearer token are stored in root-only files `/etc/bof/searxng.env` and `/etc/bof/crawl4ai.env`. Do not display, copy into a ticket, or send these values to ChatGPT. The example files contain no real secrets.

The installer installs dependencies from upstream package repositories and PyPI at deployment time; this is not a fully offline or hermetic build. Record the installed package versions and source commit in the host deployment log (without recording secret values).

## Local validation

First confirm both services are active:

```sh
sudo systemctl --no-pager --full status bof-egress-firewall bof-searxng bof-crawl4ai
```

Check SearXNG using a POST body, so the query does not appear in the URL:

```sh
curl -fsS -X POST http://127.0.0.1:8888/search \
  -H 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode 'q=site:example.org' \
  --data 'format=json'
```

Check the crawler health endpoint:

```sh
curl -fsS http://127.0.0.1:11235/health
```

Confirm both service mount namespaces see only the approved DNS resolvers (not the host's local resolver stub):

```sh
for unit in bof-searxng.service bof-crawl4ai.service; do
  pid="$(sudo systemctl show "$unit" --property=MainPID --value)"
  test "$pid" -gt 1
  echo "$unit resolver configuration:"
  sudo cat "/proc/$pid/root/etc/resolv.conf"
done
```

Each output must list `1.1.1.1` and `1.0.0.1` only.

A protected `/crawl` smoke test must use the bearer token from `/etc/bof/crawl4ai.env` locally on the host. Do not print the token or place it in shell history. Confirm an unauthenticated request returns 401, a request with multiple URLs is rejected, and a request with one public test URL returns the Worker-compatible `results[0]` shape.

Check that the native services are not bound to external interfaces:

```sh
sudo ss -lntp
```

SearXNG and Crawl4AI must listen only on `127.0.0.1`; do not open inbound OCI security-list/NSG ports for either service.

## Host-side adversarial egress tests

Run after the firewall and Crawl4AI service are active:

```sh
sudo bash deploy/bof-discovery/security-tests/run-crawler-egress-tests.sh
```

The test lab creates a temporary Linux network namespace and veth pair with harmless canary servers. It tests direct private IPv4, alternate IPv4 notation, a hostname mapped to a private DNS answer, a browser image subrequest, an HTTP redirect to a private destination, a link-local-range canary and access to a host-bound canary. The test launches Chromium as the unprivileged crawler user with its sandbox enabled. If the sandbox cannot start, the test must fail; do not disable it.

The lab must confirm the matching nftables DROP counter increases for each blocked request, and that no request reaches a canary that should be blocked. It does not query the real cloud metadata endpoint `169.254.169.254`.

The lab now includes a controlled timed DNS A-answer change: a disposable DNS canary first returns a public-routed test address, the first HTTP canary switches its state, and a fresh sandboxed Chromium process must then observe a private A answer that the crawler UID's nftables policy drops. The test routes the DNS resolver address to the disposable namespace only for the crawler UID, stops the native crawler service during that test, mounts a temporary resolver file read-only inside a private mount namespace, verifies the host resolver file hash is unchanged, and restores the service and policy route during cleanup. It does not test every external resolver cache, CNAME/AAAA, DNSSEC, DoH or third-party DNS-provider behavior. The lab also does not prove third-party redirect infrastructure, alternate redirect schemes, or the externally translated OCI public-IP/NAT path. These remain explicit security-review items. The lab is not a penetration test.

## Cloudflare Tunnel and Access

The installer has already installed the official `cloudflared` package and the hardened `bof-cloudflared.service`. Cloudflare's current Ubuntu 24.04 package instructions use its signed APT repository and the `cloudflare-main.gpg` key. [Official package instructions](https://pkg.cloudflare.com/).

Cloudflare recommends remotely managed tunnels for most new deployments. This pilot retains a locally managed Tunnel because the existing host package deliberately installs a root-owned local ingress file and a dedicated systemd service. Keep that management choice consistent: do not combine a remotely managed Tunnel with this local ingress file.

### Create the locally managed Tunnel

Run these commands as your normal SSH administrator (not with `sudo`), so the account certificate stays in that administrator's home directory:

```sh
cloudflared tunnel login
cloudflared tunnel create bof-discovery
```

Copy the Tunnel UUID printed by the second command. Then, as root, install the generated run-only credentials file for the restricted `cloudflared` service account and copy the example configuration:

```sh
TUNNEL_ID=<the-tunnel-uuid>
sudo install -o root -g cloudflared -m 0640 \
  "$HOME/.cloudflared/$TUNNEL_ID.json" \
  "/etc/cloudflared/$TUNNEL_ID.json"
sudo install -o root -g cloudflared -m 0640 \
  deploy/bof-discovery/cloudflared-config.example.yml \
  /etc/cloudflared/config.yml
sudo sed -i "s/REPLACE_WITH_TUNNEL_UUID/$TUNNEL_ID/g" \
  /etc/cloudflared/config.yml
```

Do **not** create DNS routes or start `bof-cloudflared.service` yet. Create both Access applications and their restrictive policies first so the hostnames are not published without an identity gate.

### Enable Cloudflare Access before publishing either hostname

The connected Cloudflare account previously returned `access.api.error.not_enabled` for Access API endpoints. Before creating applications or service tokens, complete the one-time Zero Trust Access activation in the Cloudflare dashboard. This is separate from creating the Tunnel.

Create two self-hosted Access applications:
1. `searxng-api.swayphics.co.za`
2. `crawl4ai-api.swayphics.co.za`

For **each** application, add a **Service Auth** policy that includes the same dedicated Service Token. The Worker currently has one `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` pair and sends that identity to both hostnames. Do not use an Allow, Bypass or Everyone policy for these machine-to-machine APIs. [Cloudflare Service Auth policy guidance](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/common-policies/).

Create the Service Token under **Zero Trust → Access controls → Service credentials → Service Tokens**. Store its Client ID and Client Secret in a password manager while setting up the test, then in the Worker secret store only. Cloudflare displays the Client Secret once; do not paste it into chat, Git, the host's Tunnel configuration or a public issue. Choose a finite expiry and document rotation. The token is distinct from the Tunnel credentials JSON and the Crawl4AI bearer token. [Cloudflare Service Token instructions](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/).

Record the following values from Cloudflare:
- **Team name:** the subdomain part of `<team-name>.cloudflareaccess.com`, without the scheme or suffix.
- **SearXNG application AUD:** the Application Audience (AUD) Tag shown in the SearXNG Access application.
- **Crawl4AI application AUD:** the Application Audience (AUD) Tag shown in the Crawl4AI Access application.

Edit `/etc/cloudflared/config.yml` and replace:
- `REPLACE_WITH_ACCESS_TEAM_NAME` in both ingress rules;
- `REPLACE_WITH_SEARXNG_ACCESS_APP_AUD` with the SearXNG application's AUD;
- `REPLACE_WITH_CRAWL4AI_ACCESS_APP_AUD` with the Crawl4AI application's AUD.

Keep `originRequest.access.required: true` in both ingress rules. The Service Auth policies enforce authentication at Cloudflare's edge; `cloudflared` also validates the signed Access JWT, the expected team and the application-specific AUD before forwarding to each loopback origin. This is a second validation layer, not a replacement for the edge policies. Do not put the Service Token Client Secret in this file.

### Publish the protected Tunnel routes and start the connector

Only after both Access applications and Service Auth policies exist, and all Access placeholders have been replaced, create the DNS routes from the same administrator account that ran `cloudflared tunnel login`:

```sh
cloudflared tunnel route dns "$TUNNEL_ID" searxng-api.swayphics.co.za
cloudflared tunnel route dns "$TUNNEL_ID" crawl4ai-api.swayphics.co.za
```

The configuration routes:
- `searxng-api.swayphics.co.za` → `http://127.0.0.1:8888`
- `crawl4ai-api.swayphics.co.za` → `http://127.0.0.1:11235`

Both origin ports must remain private. Do not create DNS records pointing directly to the VM and do not open ports 8888 or 11235 in OCI. The host needs outbound connectivity to Cloudflare Tunnel on UDP or TCP port 7844, and outbound HTTPS connectivity to the Access team domain so `cloudflared` can validate Access JWTs.

Validate the local ingress configuration and start the native service:

```sh
sudo cloudflared --config /etc/cloudflared/config.yml tunnel ingress validate
sudo chown root:cloudflared /etc/cloudflared/config.yml
sudo chmod 0640 /etc/cloudflared/config.yml
sudo systemctl enable --now bof-cloudflared.service
sudo systemctl --no-pager --full status bof-cloudflared.service
```

The service runs as the unprivileged `cloudflared` user. It depends on the egress firewall and both local origins; it must not be enabled until all configuration and credentials exist.

### Verify Access edge and connector protection

For each hostname, a request without Access headers must be denied by Cloudflare Access (normally HTTP 401 or 403); it must not return the origin's health response. Then use the designated Service Token to confirm an authorised request reaches each origin. Avoid putting token values directly in a shell command, command history, a URL or a process argument. When testing from a trusted shell, read the values silently and keep them in a temporary mode-0600 curl config file that is removed immediately after the test.

Expected positive controls:
- SearXNG: authorised request reaches the `/search` origin route.
- Crawl4AI: authorised `GET /health` returns the native service health response.

The per-host `originRequest.access` entries additionally require the matching team's Access JWT and that hostname's own application AUD at the connector. If either hostname, team name or AUD does not match, stop and correct the configuration; do not remove JWT validation to make the Tunnel work.

Configure these Worker secrets only after both protected endpoints pass their tests:
- `SEARXNG_URL`
- `CRAWL4AI_URL`
- `CRAWL4AI_TOKEN`
- `CF_ACCESS_CLIENT_ID`
- `CF_ACCESS_CLIENT_SECRET`
- `BOF_SIGNING_SECRET`

The Worker already has the rate-limit and global crawler concurrency bindings. Keep `BOF_DISCOVERY_ENABLED=false` until the deployment and privacy gates below are signed off.

## Privacy and provider disclosure

DuckDuckGo receives the SearXNG query text. Check its current terms, processing, jurisdiction and data handling before sending identifiable sole-trader/business-owner information. Do not enable additional search engines without updating the data-flow record.

Before live enablement, complete the POPIA assessment: confirm the responsible party and Information Officer arrangements; document the lawful basis and purpose; minimise submitted data; publish the relevant notice; assess operator/sub-processor terms and locations; check cross-border transfers; define retention/deletion and rights handling; and approve the security safeguards and incident process. Discovering a business does not itself authorise marketing contact.

## Rollback

1. Set `BOF_DISCOVERY_ENABLED=false` in the Worker immediately.
2. Stop the local services:
   ```sh
   sudo systemctl disable --now bof-searxng.service bof-crawl4ai.service
   ```
3. Stop the native Tunnel with `sudo systemctl disable --now bof-cloudflared.service`. Remove the Tunnel/Access routes only after checking whether other services depend on them.
4. Keep logs free of submitted business names, search terms, target URLs, page bodies, Access tokens and crawler bearer tokens.

## Validation record

The GitHub workflow validates Python syntax, shell syntax, the native firewall policy, service hardening references and the static egress-test harness. Those checks do not prove a live nftables packet path, a functioning Chromium sandbox, service operation on the target Ubuntu image, cloud network pricing, or an Access-protected Tunnel. Those checks must be completed on the actual OCI host before live discovery is enabled.

No OCI account, VM, Tunnel, Access policy, provider secret or DNS record is created by this repository package.
