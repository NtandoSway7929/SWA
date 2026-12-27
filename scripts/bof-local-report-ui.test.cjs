"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const generator = require("../business-opportunity-finder/bof-report-generator.js");
const source = fs.readFileSync(require.resolve("../business-opportunity-finder/bof-local-report-ui.js"), "utf8");

class Element {
  constructor(tagName = "div") {
    this.tagName = tagName;
    this.hidden = false;
    this.disabled = false;
    this.value = "";
    this.children = [];
    this.listeners = {};
    this.textContent = "";
    this.className = "";
    this.href = "";
    this.target = "";
    this.rel = "";
  }
  addEventListener(type, callback) {
    (this.listeners[type] ||= []).push(callback);
  }
  dispatch(type, event = {}) {
    for (const callback of this.listeners[type] || []) callback({ preventDefault() {}, ...event });
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; this.textContent = ""; }
}

class CustomEvent {
  constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
}

function allText(node) {
  return [node.textContent || "", ...(node.children || []).map(allText)].join(" ");
}

function harness() {
  const ids = ["local-report-panel", "generate-local-report", "local-report-status", "local-report-output"];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  elements["local-report-panel"].hidden = true;
  const listeners = {};
  const window = {
    BOFReportGenerator: generator,
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
    dispatchEvent(event) { for (const callback of listeners[event.type] || []) callback(event); }
  };
  const document = {
    getElementById: id => elements[id] || null,
    createElement: tag => new Element(tag)
  };
  vm.runInNewContext(source, { window, document, CustomEvent, URL }, { filename: "bof-local-report-ui.js" });
  return { elements, window };
}

function activeReview() {
  return {
    request_id: "local-review-1",
    candidate_id: "candidate-1",
    identity_confirmation_id: "confirmation-1",
    candidate: { candidate_state: "confirmed_by_user", display_name: "Example Studio" }
  };
}

test("renders a local evidence report with confidence, evidence sources and recommendations", () => {
  const { elements, window } = harness();
  const active = activeReview();
  window.dispatchEvent({ type: "bof:candidate-decision", detail: {
    requestId: active.request_id,
    candidateId: active.candidate_id,
    identityConfirmationId: active.identity_confirmation_id,
    decision: "confirm",
    candidate: active.candidate
  }});
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active,
    notes: [{
      request_id: active.request_id,
      candidate_id: active.candidate_id,
      identity_confirmation_id: active.identity_confirmation_id,
      evidence_id: "manual-evidence-1",
      claim: "Visitor says a booking link was visible on the page.",
      source_url: "https://example.com/booking",
      evidence_type: "visitor_observed",
      classification: "SELF-REPORTED",
      assertion_basis: "visitor_direct_observation",
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "manual-finding-manual-evidence-1",
      supporting_evidence_ids: [],
      context: "The visitor opened the supplied page manually.",
      provenance: "visitor_entered",
      independently_verified: false
    }]
  }});
  assert.equal(elements["local-report-panel"].hidden, false);
  elements["generate-local-report"].dispatch("click");
  const rendered = allText(elements["local-report-output"]);
  assert.match(rendered, /Evidence review for Example Studio/);
  assert.match(rendered, /VISITOR-ENTERED EVIDENCE/);
  assert.match(rendered, /SELF-REPORTED/);
  assert.match(rendered, /visitor reports personally observing/);
  assert.match(rendered, /Test a focused improvement/);
  assert.match(rendered, /Impact estimate: not estimated/);
  assert.match(rendered, /BOF did not search for, open, fetch or inspect/);
  assert.match(elements["local-report-status"].textContent, /generated in this browser session/);
});

test("refreshes and clears the report when the manual evidence changes or the page exits", () => {
  const { elements, window } = harness();
  const active = activeReview();
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active,
    notes: [{
      request_id: active.request_id, candidate_id: active.candidate_id,
      identity_confirmation_id: active.identity_confirmation_id,
      evidence_id: "manual-evidence-1", claim: "A public page may exist.",
      source_url: "https://example.com", classification: "UNVERIFIED",
      assertion_basis: "unverified", supporting_evidence_ids: [],
      category: "discoverability", assessment: "validation_needed",
      finding_id: "discovery", provenance: "visitor_entered", independently_verified: false
    }]
  }});
  elements["generate-local-report"].dispatch("click");
  assert.ok(elements["local-report-output"].children.length > 0);
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: { active, notes: [] } });
  assert.equal(elements["local-report-panel"].hidden, true);
  assert.equal(elements["local-report-output"].children.length, 0);
  window.dispatchEvent({ type: "pagehide" });
  assert.equal(elements["local-report-panel"].hidden, true);
});

test("uses safe text rendering and contains no network or persistence APIs", () => {
  assert.doesNotMatch(source, /innerHTML|outerHTML|\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.cookie/);
});
