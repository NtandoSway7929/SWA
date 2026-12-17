"use strict";

const assert = require("node:assert/strict");
const { readdirSync, readFileSync, statSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

function listFiles(dir, predicate) {
  const found = [];
  for (const name of readdirSync(path.join(root, dir))) {
    const relative = path.posix.join(dir, name);
    const absolute = path.join(root, relative);
    if (statSync(absolute).isDirectory()) found.push(...listFiles(relative, predicate));
    else if (predicate(relative)) found.push(relative);
  }
  return found;
}

test("GitHub Actions dependencies use immutable full commit SHAs", () => {
  const workflowFiles = listFiles(".github/workflows", (file) => file.endsWith(".yml") || file.endsWith(".yaml"));
  const failures = [];
  for (const file of workflowFiles) {
    const source = read(file);
    for (const line of source.split(/\r?\n/)) {
      const match = line.match(/^\s*uses:\s*([^\s#]+)/);
      if (!match) continue;
      const ref = match[1].split("@")[1] || "";
      if (!/^[a-f0-9]{40}$/i.test(ref)) failures.push(file + ": " + match[1]);
    }
  }
  assert.deepEqual(failures, [], "Pin actions to full commit SHAs and keep the human-readable release tag in a YAML comment.");
});

test("Supabase Edge Function SDK imports use one exact stable version", () => {
  const files = listFiles("supabase/functions", (file) => /\.(ts|js|mjs)$/.test(file));
  const seen = new Set();
  for (const file of files) {
    const source = read(file);
    for (const match of source.matchAll(/(?:npm|jsr):@supabase\/supabase-js@(\d+\.\d+\.\d+)/g)) seen.add(match[1]);
    assert.doesNotMatch(
      source,
      /(?:npm|jsr):@supabase\/supabase-js@(?:2(?:['"/]|$)|latest|\^|~|>|<)/,
      file + " contains a floating Supabase JS version."
    );
  }
  assert.deepEqual([...seen], ["2.120.1"]);
});

test("Sentry tunnel and browser CDN dependencies have exact versions", () => {
  const manifest = JSON.parse(read("sentry-tunnel/package.json"));
  assert.equal(manifest.devDependencies.wrangler, "4.173.1");
  assert.match(read("admin-dashboard/index.html"), /cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.120\.1/);
  assert.doesNotMatch(read("admin-dashboard/index.html"), /cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2(?:["/])/);
});

test("Deno inbox import map matches its Edge Function import versions", () => {
  const config = JSON.parse(read("supabase/functions/sync-email-inbox/deno.json"));
  assert.equal(config.imports.imapflow, "npm:imapflow@2.0.5");
  assert.equal(config.imports["postal-mime"], "npm:postal-mime@4.2.0");
  assert.match(read("supabase/functions/sync-email-inbox/index.ts"), /npm:postal-mime@4\.2\.0/);
});
