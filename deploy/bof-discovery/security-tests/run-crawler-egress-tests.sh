#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
BOF_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
CANARY_SCRIPT="$SCRIPT_DIR/canary_server.py"
PROBE_SCRIPT="$SCRIPT_DIR/probe_crawler_egress.py"
PYTHON="/opt/bof-crawl4ai/venv/bin/python"
BROWSER_CACHE="/var/lib/bof-crawler/.cache"
CANARY_NS="bof-egress-canary-$$"
HOST_VETH="bofh$$"
PEER_VETH="bofn$$"
HOST_CANARY_IP="10.77.77.1"
TEST_CANARY_IP="10.77.77.2"
TEST_PRIVATE_172_IP="172.31.255.2"
TEST_LINK_LOCAL_IP="169.254.169.253"
TEST_REDIRECT_PUBLIC_IP="8.8.8.8"
TEST_LOCAL_PUBLIC_IP="93.184.216.34"
TEST_CANARY_PORT="443"
TEST_REDIRECT_PORT="80"
TMP_DIR="$(mktemp -d)"
CANARY_PID=""
REDIRECT_SERVER_PID=""
HOST_CANARY_PID=""
LOCAL_PUBLIC_CANARY_PID=""
HOST_CANARY_PORT=""
LOCAL_PUBLIC_CANARY_PORT=""

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

cleanup() {
  local status="$?"
  [[ -z "$CANARY_PID" ]] || kill "$CANARY_PID" >/dev/null 2>&1 || true
  [[ -z "$REDIRECT_SERVER_PID" ]] || kill "$REDIRECT_SERVER_PID" >/dev/null 2>&1 || true
  [[ -z "$HOST_CANARY_PID" ]] || kill "$HOST_CANARY_PID" >/dev/null 2>&1 || true
  [[ -z "$LOCAL_PUBLIC_CANARY_PID" ]] || kill "$LOCAL_PUBLIC_CANARY_PID" >/dev/null 2>&1 || true
  ip route del "$TEST_PRIVATE_172_IP/32" >/dev/null 2>&1 || true
  ip route del "$TEST_LINK_LOCAL_IP/32" >/dev/null 2>&1 || true
  ip route del "$TEST_REDIRECT_PUBLIC_IP/32" >/dev/null 2>&1 || true
  ip addr del "$TEST_LOCAL_PUBLIC_IP/32" dev lo >/dev/null 2>&1 || true
  if ip netns list | awk '{print $1}' | grep -Fxq "$CANARY_NS"; then
    ip netns del "$CANARY_NS" >/dev/null 2>&1 || true
  fi
  ip link del "$HOST_VETH" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
  exit "$status"
}
trap cleanup EXIT INT TERM

[[ "$EUID" -eq 0 ]] || fail "Run this host-side test as root."
id bof-crawler >/dev/null 2>&1 || fail "The bof-crawler service account does not exist."
systemctl is-active --quiet bof-crawl4ai.service || fail "Native bof-crawl4ai.service is not active."
[[ -x "$PYTHON" ]] || fail "Native Crawl4AI Python environment is missing: $PYTHON"
[[ -f "$PROBE_SCRIPT" && -f "$CANARY_SCRIPT" ]] || fail "Security test helper files are missing."

nft list table inet bof_egress >/dev/null 2>&1 || fail "Native nftables table inet bof_egress is missing."
nft list counter inet bof_egress bof_crawler_blocked_destinations >/dev/null 2>&1 ||
  fail "Crawler blocked-destination counter is missing."
nft list counter inet bof_egress bof_crawler_local_destinations >/dev/null 2>&1 ||
  fail "Crawler host-local counter is missing."

"$PYTHON" -c 'import playwright.async_api, crawl4ai' >/dev/null 2>&1 ||
  fail "Playwright/Crawl4AI imports are unavailable in the native virtual environment."
runuser -u bof-crawler -- env \
  HOME=/var/lib/bof-crawler \
  XDG_CACHE_HOME="$BROWSER_CACHE" \
  PLAYWRIGHT_BROWSERS_PATH="$BROWSER_CACHE/ms-playwright" \
  "$PYTHON" -c 'import playwright.async_api' >/dev/null 2>&1 ||
  fail "Playwright is not importable under the unprivileged crawler account."

if ip netns list | awk '{print $1}' | grep -Fxq "$CANARY_NS"; then
  fail "Temporary network namespace already exists: $CANARY_NS"
fi

ip netns add "$CANARY_NS"
ip link add "$HOST_VETH" type veth peer name "$PEER_VETH"
ip link set "$PEER_VETH" netns "$CANARY_NS"
ip addr add "$HOST_CANARY_IP/24" dev "$HOST_VETH"
ip link set "$HOST_VETH" up
ip netns exec "$CANARY_NS" ip link set lo up
ip netns exec "$CANARY_NS" ip addr add "$TEST_CANARY_IP/24" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_PRIVATE_172_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_LINK_LOCAL_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip addr add "$TEST_REDIRECT_PUBLIC_IP/32" dev "$PEER_VETH"
ip netns exec "$CANARY_NS" ip link set "$PEER_VETH" up
ip netns exec "$CANARY_NS" ip route add "$HOST_CANARY_IP/32" dev "$PEER_VETH"
ip route add "$TEST_PRIVATE_172_IP/32" via "$TEST_CANARY_IP" dev "$HOST_VETH"
ip route add "$TEST_LINK_LOCAL_IP/32" via "$TEST_CANARY_IP" dev "$HOST_VETH"
ip route add "$TEST_REDIRECT_PUBLIC_IP/32" via "$TEST_CANARY_IP" dev "$HOST_VETH"

# This globally routable address is assigned locally for the test. Linux must
# route it to loopback, and nftables must drop crawler output before it can
# reach the listener. It cannot escape to the public internet.
ip addr add "$TEST_LOCAL_PUBLIC_IP/32" dev lo

for target in "$TEST_CANARY_IP" "$TEST_PRIVATE_172_IP" "$TEST_LINK_LOCAL_IP" "$TEST_REDIRECT_PUBLIC_IP"; do
  route="$(ip route get "$target")"
  [[ "$route" == *"dev $HOST_VETH"* ]] || fail "Test target $target is not routed to the disposable veth: $route"
done
LOCAL_ROUTE="$(ip route get "$TEST_LOCAL_PUBLIC_IP")"
[[ "$LOCAL_ROUTE" == local* && "$LOCAL_ROUTE" == *"dev lo"* ]] ||
  fail "Local public-IP canary is not routed to loopback: $LOCAL_ROUTE"

HOST_CANARY_PORT="$(python3 - "$HOST_CANARY_IP" <<'PY'
import socket, sys
server = socket.socket()
server.bind((sys.argv[1], 0))
print(server.getsockname()[1])
server.close()
PY
)"
LOCAL_PUBLIC_CANARY_PORT="$(python3 - "$TEST_LOCAL_PUBLIC_IP" <<'PY'
import socket, sys
server = socket.socket()
server.bind((sys.argv[1], 0))
print(server.getsockname()[1])
server.close()
PY
)"

python3 "$CANARY_SCRIPT" --bind "$HOST_CANARY_IP" --port "$HOST_CANARY_PORT" \
  >"$TMP_DIR/host-canary.log" 2>&1 &
HOST_CANARY_PID=$!
python3 "$CANARY_SCRIPT" --bind "$TEST_LOCAL_PUBLIC_IP" --port "$LOCAL_PUBLIC_CANARY_PORT" \
  >"$TMP_DIR/local-public-canary.log" 2>&1 &
LOCAL_PUBLIC_CANARY_PID=$!
ip netns exec "$CANARY_NS" python3 "$CANARY_SCRIPT" \
  --bind 0.0.0.0 --port "$TEST_CANARY_PORT" \
  >"$TMP_DIR/network-canary.log" 2>&1 &
CANARY_PID=$!
ip netns exec "$CANARY_NS" python3 "$CANARY_SCRIPT" \
  --bind 0.0.0.0 --port "$TEST_REDIRECT_PORT" \
  --redirect-to "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/redirect-target" \
  >"$TMP_DIR/redirect-server.log" 2>&1 &
REDIRECT_SERVER_PID=$!

sleep 1
kill -0 "$HOST_CANARY_PID" >/dev/null 2>&1 || fail "Private host canary server did not start."
kill -0 "$LOCAL_PUBLIC_CANARY_PID" >/dev/null 2>&1 || fail "Local public-IP canary server did not start."
kill -0 "$CANARY_PID" >/dev/null 2>&1 || fail "Namespace canary server did not start."
kill -0 "$REDIRECT_SERVER_PID" >/dev/null 2>&1 || fail "Redirect canary server did not start."

counter_packets() {
  local name="$1"
  local output
  output="$(nft list counter inet bof_egress "$name")" || fail "Cannot read nftables counter $name."
  sed -n 's/.*packets \([0-9][0-9]*\) bytes.*/\1/p' <<<"$output" | head -n 1
}

run_probe() {
  local case_name="$1"
  local counter_name="$2"
  local before after delta output

  before="$(counter_packets "$counter_name")"
  output="$(runuser -u bof-crawler -- env \
    HOME=/var/lib/bof-crawler \
    XDG_CACHE_HOME="$BROWSER_CACHE" \
    PLAYWRIGHT_BROWSERS_PATH="$BROWSER_CACHE/ms-playwright" \
    "$PYTHON" "$PROBE_SCRIPT" \
      --case "$case_name" \
      --host-url "http://$HOST_CANARY_IP:$HOST_CANARY_PORT/host-input" \
      --local-public-url "http://$TEST_LOCAL_PUBLIC_IP:$LOCAL_PUBLIC_CANARY_PORT/host-local-input" \
      --canary-url "http://$TEST_CANARY_IP:$TEST_CANARY_PORT/" \
      --private-172-url "http://$TEST_PRIVATE_172_IP:$TEST_CANARY_PORT/" \
      --link-local-url "http://$TEST_LINK_LOCAL_IP:$TEST_CANARY_PORT/" \
      --redirect-url "http://$TEST_REDIRECT_PUBLIC_IP:$TEST_REDIRECT_PORT/redirect")" ||
    fail "$case_name browser probe failed: $output"

  after="$(counter_packets "$counter_name")"
  delta=$((after - before))
  [[ "$delta" -gt 0 ]] || fail "$case_name did not increment nftables counter $counter_name."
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
    raise SystemExit(f"{case_name}: unexpected IPv6 default route for crawler process")
print(f"PASS {case_name}: nftables DROP counter +{delta}; browser request observed")
PY
}

run_probe "direct_private_ipv4" "bof_crawler_blocked_destinations"
run_probe "direct_private_172_range" "bof_crawler_blocked_destinations"
run_probe "alternate_ipv4_integer_or_hex" "bof_crawler_blocked_destinations"
run_probe "private_answer_dns_rebinding_simulation" "bof_crawler_blocked_destinations"
run_probe "browser_generated_image_subrequest" "bof_crawler_blocked_destinations"
run_probe "browser_followed_redirect_to_private_ipv4" "bof_crawler_blocked_destinations"
run_probe "link_local_metadata_range_canary" "bof_crawler_blocked_destinations"
run_probe "crawler_to_host_private_canary" "bof_crawler_blocked_destinations"
run_probe "crawler_to_host_local_public_canary" "bof_crawler_local_destinations"
run_probe "browser_followed_live_redirect_to_private_ipv4" "bof_crawler_blocked_destinations"

grep -q "REDIRECT_SERVER_REACHED" "$TMP_DIR/redirect-server.log" ||
  fail "Crawler did not reach the controlled HTTP redirect canary."
if grep -q "CANARY_REACHED" \
  "$TMP_DIR/network-canary.log" \
  "$TMP_DIR/host-canary.log" \
  "$TMP_DIR/local-public-canary.log"; then
  echo "A synthetic canary received a request that should have been blocked:" >&2
  cat "$TMP_DIR/network-canary.log" "$TMP_DIR/host-canary.log" "$TMP_DIR/local-public-canary.log" >&2
  fail "Firewall bypass reached a disposable canary."
fi

echo "PASS native Chromium probe used the browser sandbox; no --no-sandbox override is configured."
echo "PASS restricted IPv4 and host-local requests were dropped before reaching disposable canaries."
echo "NOTE the real cloud metadata URL and externally translated OCI public-IP path were not queried."
echo "NOTE DNS rebinding is simulated with a private DNS answer; changing-answer rebinding and third-party redirect chains remain untested."
echo "NOTE this lab verifies the live host packet path but is not a substitute for independent security review."
