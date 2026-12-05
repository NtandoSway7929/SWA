"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const workspace = fs.readFileSync(
  path.join(root, "admin-dashboard/admin-workspace.js"),
  "utf8"
);

function extractFunction(source, name) {
  const match = new RegExp("\\basync\\s+function\\s+" + name + "\\s*\\(").exec(source);
  assert.ok(match, "Missing async function " + name);
  const start = match.index;
  const open = source.indexOf("{", match.index + match[0].length);
  assert.notEqual(open, -1, "Missing function body for " + name);

  let depth = 0;
  let state = "code";
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === "line") {
      if (ch === "\n") state = "code";
      continue;
    }
    if (state === "block") {
      if (ch === "*" && next === "/") {
        state = "code";
        i += 1;
      }
      continue;
    }
    if (state === "single" || state === "double" || state === "template") {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (
        (state === "single" && ch === "'") ||
        (state === "double" && ch === '"') ||
        (state === "template" && ch === "`")
      ) {
        state = "code";
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      state = "line";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      state = "block";
      i += 1;
      continue;
    }
    if (ch === "'") {
      state = "single";
      continue;
    }
    if (ch === '"') {
      state = "double";
      continue;
    }
    if (ch === "`") {
      state = "template";
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }

  throw new Error("Unterminated function " + name);
}

function compileMapWithConcurrency() {
  const helper = extractFunction(workspace, "mapWithConcurrency");
  return vm.runInNewContext("(" + helper + ")", {
    Promise,
    setTimeout,
    clearTimeout
  });
}

test("startup reads preserve result order while respecting the concurrency limit", async () => {
  const mapWithConcurrency = compileMapWithConcurrency();
  let active = 0;
  let peak = 0;

  const result = await mapWithConcurrency(
    Array.from({ length: 12 }, (_, index) => index),
    3,
    async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return value * 10;
    }
  );

  assert.ok(peak <= 3, "no more than three requests should run simultaneously");
  assert.equal(JSON.stringify(result), JSON.stringify([
    0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110
  ]));
});

test("a required read failure stops scheduling new queued reads", async () => {
  const mapWithConcurrency = compileMapWithConcurrency();
  const started = [];

  await assert.rejects(
    mapWithConcurrency([0, 1, 2, 3, 4, 5], 2, async (value) => {
      started.push(value);
      if (value === 0) throw new Error("required read failed");
      await new Promise((resolve) => setTimeout(resolve, 8));
      return value;
    }),
    /required read failed/
  );

  assert.ok(started.length <= 2, "queued reads should not continue after a required read fails");
});

test("the initial workspace load fetches only the fourteen essential resources", () => {
  const start = workspace.indexOf("async function refreshData(options)");
  const end = workspace.indexOf("async function refreshDeferredWorkspaceData()", start);
  assert.ok(start >= 0 && end > start, "refreshData should precede deferred reads");
  const refresh = workspace.slice(start, end);
  const requestsStart = refresh.indexOf("const requests = [");
  const requestsEnd = refresh.indexOf("];", requestsStart);
  const coreRequests = refresh.slice(requestsStart, requestsEnd);

  assert.equal((coreRequests.match(/\{ path:/g) || []).length, 14);
  assert.match(refresh, /if \(settings\.includeOptional !== false\)/);
  assert.match(refresh, /mapWithConcurrency\(/);
  assert.match(refresh, /await loadAdminNotifications\(\)/);
  assert.match(refresh, /state\.initialDataLoaded = true/);
});

test("optional financial, proposal and document resources load after the first render", () => {
  assert.match(workspace, /async function refreshDeferredWorkspaceData\(\)/);
  assert.match(workspace, /async function refreshSecondaryData\(\)/);

  const bootStart = workspace.indexOf("async function boot()");
  const bootEnd = workspace.indexOf("\n    boot();", bootStart);
  const boot = workspace.slice(bootStart, bootEnd);
  assert.equal((boot.match(/refreshData\(\{ includeOptional: false \}\)/g) || []).length, 2);

  const secondaryCall = boot.indexOf("refreshSecondaryData()");
  const deferredCall = boot.indexOf("return refreshDeferredWorkspaceData();", secondaryCall);
  assert.ok(secondaryCall >= 0 && deferredCall > secondaryCall);
});

test("secondary data also uses bounded reads", () => {
  const start = workspace.indexOf("async function refreshSecondaryData()");
  const end = workspace.indexOf("function viewMeta(", start);
  assert.ok(start >= 0 && end > start);
  const secondary = workspace.slice(start, end);
  assert.match(secondary, /mapWithConcurrency\(/);
  assert.doesNotMatch(secondary, /Promise\.all\(\s*\[/);
});

test("startup stages remain inspectable without exposing workspace records or credentials", () => {
  assert.match(workspace, /window\.swayphicsAdminStartupDiagnostics = diagnostics/);
  assert.match(workspace, /currentStage = String\(stage/);
  assert.match(workspace, /diagnostics\.history\.length > 30/);
  assert.match(workspace, /workspace\.dataset\.startupStage/);
  assert.match(workspace, /recordWorkspaceStartupStage\("workspace-ready"\)/);

  const start = workspace.indexOf("function recordWorkspaceStartupStage(");
  const end = workspace.indexOf("function renderWorkspaceLoading()", start);
  const helper = workspace.slice(start, end);
  assert.doesNotMatch(helper, /access_token|refresh_token|business_name|contact_name|email|phone|request\.path|request\.url/i);
});

test("loading-button observation is limited to the workspace subtree", () => {
  const start = workspace.indexOf("function initialiseSwayButtonLoadingObserver()");
  const end = workspace.indexOf("function renderAIWorkspaceInsights()", start);
  assert.ok(start >= 0 && end > start);
  const observer = workspace.slice(start, end);
  assert.match(observer, /workspace\s*\.querySelectorAll\("button"\)/);
  assert.match(observer, /observer\.observe\(\s*workspace,/);
  assert.doesNotMatch(observer, /observer\.observe\(\s*document\.body/);
});
