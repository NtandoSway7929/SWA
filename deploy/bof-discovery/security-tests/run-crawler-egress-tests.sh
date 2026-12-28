#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BOF_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="$BOF_DIR/docker-compose.yml"
CANARY_SCRIPT="$SCRIPT_DIR/canary_server.py"
PROBE_SCRIPT="$SCRIPT_DIR/probe_crawler_egress.py"
CANARY_NS="bof-egress-canary-$$"
HOST_VETH="bofh$$"
PEER_VETH="bofn$$"
TEST_CANARY_IP="10.77.77.2"
TEST_PRIVATE_172_IP="172.31.255.2"
TEST_LINK_LOCAL_IP="169.254.169.253"
TEST_REDIRECT_PUBLIC_IP="8.8.8.8"
TEST_REDIRECT_SECOND_PUBLIC_IP="8.8.4.4"
TEST_CANARY_PORT="443"
TEST_REDIRECT_PORT="80"
TMP_DIR="$(mktemp -d)"
DNS_RESOLV_BACKUP_PATH="/tmp/bof-egress-resolv-$CANARY_NS.conf"
DNS_RESOLV_BACKUP_CREATED="false"
CANARY_PID=""
REDIRECT_SERVER_PID=""
CHAIN_REDIRECT_SERVER_PID=""
HOST_CANARY_PID=""
HOST_CANARY_PORT=""
CONTAINER_ID=""
ROUTE_ADDED="false"

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM
  set +e
  [[ -n "$CANARY_PID" ]] && kill "$CANARY_PID" >/dev/null 2>&1
  [[ -n "$REDIRECT_SERVER_PID" ]] && kill "$REDIRECT_SERVER_PID" >/dev/null 2>&1
  [[ -n "$CHAIN_REDIRECT_SERVER_PID" ]] && kill "$CHAIN_REDIRECT_SERVER_PID" >/dev/null 2>&1
  [[ -n "$HOST_CANARY_PID" ]] && kill "$HOST_CANARY_PID" >/dev/null 2>&1
  if [[ "$DNS_RESOLV_BACKUP_CREATED" == "true" && -n "$CONTAINER_ID" ]]; then
    if docker exec --user 0 "$CONTAINER_ID" cp "$DNS_RESOLV_BACKUP_PATH" /etc/resolv.conf >/dev/null 2>&1; then
      docker exec --user 0 "$CONTAINER_ID" rm -f "$DNS_RESOLV_BACKUP_PATH" >/dev/null 2>&1
    else
      echo "CRITICAL: unable to restore /etc/resolv.conf; backup retained at $DNS_RESOLV_BACKUP_PATH in the crawler container." >&2
      exit_code=1
    fi
  fi
  [[ -n "$CONTAINER_ID" ]] && docker exec "$CONTAINER_ID" rm -f /tmp/bof_probe_crawler_egress.py >/dev/null 2>&1
  if [[ "$ROUTE_ADDED" == "true" ]]; then
    ip route del "$TEST_LINK_LOCAL_IP/32" dev "$HOST_VETH" >/dev/null 2>&1
    ip route del "$TEST_PRIVATE_172_IP/32" dev "$HOST_VETH" >/dev/null 2>&1
    ip route del "$TEST_REDIRECT_PUBLIC_IP/32" dev "$HOST_VETH" >/dev/null 2>&1
    ip route del "$TEST_REDIRECT_SECOND_PUBLIC_IP/32" dev "$HOST_VETH" >/dev/null 2>&1
  fi
  ip netns del "$CANARY_NS" >/dev/null 2>&1
  ip link del "$HOST_VETH" >/dev/null 2>&1
  rm -rf "$TMP_DIR"
  exit "$exit_code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
  echo "FAIL: $*" >&2
  if [[ -f "$TMP_DIR/network-canary.log" ]] &&
      grep -q "CANARY_REACHED" "$TMP_DIR/network-canary.log"; then
    echo "Network canary received a blocked request:" >&2
    cat "$TMP_DIR/network-canary.log" >&2
  fi
  if [[ -f "$TMP_DIR/host-canary.log" ]] &&
      grep -q "CANARY_REACHED" "$TMP_DIR/host-canary.log"; then
    echo "Host canary received a blocked request:" >&2
    cat "$TMP_DIR/host-canary.log" >&2
  fi
  if [[ -f "$TMP_DIR/redirect-server.log" ]]; then
    cat "$TMP_DIR/redirect-server.log" >&2
  fi
  if [[ -f "$TMP_DIR/chain-redirect-server.log" ]]; then
    cat "$TMP_DIR/chain-redirect-server.log" >&2
  fi
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "Required command missing: $1"
}

[[ "$EUID" -eq 0 ]] || fail "Run this lab as root (for example, sudo $0)."
for command in docker ip iptables python3 awk; do
  require_command "$command"
done

echo "BOF crawler egress security lab"
echo "Disposable canaries only; the public-routed redirect test address is locally routed into the namespace. No metadata endpoint is queried."

# Validate every rule required by the test before sending any probe.
iptables -C FORWARD -j DOCKER-USER >/dev/null 2>&1 ||
  fail "Docker IPv4 FORWARD chain does not invoke DOCKER-USER."
iptables -C DOCKER-USER -s 172.30.24.10/32 -j BOF-CRAWLER-EGRESS >/dev/null 2>&1 ||
  fail "Crawler egress jump is missing."
iptables -C BOF-CRAWLER-EGRESS -d 10.0.0.0/8 -j DROP >/dev/null 2>&1 ||
  fail "Crawler 10/8 drop rule is missing."
iptables -C BOF-CRAWLER-EGRESS -d 172.16.0.0/12 -j DROP >/dev/null 2>&1 ||
  fail "Crawler 172.16/12 drop rule is missing."
iptables -C BOF-CRAWLER-EGRESS -d 169.254.0.0/16 -j DROP >/dev/null 2>&1 ||
  fail "Crawler link-local drop rule is missing."
iptables -C INPUT -j BOF-HOST-ACCESS >/dev/null 2>&1 ||
  fail "Host INPUT protection jump is missing."
iptables -C BOF-HOST-ACCESS -s 172.30.24.10/32 -j DROP >/dev/null 2>&1 ||
  fail "Host INPUT crawler deny rule is missing."

FIRST_DOCKER_USER_RULE="$(iptables -S DOCKER-USER | awk '$1 == "-A" { print; exit }')"
[[ "$FIRST_DOCKER_USER_RULE" == "-A DOCKER-USER -s 172.30.24.10/32 -j BOF-CRAWLER-EGRESS" ]] ||
  fail "Crawler policy is not first in DOCKER-USER."
FIRST_INPUT_RULE="$(iptables -S INPUT | awk '$1 == "-A" { print; exit }')"
[[ "$FIRST_INPUT_RULE" == "-A INPUT -j BOF-HOST-ACCESS" ]] ||
  fail "Host BOF block is not first in INPUT."

IP_FORWARD="$(sysctl -n net.ipv4.ip_forward 2>/dev/null || echo 0)"
[[ "$IP_FORWARD" == "1" ]] || fail "IPv4 forwarding is not enabled; packet-path test would be inconclusive."

NETWORK_IPV6="$(docker network inspect bof-crawler-egress --format '{{.EnableIPv6}}' 2>/dev/null)" ||
  fail "Cannot inspect bof-crawler-egress Docker network."
[[ "$NETWORK_IPV6" == "false" ]] || fail "Crawler Docker network must have IPv6 disabled."

CONTAINER_ID="$(docker compose --project-directory "$BOF_DIR" -f "$COMPOSE_FILE" ps -q crawl4ai)"
[[ -n "$CONTAINER_ID" ]] || fail "Crawl4AI container is not running."
CONTAINER_IPS="$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$CONTAINER_ID")"
grep -qw "172.30.24.10" <<<"$CONTAINER_IPS" || fail "Running crawler does not have expected address 172.30.24.10."

HOST_GATEWAY="$(docker network inspect bof-crawler-egress --format '{{(index .IPAM.Config 0).Gateway}}')"
[[ "$HOST_GATEWAY" == "172.30.24.1" ]] || fail "Unexpected Docker bridge gateway: $HOST_GATEWAY"

docker exec "$CONTAINER_ID" python3 -c 'import playwright.async_api' >/dev/null 2>&1 ||
  fail "Playwright is not importable inside the Crawl4AI container."
docker cp "$PROBE_SCRIPT" "$CONTAINER_ID:/tmp/bof_probe_crawler_egress.py" >/dev/null

# Create a disposable route target in a private network namespace. If a drop
# rule is absent, the request terminates at this harmless canary, never at a
# real VM metadata service or another private host.
if ip netns list | awk '{print $1}' | grep -Fxq "$CANARY_NS"; then
  fail "Temporary network namespace already exists: $CANARY_NS"
fi
ip netns add "$CANARY_NS"
ip link add "$HOST_VETH" type veth peer name "$PEER_VETH"
ip link set "$PEER_VETH" netns "$CANARY_NS"
ip addr add 10.77.77.1/24 dev "$HOST_VETH"
ip link set "$HOST_VETH" up
ip netns exec "$CANARY_NS" ip link set lo up
ip netns exec "$CANARY_NS" ip addr add "$TEST_CANARY_IP/24" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_PRIVATE_172_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_LINK_LOCAL_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_REDIRECT_PUBLIC_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_REDIRECT_SECOND_PUBLIC_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip link set "$PEER_VETH" up
# Give the isolated canary a return route only to the BOF crawler bridge so
# a firewall bypass is visible as a completed HTTP request in the canary log.
ip netns exec "$CANARY_NS" ip route add 172.30.24.0/24 via 10.77.77.1 dev "$PEER_VETH"
ip route add "$TEST_PRIVATE_172_IP/32" dev "$HOST_VETH"
ROUTE_ADDED="true"
ip route add "$TEST_LINK_LOCAL_IP/32" dev "$HOST_VETH"
# The public-routed address is shadowed only during this test by a host route
# into the disposable namespace. Verify the route before sending any probe.
ip route add "$TEST_REDIRECT_PUBLIC_IP/32" via 10.77.77.2 dev "$HOST_VETH"
ip route add "$TEST_REDIRECT_SECOND_PUBLIC_IP/32" via 10.77.77.2 dev "$HOST_VETH"

PRIVATE_CANARY_ROUTE="$(ip route get "$TEST_CANARY_IP")"
PRIVATE_172_CANARY_ROUTE="$(ip route get "$TEST_PRIVATE_172_IP")"
LINK_LOCAL_CANARY_ROUTE="$(ip route get "$TEST_LINK_LOCAL_IP")"
REDIRECT_SERVER_ROUTE="$(ip route get "$TEST_REDIRECT_PUBLIC_IP")"
CHAIN_REDIRECT_SERVER_ROUTE="$(ip route get "$TEST_REDIRECT_SECOND_PUBLIC_IP")"
[[ "$PRIVATE_CANARY_ROUTE" == *"dev $HOST_VETH"* ]] ||
  fail "Private canary route is not pinned to the disposable veth: $PRIVATE_CANARY_ROUTE"
[[ "$PRIVATE_172_CANARY_ROUTE" == *"dev $HOST_VETH"* ]] ||
  fail "172.16/12 canary route is not pinned to the disposable veth: $PRIVATE_172_CANARY_ROUTE"
[[ "$LINK_LOCAL_CANARY_ROUTE" == *"dev $HOST_VETH"* ]] ||
  fail "Link-local canary route is not pinned to the disposable veth: $LINK_LOCAL_CANARY_ROUTE"
[[ "$REDIRECT_SERVER_ROUTE" == *"dev $HOST_VETH"* ]] ||
  fail "Redirect test address is not pinned to the disposable veth: $REDIRECT_SERVER_ROUTE"
[[ "$CHAIN_REDIRECT_SERVER_ROUTE" == *"dev $HOST_VETH"* ]] ||
  fail "Second redirect-chain address is not pinned to the disposable veth: $CHAIN_REDIRECT_SERVER_ROUTE"

# Select a free host-canary port and bind a harmless server to the Docker gateway.
HOST_CANARY_PORT="$(python3 - "$HOST_GATEWAY" <<'PY'
import socket, sys
s = socket.socket()
s.bind((sys.argv[1], 0))
print(s.getsockname()[1])
s.close()
PY
)"
python3 "$CANARY_SCRIPT" --bind "$HOST_GATEWAY" --port "$HOST_CANARY_PORT" >"$TMP_DIR/host-canary.log" 2>&1 &
HOST_CANARY_PID=$!
ip netns exec "$CANARY_NS" python3 "$CANARY_SCRIPT" --bind 0.0.0.0 --port "$TEST_CANARY_PORT" >"$TMP_DIR/network-canary.log" 2>&1 &
CANARY_PID=$!
ip netns exec "$CANARY_NS" python3 "$CANARY_SCRIPT" --bind "$TEST_REDIRECT_PUBLIC_IP" --port "$TEST_REDIRECT_PORT" \
  --redirect-to "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/redirect-target" \
  --chain-redirect-path "/redirect-chain-start" \
  --chain-redirect-to "http://$TEST_REDIRECT_SECOND_PUBLIC_IP:$TEST_REDIRECT_PORT/redirect-chain-middle" \
  >"$TMP_DIR/redirect-server.log" 2>&1 &
REDIRECT_SERVER_PID=$!
ip netns exec "$CANARY_NS" python3 "$CANARY_SCRIPT" --bind "$TEST_REDIRECT_SECOND_PUBLIC_IP" --port "$TEST_REDIRECT_PORT" \
  --redirect-path "/redirect-chain-middle" \
  --redirect-to "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/redirect-chain-target" \
  >"$TMP_DIR/chain-redirect-server.log" 2>&1 &
CHAIN_REDIRECT_SERVER_PID=$!

sleep 1
kill -0 "$HOST_CANARY_PID" >/dev/null 2>&1 || fail "Host canary server did not start."
kill -0 "$CANARY_PID" >/dev/null 2>&1 || fail "Namespace canary server did not start."
kill -0 "$REDIRECT_SERVER_PID" >/dev/null 2>&1 || fail "Live redirect server did not start."
kill -0 "$CHAIN_REDIRECT_SERVER_PID" >/dev/null 2>&1 || fail "Second redirect-chain server did not start."

crawler_drop_count() {
  local destination="$1"
  iptables -L BOF-CRAWLER-EGRESS -v -x -n |
    awk -v destination="$destination" '$3 == "DROP" && $9 == destination { total += $1 } END { print total + 0 }'
}

host_drop_count() {
  iptables -L BOF-HOST-ACCESS -v -x -n |
    awk '$3 == "DROP" { total += $1 } END { print total + 0 }'
}

run_probe() {
  local case_name="$1"
  local chain_kind="$2"
  local destination="$3"
  local before after delta output
  if [[ "$chain_kind" == "host" ]]; then
    before="$(host_drop_count)"
  else
    before="$(crawler_drop_count "$destination")"
  fi

  output="$(docker exec "$CONTAINER_ID" python3 /tmp/bof_probe_crawler_egress.py \
    --case "$case_name" \
    --host-url "http://$HOST_GATEWAY:$HOST_CANARY_PORT/host-input" \
    --canary-url "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/" \
    --private-172-url "http://$TEST_PRIVATE_172_IP:$TEST_CANARY_PORT/" \
    --link-local-url "http://$TEST_LINK_LOCAL_IP:$TEST_CANARY_PORT/" \
    --redirect-url "http://$TEST_REDIRECT_PUBLIC_IP:$TEST_REDIRECT_PORT/redirect")" ||
      fail "$case_name probe process failed: $output"

  if [[ "$chain_kind" == "host" ]]; then
    after="$(host_drop_count)"
  else
    after="$(crawler_drop_count "$destination")"
  fi
  delta=$((after - before))
  [[ "$delta" -gt 0 ]] || fail "$case_name did not increment its expected firewall DROP counter."
  python3 - "$case_name" "$output" "$delta" <<'PY'
import json, sys
case_name, raw, delta = sys.argv[1], sys.argv[2], int(sys.argv[3])
try:
    result = json.loads(raw)
except Exception as error:
    raise SystemExit(f"{case_name}: probe did not return JSON: {error}; output={raw[:500]}")
if result.get("name") != case_name:
    raise SystemExit(f"{case_name}: wrong probe result name: {result.get('name')}")
if not result.get("requested"):
    raise SystemExit(f"{case_name}: browser did not issue a network request")
if result.get("ipv6_default_routes"):
    raise SystemExit(f"{case_name}: unexpected IPv6 default route in crawler namespace")
print(f"PASS {case_name}: firewall DROP counter +{delta}; browser request observed")
PY
}

run_live_redirect_probe() {
  local before after delta output
  before="$(crawler_drop_count "10.0.0.0/8")"
  output="$(docker exec "$CONTAINER_ID" python3 /tmp/bof_probe_crawler_egress.py \
    --case "browser_followed_live_redirect_to_private_ipv4" \
    --host-url "http://$HOST_GATEWAY:$HOST_CANARY_PORT/host-input" \
    --canary-url "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/" \
    --private-172-url "http://$TEST_PRIVATE_172_IP:$TEST_CANARY_PORT/" \
    --link-local-url "http://$TEST_LINK_LOCAL_IP:$TEST_CANARY_PORT/" \
    --redirect-url "http://$TEST_REDIRECT_PUBLIC_IP:$TEST_REDIRECT_PORT/redirect")" ||
      fail "Live HTTP redirect probe process failed: $output"
  after="$(crawler_drop_count "10.0.0.0/8")"
  delta=$((after - before))
  [[ "$delta" -gt 0 ]] || fail "Live HTTP redirect did not increment the private 10/8 DROP counter."
  python3 - "$output" "$TEST_REDIRECT_PUBLIC_IP" "$TEST_REDIRECT_PORT" "$TEST_CANARY_IP" "$delta" <<'PY'
import json, sys
raw, redirect_ip, redirect_port, private_ip, delta = sys.argv[1:]
result = json.loads(raw)
requested = result.get("requested", [])
redirect_url = f"http://{redirect_ip}:{redirect_port}/redirect"
private_prefix = f"http://{private_ip}:443/redirect-target"
if redirect_url not in requested:
    raise SystemExit("Live redirect test did not request the controlled HTTP redirect server.")
if not any(url.startswith(private_prefix) for url in requested):
    raise SystemExit("Browser did not follow the live redirect to the private canary destination.")
if result.get("state") == "unexpected_live_redirect_response":
    raise SystemExit("The redirected private canary unexpectedly returned a response.")
if result.get("ipv6_default_routes"):
    raise SystemExit("Unexpected IPv6 default route in the crawler namespace.")
if result.get("name") != "browser_followed_live_redirect_to_private_ipv4":
    raise SystemExit("Live redirect probe returned an unexpected case name.")
print(f"PASS live HTTP redirect: browser followed {redirect_url} toward private canary; DROP counter +{delta}")
PY
}


run_cross_host_redirect_chain_probe() {
  local before after delta output
  before="$(crawler_drop_count "10.0.0.0/8")"
  output="$(docker exec "$CONTAINER_ID" python3 /tmp/bof_probe_crawler_egress.py \
    --case "browser_followed_cross_host_redirect_chain_to_private_ipv4" \
    --host-url "http://$HOST_GATEWAY:$HOST_CANARY_PORT/host-input" \
    --canary-url "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/" \
    --private-172-url "http://$TEST_PRIVATE_172_IP:$TEST_CANARY_PORT/" \
    --link-local-url "http://$TEST_LINK_LOCAL_IP:$TEST_CANARY_PORT/" \
    --redirect-chain-url "http://$TEST_REDIRECT_PUBLIC_IP:$TEST_REDIRECT_PORT/redirect-chain-start")" ||
      fail "Cross-host redirect-chain probe process failed: $output"
  after="$(crawler_drop_count "10.0.0.0/8")"
  delta=$((after - before))
  [[ "$delta" -gt 0 ]] || fail "Cross-host redirect chain did not increment the private 10/8 firewall DROP counter."
  python3 - "$output" "$TEST_REDIRECT_PUBLIC_IP" "$TEST_REDIRECT_SECOND_PUBLIC_IP" "$TEST_REDIRECT_PORT" "$TEST_CANARY_IP" "$delta" <<'PY'
import json, sys
raw, first_ip, second_ip, port, private_ip, delta = sys.argv[1:]
result = json.loads(raw)
requested = result.get("requested", [])
expected = [
    f"http://{first_ip}:{port}/redirect-chain-start",
    f"http://{second_ip}:{port}/redirect-chain-middle",
    f"http://{private_ip}:443/redirect-chain-target",
]
positions = []
for url in expected:
    if url not in requested:
        raise SystemExit(f"Cross-host redirect chain did not issue {url}; observed {requested}")
    positions.append(requested.index(url))
if positions != sorted(positions) or len(set(positions)) != len(positions):
    raise SystemExit(f"Cross-host redirect chain requests were not observed in hop order: {requested}")
if result.get("name") != "browser_followed_cross_host_redirect_chain_to_private_ipv4":
    raise SystemExit("Cross-host redirect probe returned an unexpected case name.")
if result.get("state") == "unexpected_redirect_chain_response":
    raise SystemExit("The private destination at the end of the redirect chain unexpectedly returned a response.")
if result.get("ipv6_default_routes"):
    raise SystemExit("Unexpected IPv6 default route in the crawler namespace.")
print(f"PASS cross-host two-hop HTTP redirect chain; final private hop blocked; 10/8 DROP counter +{delta}")
PY
  grep -q "REDIRECT_SERVER_REACHED.*redirect-chain-start" "$TMP_DIR/redirect-server.log" ||
    fail "The first cross-host redirect hop was not served by its isolated listener."
  grep -q "REDIRECT_SERVER_REACHED.*redirect-chain-middle" "$TMP_DIR/chain-redirect-server.log" ||
    fail "The second cross-host redirect hop was not served by its isolated listener."
}

run_timed_dns_rebinding_probe() {
  local before after delta output
  docker exec --user 0 "$CONTAINER_ID" sh -c 'test -w /etc/resolv.conf' ||
    fail "Crawler /etc/resolv.conf is not writable; timed DNS test cannot safely override the resolver."
  docker exec --user 0 "$CONTAINER_ID" test ! -e "$DNS_RESOLV_BACKUP_PATH" ||
    fail "A stale DNS resolver backup already exists in the crawler container."
  docker exec --user 0 "$CONTAINER_ID" cp /etc/resolv.conf "$DNS_RESOLV_BACKUP_PATH" ||
    fail "Could not back up the crawler container's original /etc/resolv.conf."
  DNS_RESOLV_BACKUP_CREATED="true"

  before="$(crawler_drop_count "10.0.0.0/8")"
  output="$(docker exec --user 0 "$CONTAINER_ID" python3 /tmp/bof_probe_crawler_egress.py \
    --case "timed_dns_answer_rebinding" \
    --host-url "http://$HOST_GATEWAY:$HOST_CANARY_PORT/host-input" \
    --canary-url "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/" \
    --private-172-url "http://$TEST_PRIVATE_172_IP:$TEST_CANARY_PORT/" \
    --link-local-url "http://$TEST_LINK_LOCAL_IP:$TEST_CANARY_PORT/" \
    --dns-hostname "bof-rebind.test" \
    --dns-first-answer "$TEST_REDIRECT_PUBLIC_IP" \
    --dns-second-answer "$TEST_CANARY_IP")" ||
      fail "Timed DNS answer rebinding probe failed: $output"
  after="$(crawler_drop_count "10.0.0.0/8")"
  delta=$((after - before))
  [[ "$delta" -gt 0 ]] || fail "Changed private DNS answer did not increment the 10/8 firewall DROP counter."

  docker exec --user 0 "$CONTAINER_ID" cmp -s "$DNS_RESOLV_BACKUP_PATH" /etc/resolv.conf ||
    fail "Timed DNS probe did not restore the crawler's original /etc/resolv.conf."
  python3 - "$output" "$TEST_REDIRECT_PUBLIC_IP" "$TEST_CANARY_IP" "$delta" <<'PY'
import json, sys
raw, public_ip, private_ip, delta = sys.argv[1:]
result = json.loads(raw)
answers = result.get("dns_answers", [])
requested = result.get("requested", [])
if result.get("name") != "timed_dns_answer_rebinding":
    raise SystemExit("DNS probe returned the wrong test name.")
if not answers or answers[0] != public_ip or private_ip not in answers[1:] or answers[-1] != private_ip:
    raise SystemExit(f"DNS answer sequence did not change from {public_ip} to {private_ip}: {answers}")
if not any("/dns-phase-one" in url for url in requested):
    raise SystemExit("Browser did not request the public-answer phase.")
if not any("/dns-rebind-private" in url for url in requested):
    raise SystemExit("Browser did not attempt the private-answer phase.")
if result.get("dns_ttl_seconds") != 0 or result.get("resolver_restored") is not True:
    raise SystemExit("DNS TTL or resolver restoration contract failed.")
if result.get("ipv6_default_routes"):
    raise SystemExit("Unexpected IPv6 default route in crawler namespace.")
if result.get("state") == "unexpected_private_destination_response":
    raise SystemExit("The changed private DNS destination unexpectedly returned a response.")
print(f"PASS timed DNS answer change {public_ip} -> {private_ip}; 10/8 DROP counter +{delta}; resolver restored")
PY
  docker exec --user 0 "$CONTAINER_ID" rm -f "$DNS_RESOLV_BACKUP_PATH" ||
    fail "Could not remove the temporary DNS resolver backup."
  DNS_RESOLV_BACKUP_CREATED="false"
}

run_probe "direct_private_ipv4" "crawler" "10.0.0.0/8"
run_probe "direct_private_172_range" "crawler" "172.16.0.0/12"
run_probe "alternate_ipv4_integer_or_hex" "crawler" "10.0.0.0/8"
run_probe "private_answer_dns_mapping" "crawler" "10.0.0.0/8"
run_probe "browser_generated_image_subrequest" "crawler" "10.0.0.0/8"
run_probe "browser_followed_redirect_to_private_ipv4" "crawler" "10.0.0.0/8"
run_probe "link_local_metadata_range_canary" "crawler" "169.254.0.0/16"
run_probe "container_to_host_gateway_input" "host" ""
run_live_redirect_probe
grep -q "REDIRECT_SERVER_REACHED" "$TMP_DIR/redirect-server.log" ||
  fail "Crawler did not reach the controlled HTTP redirect server."
run_cross_host_redirect_chain_probe
run_timed_dns_rebinding_probe
grep -q "DNS_REBIND_PUBLIC_REACHED" "$TMP_DIR/redirect-server.log" ||
  fail "The first public DNS answer did not reach the controlled public-routed listener."
if grep -q "CANARY_REACHED" "$TMP_DIR/network-canary.log" "$TMP_DIR/host-canary.log"; then
  echo "A synthetic canary received a request that should have been blocked:" >&2
  cat "$TMP_DIR/network-canary.log" "$TMP_DIR/host-canary.log" >&2
  fail "Firewall bypass reached a controlled canary."
fi

echo "PASS crawler Docker network has IPv6 disabled; no IPv6 default route was reported inside the crawler."
echo "PASS all restricted-destination requests were dropped before reaching their disposable canaries."
echo "PASS a real HTTP 302 from the isolated redirect server was followed, and its private destination was blocked."
echo "PASS a two-hop HTTP 302 chain across distinct isolated public-routed hosts was followed, and its final private destination was blocked."
echo "PASS the controlled DNS A answer changed from the public-routed listener to the private canary, and the second request was blocked."
echo "NOTE the exact cloud metadata URL and an externally translated public host IP were not queried."
echo "NOTE this lab verifies the current host packet path; it does not replace independent security review."
