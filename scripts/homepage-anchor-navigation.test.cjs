"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "homepage-anchor-navigation.js"),
  "utf8"
);
const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");

function createLink(href) {
  const listeners = new Map();
  return {
    getAttribute(name) {
      assert.equal(name, "href");
      return href;
    },
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    listeners
  };
}

function runNavigation(links, targets = new Map()) {
  const documentListeners = new Map();
  const historyCalls = [];
  const document = {
    addEventListener(type, handler) {
      documentListeners.set(type, handler);
    },
    querySelectorAll(selector) {
      assert.equal(selector, 'a[href^="#"]');
      return links;
    },
    querySelector(selector) {
      return targets.get(selector) || null;
    }
  };
  const window = { location: { pathname: "/index.html" } };
  const history = {
    replaceState(...args) {
      historyCalls.push(args);
    }
  };

  vm.runInNewContext(source, { document, window, history });

  return { documentListeners, historyCalls };
}

test("homepage anchor navigation attaches click handlers after DOMContentLoaded", () => {
  const link = createLink("#services");
  const scrollCalls = [];
  const target = {
    scrollIntoView(options) {
      scrollCalls.push(options);
    }
  };
  const result = runNavigation([link], new Map([["#services", target]]));

  assert.ok(result.documentListeners.has("DOMContentLoaded"));
  result.documentListeners.get("DOMContentLoaded")();

  const clickHandler = link.listeners.get("click");
  assert.equal(typeof clickHandler, "function");

  let prevented = 0;
  clickHandler({
    preventDefault() {
      prevented += 1;
    }
  });

  assert.equal(prevented, 1);
  assert.equal(scrollCalls.length, 1);
  assert.equal(scrollCalls[0].behavior, "smooth");
  assert.equal(scrollCalls[0].block, "start");
  assert.deepEqual(result.historyCalls, [[null, "", "/index.html"]]);
});

test("empty anchors and anchors without a matching target remain native no-ops", () => {
  const emptyHash = createLink("#");
  const missingTarget = createLink("#missing");
  const result = runNavigation([emptyHash, missingTarget]);

  result.documentListeners.get("DOMContentLoaded")();

  let prevented = 0;
  emptyHash.listeners.get("click")({
    preventDefault() {
      prevented += 1;
    }
  });
  missingTarget.listeners.get("click")({
    preventDefault() {
      prevented += 1;
    }
  });

  assert.equal(prevented, 0);
  assert.equal(result.historyCalls.length, 0);
});

test("the external classic script retains its original position before mobile navigation", () => {
  const tag = '<script id="sway-homepage-anchor-navigation" src="/homepage-anchor-navigation.js?v=20261218-csp-anchor-navigation-1"></script>';
  const position = homepage.indexOf(tag);
  const nextInlineScript = homepage.indexOf("<script>", position + tag.length);
  const motionScript = homepage.indexOf('<script src="/swayphics-motion.js');

  assert.ok(position >= 0, "the named external script should be present");
  assert.ok(nextInlineScript > position, "the following mobile-navigation script should retain its order");
  assert.ok(motionScript > position, "the external script should remain before deferred motion");
  assert.equal(homepage.includes('<script id="sway-homepage-anchor-navigation">'), false);
  assert.equal(Buffer.byteLength(source, "utf8"), 2597);
  assert.doesNotMatch(tag, /\b(?:async|defer)\b/);
});
