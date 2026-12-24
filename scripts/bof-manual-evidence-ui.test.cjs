"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const core = require("../business-opportunity-finder/bof-manual-evidence.js");
const source = fs.readFileSync(require.resolve("../business-opportunity-finder/bof-manual-evidence-ui.js"), "utf8");

class Element {
  constructor() {
    this.hidden = false;
    this.value = "";
    this.children = [];
    this.listeners = {};
    this.textContent = "";
    this.className = "";
  }
  addEventListener(type, callback) {
    (this.listeners[type] ||= []).push(callback);
  }
  dispatch(type, event = {}) {
    for (const callback of this.listeners[type] || []) callback({ preventDefault() {}, ...event });
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; this.textContent = ""; }
  reset() {
    for (const id of ["evidence-claim", "evidence-source", "evidence-context"]) {
      if (this.elements[id]) this.elements[id].value = "";
    }
    if (this.elements["evidence-type"]) this.elements["evidence-type"].value = "visitor_observed";
  }
}

function harness() {
  const ids = [
    "manual-evidence-panel", "manual-evidence-form", "evidence-claim",
    "evidence-source", "evidence-type", "evidence-context",
    "clear-evidence", "evidence-status", "evidence-list"
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  elements["manual-evidence-form"].elements = elements;
  elements["manual-evidence-panel"].hidden = true;
  elements["manual-evidence-form"].reset = elements["manual-evidence-form"].reset.bind(elements["manual-evidence-form"]);
  const listeners = {};
  const window = {
    BOFManualEvidence: core,
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
    dispatchEvent(event) { for (const callback of listeners[event.type] || []) callback(event); }
  };
  const document = { getElementById: id => elements[id] || null, createElement: () => new Element() };
  vm.runInNewContext(source, { window, document }, { filename: "bof-manual-evidence-ui.js" });
  return { elements, window };
}

function confirm(window) {
  window.dispatchEvent({ type: "bof:candidate-decision", detail: {
    requestId: "request-1", candidateId: "candidate-1", decision: "confirm",
    candidate: { candidate_state: "confirmed_by_user" }
  }});
}

test("reveals evidence review only after explicit candidate confirmation", () => {
  const { elements, window } = harness();
  assert.equal(elements["manual-evidence-panel"].hidden, false);
  elements["manual-evidence-panel"].hidden = true;
  confirm(window);
  assert.equal(elements["manual-evidence-panel"].hidden, false);
  window.dispatchEvent({ type: "bof:candidate-decision", detail: {
    requestId: "request-1", candidateId: "candidate-1", decision: "reject",
    candidate: { candidate_state: "rejected_by_user" }
  }});
  assert.equal(elements["manual-evidence-panel"].hidden, true);
});

test("adds and renders a visitor-entered note without upgrading verification", () => {
  const { elements, window } = harness();
  elements["manual-evidence-panel"].hidden = true;
  confirm(window);
  elements["evidence-claim"].value = "Appointment form is visible.";
  elements["evidence-source"].value = "https://example.com/services";
  elements["evidence-type"].value = "visitor_observed";
  elements["evidence-context"].value = "Manually checked by visitor.";
  elements["manual-evidence-form"].dispatch("submit");
  assert.equal(elements["evidence-list"].children.length, 1);
  assert.match(elements["evidence-list"].children[0].children[2].textContent, /Not independently verified/);
  assert.match(elements["evidence-status"].textContent, /has not been independently verified/);
});

test("clears notes on Clear, review reset and page exit", () => {
  const { elements, window } = harness();
  elements["manual-evidence-panel"].hidden = true;
  confirm(window);
  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["manual-evidence-form"].dispatch("submit");
  assert.equal(elements["evidence-list"].children.length, 1);
  elements["clear-evidence"].dispatch("click");
  assert.equal(elements["evidence-list"].children[0].textContent, "No evidence notes have been added.");
  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["manual-evidence-form"].dispatch("submit");
  window.dispatchEvent({ type: "bof:local-review-reset" });
  assert.equal(elements["manual-evidence-panel"].hidden, true);
  confirm(window);
  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["manual-evidence-form"].dispatch("submit");
  for (const callback of []) callback();
  window.dispatchEvent({ type: "pagehide" });
  assert.equal(elements["manual-evidence-panel"].hidden, true);
  assert.equal(elements["evidence-list"].children[0].textContent, "No evidence notes have been added.");
});
