"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const portal = fs.readFileSync(
  path.join(__dirname, "..", "client-portal", "index.html"),
  "utf8"
);

test("client portal boot retry button has a stable target", () => {
  assert.match(portal, /id="portal-boot-retry"/);
  assert.match(portal, /class="portal-button" id="portal-boot-retry"/);
});

test("client portal retry action uses addEventListener", () => {
  assert.match(
    portal,
    /retryButton\.addEventListener\("click",function\(\)\{window\.location\.reload\(\);\}\)/
  );
});

test("client portal source contains no inline onclick attribute", () => {
  assert.doesNotMatch(portal, /\sonclick\s*=/i);
});
