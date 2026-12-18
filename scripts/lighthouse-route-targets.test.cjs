"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const workflow = fs.readFileSync(
  path.join(__dirname, "..", ".github", "workflows", "lighthouse-live-performance.yml"),
  "utf8"
);

test("Lighthouse measures the active Insights domain rather than its legacy redirect", () => {
  assert.match(workflow, /^\\s+insights\\|https:\\/\\/insights\\.swayphics\\.co\\.za\\/$/m);
  assert.doesNotMatch(workflow, /^\\s+insights\\|https:\\/\\/swayphics\\.co\\.za\\/insights\\/$/m);
});
