"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");

function walk(directory) {
  const entries = fs.readdirSync(path.join(root, directory), { withFileTypes: true });
  return entries.flatMap(entry => {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) return walk(relative);
    return [relative];
  });
}

test("all external GitHub Actions are pinned to immutable full commit SHAs", () => {
  const workflowFiles = walk(".github/workflows").filter(file => /\.ya?ml$/i.test(file));
  assert.ok(workflowFiles.length > 0, "workflow files must exist");
  for (const file of workflowFiles) {
    const source = read(file);
    for (const line of source.split(/\r?\n/)) {
      const match = line.match(/^\s*uses:\s*([^\s#]+)/);
      if (!match) continue;
      const reference = match[1];
      if (reference.startsWith("./")) continue;
      assert.match(
        reference,
        /^[^/@]+\/[^@]+@[a-f0-9]{40}$/i,
        file + " contains a non-immutable action reference: " + reference
      );
    }
  }
});

test("Supabase JavaScript SDK imports use the explicitly reviewed 2.120.1 release", () => {
  const functionFiles = walk("supabase/functions").filter(file => /\.(?:ts|js|mjs)$/i.test(file));
  const found = [];
  for (const file of functionFiles) {
    const source = read(file);
    for (const match of source.matchAll(/(?:npm|jsr):@supabase\/supabase-js@([^/"\s]+)/g)) {
      found.push({ file, version: match[1] });
      assert.equal(match[1], "2.120.1", file + " must pin the Supabase SDK exactly");
    }
  }
  assert.ok(found.length > 0, "Supabase SDK imports must be discoverable");
});

test("booking lifecycle database workflow pins the checkout action immutably", () => {
  const workflow = read(".github/workflows/validate-booking-management-database.yml");
  assert.match(
    workflow,
    /uses:\s*actions\\/checkout@11d5960a326750d5838078e36cf38b85af677262/
  );
});

test("the admin browser Supabase CDN import is version-pinned", () => {
  assert.match(
    read("admin-dashboard/index.html"),
    /cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2\.120\.1"/
  );
});

test("the Sentry tunnel pins Wrangler and the email sync import map matches runtime imports", () => {
  const packageJson = JSON.parse(read("sentry-tunnel/package.json"));
  assert.equal(packageJson.devDependencies.wrangler, "4.173.1");

  const importMap = JSON.parse(read("supabase/functions/sync-email-inbox/deno.json"));
  const runtime = read("supabase/functions/sync-email-inbox/index.ts");
  assert.equal(importMap.imports["postal-mime"], "npm:postal-mime@4.2.0");
  assert.match(runtime, /npm:postal-mime@4\.2\.0/);
  assert.equal(importMap.imports["imapflow"], "npm:imapflow@2.0.5");
});

test("Dependabot updates GitHub Actions and the Sentry tunnel npm manifest", () => {
  const config = read(".github/dependabot.yml");
  assert.match(config, /package-ecosystem: "github-actions"/);
  assert.match(config, /package-ecosystem: "npm"/);
  assert.match(config, /directory: "\/sentry-tunnel"/);
});

test("Yoco formatting workflow uses read-only permissions and never pushes generated code", () => {
  const workflow = read(".github/workflows/yoco-format.yml");
  assert.match(workflow, /permissions:\s+contents: read/);
  assert.doesNotMatch(workflow, /contents: write|actions: write|git push|gh workflow run/);
  assert.match(workflow, /deno fmt --check/);
  assert.match(workflow, /pull_request:/);
});

test("every Edge Function has a committed Deno lockfile and the Sentry tunnel has an npm lockfile", () => {
  assert.ok(fs.existsSync(path.join(root, "sentry-tunnel/package-lock.json")));
  const entrypoints = walk("supabase/functions").filter(file => file.endsWith("/index.ts"));
  assert.ok(entrypoints.length > 0, "Edge Function entrypoints must be discoverable");
  for (const entrypoint of entrypoints) {
    const lockfile = path.posix.join(path.posix.dirname(entrypoint), "deno.lock");
    assert.ok(fs.existsSync(path.join(root, lockfile)), entrypoint + " must have a committed deno.lock");
  }
});
