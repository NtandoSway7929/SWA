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
  assert.ok(workflow.includes("insights|https://insights.swayphics.co.za/"));
  assert.equal(workflow.includes("insights|https://swayphics.co.za/insights/"), false);
});
