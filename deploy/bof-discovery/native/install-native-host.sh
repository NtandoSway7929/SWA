#!/usr/bin/env bash
set -euo pipefail

if [[ "$EUID" -ne 0 ]]; then
  echo "Run with sudo: sudo BOF_VM_PUBLIC_IPV4=<public-ip-or-none> bash install-native-host.sh" >&2
  exit 1
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
BOF_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
SEARXNG_COMMIT="34c191342322802232b0769e07c3bf5c48e22a93"
PUBLIC_IP="$(printenv BOF_VM_PUBLIC_IPV4 || true)"

if [[ -z "$PUBLIC_IP" ]]; then
  echo "Set BOF_VM_PUBLIC_IPV4 to the VM's public IPv4 from the OCI Console, or explicitly set it to 'none' after confirming no public address maps to this VM." >&2
  exit 1
fi
if [[ "$PUBLIC_IP" != "none" ]]; then
  python3 - "$PUBLIC_IP" <<'PY'
import ipaddress, sys
try:
    address = ipaddress.IPv4Address(sys.argv[1])
except ipaddress.AddressValueError:
    raise SystemExit("BOF_VM_PUBLIC_IPV4 must be a public IPv4 address or 'none'.")
if not address.is_global:
    raise SystemExit("BOF_VM_PUBLIC_IPV4 must be globally routable.")
PY
fi

if [[ ! -r /etc/os-release ]]; then
  echo "Cannot identify the host operating system." >&2
  exit 1
fi
. /etc/os-release
if [[ "$ID" != "ubuntu" || "$VERSION_ID" != "24.04" ]]; then
  echo "This deployment baseline is Ubuntu 24.04 LTS. Found: $PRETTY_NAME." >&2
  exit 1
fi
ARCH="$(dpkg --print-architecture)"
if [[ "$ARCH" != "arm64" && "$ARCH" != "amd64" ]]; then
  echo "This native Ubuntu 24.04 deployment supports amd64 or arm64 hosts. Found: $ARCH." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
# Install cloudflared from Cloudflare's signed Ubuntu 24.04 APT repository.
install -d -m 0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg \
  -o /usr/share/keyrings/cloudflare-main.gpg
chmod 0644 /usr/share/keyrings/cloudflare-main.gpg
printf '%s\n' \
  'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared noble main' \
  > /etc/apt/sources.list.d/cloudflared.list

apt-get update
apt-get install -y \
  ca-certificates cloudflared curl git iproute2 openssl nftables python3 python3-babel python3-dev \
  python3-venv python-is-python3 build-essential \
  uwsgi uwsgi-plugin-python3 libxslt1-dev zlib1g-dev libffi-dev libssl-dev

id searxng >/dev/null 2>&1 || \
  useradd --system --create-home --home-dir /var/lib/searxng --shell /usr/sbin/nologin searxng
id bof-crawler >/dev/null 2>&1 || \
  useradd --system --create-home --home-dir /var/lib/bof-crawler --shell /usr/sbin/nologin bof-crawler
id cloudflared >/dev/null 2>&1 || \
  useradd --system --create-home --home-dir /var/lib/cloudflared --shell /usr/sbin/nologin cloudflared

install -d -o root -g root -m 0755 /opt/bof-searxng /opt/bof-crawl4ai
install -d -o root -g cloudflared -m 0750 /etc/cloudflared
install -d -o root -g root -m 0755 /opt/bof-crawl4ai/app
install -d -o root -g searxng -m 0750 /etc/searxng
install -d -o root -g root -m 0700 /etc/bof

# Give both BOF services a private resolver configuration. This prevents
# them from querying the host's local DNS stub, whose upstream traffic would
# not be covered by the service-UID egress rules.
cat > /etc/bof/resolv.conf <<'EOF'
nameserver 1.1.1.1
nameserver 1.0.0.1
options timeout:2 attempts:2
EOF
chown root:root /etc/bof/resolv.conf
chmod 0644 /etc/bof/resolv.conf
install -d -o searxng -g searxng -m 0750 /var/cache/searxng
install -d -o bof-crawler -g bof-crawler -m 0700 /var/lib/bof-crawler/.cache

# Pin SearXNG to the reviewed upstream commit, not a moving branch or tag.
if [[ ! -d /opt/bof-searxng/source/.git ]]; then
  git clone --no-checkout https://github.com/searxng/searxng.git /opt/bof-searxng/source
fi
git -C /opt/bof-searxng/source fetch --depth=1 origin "$SEARXNG_COMMIT"
git -C /opt/bof-searxng/source checkout --detach "$SEARXNG_COMMIT"
ACTUAL_SEARXNG_COMMIT="$(git -C /opt/bof-searxng/source rev-parse HEAD)"
[[ "$ACTUAL_SEARXNG_COMMIT" == "$SEARXNG_COMMIT" ]] || {
  echo "SearXNG source commit did not match the reviewed pin." >&2
  exit 1
}

python3 -m venv /opt/bof-searxng/venv
/opt/bof-searxng/venv/bin/python -m pip install --upgrade pip setuptools wheel
/opt/bof-searxng/venv/bin/python -m pip install \
  pyyaml msgspec typing-extensions pybind11
/opt/bof-searxng/venv/bin/python -m pip install \
  --use-pep517 --no-build-isolation -e /opt/bof-searxng/source

python3 -m venv /opt/bof-crawl4ai/venv
/opt/bof-crawl4ai/venv/bin/python -m pip install --upgrade pip
/opt/bof-crawl4ai/venv/bin/python -m pip install \
  --no-cache-dir -r "$SCRIPT_DIR/requirements.txt"
# Install browser OS dependencies as root, then browser binaries in the
# crawler service user's private cache. The runtime explicitly uses Chromium's
# sandbox; a host that cannot support it must stop, never disable that sandbox.
PLAYWRIGHT_BROWSERS_PATH=/var/lib/bof-crawler/.cache/ms-playwright \
  /opt/bof-crawl4ai/venv/bin/python -m playwright install-deps chromium
runuser -u bof-crawler -- env \
  HOME=/var/lib/bof-crawler \
  XDG_CACHE_HOME=/var/lib/bof-crawler/.cache \
  PLAYWRIGHT_BROWSERS_PATH=/var/lib/bof-crawler/.cache/ms-playwright \
  /opt/bof-crawl4ai/venv/bin/python -m playwright install chromium
runuser -u bof-crawler -- env \
  HOME=/var/lib/bof-crawler \
  XDG_CACHE_HOME=/var/lib/bof-crawler/.cache \
  PLAYWRIGHT_BROWSERS_PATH=/var/lib/bof-crawler/.cache/ms-playwright \
  /opt/bof-crawl4ai/venv/bin/crawl4ai-setup

install -o root -g root -m 0644 "$SCRIPT_DIR/crawl4ai-native-api.py" \
  /opt/bof-crawl4ai/app/crawl4ai-native-api.py
install -o root -g searxng -m 0640 "$BOF_DIR/searxng/settings.yml" \
  /etc/searxng/settings.yml
install -o root -g root -m 0640 "$SCRIPT_DIR/bof-searxng.ini" \
  /etc/bof/searxng.ini
install -o root -g root -m 0755 "$SCRIPT_DIR/apply-bof-egress-firewall.sh" \
  /usr/local/sbin/apply-bof-egress-firewall.sh

install -o root -g root -m 0644 "$SCRIPT_DIR/bof-egress-firewall.service" \
  /etc/systemd/system/bof-egress-firewall.service
install -o root -g root -m 0644 "$SCRIPT_DIR/bof-searxng.service" \
  /etc/systemd/system/bof-searxng.service
install -o root -g root -m 0644 "$SCRIPT_DIR/bof-crawl4ai.service" \
  /etc/systemd/system/bof-crawl4ai.service
install -o root -g root -m 0644 "$SCRIPT_DIR/bof-cloudflared.service" \
  /etc/systemd/system/bof-cloudflared.service

# Generate secrets locally. Plaintext values never enter Git or ChatGPT.
umask 077
SEARXNG_SECRET="$(openssl rand -hex 32)"
CRAWL4AI_API_TOKEN="$(openssl rand -hex 32)"
printf 'SEARXNG_SECRET=%s\n' "$SEARXNG_SECRET" > /etc/bof/searxng.env
printf 'CRAWL4AI_API_TOKEN=%s\n' "$CRAWL4AI_API_TOKEN" > /etc/bof/crawl4ai.env
printf '%s\n' "$PUBLIC_IP" > /etc/bof/host-public-ipv4
chown root:root /etc/bof/searxng.env /etc/bof/crawl4ai.env /etc/bof/host-public-ipv4
chmod 0600 /etc/bof/searxng.env /etc/bof/crawl4ai.env /etc/bof/host-public-ipv4

# Source and virtualenvs are root-owned and read-only to service accounts.
chown -R root:searxng /opt/bof-searxng
chmod -R go-w /opt/bof-searxng
chown -R root:root /opt/bof-crawl4ai
chmod -R go-w /opt/bof-crawl4ai
chown -R bof-crawler:bof-crawler /var/lib/bof-crawler
chmod 0700 /var/lib/bof-crawler /var/lib/bof-crawler/.cache

systemctl daemon-reload
systemctl enable --now bof-egress-firewall.service
systemctl enable --now bof-searxng.service bof-crawl4ai.service
# Do not enable the Tunnel until its UUID, credentials file and ingress config
# have been installed and Cloudflare Access has been configured.

echo
echo "Native BOF services installed without Docker."
echo "SearXNG:  http://127.0.0.1:8888"
echo "Crawl4AI: http://127.0.0.1:11235/health"
echo "Cloudflared package and bof-cloudflared.service installed; Tunnel remains disabled until configured."
echo "Check:    systemctl --no-pager --full status bof-searxng bof-crawl4ai bof-egress-firewall"
echo "The generated API token is stored in /etc/bof/crawl4ai.env (root-only); do not display or paste it into chat."
