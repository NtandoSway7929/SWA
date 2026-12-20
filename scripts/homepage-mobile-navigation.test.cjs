"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.join(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "homepage-mobile-navigation.js"),
  "utf8"
);
const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");

function createElement(name) {
  const listeners = new Map();
  const attributes = new Map();
  const classes = new Set();

  return {
    name,
    listeners,
    attributes,
    classList: {
      add(className) {
        classes.add(className);
      },
      remove(className) {
        classes.delete(className);
      },
      contains(className) {
        return classes.has(className);
      },
      toggle(className, force) {
        const shouldAdd = force === undefined
          ? !classes.has(className)
          : Boolean(force);
        if (shouldAdd) classes.add(className);
        else classes.delete(className);
        return shouldAdd;
      }
    },
    addEventListener(type, handler) {
      listeners.set(type, handler);
    },
    setAttribute(name, value) {
      attributes.set(name, value);
    },
    getAttribute(name) {
      return attributes.get(name);
    },
    contains(target) {
      return target === this;
    }
  };
}

function setupMobileNavigation() {
  const mobileToggle = createElement("mobile-toggle");
  const mobileMenu = createElement("mobile-menu");
  const mobileLink = createElement("mobile-link");
  const insideMenu = createElement("inside-menu");
  const toggleChild = createElement("toggle-child");
  const documentListeners = new Map();
  const windowListeners = new Map();

  mobileMenu.contains = (target) =>
    target === mobileMenu || target === mobileLink || target === insideMenu;
  mobileToggle.contains = (target) =>
    target === mobileToggle || target === toggleChild;

  const document = {
    querySelector(selector) {
      if (selector === ".mobile-menu-toggle") return mobileToggle;
      if (selector === ".mobile-menu") return mobileMenu;
      throw new Error("Unexpected selector: " + selector);
    },
    querySelectorAll(selector) {
      assert.equal(selector, ".mobile-menu a");
      return [mobileLink];
    },
    addEventListener(type, handler) {
      documentListeners.set(type, handler);
    }
  };

  const window = {
    innerWidth: 390,
    addEventListener(type, handler) {
      windowListeners.set(type, handler);
    }
  };

  vm.runInNewContext(source, { document, window });

  return {
    mobileToggle,
    mobileMenu,
    mobileLink,
    insideMenu,
    toggleChild,
    documentListeners,
    windowListeners,
    window
  };
}

test("the mobile toggle updates menu classes and accessible labels", () => {
  const state = setupMobileNavigation();
  const click = state.mobileToggle.listeners.get("click");

  assert.equal(typeof click, "function");
  assert.equal(state.mobileMenu.classList.contains("open"), false);

  click();

  assert.equal(state.mobileMenu.classList.contains("open"), true);
  assert.equal(state.mobileToggle.classList.contains("open"), true);
  assert.equal(state.mobileToggle.getAttribute("aria-expanded"), "true");
  assert.equal(state.mobileToggle.getAttribute("aria-label"), "Close navigation");

  click();

  assert.equal(state.mobileMenu.classList.contains("open"), false);
  assert.equal(state.mobileToggle.classList.contains("open"), false);
  assert.equal(state.mobileToggle.getAttribute("aria-expanded"), "false");
  assert.equal(state.mobileToggle.getAttribute("aria-label"), "Open navigation");
});

test("mobile links close the menu and outside clicks close it without closing on inside clicks", () => {
  const state = setupMobileNavigation();
  const toggleClick = state.mobileToggle.listeners.get("click");
  const linkClick = state.mobileLink.listeners.get("click");
  const documentClick = state.documentListeners.get("click");

  assert.equal(typeof linkClick, "function");
  assert.equal(typeof documentClick, "function");

  toggleClick();
  documentClick({ target: state.insideMenu });
  assert.equal(state.mobileMenu.classList.contains("open"), true);

  documentClick({ target: state.toggleChild });
  assert.equal(state.mobileMenu.classList.contains("open"), true);

  linkClick();
  assert.equal(state.mobileMenu.classList.contains("open"), false);
  assert.equal(state.mobileToggle.getAttribute("aria-expanded"), "false");

  toggleClick();
  documentClick({ target: createElement("outside") });
  assert.equal(state.mobileMenu.classList.contains("open"), false);
});

test("the menu stays open at 700px and closes above the mobile breakpoint", () => {
  const state = setupMobileNavigation();
  const toggleClick = state.mobileToggle.listeners.get("click");
  const resize = state.windowListeners.get("resize");

  assert.equal(typeof resize, "function");

  toggleClick();
  state.window.innerWidth = 700;
  resize();
  assert.equal(state.mobileMenu.classList.contains("open"), true);

  state.window.innerWidth = 701;
  resize();
  assert.equal(state.mobileMenu.classList.contains("open"), false);
  assert.equal(state.mobileToggle.getAttribute("aria-expanded"), "false");
  assert.equal(state.mobileToggle.getAttribute("aria-label"), "Open navigation");
});

test("the external classic script preserves its original position before the public-experience runtime", () => {
  const tag = '<script id="sway-homepage-mobile-navigation" src="/homepage-mobile-navigation.js?v=20261218-csp-mobile-nav-1"></script>';
  const anchorTag = '<script id="sway-homepage-anchor-navigation" src="/homepage-anchor-navigation.js?v=20261218-csp-anchor-navigation-1"></script>';
  const position = homepage.indexOf(tag);
  const anchorPosition = homepage.indexOf(anchorTag);
  const publicExperienceTag = '<script id="sway-homepage-public-experience" src="/homepage-public-experience.js?v=20261220-testimonials-editorial-2"></script>';
  const publicExperiencePosition = homepage.indexOf(publicExperienceTag);

  assert.ok(anchorPosition >= 0, "the anchor-navigation extraction should remain present");
  assert.ok(position > anchorPosition, "mobile navigation should remain after anchor navigation");
  assert.ok(publicExperiencePosition > position, "mobile navigation should remain before the public-experience runtime");
  assert.equal(homepage.includes('<script id="sway-homepage-mobile-navigation">'), false);
  assert.equal(Buffer.byteLength(source, "utf8"), 1865);
  assert.doesNotMatch(tag, /\b(?:async|defer)\b/);
});
