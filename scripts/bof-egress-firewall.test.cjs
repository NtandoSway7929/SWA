"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const firewallScript = path.join(root, "deploy/bof-discovery/apply-egress-firewall.sh");

function runFirewall(hookEnabled, existingJump = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bof-firewall-test-"));
  const logPath = path.join(dir, "iptables.log");
  const binaryPath = path.join(dir, "iptables");
  const jumpStatePath = path.join(dir, "jump-state");
  fs.mkdirSync(jumpStatePath);
  if (existingJump) {
    fs.writeFileSync(path.join(jumpStatePath, "searxng"), "present");
    fs.writeFileSync(path.join(jumpStatePath, "crawler"), "present");
    fs.writeFileSync(path.join(jumpStatePath, "host"), "present");
  }
  const fakeIptables = `#!/bin/sh
printf '%s\\n' "$*" >> "$IPTABLES_LOG"
case "$*" in
  "-S DOCKER-USER") exit 0 ;;
  "-C FORWARD -j DOCKER-USER")
    [ "$IPTABLES_HOOK" = "true" ] && exit 0 || exit 1
    ;;
  "-C DOCKER-USER -s 172.30.23.10/32 "*)
    [ -f "$IPTABLES_JUMP_STATE/searxng" ] && exit 0 || exit 1
    ;;
  "-C DOCKER-USER -s 172.30.24.10/32 "*)
    [ -f "$IPTABLES_JUMP_STATE/crawler" ] && exit 0 || exit 1
    ;;
  "-D DOCKER-USER -s 172.30.23.10/32 "*)
    rm -f "$IPTABLES_JUMP_STATE/searxng"
    exit 0
    ;;
  "-D DOCKER-USER -s 172.30.24.10/32 "*)
    rm -f "$IPTABLES_JUMP_STATE/crawler"
    exit 0
    ;;
  "-C INPUT -j BOF-HOST-ACCESS")
    [ -f "$IPTABLES_JUMP_STATE/host" ] && exit 0 || exit 1
    ;;
  "-D INPUT -j BOF-HOST-ACCESS")
    rm -f "$IPTABLES_JUMP_STATE/host"
    exit 0
    ;;
esac
exit 0
`;
  fs.writeFileSync(binaryPath, fakeIptables, { mode: 0o755 });
  const result = spawnSync("bash", [firewallScript], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: dir + path.delimiter + process.env.PATH,
      IPTABLES_LOG: logPath,
      IPTABLES_HOOK: hookEnabled ? "true" : "false",
      IPTABLES_JUMP_STATE: jumpStatePath
    }
  });
  const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
  fs.rmSync(dir, { recursive: true, force: true });
  return { ...result, log };
}

test("firewall refuses to install policy when IPv4 FORWARD does not invoke DOCKER-USER", () => {
  const result = runFirewall(false);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /IPv4 FORWARD chain does not jump to DOCKER-USER/);
  assert.match(result.log, /-S DOCKER-USER/);
  assert.match(result.log, /-C FORWARD -j DOCKER-USER/);
  assert.doesNotMatch(result.log, /-N BOF-| -A BOF-/);
});

test("firewall installs container-scoped egress chains only after verifying the hook", () => {
  const result = runFirewall(true);
  assert.equal(result.status, 0, result.stderr);
  const commands = result.log.trim().split("\n");
  const hookIndex = commands.indexOf("-C FORWARD -j DOCKER-USER");
  const searxDropIndex = commands.indexOf("-A BOF-SEARXNG-EGRESS -d 10.0.0.0/8 -j DROP");
  const crawlerDropIndex = commands.indexOf("-A BOF-CRAWLER-EGRESS -d 10.0.0.0/8 -j DROP");
  const searxAllowIndex = commands.indexOf("-A BOF-SEARXNG-EGRESS -p tcp -m multiport --dports 443 -j ACCEPT");
  const crawlerAllowIndex = commands.indexOf("-A BOF-CRAWLER-EGRESS -p tcp -m multiport --dports 80,443 -j ACCEPT");
  assert.ok(hookIndex >= 0, "must verify the forwarding hook");
  assert.ok(searxDropIndex > hookIndex, "SearXNG deny policy follows hook verification");
  assert.ok(crawlerDropIndex > hookIndex, "crawler deny policy follows hook verification");
  assert.ok(searxAllowIndex > searxDropIndex, "private destinations must be dropped before SearXNG port allowances");
  assert.ok(crawlerAllowIndex > crawlerDropIndex, "private destinations must be dropped before crawler port allowances");
  assert.ok(commands.includes("-I DOCKER-USER 1 -s 172.30.23.10/32 -j BOF-SEARXNG-EGRESS"));
  assert.ok(commands.includes("-I DOCKER-USER 1 -s 172.30.24.10/32 -j BOF-CRAWLER-EGRESS"));
});

test("firewall denies the expected IPv4 special-use, private and metadata ranges", () => {
  const result = runFirewall(true);
  assert.equal(result.status, 0, result.stderr);
  const ranges = [
    "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8",
    "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24",
    "192.31.196.0/24", "192.52.193.0/24", "192.175.48.0/24",
    "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15",
    "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4",
    "240.0.0.0/4", "255.255.255.255/32"
  ];
  for (const range of ranges) {
    assert.ok(result.log.includes("-A BOF-CRAWLER-EGRESS -d " + range + " -j DROP"), range);
    assert.ok(result.log.includes("-A BOF-SEARXNG-EGRESS -d " + range + " -j DROP"), range);
  }
});

test("firewall restricts DNS and public application protocols by service", () => {
  const result = runFirewall(true);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.log.includes("-A BOF-CRAWLER-EGRESS -p udp -d 1.1.1.1 --dport 53 -j ACCEPT"));
  assert.ok(result.log.includes("-A BOF-CRAWLER-EGRESS -p tcp -d 1.0.0.1 --dport 53 -j ACCEPT"));
  assert.ok(result.log.includes("-A BOF-SEARXNG-EGRESS -p tcp -m multiport --dports 443 -j ACCEPT"));
  assert.ok(result.log.includes("-A BOF-CRAWLER-EGRESS -p tcp -m multiport --dports 80,443 -j ACCEPT"));
  assert.ok(result.log.includes("-A BOF-CRAWLER-EGRESS -j DROP"));
  assert.ok(result.log.includes("-A BOF-SEARXNG-EGRESS -j DROP"));
});

test("firewall moves an existing source jump to the top instead of trusting its old position", () => {
  const result = runFirewall(true, true);
  assert.equal(result.status, 0, result.stderr);
  const commands = result.log.trim().split("\n");
  const deleteSearxJump = commands.indexOf("-D DOCKER-USER -s 172.30.23.10/32 -j BOF-SEARXNG-EGRESS");
  const insertSearxJump = commands.indexOf("-I DOCKER-USER 1 -s 172.30.23.10/32 -j BOF-SEARXNG-EGRESS");
  const deleteCrawlerJump = commands.indexOf("-D DOCKER-USER -s 172.30.24.10/32 -j BOF-CRAWLER-EGRESS");
  const insertCrawlerJump = commands.indexOf("-I DOCKER-USER 1 -s 172.30.24.10/32 -j BOF-CRAWLER-EGRESS");
  assert.ok(deleteSearxJump >= 0 && deleteSearxJump < insertSearxJump);
  assert.ok(deleteCrawlerJump >= 0 && deleteCrawlerJump < insertCrawlerJump);
});


test("firewall blocks SearXNG and Crawl4AI from host INPUT services", () => {
  const result = runFirewall(true);
  assert.equal(result.status, 0, result.stderr);
  const commands = result.log.trim().split("\n");
  assert.ok(commands.includes("-A BOF-HOST-ACCESS -s 172.30.23.10/32 -j DROP"));
  assert.ok(commands.includes("-A BOF-HOST-ACCESS -s 172.30.24.10/32 -j DROP"));
  const inputInsert = commands.indexOf("-I INPUT 1 -j BOF-HOST-ACCESS");
  const hostRuleSearx = commands.indexOf("-A BOF-HOST-ACCESS -s 172.30.23.10/32 -j DROP");
  const hostRuleCrawler = commands.indexOf("-A BOF-HOST-ACCESS -s 172.30.24.10/32 -j DROP");
  assert.ok(hostRuleSearx >= 0 && hostRuleCrawler > hostRuleSearx);
  assert.ok(inputInsert > hostRuleCrawler, "host chain is populated before it is attached to INPUT");
});

test("firewall removes and repositions an existing host INPUT jump", () => {
  const result = runFirewall(true, true);
  assert.equal(result.status, 0, result.stderr);
  const commands = result.log.trim().split("\n");
  const deleteHostJump = commands.indexOf("-D INPUT -j BOF-HOST-ACCESS");
  const insertHostJump = commands.indexOf("-I INPUT 1 -j BOF-HOST-ACCESS");
  assert.ok(deleteHostJump >= 0 && deleteHostJump < insertHostJump);
});
