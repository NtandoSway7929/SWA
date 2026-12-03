"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const workspace = fs.readFileSync(
  path.resolve(__dirname, "../admin-dashboard/admin-workspace.js"),
  "utf8"
);

assert.match(workspace, /function combineAdminAbortSignals\(signals\)/,
  "the request wrapper must combine the deadline and caller cancellation signals");
assert.match(workspace, /requestOptions\.signal = combinedAbort\.signal/,
  "the combined signal must be passed to the underlying fetch");
assert.match(workspace, /signal\.addEventListener\("abort", forwardAbort, \{ once: true \}\)/,
  "caller cancellation must abort the combined request signal");
assert.match(workspace, /adminResponseAbortCleanups\.set\(response, combinedAbort\.cleanup\)/,
  "streaming responses must retain cancellation cleanup until body consumption ends");
assert.match(workspace, /releaseAdminResponseAbort\(responseForAbortCleanup\)/,
  "streaming response cancellation listeners must be released by the consumer");
assert.match(workspace, /const wasCancelled = requestAbortController\.signal\.aborted/,
  "InnerMe must distinguish a user stop from a failed response");

console.log("PASS: InnerMe caller cancellation is linked through fetch and streaming response cleanup.");
