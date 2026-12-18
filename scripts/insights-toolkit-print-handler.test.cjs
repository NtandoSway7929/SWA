"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const pages = [
  {
    file: "insights/executive-toolkit/cash-flow-forecast-template/index.html",
    buttonId: "cashflow-print-button"
  },
  {
    file: "insights/executive-toolkit/customer-enquiry-framework/index.html",
    buttonId: "enquiry-print-button"
  },
  {
    file: "insights/executive-toolkit/pricing-profitability-review/index.html",
    buttonId: "pricing-print-button"
  },
  {
    file: "insights/executive-toolkit/website-launch-checklist/index.html",
    buttonId: "website-checklist-print-button"
  }
];

for (const page of pages) {
  test(page.file + " preserves the print action without an inline event handler", () => {
    const source = fs.readFileSync(path.resolve(__dirname, "..", page.file), "utf8");

    assert.doesNotMatch(source, /\sonclick\s*=/i);
    assert.match(source, new RegExp("<button\\b[^>]*\\bid=\"" + page.buttonId + "\"[^>]*>Print or save as PDF</button>", "i"));
    assert.ok(source.includes("document.getElementById(\"" + page.buttonId + "\")"));
    assert.match(source, /addEventListener\(["']click["']/);
    assert.match(source, /window\.print\(\)/);
  });
}
