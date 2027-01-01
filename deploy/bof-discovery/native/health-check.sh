#!/usr/bin/env bash
set -euo pipefail

# Operational health check for the native (Docker-free) BOF research host.
# Verifies systemd units, nftables egress table, and loopback-only listeners.

SERVICES=(
  "bof-egress-firewall.service"
  "bof-searxng.service"
  "bof-crawl4ai.service"
  "bof-cloudflared.service"
)

FAILED=0

for svc in "${SERVICES[@]}"; do
  if systemctl is-active --quiet "$svc"; then
    echo "[OK] $svc is active"
  else
    echo "[FAIL] $svc is not active" >&2
    FAILED=1
  fi
done

if nft list table inet bof_egress >/dev/null 2>&1; then
  echo "[OK] nftables inet bof_egress table is loaded"
else
  echo "[FAIL] nftables inet bof_egress table is missing" >&2
  FAILED=1
fi

if curl -fsS --max-time 3 http://127.0.0.1:8888/healthz >/dev/null 2>&1; then
  echo "[OK] SearXNG loopback endpoint responded"
else
  echo "[WARN] SearXNG loopback /healthz did not respond on 127.0.0.1:8888" >&2
fi

if curl -fsS --max-time 3 http://127.0.0.1:11235/health >/dev/null 2>&1; then
  echo "[OK] Crawl4AI native API loopback endpoint responded"
else
  echo "[FAIL] Crawl4AI native API did not respond on 127.0.0.1:11235/health" >&2
  FAILED=1
fi

exit "$FAILED"
