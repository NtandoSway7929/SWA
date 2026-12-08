"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = fs.readFileSync(
  path.resolve(__dirname, "..", "admin-dashboard", "admin-workspace.js"),
  "utf8"
);
const dashboardHtml = fs.readFileSync(
  path.resolve(__dirname, "..", "admin-dashboard", "index.html"),
  "utf8"
);

test("Leads navigation diagnostics are disabled unless explicitly enabled in this tab", () => {
  const start = source.indexOf("function swayphicsLeadsDiagnostic(eventName, details)");
  const end = source.indexOf("function renderView(forceInnerMeRender)", start);
  assert.ok(start >= 0 && end > start, "diagnostic helper must exist before renderView");
  const helper = source.slice(start, end);
  assert.match(helper, /window\.sessionStorage\.getItem\("swayphics_debug_leads_navigation"\) !== "1"/);
  assert.match(helper, /console\.info\("\[Swayphics Leads Diagnostic\]"/);
  assert.match(helper, /catch \(error\)/);
  assert.doesNotMatch(helper, /fetch\(|XMLHttpRequest|supabase|sendBeacon/);
});

test("diagnostic events distinguish navigation, render start, completion and errors", () => {
  for (const eventName of ["navigation-click", "render-start", "render-complete", "render-error"]) {
    assert.ok(
      source.includes('swayphicsLeadsDiagnostic("' + eventName + '"'),
      "missing diagnostic event: " + eventName
    );
  }
  assert.match(source, /requestedView: view/);
  assert.match(source, /leadCount: Array\.isArray\(state\.leads\) \? state\.leads\.length : null/);
  assert.match(source, /leadCardCount: main\.querySelectorAll/);
  assert.match(source, /hasLeadSearch: Boolean\(main\.querySelector/);
  assert.match(source, /errorName: error && error\.name/);
  assert.match(source, /errorMessage: error && error\.message/);
});

test("diagnostic payloads do not include lead names, contact fields or record identifiers", () => {
  const payloads = Array.from(
    source.matchAll(/swayphicsLeadsDiagnostic\("([^"]+)", \{([\s\S]*?)\n\s*\}\);/g)
  );
  assert.deepEqual(
    payloads.map((match) => match[1]).sort(),
    ["navigation-click", "render-complete", "render-error", "render-start"].sort(),
    "all four diagnostic payloads must be present"
  );
  const diagnosticPayloads = payloads.map((match) => match[2]).join("\n");
  for (const field of [
    "business_name", "contact_name", "email", "phone", "lead.id", "leadId", "contact_person"
  ]) {
    assert.ok(!diagnosticPayloads.includes(field), "diagnostics must not log " + field);
  }
});

test("dashboard loads the diagnostic-enabled workspace script with a fresh cache key", () => {
  assert.ok(
    dashboardHtml.includes("admin-workspace.js?v=20261209-website-service-catalogue-1&request-timeout=20261203-abort-signal-1&paystack-refund=20261119-1&cookie-analytics=20261109-1&portal-link-reliability=20261119-1&tender-mail=20261126-branded-composer-1&paystack-default-all-invoices=20261119-1&leads-nav-diagnostic=20261204-1"),
    "the dashboard must request the cache-busted diagnostic-enabled workspace script"
  );
});
