"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");

test("all homepage service cards use descriptive visible links", () => {
  const links = [...homepage.matchAll(
    /<a class="service-learn-more" href="([^"]+)" aria-label="([^"]+)">([^<]+)<\\/a>/g
  )];

  assert.equal(links.length, 18, "all 18 published homepage service cards must be represented");

  for (const [, href, accessibleName, visibleText] of links) {
    assert.match(href, /^services\\/[a-z0-9-]+\\/$/);
    assert.match(accessibleName, /^Explore [A-Z0-9].+/);
    assert.equal(visibleText.trim(), accessibleName, "visible and accessible link names must match");
    assert.doesNotMatch(visibleText, /learn more/i);
  }
});
