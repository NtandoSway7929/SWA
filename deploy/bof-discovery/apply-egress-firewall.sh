#!/usr/bin/env bash
set -euo pipefail

# Apply this on the dedicated BOF VM after Docker has created the networks,
# but before starting the SearXNG/Crawl4AI containers.
# It uses Docker's DOCKER-USER chain, so rules apply before Docker NAT rules.

command -v iptables >/dev/null 2>&1 || {
  echo "iptables is required for this firewall profile." >&2
  exit 1
}
iptables -S DOCKER-USER >/dev/null 2>&1 || {
  echo "Docker DOCKER-USER chain not found. Start Docker and run docker compose create first." >&2
  exit 1
}

# A chain can exist without being connected to the IPv4 forwarding path.
# Refuse to report success unless Docker's iptables backend actually invokes it.
iptables -C FORWARD -j DOCKER-USER >/dev/null 2>&1 || {
  echo "Docker's IPv4 FORWARD chain does not jump to DOCKER-USER. This policy is not enforceable on the active firewall backend; stop." >&2
  exit 1
}

add_chain_rule() {
  local chain="$1"
  local subnet="$2"
  local ports="$3"

  iptables -N "$chain" 2>/dev/null || true
  iptables -F "$chain"

  # Drop private, loopback, link-local, carrier-grade NAT, reserved,
  # documentation, benchmark, multicast and future-use destinations.
  for range in \
    0.0.0.0/8 \
    10.0.0.0/8 \
    100.64.0.0/10 \
    127.0.0.0/8 \
    169.254.0.0/16 \
    172.16.0.0/12 \
    192.0.0.0/24 \
    # IANA special-purpose service networks are deliberately denied even though globally reachable. \
    192.31.196.0/24 \
    192.52.193.0/24 \
    192.175.48.0/24 \
    192.0.2.0/24 \
    192.88.99.0/24 \
    192.168.0.0/16 \
    198.18.0.0/15 \
    198.51.100.0/24 \
    203.0.113.0/24 \
    224.0.0.0/4 \
    240.0.0.0/4 \
    255.255.255.255/32
  do
    iptables -A "$chain" -d "$range" -j DROP
  done

  # DNS is explicitly restricted to Cloudflare's public recursive resolvers.
  iptables -A "$chain" -p udp -d 1.1.1.1 --dport 53 -j ACCEPT
  iptables -A "$chain" -p tcp -d 1.1.1.1 --dport 53 -j ACCEPT
  iptables -A "$chain" -p udp -d 1.0.0.1 --dport 53 -j ACCEPT
  iptables -A "$chain" -p tcp -d 1.0.0.1 --dport 53 -j ACCEPT

  # Permit packets belonging to established outbound flows, but only after
  # the private/reserved destination deny list above has been evaluated.
  iptables -A "$chain" -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT

  # Restrict application egress to public HTTP and HTTPS destinations.
  iptables -A "$chain" -p tcp -m multiport --dports "$ports" -j ACCEPT
  iptables -A "$chain" -j DROP

  # Keep each source-scoped policy at the very top of DOCKER-USER. Remove
  # stale/duplicate copies first so an earlier broad ACCEPT cannot bypass it.
  while iptables -C DOCKER-USER -s "$subnet" -j "$chain" 2>/dev/null; do
    iptables -D DOCKER-USER -s "$subnet" -j "$chain"
  done
  iptables -I DOCKER-USER 1 -s "$subnet" -j "$chain"
}

add_chain_rule "BOF-SEARXNG-EGRESS" "172.30.23.10/32" "443"
add_chain_rule "BOF-CRAWLER-EGRESS" "172.30.24.10/32" "80,443"

# DOCKER-USER only filters forwarded traffic. Packets addressed to the host
# itself enter INPUT instead, so block both BOF container addresses there too.
iptables -N BOF-HOST-ACCESS 2>/dev/null || true
iptables -F BOF-HOST-ACCESS
iptables -A BOF-HOST-ACCESS -s 172.30.23.10/32 -j DROP
iptables -A BOF-HOST-ACCESS -s 172.30.24.10/32 -j DROP
while iptables -C INPUT -j BOF-HOST-ACCESS 2>/dev/null; do
  iptables -D INPUT -j BOF-HOST-ACCESS
done
iptables -I INPUT 1 -j BOF-HOST-ACCESS

# Both Compose networks have IPv6 disabled. Do not enable Docker IPv6 or
# IPv6 forwarding for these services without an equivalent tested egress policy.
echo "BOF egress policy installed for SearXNG and Crawl4AI container addresses."
