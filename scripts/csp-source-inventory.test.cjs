"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {
  findQuotedEventAttributes,
  scanHtml
} = require("./csp-source-inventory.cjs");

test("source scan recognises quoted HTML event attributes, not on-prefixed identifiers", () => {
  const source = [
    '<button onclick="window.location.reload()">Try again</button>',
    '<div onerror=\'report()\'></div>',
    'const onlineUnavailable = true;',
    'const onAnimationEnd = function () {};',
    'element.onclick = handler;',
    'element.addEventListener("click", handler);'
  ].join("\\n");

  const events = findQuotedEventAttributes(source);
  assert.deepEqual(events.map((item) => item.name), ["onclick", "onerror"]);
});

test("inline script inventory produces deterministic CSP SHA-256 hashes", () => {
  const html = '<script>window.example = true;</script>';
  const page = scanHtml("sample.html", html);
  assert.equal(page.scriptElementCount, 1);
  assert.equal(page.inlineScriptCount, 1);
  assert.equal(page.inlineScriptBytes, Buffer.byteLength("window.example = true;", "utf8"));
  assert.match(page.inlineScriptHashes[0], /^sha256-[A-Za-z0-9+/]+=*$/);
});

test("remote script inventory distinguishes scripts without SRI", () => {
  const html = [
    '<script src="https://cdn.example.test/library.js"></script>',
    '<script src="https://cdn.example.test/secured.js" integrity="sha384-abc" crossorigin="anonymous"></script>',
    '<link rel="preconnect" href="https://fonts.example.test">'
  ].join("");
  const page = scanHtml("sample.html", html);
  assert.deepEqual(page.externalScriptsMissingSri, [
    "https://cdn.example.test/library.js"
  ]);
  assert.deepEqual(page.externalScriptHosts, ["cdn.example.test"]);
  assert.deepEqual(page.remoteResourceHosts, ["cdn.example.test", "fonts.example.test"]);
});

test("production portal legacy inline handler inventory remains bounded during remediation", () => {
  const root = path.resolve(__dirname, "..");
  const source = fs.readFileSync(path.join(root, "client-portal/index.html"), "utf8");
  const events = findQuotedEventAttributes(source);
  assert.ok(events.length <= 1, "the portal should have at most the single legacy retry handler");
  if (events.length === 1) assert.equal(events[0].name, "onclick");
});

test("a static inline event handler is counted while ordinary JS identifiers are ignored", () => {
  const page = scanHtml("sample.html", [
    '<script>const onlineUnavailable = true; const onAnimationEnd = null;</script>',
    '<button onclick="window.location.reload()">Try again</button>'
  ].join(""));
  assert.equal(page.inlineEventHandlerAttributes.length, 1);
  assert.equal(page.inlineEventHandlerAttributes[0].name, "onclick");
});
