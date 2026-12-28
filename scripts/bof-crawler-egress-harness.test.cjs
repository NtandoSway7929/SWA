"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const firewall = read("deploy/bof-discovery/apply-egress-firewall.sh");
const runner = read("deploy/bof-discovery/security-tests/run-crawler-egress-tests.sh");
const probe = read("deploy/bof-discovery/security-tests/probe_crawler_egress.py");
const canary = read("deploy/bof-discovery/security-tests/canary_server.py");
const runbook = read("deploy/bof-discovery/oci-always-free-runbook.md");

test("crawler host access is blocked separately from forwarded egress", () => {
  assert.match(firewall, /iptables -N BOF-HOST-ACCESS/);
  assert.match(firewall, /iptables -A BOF-HOST-ACCESS -s 172\.30\.23\.10\/32 -j DROP/);
  assert.match(firewall, /iptables -A BOF-HOST-ACCESS -s 172\.30\.24\.10\/32 -j DROP/);
  assert.match(firewall, /iptables -I INPUT 1 -j BOF-HOST-ACCESS/);
  assert.match(runner, /iptables -C INPUT -j BOF-HOST-ACCESS/);
  assert.match(runner, /container_to_host_gateway_input/);
});

test("live egress lab preflights the active firewall path before sending probes", () => {
  for (const fragment of [
    "iptables -C FORWARD -j DOCKER-USER",
    "iptables -C DOCKER-USER -s 172.30.24.10/32 -j BOF-CRAWLER-EGRESS",
    "iptables -C BOF-CRAWLER-EGRESS -d 10.0.0.0/8 -j DROP",
    "iptables -C BOF-CRAWLER-EGRESS -d 172.16.0.0/12 -j DROP",
    "iptables -C BOF-CRAWLER-EGRESS -d 169.254.0.0/16 -j DROP",
    "FIRST_DOCKER_USER_RULE",
    "FIRST_INPUT_RULE",
    "sysctl -n net.ipv4.ip_forward",
    "docker network inspect bof-crawler-egress"
  ]) assert.ok(runner.includes(fragment), "Missing live-test preflight: " + fragment);
});

test("live egress lab routes private and link-local probes only to disposable local canaries", () => {
  assert.match(runner, /ip netns add "\$CANARY_NS"/);
  assert.match(runner, /10\.77\.77\.2/);
  assert.match(runner, /169\.254\.169\.253/);
  assert.match(runner, /ip route add "\$TEST_LINK_LOCAL_IP\/32" dev "\$HOST_VETH"/);
  assert.match(runner, /ip route get "\$TEST_CANARY_IP"/);
  assert.match(runner, /ip route get "\$TEST_PRIVATE_172_IP"/);
  assert.match(runner, /ip route get "\$TEST_LINK_LOCAL_IP"/);
  assert.match(runner, /ip route add 172\.30\.24\.0\/24 via 10\.77\.77\.1 dev "\$PEER_VETH"/);
  assert.match(probe, /direct_private_172_range/);
  assert.match(runner, /cleanup\(\)/);
  assert.match(runner, /iptables -L BOF-CRAWLER-EGRESS -v -x -n/);
  assert.match(runner, /iptables -L BOF-HOST-ACCESS -v -x -n/);
  assert.match(runner, /CANARY_REACHED/);
  assert.doesNotMatch(runner, /169\.254\.169\.254/);
  assert.doesNotMatch(probe, /169\.254\.169\.254/);
  assert.doesNotMatch(canary, /169\.254\.169\.254/);
});

test("browser lab covers alternate IPv4, private DNS answers, redirects and subrequests", () => {
  assert.match(probe, /0x0a4d4d02/);
  assert.match(probe, /10\.77\.77\.2:443/);
  assert.match(probe, /169\.254\.169\.253:443/);
  assert.match(runner, /TEST_CANARY_PORT="443"/);
  assert.match(probe, /--host-resolver-rules=MAP bof-rebind\.test 10\.77\.77\.2/);
  assert.match(probe, /browser_generated_image_subrequest/);
  assert.match(probe, /bof-page\.invalid\/page/);
  assert.match(probe, /browser-subrequest/);
  assert.match(probe, /browser_followed_redirect_to_private_ipv4/);
  assert.match(probe, /browser_followed_live_redirect_to_private_ipv4/);
  assert.match(probe, /status=302/);
  assert.match(probe, /Location/);
  assert.match(probe, /--redirect-url/);
  assert.ok(runner.includes('TEST_REDIRECT_PUBLIC_IP="8.8.8.8"'));
  assert.ok(runner.includes('ip route get "$TEST_REDIRECT_PUBLIC_IP"'));
  assert.ok(runner.includes('ip route add "$TEST_REDIRECT_PUBLIC_IP/32" via 10.77.77.2 dev "$HOST_VETH"'));
  assert.ok(runner.includes('[[ "$REDIRECT_SERVER_ROUTE" == *"dev $HOST_VETH"* ]]'));
  assert.ok(runner.includes('--redirect-to "http://$TEST_CANARY_IP'));
  assert.ok(runner.includes('ip route del "$TEST_REDIRECT_PUBLIC_IP/32"'));
  assert.ok(runner.includes("REDIRECT_SERVER_REACHED"));
  assert.ok(runner.includes("run_live_redirect_probe"));
  assert.ok(canary.includes("self.send_response(302)"));
  assert.ok(canary.includes("REDIRECT_SERVER_REACHED"));
  assert.match(probe, /ipv6_default_routes/);
});

test("runbook distinguishes simulated probes from outstanding live tests", () => {
  for (const phrase of [
    "not a timed, changing-answer DNS rebinding exercise",
    "real HTTP 302 response from a controlled redirect server",
    "Externally translated host-public-IP paths are not tested",
    "real cloud metadata endpoint",
    "host's `INPUT` chain"
  ]) assert.ok(runbook.includes(phrase), "Missing test limitation: " + phrase);
});


test("runbook documents OCI no-NAT cost and additive ingress-security gates", () => {
  assert.match(runbook, /10 TB\/month outbound data transfer/);
  assert.match(runbook, /do not create a NAT Gateway/i);
  assert.match(runbook, /ephemeral public IPv4 address and an Internet Gateway/i);
  assert.match(runbook, /public IPv4 address or every networking line item is free/i);
  assert.match(runbook, /Security List and NSG rules as a union/i);
  assert.match(runbook, /every.*Security List associated with the subnet/i);
  assert.match(runbook, /Do not use 0\.0\.0\.0\/0 or ::\/0 as the source for an inbound allow rule/i);
  assert.match(runbook, /TCP 22 only from the trusted administrator's known CIDR/i);
});
