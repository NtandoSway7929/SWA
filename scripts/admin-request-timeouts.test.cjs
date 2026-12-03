"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const workspace = fs.readFileSync(path.join(root, "admin-dashboard/admin-workspace.js"), "utf8");
const dashboard = fs.readFileSync(path.join(root, "admin-dashboard/index.html"), "utf8");

function extractFunction(source, name) {
  const signature = new RegExp("\\bfunction\\s+" + name + "\\s*\\(");
  const match = signature.exec(source);
  assert.ok(match, "Missing function " + name);
  const start = match.index;
  const open = source.indexOf("{", match.index + match[0].length);
  let depth = 0;
  let state = "code";
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "line") { if (ch === "\\n") state = "code"; continue; }
    if (state === "block") { if (ch === "*" && next === "/") { state = "code"; i += 1; } continue; }
    if (state === "string" || state === "template") {
      if (ch === "\\\\") { i += 1; continue; }
      if ((state === "string" && ch === '"') || (state === "template" && ch === "`")) state = "code";
      continue;
    }
    if (ch === "/" && next === "/") { state = "line"; i += 1; continue; }
    if (ch === "/" && next === "*") { state = "block"; i += 1; continue; }
    if (ch === '"') { state = "string"; continue; }
    if (ch === "`") { state = "template"; continue; }
    if (ch === "{") depth += 1;
    if (ch === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error("Unterminated function " + name);
}

function compileTimeoutHelper(source, timeoutMs) {
  const helper = extractFunction(source, "withAdminRequestTimeout");
  const sandbox = {
    AbortController,
    Promise,
    Error,
    console: { error() {} },
    window: {
      setTimeout(callback, delay) { return setTimeout(callback, timeoutMs == null ? delay : timeoutMs); },
      clearTimeout
    }
  };
  return vm.runInNewContext("(" + helper + ")", sandbox);
}

test("workspace Supabase requests carry an abort signal and a bounded deadline", () => {
  assert.match(workspace, /SWAYPHICS_ADMIN_REQUEST_TIMEOUT_MS = 20000/);
  assert.match(workspace, /combineAdminAbortSignals\(\s*\[\s*requestSignal,\s*requestOptions\.signal\s*\]\s*\)/);
  assert.match(workspace, /requestOptions\.signal = combinedAbort\.signal/);
  assert.match(workspace, /adminResponseAbortCleanups\.set\(response, combinedAbort\.cleanup\)/);
  assert.match(workspace, /if \(!transferAbortCleanup\) combinedAbort\.cleanup\(\)/);
  assert.match(workspace, /releaseAdminResponseAbort\(responseForAbortCleanup\)/);
  assert.match(workspace, /withAdminRequestTimeout\(\s*"Supabase " \+ String\(path/);
  assert.match(workspace, /error\.code = "SWAYPHICS_REQUEST_TIMEOUT"/);
  assert.match(workspace, /"Supabase admin token response body"/);
});

test("caller cancellation is combined with the request deadline", () => {
  assert.match(workspace, /combineAdminAbortSignals\(signals\)/);
  assert.match(workspace, /signal\.addEventListener\("abort", forwardAbort, \{ once: true \}\)/);
  assert.match(workspace, /entry\.signal\.removeEventListener\("abort", entry\.listener\)/);
  assert.match(workspace, /if \(timedOut\) \{/);
});

test("auth refresh and identity verification have bounded deadlines", () => {
  assert.match(dashboard, /SWAYPHICS_ADMIN_AUTH_TIMEOUT_MS = 15000/);
  assert.match(dashboard, /"Supabase admin token refresh"/);
  assert.match(dashboard, /"Supabase admin identity verification"/);
  assert.match(dashboard, /"Supabase admin identity response body"/);
  assert.match(dashboard, /"Supabase admin token response body"/);
  assert.match(dashboard, /error\.code === "SWAYPHICS_REQUEST_TIMEOUT"/);
  assert.match(dashboard, /request-timeout=20261203-abort-signal-1/);
});

test("timeout helper returns a successful request result", async () => {
  const withTimeout = compileTimeoutHelper(workspace);
  const value = await withTimeout("test resource", async () => "ok", 100);
  assert.equal(value, "ok");
});

test("caller abort reaches the combined request signal", () => {
  const helper = extractFunction(workspace, "combineAdminAbortSignals");
  const combine = vm.runInNewContext("(" + helper + ")", { AbortController });
  const deadline = new AbortController();
  const caller = new AbortController();
  const combined = combine([deadline.signal, caller.signal]);

  assert.equal(combined.signal.aborted, false);
  caller.abort();
  assert.equal(combined.signal.aborted, true);
  combined.cleanup();
});

test("raw response cleanup is retained until the consumer releases the body", () => {
  const helper = extractFunction(workspace, "releaseAdminResponseAbort");
  const release = vm.runInNewContext(
    "(function () { const adminResponseAbortCleanups = new WeakMap(); " + helper + "; return { release: releaseAdminResponseAbort, cleanups: adminResponseAbortCleanups }; })()",
    { WeakMap }
  );
  const response = {};
  let cleanupCount = 0;
  release.cleanups.set(response, () => { cleanupCount += 1; });
  release.release(response);
  assert.equal(cleanupCount, 1);
  assert.equal(release.cleanups.has(response), false);
  release.release(response);
  assert.equal(cleanupCount, 1);
});

test("caller AbortError is not misreported as a request timeout", async () => {
  const withTimeout = compileTimeoutHelper(workspace, 100);
  const abortError = new Error("Cancelled by caller");
  abortError.name = "AbortError";

  await assert.rejects(
    withTimeout("Supabase InnerMe", () => Promise.reject(abortError), 100),
    (error) => error.name === "AbortError" &&
      error.code !== "SWAYPHICS_REQUEST_TIMEOUT"
  );
});

test("timeout helper aborts and identifies a request that never resolves", async () => {
  const withTimeout = compileTimeoutHelper(workspace, 5);
  let signal;
  await assert.rejects(
    withTimeout("Supabase leads", (requestSignal) => {
      signal = requestSignal;
      return new Promise(() => {});
    }, 5),
    (error) => error.code === "SWAYPHICS_REQUEST_TIMEOUT" &&
      error.requestLabel === "Supabase leads"
  );
  assert.equal(signal.aborted, true);
});
