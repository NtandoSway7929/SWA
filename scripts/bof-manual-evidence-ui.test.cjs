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
    this.disabled = false;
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
    for (const id of ["evidence-claim", "evidence-source", "evidence-context", "evidence-finding-group", "evidence-support"]) {
      if (this.elements[id]) this.elements[id].value = "";
    }
    if (this.elements["evidence-type"]) this.elements["evidence-type"].value = "visitor_observed";
    if (this.elements["evidence-category"]) this.elements["evidence-category"].value = "";
    if (this.elements["evidence-assessment"]) this.elements["evidence-assessment"].value = "";
  }
}

class CustomEvent {
  constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
}

function harness() {
  const ids = [
    "manual-evidence-panel", "manual-evidence-form", "evidence-claim",
    "evidence-source", "evidence-type", "evidence-context",
    "evidence-category", "evidence-assessment", "evidence-finding-group", "evidence-support",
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
  vm.runInNewContext(source, { window, document, CustomEvent }, { filename: "bof-manual-evidence-ui.js" });
  return { elements, window };
}

function confirm(window) {
  window.dispatchEvent({ type: "bof:candidate-decision", detail: {
    requestId: "request-1", candidateId: "candidate-1", decision: "confirm",
    identityConfirmationId: "confirmation-1",
    candidate: {
      request_id: "request-1",
      candidate_id: "candidate-1",
      source_class: "user_supplied",
      source_provider: "visitor-submitted",
      source_url: "https://example.com/studio",
      display_name: "Example Studio",
      location_label: "Matsulu",
      supporting_signals: [],
      retrieval_status: "not_attempted",
      candidate_state: "confirmed_by_user"
    }
  }});
}

test("reveals evidence review only after explicit candidate confirmation", () => {
  const { elements, window } = harness();
  assert.equal(elements["manual-evidence-panel"].hidden, true);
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
  const rendered = elements["evidence-list"].children[0].children.map(item => item.textContent).join(" ");
  assert.match(rendered, /SELF-REPORTED/);
  assert.match(rendered, /Not independently verified/);
  assert.match(elements["evidence-status"].textContent, /has not been independently verified/);
});

test("passes category annotations and supporting evidence references to the local session", () => {
  const { elements, window } = harness();
  const events = [];
  const originalDispatch = window.dispatchEvent;
  window.dispatchEvent = event => { events.push(event); originalDispatch(event); };
  confirm(window);
  elements["evidence-claim"].value = "A booking route is described by the visitor.";
  elements["evidence-source"].value = "https://example.com/booking";
  elements["evidence-category"].value = "conversion";
  elements["evidence-assessment"].value = "context";
  elements["evidence-finding-group"].value = "Booking journey";
  elements["manual-evidence-form"].dispatch("submit");
  const updated = events.find(event => event.type === "bof:manual-evidence-updated" && event.detail.notes.length === 1);
  assert.ok(updated);
  assert.equal(updated.detail.notes[0].category, "conversion");
  assert.equal(updated.detail.notes[0].assessment, "context");
  assert.match(updated.detail.notes[0].finding_id, /booking-journey/);
});

test("clears notes on Clear, review reset and page exit", () => {
  const { elements, window } = harness();
  confirm(window);
  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["manual-evidence-form"].dispatch("submit");
  assert.equal(elements["evidence-list"].children.length, 1);
  elements["clear-evidence"].dispatch("click");
  assert.equal(elements["evidence-list"].children[0].textContent, "No evidence notes have been added.");
  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["evidence-type"].value = "inferred";
  elements["evidence-support"].value = "manual-evidence-1";
  elements["manual-evidence-form"].dispatch("submit");
  assert.match(elements["evidence-status"].textContent, /must refer to notes already recorded in this review/);
  assert.equal(elements["evidence-list"].children[0].textContent, "No evidence notes have been added.");

  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["evidence-type"].value = "visitor_observed";
  elements["evidence-support"].value = "";
  elements["manual-evidence-form"].dispatch("submit");
  window.dispatchEvent({ type: "bof:local-review-reset" });
  assert.equal(elements["manual-evidence-panel"].hidden, true);
  confirm(window);
  elements["evidence-claim"].value = "Claim";
  elements["evidence-source"].value = "https://example.com";
  elements["manual-evidence-form"].dispatch("submit");
  window.dispatchEvent({ type: "pagehide" });
  assert.equal(elements["manual-evidence-panel"].hidden, true);
  assert.equal(elements["evidence-list"].children[0].textContent, "No evidence notes have been added.");
});
