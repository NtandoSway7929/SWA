"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(
  path.join(__dirname, "..", "homepage-service-enquiry-prefill.js"),
  "utf8"
);
const homepage = fs.readFileSync(
  path.join(__dirname, "..", "index.html"),
  "utf8"
);

function runPrefill({
  search = "",
  readyState = "complete",
  optionValues = ["Website Design", "Website Design — Essentials", "Website Design — Essentials Plus", "Logo Design"],
  includeSelect = true
} = {}) {
  const listeners = new Map();
  const dispatchedEvents = [];
  const serviceSelect = {
    options: optionValues.map((value) => ({ value })),
    value: "unchanged",
    dispatchEvent(event) {
      dispatchedEvents.push(event);
      return true;
    }
  };

  const document = {
    readyState,
    getElementById(id) {
      assert.equal(id, "service");
      return includeSelect ? serviceSelect : null;
    },
    addEventListener(type, handler, options) {
      listeners.set(type, { handler, options });
    }
  };

  class BrowserEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.bubbles = Boolean(options.bubbles);
    }
  }

  vm.runInNewContext(source, {
    document,
    window: { location: { search } },
    URLSearchParams,
    Event: BrowserEvent
  });

  return { document, listeners, serviceSelect, dispatchedEvents };
}

test("the prefill waits for DOMContentLoaded while the document is loading", () => {
  const result = runPrefill({
    search: "?service=Website%20Design",
    readyState: "loading"
  });

  assert.equal(result.serviceSelect.value, "unchanged");
  assert.equal(result.dispatchedEvents.length, 0);

  const listener = result.listeners.get("DOMContentLoaded");
  assert.ok(listener, "DOMContentLoaded listener should be registered");
  assert.equal(listener.options.once, true);

  listener.handler();

  assert.equal(result.serviceSelect.value, "Website Design");
  assert.equal(result.dispatchedEvents.length, 1);
  assert.equal(result.dispatchedEvents[0].type, "change");
  assert.equal(result.dispatchedEvents[0].bubbles, true);
});

test("the prefill runs immediately after document loading has completed", () => {
  const result = runPrefill({
    search: "?service=Logo%20Design",
    readyState: "interactive"
  });

  assert.equal(result.serviceSelect.value, "Logo Design");
  assert.equal(result.dispatchedEvents.length, 1);
  assert.equal(result.dispatchedEvents[0].type, "change");
  assert.equal(result.dispatchedEvents[0].bubbles, true);
  assert.equal(result.listeners.size, 0);
});

test("the Essentials CTA preselects the exact one-page service in the homepage enquiry form", () => {
  const result = runPrefill({ search: "?service=Website%20Design%20%E2%80%94%20Essentials" });
  assert.equal(result.serviceSelect.value, "Website Design — Essentials");
  assert.equal(result.dispatchedEvents.length, 1);
});

test("the Essentials Plus CTA preselects the exact three-page service in the homepage enquiry form", () => {
  const result = runPrefill({ search: "?service=Website%20Design%20%E2%80%94%20Essentials%20Plus" });
  assert.equal(result.serviceSelect.value, "Website Design — Essentials Plus");
  assert.equal(result.dispatchedEvents.length, 1);
});

test("unknown service values are ignored without changing the selection", () => {
  const result = runPrefill({ search: "?service=Unlisted%20Service" });

  assert.equal(result.serviceSelect.value, "unchanged");
  assert.equal(result.dispatchedEvents.length, 0);
});

test("missing service parameters and a missing service field are safe no-ops", () => {
  const withoutParameter = runPrefill();
  assert.equal(withoutParameter.serviceSelect.value, "unchanged");
  assert.equal(withoutParameter.dispatchedEvents.length, 0);

  const withoutField = runPrefill({
    search: "?service=Website%20Design",
    includeSelect: false
  });
  assert.equal(withoutField.dispatchedEvents.length, 0);
});


test("the external prefill retains its original element id and page position", () => {
  const externalTag = '<script id="sway-service-enquiry-prefill" src="/homepage-service-enquiry-prefill.js?v=20261218-csp-service-prefill-1"></script>';
  const prefillPosition = homepage.indexOf(externalTag);
  const motionPosition = homepage.indexOf('<script src="/swayphics-motion.js');

  assert.ok(prefillPosition >= 0, "the named prefill script should be externally loaded");
  assert.ok(motionPosition > prefillPosition, "the prefill should remain before the deferred motion script");
  assert.equal(homepage.includes('<script id="sway-service-enquiry-prefill">'), false);
  assert.ok(homepage.includes('<option value="Website Design — Essentials">'), "Essentials must be listed in the homepage enquiry selector");
  assert.ok(homepage.includes('<option value="Website Design — Essentials Plus">'), "Essentials Plus must be listed in the homepage enquiry selector");
});
