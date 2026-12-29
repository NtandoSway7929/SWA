"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const core = require("../business-opportunity-finder/bof-discovery-core.js");

const root = path.join(__dirname, "..");
const controller = fs.readFileSync(path.join(root, "business-opportunity-finder/business-opportunity-finder.js"), "utf8");

class Element {
  constructor(id = "") {
    this.id = id;
    this.value = "";
    this.hidden = false;
    this.disabled = false;
    this.className = "";
    this.children = [];
    this.listeners = {};
    this.attributes = {};
    this._text = "";
  }
  set textContent(value) {
    this._text = String(value ?? "");
    this.children = [];
  }
  get textContent() {
    return this._text + this.children.map((child) => child.textContent).join("");
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this._text = ""; this.children = [...items]; }
  addEventListener(type, callback) {
    (this.listeners[type] ||= []).push(callback);
  }
  click() {
    if (this.disabled) return;
    for (const callback of this.listeners.click || []) callback({ target: this });
  }
  focus() { this.focused = true; }
}

function createHarness() {
  const ids = [
    "business-identifier", "business-location", "preview-discovery",
    "clear-discovery", "discovery-status", "candidate-panel",
    "candidate-name", "candidate-url", "add-candidate",
    "candidate-status", "candidate-list", "reset-candidate-decisions"
  ];
  const elements = Object.fromEntries(ids.map((id) => [id, new Element(id)]));
  const document = {
    getElementById: (id) => elements[id] || null,
    createElement: () => new Element()
  };
  const eventListeners = {};
  const window = {
    BOFDiscoveryCore: core,
    addEventListener: (type, callback) => { (eventListeners[type] ||= []).push(callback); },
    dispatchEvent: (event) => { for (const callback of eventListeners[event.type] || []) callback(event); }
  };
  class CustomEvent {
    constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
  }
  const context = { document, window, CustomEvent, Date, URL, console };
  vm.runInNewContext(controller, context, { filename: "business-opportunity-finder.js" });
  return { elements, context, window };
}

test("synthetic visitor can preview, add and confirm a candidate entirely in memory", () => {
  const { elements, context } = createHarness();
  elements["business-identifier"].value = "Synthetic Example Cafe";
  elements["business-location"].value = "Johannesburg";
  elements["preview-discovery"].click();

  assert.match(elements["discovery-status"].textContent, /No search or public-source inspection has taken place/);
  assert.equal(elements["candidate-panel"].hidden, false);
  assert.equal(elements["candidate-name"].focused, true);

  elements["candidate-name"].value = "Synthetic Example Cafe";
  elements["candidate-url"].value = "https://example.com";
  elements["add-candidate"].click();

  assert.equal(elements["candidate-list"].children.length, 1);
  assert.match(elements["candidate-list"].textContent, /Synthetic Example Cafe/);
  assert.match(elements["candidate-list"].textContent, /Open supplied public page/);
  assert.match(elements["candidate-list"].textContent, /Awaiting your decision/);

  const card = elements["candidate-list"].children[0];
  const actions = card.children.find((child) => child.className === "candidate-actions");
  assert.ok(actions);
  assert.equal(actions.children.length, 2);
  const staleConfirmButton = actions.children[0];
  staleConfirmButton.click();

  assert.match(elements["candidate-list"].textContent, /Selected by you/);
  assert.match(elements["candidate-status"].textContent, /not proof of ownership/i);
  assert.match(elements["candidate-status"].textContent, /No website was fetched/);
  staleConfirmButton.click();
  assert.match(elements["candidate-status"].textContent, /Decision unavailable/);
  assert.match(elements["candidate-list"].textContent, /Selected by you/);
  assert.equal(context.fetch, undefined);
  assert.equal(context.localStorage, undefined);
  assert.equal(context.sessionStorage, undefined);
});

test("synthetic visitor can reject a candidate and cannot decide it twice", () => {
  const { elements } = createHarness();
  elements["business-identifier"].value = "Synthetic Example Studio";
  elements["business-location"].value = "Matsulu";
  elements["preview-discovery"].click();
  elements["candidate-name"].value = "Synthetic Example Studio";
  elements["candidate-url"].value = "https://example.org";
  elements["add-candidate"].click();

  const card = elements["candidate-list"].children[0];
  const actions = card.children.find((child) => child.className === "candidate-actions");
  actions.children[1].click();

  assert.match(elements["candidate-list"].textContent, /Rejected by you/);
  assert.match(elements["candidate-status"].textContent, /excluded from this local review/);
  const updatedCard = elements["candidate-list"].children[0];
  const updatedActions = updatedCard.children.find((child) => child.className === "candidate-actions");
  assert.equal(updatedActions.children.length, 0);
});

test("adding a candidate invalidates earlier identity decisions", () => {
  const { elements } = createHarness();
  elements["business-identifier"].value = "Synthetic Example";
  elements["business-location"].value = "Matsulu";
  elements["preview-discovery"].click();

  elements["candidate-name"].value = "First Candidate";
  elements["candidate-url"].value = "https://example.com";
  elements["add-candidate"].click();
  const firstCard = elements["candidate-list"].children[0];
  firstCard.children.find((child) => child.className === "candidate-actions").children[0].click();
  assert.match(elements["candidate-list"].textContent, /Selected by you/);

  elements["candidate-name"].value = "Second Candidate";
  elements["candidate-url"].value = "https://example.org";
  elements["add-candidate"].click();
  assert.match(elements["candidate-status"].textContent, /Earlier identity decisions were cleared/);
  assert.match(elements["candidate-list"].textContent, /Awaiting your decision/);
  assert.doesNotMatch(elements["candidate-list"].textContent, /Selected by you/);
});

test("a confirmed candidate locks other decisions until the visitor explicitly reopens the review", () => {
  const { elements, window } = createHarness();
  const decisionEvents = [];
  window.addEventListener("bof:candidate-decision", event => decisionEvents.push(event.detail));

  elements["business-identifier"].value = "Synthetic Example";
  elements["business-location"].value = "Matsulu";
  elements["preview-discovery"].click();

  elements["candidate-name"].value = "First Candidate";
  elements["candidate-url"].value = "https://example.com";
  elements["add-candidate"].click();
  elements["candidate-name"].value = "Second Candidate";
  elements["candidate-url"].value = "https://example.org";
  elements["add-candidate"].click();

  const firstCard = elements["candidate-list"].children[0];
  const secondCard = elements["candidate-list"].children[1];
  const firstActions = firstCard.children.find(child => child.className === "candidate-actions");
  const secondActions = secondCard.children.find(child => child.className === "candidate-actions");
  const staleSecondReject = secondActions.children[1];

  firstActions.children[0].click();
  assert.equal(decisionEvents.length, 1);
  assert.equal(decisionEvents[0].decision, "confirm");
  assert.equal(elements["reset-candidate-decisions"].hidden, false);
  assert.match(elements["candidate-list"].children[0].textContent, /Selected by you/);
  assert.match(elements["candidate-list"].children[1].textContent, /Another candidate is already selected/);
  assert.equal(elements["candidate-list"].children[1].children.find(child => child.className === "candidate-actions").children.length, 0);

  // A previously rendered button cannot bypass the single-selection rule.
  staleSecondReject.click();
  assert.equal(decisionEvents.length, 1);
  assert.match(elements["candidate-status"].textContent, /already selected/);

  // The explicit reset clears the active confirmation and reopens both candidates.
  elements["reset-candidate-decisions"].click();
  assert.equal(elements["reset-candidate-decisions"].hidden, true);
  assert.match(elements["candidate-status"].textContent, /available for a fresh decision/);
  assert.match(elements["candidate-list"].children[0].textContent, /Awaiting your decision/);
  assert.match(elements["candidate-list"].children[1].textContent, /Awaiting your decision/);
  assert.equal(elements["candidate-list"].children[1].children.find(child => child.className === "candidate-actions").children.length, 2);
});

test("a rejected candidate can be reconsidered through an explicit reset without adding a fake candidate", () => {
  const { elements } = createHarness();
  elements["business-identifier"].value = "Synthetic Example";
  elements["business-location"].value = "Matsulu";
  elements["preview-discovery"].click();

  elements["candidate-name"].value = "Previously Rejected";
  elements["candidate-url"].value = "https://example.net";
  elements["add-candidate"].click();
  const firstCard = elements["candidate-list"].children[0];
  firstCard.children.find(child => child.className === "candidate-actions").children[1].click();
  assert.match(elements["candidate-list"].textContent, /Rejected by you/);
  assert.equal(elements["reset-candidate-decisions"].hidden, false);

  elements["reset-candidate-decisions"].click();
  assert.match(elements["candidate-status"].textContent, /available for a fresh decision/);
  assert.match(elements["candidate-list"].children[0].textContent, /Awaiting your decision/);
  const reconsidered = elements["candidate-list"].children[0].children
    .find(child => child.className === "candidate-actions");
  assert.equal(reconsidered.children.length, 2);
  reconsidered.children[0].click();
  assert.match(elements["candidate-list"].children[0].textContent, /Selected by you/);
});

test("local candidate review stops at twenty candidates instead of hiding extras", () => {
  const { elements } = createHarness();
  elements["business-identifier"].value = "Synthetic Example Business";
  elements["business-location"].value = "Johannesburg";
  elements["preview-discovery"].click();

  for (let index = 0; index < 20; index += 1) {
    elements["candidate-name"].value = "Candidate " + index;
    elements["candidate-url"].value = "https://example.com/candidate-" + index;
    elements["add-candidate"].click();
  }
  assert.equal(elements["candidate-list"].children.length, 20);

  elements["candidate-name"].value = "Candidate 21";
  elements["candidate-url"].value = "https://example.com/candidate-21";
  elements["add-candidate"].click();

  assert.equal(elements["candidate-list"].children.length, 20);
  assert.match(elements["candidate-status"].textContent, /maximum of 20 candidates/i);
  assert.doesNotMatch(elements["candidate-list"].textContent, /Candidate 21/);
});

test("clear removes the synthetic visitor's entire local review state", () => {
  const { elements } = createHarness();
  elements["business-identifier"].value = "Synthetic Example";
  elements["business-location"].value = "Durban";
  elements["preview-discovery"].click();
  elements["candidate-name"].value = "Synthetic Example";
  elements["candidate-url"].value = "https://example.net";
  elements["add-candidate"].click();

  elements["clear-discovery"].click();
  assert.equal(elements["business-identifier"].value, "");
  assert.equal(elements["business-location"].value, "");
  assert.equal(elements["candidate-list"].children.length, 0);
  assert.equal(elements["candidate-panel"].hidden, true);
  assert.equal(elements["discovery-status"].hidden, true);
  assert.equal(elements["candidate-status"].hidden, true);
  assert.equal(elements["business-identifier"].focused, true);
});

test("controller remains free of network and browser persistence APIs", () => {
  assert.doesNotMatch(controller, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(controller, /innerHTML/);
});
