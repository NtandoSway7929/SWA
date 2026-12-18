"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "homepage-navigation-helper.js"),
  "utf8"
);
const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");

const ORIGINAL_INLINE_HASH =
  "sha256-XGZ24sSp1EDZJigTTNWkz1l38p7/f5KEfewHDYlEqXA=";

function createClassList() {
  const values = new Set();

  return {
    add(value) {
      values.add(value);
    },
    remove(value) {
      values.delete(value);
    },
    contains(value) {
      return values.has(value);
    },
    toggle(value, force) {
      const shouldAdd = force === undefined ? !values.has(value) : Boolean(force);
      if (shouldAdd) values.add(value);
      else values.delete(value);
      return shouldAdd;
    }
  };
}

function createLink(href) {
  return {
    href,
    classList: createClassList(),
    getAttribute(name) {
      assert.equal(name, "href");
      return this.href;
    }
  };
}

function createSection(id, top) {
  return {
    id,
    top,
    getBoundingClientRect() {
      return { top: this.top };
    }
  };
}

function setupNavigation() {
  const navigation = {
    classList: createClassList(),
    getBoundingClientRect() {
      return { height: 72 };
    }
  };

  const sections = [
    createSection("top", 240),
    createSection("services", 120),
    createSection("contact", 640)
  ];

  const links = [
    createLink("#top"),
    createLink("#services"),
    createLink("#contact"),
    createLink("#"),
    createLink("")
  ];

  const documentListeners = new Map();
  const windowListeners = new Map();
  const animationFrames = [];
  const elementsById = new Map(sections.map((section) => [section.id, section]));

  const document = {
    querySelector(selector) {
      assert.equal(selector, "nav");
      return navigation;
    },
    querySelectorAll(selector) {
      assert.equal(selector, ".nav-links a");
      return links;
    },
    getElementById(id) {
      return elementsById.get(id) || null;
    }
  };

  const window = {
    scrollY: 0,
    addEventListener(type, handler, options) {
      windowListeners.set(type, { handler, options });
    },
    requestAnimationFrame(callback) {
      animationFrames.push(callback);
    }
  };

  vm.runInNewContext(source, { document, window });

  return {
    navigation,
    sections,
    links,
    documentListeners,
    windowListeners,
    animationFrames,
    window
  };
}

test("the external helper preserves the original inline script byte-for-byte", () => {
  const hash = "sha256-" + crypto.createHash("sha256")
    .update(source, "utf8")
    .digest("base64");

  assert.equal(hash, ORIGINAL_INLINE_HASH);
  assert.equal(Buffer.byteLength(source, "utf8"), 2365);
});

test("initial load sets the navigation scroll state and active section", () => {
  const state = setupNavigation();

  assert.equal(state.navigation.classList.contains("scrolled"), false);
  assert.equal(state.links[0].classList.contains("active"), false);
  assert.equal(state.links[1].classList.contains("active"), true);
  assert.equal(state.links[2].classList.contains("active"), false);
  assert.equal(state.links[3].classList.contains("active"), false);
  assert.equal(state.links[4].classList.contains("active"), false);
});

test("scroll handling is passive and coalesces repeated events into one animation frame", () => {
  const state = setupNavigation();
  const scroll = state.windowListeners.get("scroll");

  assert.equal(typeof scroll.handler, "function");
  assert.deepEqual(scroll.options, { passive: true });

  state.window.scrollY = 41;
  state.sections[0].top = 110;
  state.sections[1].top = 35;
  state.sections[2].top = 140;

  scroll.handler();
  scroll.handler();
  scroll.handler();

  assert.equal(state.animationFrames.length, 1);

  state.animationFrames.shift()();

  assert.equal(state.navigation.classList.contains("scrolled"), true);
  assert.equal(state.links[2].classList.contains("active"), true);
  assert.equal(state.links[0].classList.contains("active"), false);
  assert.equal(state.links[1].classList.contains("active"), false);

  scroll.handler();
  assert.equal(state.animationFrames.length, 1);
});

test("resize immediately recalculates the active section and scrolled state", () => {
  const state = setupNavigation();
  const resize = state.windowListeners.get("resize");

  assert.equal(typeof resize.handler, "function");

  state.window.scrollY = 20;
  state.sections[0].top = 300;
  state.sections[1].top = 240;
  state.sections[2].top = 80;

  resize.handler();

  assert.equal(state.navigation.classList.contains("scrolled"), false);
  assert.equal(state.links[0].classList.contains("active"), false);
  assert.equal(state.links[1].classList.contains("active"), false);
  assert.equal(state.links[2].classList.contains("active"), true);
});

test("the helper keeps its original classic-script position and blocks no other scripts", () => {
  const tag = '<script id="sway-homepage-navigation-helper" src="/homepage-navigation-helper.js?v=20261218-csp-navigation-helper-1"></script>';
  const position = homepage.indexOf(tag);
  const publicExperience = homepage.indexOf("sway-homepage-public-experience");
  const cookieConsent = homepage.indexOf('const CONSENT_KEY = "swayphics_cookie_consent";');

  assert.ok(position >= 0, "the external navigation helper must be present");
  assert.ok(publicExperience >= 0 && position > publicExperience);
  assert.ok(cookieConsent > position, "cookie consent must remain after the navigation helper");
  assert.equal(homepage.includes("<script>\n" + source + "</script>"), false);
  assert.doesNotMatch(tag, /\b(?:async|defer|type\s*=)/i);
});
