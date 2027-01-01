"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const manual = fs.readFileSync(path.join(root, "admin-dashboard", "admin-manual-payments.js"), "utf8");
const receipts = fs.readFileSync(path.join(root, "admin-dashboard", "payment-receipts.js"), "utf8");
const workspace = fs.readFileSync(path.join(root, "admin-dashboard", "admin-workspace.js"), "utf8");
const dashboard = fs.readFileSync(path.join(root, "admin-dashboard", "index.html"), "utf8");

test("manual payment recording is launched from Sales & Billing, not a floating shortcut", () => {
  assert.match(manual, /data-nav-menu="billing"/);
  assert.match(manual, /button\.dataset\.view = "manual-payment-record"/);
  assert.match(manual, /textContent = "Record payment"/);
  assert.match(manual, /stopImmediatePropagation\(\)/);
  assert.match(manual, /\.mp-launch\{display:none;/);
  assert.match(manual, /navObserver\.observe\(document\.body/);
});

test("payment receipt management is launched from Sales & Billing, not a floating shortcut", () => {
  assert.match(receipts, /data-nav-menu="billing"/);
  assert.match(receipts, /receiptsButton.dataset.view = "payment-receipts"/);
  assert.match(receipts, /textContent = "Payment receipts"/);
  assert.match(receipts, /stopImmediatePropagation\(\)/);
  assert.match(receipts, /\.pr-launch\{display:none;/);
  assert.match(receipts, /navObserver\.observe\(document\.body/);
  const billingNav = receipts.slice(
    receipts.indexOf("function addBillingNavigationItem()"),
    receipts.indexOf("    addBillingNavigationItem();", receipts.indexOf("function addBillingNavigationItem()"))
  );
  assert.match(billingNav, /textContent = "Payment receipts"/);
  assert.doesNotMatch(billingNav, /yoco-test-payment-cleanup|manual-test-eft-void|Test payment cleanup|Manual EFT test void/);
  assert.doesNotMatch(receipts, /event\.target\.closest\('\[data-view="(?:yoco-test-payment-cleanup|manual-test-eft-void)"\]'\)/);
});

test("the proposal workflow is clearly named inside Sales & Billing", () => {
  assert.match(workspace, /id: "billing",[\s\S]*?label: "Sales & Billing",[\s\S]*?\["quotes", "Proposals & Quotes"\]/);
});

test("dashboard refreshes payment module scripts after billing navigation changes", () => {
  assert.match(dashboard, /payment-receipts\.js\?v=20270101-sales-billing-cleanup-1/);
  assert.match(dashboard, /admin-manual-payments\.js\?v=20261127-sales-billing-nav-1/);
  assert.match(dashboard, /proposal-builder-deliverables=20270101-2-sales-billing/);
});
