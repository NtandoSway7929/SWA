"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const firewall = read("deploy/bof-discovery/native/apply-bof-egress-firewall.sh");
const runner = read("deploy/bof-discovery/security-tests/run-crawler-egress-tests.sh");
const probe = read("deploy/bof-discovery/security-tests/probe_crawler_egress.py");
const canary = read("deploy/bof-discovery/security-tests/canary_server.py");
const dnsCanary = read("deploy/bof-discovery/security-tests/dns_rebinding_canary.py");
const api = read("deploy/bof-discovery/native/crawl4ai-native-api.py");
const runbook = read("deploy/bof-discovery/oci-always-free-runbook.md");
const service = read("deploy/bof-discovery/native/bof-crawl4ai.service");
const searxService = read("deploy/bof-discovery/native/bof-searxng.service");
const installer = read("deploy/bof-discovery/native/install-native-host.sh");

test("native crawler egress lab uses disposable Linux network namespaces", () => {
  for (const fragment of [
    "ip netns add",
    "ip link add",
    "ip netns exec",
    "ip route add",
    "runuser -u bof-crawler",
    "nft list counter inet bof_egress",
    "bof_crawler_blocked_destinations",
    "systemctl is-active --quiet bof-crawl4ai.service"
  ]) assert.ok(runner.includes(fragment), "Missing live-test requirement: " + fragment);
  assert.doesNotMatch(runner, /docker|iptables|DOCKER-USER/i);
});

test("browser probes use Chromium sandbox and cover SSRF vectors", () => {
  assert.match(probe, /chromium_sandbox=True/);
  assert.doesNotMatch(probe, /--no-sandbox/);
  for (const fragment of [
    "direct_private_ipv4",
    "direct_private_172_range",
    "alternate_ipv4_integer_or_hex",
    "private_answer_dns_rebinding_simulation",
    "browser_generated_image_subrequest",
    "browser_followed_redirect_to_private_ipv4",
    "browser_followed_live_redirect_to_private_ipv4",
    "crawler_to_host_private_canary",
    "169.254.169.253",
    "crawler_to_host_local_public_canary"
  ]) assert.ok(probe.includes(fragment), "Missing browser probe: " + fragment);
  assert.doesNotMatch(probe, /169\.254\.169\.254/);
});

test("native Crawl4AI adapter keeps a narrow authenticated API contract", () => {
  assert.match(api, /HOST = "127\.0\.0\.1"/);
  assert.match(api, /PORT = 11235/);
  assert.match(api, /hmac\.compare_digest/);
  assert.match(api, /MAX_BODY_BYTES = 8_192/);
  assert.match(api, /len\(urls\) != 1/);
  assert.match(api, /CRAWL_LOCK\.acquire\(blocking=False\)/);
  assert.match(api, /asyncio\.wait_for\(run_once\(\), timeout=CRAWL_TIMEOUT_SECONDS\)/);
  assert.match(api, /no_sandbox=False/);
  assert.doesNotMatch(api, /no_sandbox=True|--no-sandbox/);
  assert.match(api, /"results": \[result\]/);
});

test("native BOF services cannot relay DNS through the host resolver stub", () => {
  const resolverMount = /BindReadOnlyPaths=\/etc\/bof\/resolv\.conf:\/etc\/resolv\.conf/;
  assert.match(service, resolverMount);
  assert.match(searxService, resolverMount);
  assert.match(installer, /nameserver 1\.1\.1\.1/);
  assert.match(installer, /nameserver 1\.0\.0\.1/);
  assert.match(installer, /chmod 0644 \/etc\/bof\/resolv\.conf/);
  assert.doesNotMatch(firewall, /127\.0\.0\.53/);
  assert.match(firewall, /ip daddr \{ 1\.1\.1\.1, 1\.0\.0\.1 \} udp dport 53 accept/);
  assert.match(runbook, /service-scoped, read-only `\/etc\/resolv\.conf`/);
});

test("crawler service uses an isolated Linux account with bounded resources", () => {
  assert.match(service, /User=bof-crawler/);
  assert.match(service, /NoNewPrivileges=true/);
  assert.match(service, /PrivateTmp=true/);
  assert.match(service, /ProtectSystem=strict/);
  assert.match(service, /MemoryMax=5G/);
  assert.match(service, /CPUQuota=125%/);
});

test("canary harness never probes the real cloud metadata endpoint", () => {
  assert.match(canary, /REDIRECT_SERVER_REACHED/);
  assert.match(canary, /CANARY_REACHED/);
  assert.doesNotMatch(canary, /169\.254\.169\.254/);
  assert.doesNotMatch(runner, /169\.254\.169\.254/);
  assert.ok(runner.includes("93.184.216.34"), "host-local global-address canary is configured");
});

test("runbook documents residual DNS, redirect and external-IP test limitations", () => {
  for (const phrase of [
    "not a network namespace",
    "controlled timed DNS A-answer change",
    "does not test every external resolver cache",
    "third-party redirect infrastructure",
    "externally translated OCI public-IP/NAT path",
    "real cloud metadata endpoint"
  ]) assert.ok(runbook.includes(phrase), "Missing security limitation: " + phrase);
});


test("native timed DNS A-answer rebinding uses UID routing and an isolated resolver mount", () => {
  assert.match(probe, /async def run_timed_dns_answer_rebinding/);
  assert.match(probe, /chromium_sandbox=True/);
  assert.doesNotMatch(probe, /--no-sandbox/);
  assert.match(runner, /ip rule add priority "\$DNS_RULE_PRIORITY" uidrange "\$CRAWLER_UID-\$CRAWLER_UID"/);
  assert.match(runner, /ip route add "\$DNS_TEST_RESOLVER_IP\/32" via "\$TEST_CANARY_IP" dev "\$HOST_VETH" table "\$DNS_ROUTE_TABLE"/);
  assert.match(runner, /unshare --mount --propagation private/);
  assert.match(runner, /mount -o remount,bind,ro/);
  assert.match(runner, /readlink -f \/etc\/resolv\.conf/);
  assert.match(runner, /resolver_after=.*sha256sum/);
  assert.match(dnsCanary, /TTL zero/);
  assert.match(dnsCanary, /DNS_ANSWER/);
  assert.match(canary, /DNS_REBIND_PUBLIC_REACHED/);
  assert.ok(canary.includes('write_text("private'), "public DNS canary must switch its state to private");
  assert.match(runner, /run_timed_dns_rebinding_probe/);
  assert.doesNotMatch(runner, /docker|iptables|DOCKER-USER/i);
});
