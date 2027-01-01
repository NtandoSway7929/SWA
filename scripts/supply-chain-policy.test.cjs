"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function listFiles(dir, predicate) {
  const found = [];
  const absoluteDir = path.join(root, dir);
  if (!fs.existsSync(absoluteDir)) return found;

  for (const name of fs.readdirSync(absoluteDir)) {
    const relative = path.posix.join(dir, name);
    const absolute = path.join(root, relative);
    const stat = fs.statSync(absolute);
    if (stat.isDirectory()) {
      if (name === ".git" || name === "node_modules") continue;
      found.push(...listFiles(relative, predicate));
    } else if (predicate(relative)) {
      found.push(relative);
    }
  }
  return found;
}

test("GitHub Actions references use immutable full commit SHAs", () => {
  const workflowFiles = listFiles(
    ".github/workflows",
    (file) => file.endsWith(".yml") || file.endsWith(".yaml")
  );
  const failures = [];

  for (const file of workflowFiles) {
    const source = read(file);
    for (const line of source.split(/\r?\n/)) {
      const match = line.match(/^\s*uses:\s*([^\s#]+)/);
      if (!match) continue;
      // Local reusable workflows are versioned in this repository and do not
      // use an external Action ref. Verify the target exists, then skip SHA pinning.
      if (match[1].startsWith("./.github/workflows/")) {
        const localWorkflowPath = match[1].slice(2);
        if (!fs.existsSync(path.join(root, localWorkflowPath))) {
          failures.push(file + ": missing local workflow " + match[1]);
        }
        continue;
      }

      const ref = match[1].split("@")[1] || "";
      if (!/^[a-f0-9]{40}$/i.test(ref)) {
        failures.push(file + ": " + match[1]);
      }
    }
  }

  assert.deepEqual(
    failures,
    [],
    "Pin every action to a full commit SHA and keep its release tag in a YAML comment."
  );
});

test("Supabase Edge Function SDK imports all use the exact stable release", () => {
  const files = listFiles(
    "supabase/functions",
    (file) => /\.(ts|js|mjs|json)$/.test(file)
  );
  const seen = new Set();
  const floating = [];

  for (const file of files) {
    const source = read(file);
    for (const match of source.matchAll(
      /(?:npm|jsr):@supabase\/supabase-js@(\d+\.\d+\.\d+)/g
    )) {
      seen.add(match[1]);
    }

    if (/(?:npm|jsr):@supabase\/supabase-js@(?:2(?:["'/]|$)|latest|\^|~|>|<)/.test(source)) {
      floating.push(file);
    }
  }

  assert.deepEqual([...seen], ["2.120.1"]);
  assert.deepEqual(floating, [], "No Edge Function may use a floating Supabase SDK ref.");
});

test("browser Supabase SDK scripts use the same exact version", () => {
  const htmlFiles = listFiles(".", (file) =>
    file.endsWith(".html") &&
    !file.startsWith("node_modules/") &&
    !file.startsWith(".git/")
  );
  const failures = [];

  for (const file of htmlFiles) {
    const source = read(file);
    for (const match of source.matchAll(
      /@supabase\/supabase-js@([^/"'\s]+)/g
    )) {
      if (match[1] !== "2.120.1") failures.push(file + ": " + match[0]);
    }
  }

  assert.deepEqual(failures, [], "Browser SDK URLs must use version 2.120.1.");
});

test("CI Deno toolchain is pinned to a concrete Deno patch release", () => {
  const workflows = listFiles(
    ".github/workflows",
    (file) => file.endsWith(".yml") || file.endsWith(".yaml")
  );

  for (const file of workflows) {
    const source = read(file);
    if (/uses:\s*denoland\/setup-deno@/.test(source)) {
      assert.match(
        source,
        /deno-version:\s*v2\.9\.9\b/,
        file + " must set deno-version to v2.9.9."
      );
    }
  }
});

test("Sentry tunnel Wrangler dependency is exact and Dependabot watches it and GitHub Actions", () => {
  const manifest = JSON.parse(read("sentry-tunnel/package.json"));
  assert.equal(manifest.devDependencies.wrangler, "4.175.0");
  assert.equal(manifest.overrides.ws, "8.23.4",
    "the Sentry tunnel must override Wrangler's transitive ws dependency to the patched release");

  const dependabot = read(".github/dependabot.yml");
  assert.match(dependabot, /package-ecosystem:\s*npm/);
  assert.match(dependabot, /directory:\s*"\/sentry-tunnel"/);
  assert.match(dependabot, /package-ecosystem:\s*github-actions/);
  assert.match(dependabot, /interval:\s*weekly/);
});

test("dependency policy is executed by both site validation and the scheduled security workflow", () => {
  const siteWorkflow = read(".github/workflows/validate-site.yml");
  const securityWorkflow = read(".github/workflows/dependency-security.yml");

  assert.match(siteWorkflow, /node --test scripts\/supply-chain-policy\.test\.cjs/);
  assert.match(securityWorkflow, /node --test scripts\/supply-chain-policy\.test\.cjs/);
  assert.match(securityWorkflow, /npm audit --audit-level=high/);
});

test("Sentry tunnel lockfile pins Wrangler and verifies registry integrity", () => {
  const lock = JSON.parse(read("sentry-tunnel/package-lock.json"));
  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.packages[""].devDependencies.wrangler, "4.175.0");
  assert.equal(lock.packages["node_modules/wrangler"].version, "4.175.0");
  assert.equal(lock.packages["node_modules/miniflare"].dependencies.ws, "8.23.4",
    "the installed Miniflare dependency must resolve to the patched ws release");
  assert.equal(lock.packages["node_modules/ws"].version, "8.23.4",
    "the lockfile must not retain the vulnerable ws release");
  assert.equal(lock.packages["node_modules/ws"].integrity, "sha512-fCvBW950sCPQdxt9hnxMvBNfEuoVX+yoX47AfFV1lrNkH2UVa51ek9M44MbNYqJ8yL6akB3JNdzSYGjeDv3DMw==",
    "the patched ws package must retain the npm registry SHA-512 integrity digest");

  const resolvedPackages = Object.entries(lock.packages)
    .filter(([, item]) => Boolean(item.resolved));
  assert.ok(resolvedPackages.length > 0, "The dependency lockfile must contain resolved packages.");

  for (const [name, item] of resolvedPackages) {
    assert.match(
      item.resolved,
      /^https:\/\/registry\.npmjs\.org\//,
      name + " must resolve from the npm registry."
    );
    assert.match(
      item.integrity || "",
      /^sha512-[A-Za-z0-9+/]+=*$/,
      name + " must carry a SHA-512 integrity digest."
    );
  }
});
