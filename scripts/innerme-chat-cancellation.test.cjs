"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workspace = fs.readFileSync(
  path.resolve(__dirname, "../admin-dashboard/admin-workspace.js"),
  "utf8"
);

const timeoutHelper = workspace.match(
  /function withAdminRequestTimeout\([\s\S]*?\n    }\n\n    async function refreshAdminAccessToken/
);
assert.ok(timeoutHelper, "the shared request timeout helper must be present");
assert.match(
  timeoutHelper[0],
  /externalSignal && typeof externalSignal\.addEventListener === "function"/,
  "the request wrapper must subscribe to the caller's abort signal"
);
assert.match(
  timeoutHelper[0],
  /externalSignal\.addEventListener\("abort", externalAbortHandler, \{ once: true \}\)/,
  "caller cancellation must abort the underlying fetch controller"
);
assert.match(
  timeoutHelper[0],
  /externalSignal\.removeEventListener\("abort", externalAbortHandler\)/,
  "the linked abort listener must be removed after completion"
);
assert.match(
  timeoutHelper[0],
  /externalSignal && externalSignal\.aborted && error && error\.name === "AbortError"/,
  "a user stop must remain an AbortError rather than a timeout error"
);
assert.match(
  timeoutHelper[0],
  /if \(!retainExternalSignal && externalSignal && externalAbortHandler/,
  "raw response streams must keep the caller abort listener after headers arrive"
);
assert.match(
  workspace,
  /async function api\(path, options\)[\s\S]*?SWAYPHICS_ADMIN_REQUEST_TIMEOUT_MS,[\s\S]*?options && options\.signal,[\s\S]*?options && options\.returnRawResponse === true\s*\n\s*\)/
);
assert.match(
  workspace,
  /const wasCancelled = requestAbortController\.signal\.aborted/
);

console.log("PASS: InnerMe caller cancellation is linked to the underlying Supabase fetch.");
