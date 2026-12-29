#!/usr/bin/env bash
set -euo pipefail

if [[ "$EUID" -ne 0 ]]; then
  echo "Run this firewall installer as root." >&2
  exit 1
fi
command -v nft >/dev/null 2>&1 || { echo "nftables is required." >&2; exit 1; }
command -v id >/dev/null 2>&1 || { echo "id is required." >&2; exit 1; }

SEARXNG_UID="$(id -u searxng 2>/dev/null)" || {
  echo "The searxng service account does not exist." >&2
  exit 1
}
CRAWLER_UID="$(id -u bof-crawler 2>/dev/null)" || {
  echo "The bof-crawler service account does not exist." >&2
  exit 1
}
PUBLIC_IP_FILE="/etc/bof/host-public-ipv4"
[[ -r "$PUBLIC_IP_FILE" ]] || {
  echo "Missing $PUBLIC_IP_FILE. Record the VM public IPv4 address, or write 'none' only after confirming there is no public address mapped to this VM." >&2
  exit 1
}
HOST_PUBLIC_IPV4="$(tr -d '[:space:]' < "$PUBLIC_IP_FILE")"
if [[ "$HOST_PUBLIC_IPV4" != "none" ]]; then
  python3 - "$HOST_PUBLIC_IPV4" <<'PY'
import ipaddress, sys
try:
    address = ipaddress.IPv4Address(sys.argv[1])
except ipaddress.AddressValueError:
    raise SystemExit("host-public-ipv4 must be a public IPv4 address or the literal 'none'.")
if not address.is_global:
    raise SystemExit("host-public-ipv4 is not globally routable; correct the value or use 'none' only after verifying the OCI network topology.")
PY
fi

RULES="$(mktemp)"
trap 'rm -f "$RULES"' EXIT

if nft list table inet bof_egress >/dev/null 2>&1; then
  printf '%s\n' 'delete table inet bof_egress' > "$RULES"
fi

cat >> "$RULES" <<NFT
table inet bof_egress {
  set blocked_ipv4 {
    type ipv4_addr
    flags interval
    elements = {
      0.0.0.0/8,
      10.0.0.0/8,
      100.64.0.0/10,
      127.0.0.0/8,
      169.254.0.0/16,
      172.16.0.0/12,
      192.0.0.0/24,
      192.0.2.0/24,
      192.31.196.0/24,
      192.52.193.0/24,
      192.88.99.0/24,
      192.168.0.0/16,
      192.175.48.0/24,
      198.18.0.0/15,
      198.51.100.0/24,
      203.0.113.0/24,
      224.0.0.0/4,
      240.0.0.0/4
    }
  }

  counter bof_searxng_blocked_destinations {}
  counter bof_crawler_blocked_destinations {}
  counter bof_searxng_local_destinations {}
  counter bof_crawler_local_destinations {}
  counter bof_searxng_ipv6_denied {}
  counter bof_crawler_ipv6_denied {}
  counter bof_searxng_other_denied {}
  counter bof_crawler_other_denied {}

  chain service_output {
    type filter hook output priority -150; policy accept;

    meta skuid $SEARXNG_UID meta nfproto ipv6 counter name bof_searxng_ipv6_denied drop
    meta skuid $CRAWLER_UID meta nfproto ipv6 counter name bof_crawler_ipv6_denied drop

    # Cloudflared connects through loopback. Permit only the service's
    # established response packets to 127.0.0.1; do not permit new local flows.
    meta skuid $SEARXNG_UID ip daddr 127.0.0.1 ct state established,related accept
    meta skuid $CRAWLER_UID ip daddr 127.0.0.1 ct state established,related accept

    # Both services mount the dedicated /etc/bof/resolv.conf as
    # /etc/resolv.conf. DNS therefore leaves under these service UIDs and is
    # restricted below to the two explicit resolver addresses. Do not permit
    # the host's local DNS stub here: its upstream packets would bypass this
    # UID-scoped egress chain.

    # Drop special-use ranges before the generic established-flow exception.
    meta skuid $SEARXNG_UID ip daddr @blocked_ipv4 counter name bof_searxng_blocked_destinations drop
    meta skuid $CRAWLER_UID ip daddr @blocked_ipv4 counter name bof_crawler_blocked_destinations drop
NFT

if [[ "$HOST_PUBLIC_IPV4" != "none" ]]; then
  cat >> "$RULES" <<NFT
    # The public address may be NAT-mapped and absent from the host FIB.
    meta skuid $SEARXNG_UID ip daddr $HOST_PUBLIC_IPV4 counter name bof_searxng_blocked_destinations drop
    meta skuid $CRAWLER_UID ip daddr $HOST_PUBLIC_IPV4 counter name bof_crawler_blocked_destinations drop
NFT
fi

cat >> "$RULES" <<NFT
    meta skuid $SEARXNG_UID ct state established,related accept
    meta skuid $CRAWLER_UID ct state established,related accept

    # Block all host-local destination addresses, including private VNIC IPs.
    meta skuid $SEARXNG_UID fib daddr type local counter name bof_searxng_local_destinations drop
    meta skuid $CRAWLER_UID fib daddr type local counter name bof_crawler_local_destinations drop

    # Permit DNS only to the selected resolvers.
    meta skuid $SEARXNG_UID ip daddr { 1.1.1.1, 1.0.0.1 } udp dport 53 accept
    meta skuid $SEARXNG_UID ip daddr { 1.1.1.1, 1.0.0.1 } tcp dport 53 accept
    meta skuid $CRAWLER_UID ip daddr { 1.1.1.1, 1.0.0.1 } udp dport 53 accept
    meta skuid $CRAWLER_UID ip daddr { 1.1.1.1, 1.0.0.1 } tcp dport 53 accept

    # SearXNG uses HTTPS. Crawl4AI can visit public HTTP and HTTPS pages.
    meta skuid $SEARXNG_UID tcp dport 443 accept
    meta skuid $CRAWLER_UID tcp dport { 80, 443 } accept
    meta skuid $SEARXNG_UID counter name bof_searxng_other_denied drop
    meta skuid $CRAWLER_UID counter name bof_crawler_other_denied drop
  }
}
NFT

if [[ "${BOF_NFT_CHECK_ONLY:-false}" == "true" ]]; then
  nft --check -f "$RULES"
  echo "Validated native BOF nftables rules for UIDs $SEARXNG_UID and $CRAWLER_UID."
else
  nft -f "$RULES"
  echo "Installed native BOF egress rules for UIDs $SEARXNG_UID and $CRAWLER_UID."
fi
