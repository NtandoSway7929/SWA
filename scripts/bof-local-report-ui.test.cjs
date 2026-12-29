"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const test = require("node:test");
const generator = require("../business-opportunity-finder/bof-report-generator.js");
const source = fs.readFileSync(require.resolve("../business-opportunity-finder/bof-local-report-ui.js"), "utf8");
const reportStyles = fs.readFileSync(require.resolve("../business-opportunity-finder/business-opportunity-finder.css"), "utf8");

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
    this.download = "";
    this.clicked = false;
    this.removed = false;
  }
  click() { this.clicked = true; }
  remove() { this.removed = true; }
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
  const ids = [
    "local-report-panel", "generate-local-report", "local-report-status",
    "local-report-output", "report-export-actions", "print-local-report",
    "download-local-report"
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  elements["local-report-panel"].hidden = true;
  elements["report-export-actions"].hidden = true;
  const listeners = {};
  const createdElements = [];
  const body = new Element("body");
  let printCalls = 0;
  let downloadedBlob = null;
  let createdObjectUrl = "";
  let revokedObjectUrl = "";
  const URLMock = function (...args) { return new URL(...args); };
  URLMock.createObjectURL = blob => {
    downloadedBlob = blob;
    createdObjectUrl = "blob:local-report-test";
    return createdObjectUrl;
  };
  URLMock.revokeObjectURL = url => { revokedObjectUrl = url; };
  const window = {
    BOFReportGenerator: generator,
    addEventListener(type, callback) { (listeners[type] ||= []).push(callback); },
    dispatchEvent(event) { for (const callback of listeners[event.type] || []) callback(event); },
    print() { printCalls += 1; },
    setTimeout(callback) { callback(); return 1; }
  };
  const document = {
    body,
    getElementById: id => elements[id] || null,
    createElement: tag => {
      const created = new Element(tag);
      createdElements.push(created);
      return created;
    }
  };
  vm.runInNewContext(source, {
    window, document, CustomEvent, URL: URLMock, Blob, Date
  }, { filename: "bof-local-report-ui.js" });
  return {
    elements, window, document, createdElements,
    get printCalls() { return printCalls; },
    get downloadedBlob() { return downloadedBlob; },
    get createdObjectUrl() { return createdObjectUrl; },
    get revokedObjectUrl() { return revokedObjectUrl; }
  };
}

function activeReview() {
  return {
    request_id: "local-review-1",
    candidate_id: "candidate-1",
    identity_confirmation_id: "confirmation-1",
    candidate: {
      request_id: "local-review-1",
      candidate_id: "candidate-1",
      source_class: "user_supplied",
      source_provider: "visitor-submitted",
      source_url: "https://example.com/selected-business",
      display_name: "Example Studio",
      location_label: "Matsulu",
      supporting_signals: [],
      retrieval_status: "not_attempted",
      candidate_state: "confirmed_by_user"
    }
  };
}

function confirmReview(window, active) {
  window.dispatchEvent({ type: "bof:candidate-decision", detail: {
    requestId: active.request_id,
    candidateId: active.candidate_id,
    identityConfirmationId: active.identity_confirmation_id,
    decision: "confirm",
    candidate: active.candidate
  }});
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
      finding_id: "manual-group-booking-journey-test",
      finding_label: "Booking journey",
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
  assert.match(rendered, /Selected candidate reference/);
  assert.match(rendered, /Candidate source reference; not independently inspected or verified by BOF/);
  assert.match(rendered, /https:\/\/example.com\/selected-business/);
  assert.match(rendered, /VISITOR-ENTERED EVIDENCE/);
  assert.match(rendered, /SELF-REPORTED/);
  assert.match(rendered, /Reviewer grouping label: Booking journey/);
  assert.match(rendered, /Recommendation evidence IDs: manual-evidence-1/);
  assert.match(rendered, /Evidence source reference \(visitor-entered; not independently checked\)/);
  assert.match(rendered, /visitor reports personally observing/);
  assert.match(rendered, /Test a focused improvement/);
  assert.match(rendered, /Impact estimate: not estimated/);
  assert.match(rendered, /BOF did not search for, open, fetch or inspect/);
  assert.match(elements["local-report-status"].textContent, /generated in this browser session/);
});

test("refreshes and clears the report when the manual evidence changes or the page exits", () => {
  const { elements, window } = harness();
  const active = activeReview();
  confirmReview(window, active);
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


test("export controls appear only after report generation and print uses the browser dialog", () => {
  const harnessState = harness();
  const { elements, window } = harnessState;
  const active = activeReview();
  confirmReview(window, active);
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active,
    notes: [{
      request_id: active.request_id, candidate_id: active.candidate_id,
      identity_confirmation_id: active.identity_confirmation_id,
      evidence_id: "manual-evidence-1",
      claim: "Visitor-reported statement about a booking link.",
      source_url: "https://example.com/booking",
      classification: "SELF-REPORTED",
      assertion_basis: "visitor_direct_observation",
      provenance: "visitor_entered",
      supporting_evidence_ids: [],
      category: "conversion",
      assessment: "opportunity_signal",
      finding_id: "booking-link",
      context: "",
      independently_verified: false
    }]
  }});
  assert.equal(elements["report-export-actions"].hidden, true);
  elements["generate-local-report"].dispatch("click");
  assert.equal(elements["report-export-actions"].hidden, false);
  elements["print-local-report"].dispatch("click");
  assert.equal(harnessState.printCalls, 1);
  assert.match(elements["local-report-status"].textContent, /generated in this browser session/);
});

test("downloads a structured JSON envelope locally without transmitting report data", async () => {
  const h = harness();
  const { elements, window } = h;
  const active = activeReview();
  active.candidate.display_name = "Example Studio / Ltd";
  confirmReview(window, active);
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active,
    notes: [{
      request_id: active.request_id, candidate_id: active.candidate_id,
      identity_confirmation_id: active.identity_confirmation_id,
      evidence_id: "manual-evidence-1",
      claim: "Visitor says a contact route was visible.",
      source_url: "https://example.com/contact",
      classification: "SELF-REPORTED",
      assertion_basis: "visitor_direct_observation",
      provenance: "visitor_entered",
      supporting_evidence_ids: [],
      category: "conversion",
      assessment: "context",
      finding_id: "contact",
      context: "Visitor-entered note.",
      independently_verified: false
    }]
  }});
  elements["generate-local-report"].dispatch("click");
  elements["download-local-report"].dispatch("click");

  assert.ok(h.downloadedBlob);
  assert.equal(h.downloadedBlob.type, "application/json;charset=utf-8");
  assert.equal(h.createdObjectUrl, "blob:local-report-test");
  assert.equal(h.revokedObjectUrl, h.createdObjectUrl);
  const anchor = h.createdElements.find(item => item.tagName === "a" && item.download);
  assert.ok(anchor);
  assert.equal(anchor.clicked, true);
  assert.equal(anchor.removed, true);
  assert.ok(anchor.download.startsWith("swayphics-bof-example-studio-ltd-"));
  assert.ok(anchor.download.endsWith(".json"));
  const datePart = anchor.download.slice("swayphics-bof-example-studio-ltd-".length, -5);
  assert.equal(datePart.length, 10);
  assert.equal(datePart[4], "-");
  assert.equal(datePart[7], "-");

  const payload = JSON.parse(await h.downloadedBlob.text());
  assert.equal(payload.export_format, "swayphics-bof-report");
  assert.equal(payload.export_version, "1.2.0");
  assert.equal(payload.report.schema_version, "1.2.0");
  assert.equal(payload.subject.identity_status, "visitor_selected_not_independently_verified");
  assert.equal(payload.subject.display_name, "Example Studio / Ltd");
  assert.equal(payload.subject.candidate_reference.source_class, "user_supplied");
  assert.equal(payload.subject.candidate_reference.source_provider, "visitor-submitted");
  assert.equal(payload.subject.candidate_reference.source_url, "https://example.com/selected-business");
  assert.equal(payload.subject.candidate_reference.verification_status, "not_independently_verified");
  assert.equal(payload.report.request_id, active.request_id);
  assert.equal(payload.report.candidate_id, active.candidate_id);
  assert.equal(payload.report.identity_confirmation_id, active.identity_confirmation_id);
  assert.equal(payload.report.provider_execution_enabled, false);
  assert.equal(payload.report.retrieval_execution_enabled, false);
  assert.equal(payload.report.findings[0].evidence[0].classification, "SELF-REPORTED");
  assert.equal(payload.report.findings[0].evidence[0].context, "Visitor-entered note.");
  assert.equal(payload.report.findings[0].evidence[0].provenance, "visitor_entered");
  assert.equal(payload.report.findings[0].evidence[0].source_url, "https://example.com/contact");
  assert.notEqual(payload.subject.candidate_reference.source_url, payload.report.findings[0].evidence[0].source_url);
  assert.match(payload.export_notice.join(" "), /does not transmit the report to Swayphics/);
  assert.equal(h.printCalls, 0);
});

test("clearing or replacing evidence removes the generated report and export availability", () => {
  const { elements, window } = harness();
  const active = activeReview();
  confirmReview(window, active);
  const note = {
    request_id: active.request_id, candidate_id: active.candidate_id,
    identity_confirmation_id: active.identity_confirmation_id,
    evidence_id: "manual-evidence-1", claim: "Visitor report.",
    source_url: "https://example.com", classification: "UNVERIFIED",
    assertion_basis: "unverified", provenance: "visitor_entered",
    supporting_evidence_ids: [], category: "discoverability",
    assessment: "validation_needed", finding_id: "discovery",
    independently_verified: false
  };
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: { active, notes: [note] } });
  elements["generate-local-report"].dispatch("click");
  assert.equal(elements["report-export-actions"].hidden, false);
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: { active, notes: [] } });
  assert.equal(elements["report-export-actions"].hidden, true);
  assert.equal(elements["local-report-output"].children.length, 0);
});




test("ignores stale evidence updates after rejection and candidate replacement", () => {
  const { elements, window } = harness();
  const first = activeReview();
  const staleNote = {
    request_id: first.request_id,
    candidate_id: first.candidate_id,
    identity_confirmation_id: first.identity_confirmation_id,
    evidence_id: "old-evidence",
    claim: "Evidence from the previous candidate.",
    source_url: "https://example.com/old-evidence",
    classification: "UNVERIFIED",
    assertion_basis: "unverified",
    supporting_evidence_ids: [],
    category: "discoverability",
    assessment: "validation_needed",
    finding_id: "old-finding",
    provenance: "visitor_entered",
    independently_verified: false
  };

  confirmReview(window, first);
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active: first, notes: [staleNote]
  }});
  assert.equal(elements["local-report-panel"].hidden, false);

  window.dispatchEvent({ type: "bof:candidate-decision", detail: {
    requestId: first.request_id,
    candidateId: first.candidate_id,
    decision: "reject",
    candidate: { ...first.candidate, candidate_state: "rejected_by_user" }
  }});
  assert.equal(elements["local-report-panel"].hidden, true);
  assert.equal(elements["generate-local-report"].disabled, true);

  // A late event from the rejected review must not revive its notes or export.
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active: first, notes: [staleNote]
  }});
  assert.equal(elements["local-report-panel"].hidden, true);
  assert.equal(elements["local-report-output"].children.length, 0);
  assert.equal(elements["report-export-actions"].hidden, true);

  const replacement = activeReview();
  replacement.request_id = "local-review-2";
  replacement.candidate_id = "candidate-2";
  replacement.identity_confirmation_id = "confirmation-2";
  replacement.candidate.request_id = replacement.request_id;
  replacement.candidate.candidate_id = replacement.candidate_id;
  replacement.candidate.source_url = "https://example.com/replacement";
  replacement.candidate.display_name = "Replacement Studio";
  confirmReview(window, replacement);

  // An event from the old review must not overwrite or activate the replacement.
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active: first, notes: [staleNote]
  }});
  assert.equal(elements["local-report-panel"].hidden, true);
  assert.equal(elements["generate-local-report"].disabled, true);

  const replacementNote = {
    ...staleNote,
    request_id: replacement.request_id,
    candidate_id: replacement.candidate_id,
    identity_confirmation_id: replacement.identity_confirmation_id,
    evidence_id: "replacement-evidence",
    claim: "Evidence entered for the replacement candidate."
  };
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active: replacement, notes: [replacementNote]
  }});
  assert.equal(elements["local-report-panel"].hidden, false);
  elements["generate-local-report"].dispatch("click");
  assert.match(allText(elements["local-report-output"]), /Evidence review for Replacement Studio/);
});

test("clears the previous report and export when a new candidate review starts", () => {
  const { elements, window } = harness();
  const previous = activeReview();
  confirmReview(window, previous);
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active: previous,
    notes: [{
      request_id: previous.request_id,
      candidate_id: previous.candidate_id,
      identity_confirmation_id: previous.identity_confirmation_id,
      evidence_id: "previous-review-evidence",
      claim: "Evidence from the previous review.",
      source_url: "https://example.com/previous",
      classification: "UNVERIFIED",
      assertion_basis: "unverified",
      supporting_evidence_ids: [],
      category: "discoverability",
      assessment: "validation_needed",
      finding_id: "previous-review-finding",
      provenance: "visitor_entered",
      independently_verified: false
    }]
  }});
  elements["generate-local-report"].dispatch("click");
  assert.equal(elements["report-export-actions"].hidden, false);

  window.dispatchEvent({ type: "bof:local-review-reset" });
  assert.equal(elements["local-report-panel"].hidden, true);
  assert.equal(elements["local-report-output"].children.length, 0);
  assert.equal(elements["report-export-actions"].hidden, true);
  assert.equal(elements["generate-local-report"].disabled, true);

  const next = activeReview();
  next.request_id = "local-review-2";
  next.candidate_id = "candidate-2";
  next.identity_confirmation_id = "confirmation-2";
  next.candidate.request_id = next.request_id;
  next.candidate.candidate_id = next.candidate_id;
  next.candidate.display_name = "Next Review Studio";
  confirmReview(window, next);

  // A previous report's late evidence update cannot become the next report.
  window.dispatchEvent({ type: "bof:manual-evidence-updated", detail: {
    active: previous,
    notes: [{
      request_id: previous.request_id,
      candidate_id: previous.candidate_id,
      identity_confirmation_id: previous.identity_confirmation_id,
      evidence_id: "previous-review-evidence",
      claim: "Evidence from the previous review.",
      source_url: "https://example.com/previous",
      classification: "UNVERIFIED",
      assertion_basis: "unverified",
      supporting_evidence_ids: [],
      category: "discoverability",
      assessment: "validation_needed",
      finding_id: "previous-review-finding",
      provenance: "visitor_entered",
      independently_verified: false
    }]
  }});
  assert.equal(elements["local-report-panel"].hidden, true);
  assert.equal(elements["local-report-output"].children.length, 0);
  assert.equal(elements["report-export-actions"].hidden, true);
});

test("print stylesheet outputs only the generated report on A4 pages", () => {
  assert.ok(reportStyles.includes("@page"));
  assert.ok(reportStyles.includes("size: A4;"));
  assert.ok(reportStyles.includes("@media print"));
  assert.ok(reportStyles.includes("visibility: hidden !important"));
  assert.ok(reportStyles.includes("#local-report-panel,"));
  assert.ok(reportStyles.includes("visibility: visible !important"));
  assert.ok(reportStyles.includes("report-export-actions"));
});
