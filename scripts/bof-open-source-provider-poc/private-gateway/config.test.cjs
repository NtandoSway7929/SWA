"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const compose = read("compose.yml");
const caddy = read("gateway/Caddyfile");
const search = read("searxng/settings.yml");
const limiter = read("searxng/limiter.toml");
const envExample = read(".env.example");
const egress = JSON.parse(read("host-egress-policy.json"));
const seccomp = JSON.parse(read("chromium-seccomp.json"));
const apparmor = read("apparmor-crawl4ai.profile");

assert.match(compose, /name: swayphics-bof-private-gateway/);
assert.match(compose, /ghcr\.io\/searxng\/searxng:[^\s]+@sha256:[a-f0-9]{64}/);
assert.match(compose, /unclecode\/crawl4ai:0\.9\.6@sha256:[a-f0-9]{64}/);
assert.match(compose, /valkey\/valkey:[^\s]+@sha256:[a-f0-9]{64}/);
assert.match(compose, /caddy:[^\s]+@sha256:[a-f0-9]{64}/);
assert.match(compose, /cloudflare\/cloudflared:[^\s]+@sha256:[a-f0-9]{64}/);
assert.doesNotMatch(compose, /^\s*ports\s*:/m,
    "The private gateway must not publish host ports.");
assert.match(compose, /profiles:\s*\n\s*- tunnel/,
    "cloudflared must remain an opt-in Compose profile.");
assert.match(compose, /CRAWL4AI_CHROMIUM_SANDBOX:-true/,
    "Chromium sandboxing must default to enabled.");
assert.match(compose, /read_only:\s*true/);
assert.match(compose, /user:\s*"appuser"/);
assert.match(compose, /cap_drop:\s*\n\s*- ALL/);
assert.match(compose, /seccomp=\.\/chromium-seccomp\.json/);
assert.match(compose, /apparmor=swayphics-bof-crawl4ai/);
assert.match(compose, /memory:\s*4G/);
assert.match(compose, /pids:\s*512/);
assert.match(compose, /10\.77\.10\.254/);
assert.match(compose, /10\.77\.20\.254/);
assert.match(compose, /10\.77\.30\.254/);
assert.match(compose, /search_egress/);
assert.match(compose, /crawl_egress/);
assert.match(compose, /cloudflare_egress/);

assert.match(caddy, /path \/search\s+method POST/);
assert.match(caddy, /path \/crawl\s+method POST/);
assert.match(caddy, /header CF-Connecting-IP \*/);
assert.match(caddy, /respond "not found" 404/);
assert.match(caddy, /header_up -CF-Access-Client-Id/);
assert.match(caddy, /header_up -CF-Access-Client-Secret/);
assert.match(caddy, /header_up -Cf-Access-Jwt-Assertion/);
assert.doesNotMatch(caddy, /method GET/i);

assert.match(search, /keep_only:\s*\n\s*- duckduckgo/);
assert.match(search, /method: POST/);
assert.match(search, /limiter: true/);
assert.match(search, /public_instance: false/);
assert.match(limiter, /10\.77\.10\.254\/32/);

assert.match(envExample, /SEARXNG_SECRET=/);
assert.match(envExample, /CRAWL4AI_API_TOKEN=/);
assert.match(envExample, /CLOUDFLARED_TUNNEL_TOKEN_FILE=/);
assert.doesNotMatch(envExample, /(?:sk-[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{20,})/,
    "The example environment file must not contain a real-looking credential.");

assert.equal(egress.lifecycle, "design-only-not-host-validated");
assert.equal(egress.scope.host_firewall_rules_applied, false);
assert.equal(egress.scope.production_services_changed, false);
assert.equal(egress.ipv6.filtering_required, true);
assert.equal(egress.default_policy.new_outbound_connections, "deny");
assert.equal(seccomp.defaultAction, "SCMP_ACT_ERRNO");
assert.match(apparmor, /profile "swayphics-bof-crawl4ai"/);
assert.match(apparmor, /deny @\\{PROC\\}\\/sysrq-trigger rwklx/);

console.log("BOF private provider gateway configuration contract passed.");
