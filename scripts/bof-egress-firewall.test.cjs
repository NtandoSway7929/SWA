"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const firewall = read("deploy/bof-discovery/native/apply-bof-egress-firewall.sh");
const installer = read("deploy/bof-discovery/native/install-native-host.sh");
const searxService = read("deploy/bof-discovery/native/bof-searxng.service");
const crawlService = read("deploy/bof-discovery/native/bof-crawl4ai.service");
const settings = read("deploy/bof-discovery/searxng/settings.yml");
const tunnel = read("deploy/bof-discovery/cloudflared-config.example.yml");
const tunnelService = read("deploy/bof-discovery/native/bof-cloudflared.service");

const blockedRanges = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8",
  "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
  "192.31.196.0/24", "192.52.193.0/24", "192.88.99.0/24",
  "192.168.0.0/16", "192.175.48.0/24", "198.18.0.0/15",
  "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4",
  "240.0.0.0/4"
];

test("native firewall is independent of Docker and uses nftables", () => {
  assert.match(firewall, /command -v nft/);
  assert.match(firewall, /meta skuid \$SEARXNG_UID/);
  assert.match(firewall, /meta skuid \$CRAWLER_UID/);
  assert.doesNotMatch(firewall, /iptables|DOCKER|docker/i);
  assert.doesNotMatch(installer, /\bdocker(?:-compose)?\s+(?:compose|run|pull|build|install)\b|DOCKER-USER/i);
});

test("native firewall blocks private, loopback, link-local and special-use IPv4 ranges", () => {
  for (const range of blockedRanges) {
    assert.ok(firewall.includes(range), "Missing blocked destination range " + range);
  }
  assert.match(firewall, /meta nfproto ipv6 counter name bof_crawler_ipv6_denied drop/);
  assert.match(firewall, /meta nfproto ipv6 counter name bof_searxng_ipv6_denied drop/);
});

test("only established local Tunnel responses bypass the loopback deny", () => {
  const loopbackException = firewall.indexOf("ip daddr 127.0.0.1 ct state established,related accept");
  const blockedPrivate = firewall.indexOf("ip daddr @blocked_ipv4");
  const establishedPublic = firewall.indexOf("ct state established,related accept", blockedPrivate);
  assert.ok(loopbackException >= 0);
  assert.ok(loopbackException < blockedPrivate, "loopback response exception is narrowly placed first");
  assert.ok(blockedPrivate < establishedPublic, "private-range drops precede generic established flows");
});

test("native firewall constrains local targets, DNS and public application ports", () => {
  assert.match(firewall, /fib daddr type local counter name bof_crawler_local_destinations drop/);
  assert.match(firewall, /fib daddr type local counter name bof_searxng_local_destinations drop/);
  assert.match(firewall, /ip daddr \{ 1\.1\.1\.1, 1\.0\.0\.1 \} udp dport 53 accept/);
  assert.match(firewall, /ip daddr \{ 1\.1\.1\.1, 1\.0\.0\.1 \} tcp dport 53 accept/);
  assert.match(firewall, /meta skuid \$SEARXNG_UID tcp dport 443 accept/);
  assert.match(firewall, /meta skuid \$CRAWLER_UID tcp dport \{ 80, 443 \} accept/);
  assert.match(firewall, /meta skuid \$CRAWLER_UID counter name bof_crawler_other_denied drop/);
});

test("installer pins host platform and source versions and generates secrets locally", () => {
  assert.match(installer, /VERSION_ID" != "24\.04"/);
  assert.match(installer, /dpkg --print-architecture/);
  assert.match(installer, /"arm64"/);
  assert.match(installer, /34c191342322802232b0769e07c3bf5c48e22a93/);
  assert.match(installer, /-m pip install/);
  assert.match(installer, /requirements\.txt/);
  assert.match(installer, /openssl rand -hex 32/);
  assert.match(installer, /chmod 0600 \/etc\/bof\/searxng\.env/);
  assert.match(installer, /BOF_VM_PUBLIC_IPV4/);
  assert.match(installer, /bof-egress-firewall\.service/);
});

test("systemd services run with separate unprivileged users and require firewall first", () => {
  assert.match(searxService, /User=searxng/);
  assert.match(searxService, /Requires=bof-egress-firewall\.service/);
  assert.match(searxService, /NoNewPrivileges=true/);
  assert.match(searxService, /ProtectSystem=strict/);
  assert.match(crawlService, /User=bof-crawler/);
  assert.match(crawlService, /Requires=bof-egress-firewall\.service/);
  assert.match(crawlService, /NoNewPrivileges=true/);
  assert.match(crawlService, /MemoryMax=5G/);
});

test("SearXNG and Tunnel origins bind only to host loopback", () => {
  assert.match(settings, /bind_address: "127\.0\.0\.1"/);
  assert.match(settings, /method: "POST"/);
  assert.match(settings, /keep_only:[\s\S]*duckduckgo/);
  assert.match(tunnel, /service: http:\/\/127\.0\.0\.1:8888/);
  assert.match(tunnel, /service: http:\/\/127\.0\.0\.1:11235/);
  assert.doesNotMatch(tunnel, /https?:\/\/(?!127\.0\.0\.1(?::|\/|$))[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/);
});


test("native Cloudflare Tunnel uses the signed package, a restricted account and a disabled-until-configured unit", () => {
  assert.match(installer, /https:\/\/pkg\.cloudflare\.com\/cloudflared noble main/);
  assert.match(installer, /cloudflare-main\.gpg/);
  assert.match(installer, /apt-get install -y[\s\S]*cloudflared/);
  assert.match(installer, /useradd --system[\s\S]*cloudflared/);
  assert.match(installer, /bof-cloudflared\.service/);
  assert.doesNotMatch(installer, /enable --now bof-cloudflared\.service/);
  assert.match(tunnelService, /User=cloudflared/);
  assert.match(tunnelService, /Group=cloudflared/);
  assert.match(tunnelService, /ExecStart=.*cloudflared.*--config \/etc\/cloudflared\/config\.yml tunnel run/);
  assert.match(tunnelService, /Requires=bof-egress-firewall\.service bof-searxng\.service bof-crawl4ai\.service/);
  assert.match(tunnelService, /NoNewPrivileges=true/);
  assert.match(tunnelService, /ProtectSystem=strict/);
});
