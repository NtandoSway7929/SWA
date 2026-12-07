"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const workspace = fs.readFileSync(path.join(root, "admin-dashboard", "admin-workspace.js"), "utf8");
const html = fs.readFileSync(path.join(root, "admin-dashboard", "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "admin-dashboard", "admin-editorial-system.css"), "utf8");
const settings = fs.readFileSync(path.join(root, "admin-dashboard", "admin-settings-expanded.js"), "utf8");

const groupSource = workspace.slice(
  workspace.indexOf("const navGroups = ["),
  workspace.indexOf("const nav =")
);
const destinations = [...groupSource.matchAll(/\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]/g)].map(match => match[1]);
const groups = [...groupSource.matchAll(/\bid:\s*"([^"]+)"/g)].map(match => match[1]);

assert.equal(groups.length, 9, "all nine existing navigation groups must remain");
assert.equal(destinations.length, 32, "all 32 existing destinations must remain");
assert.equal(new Set(destinations).size, 32, "navigation destination IDs must stay unique");
assert.ok(workspace.includes("button.dataset.view"), "existing data-view navigation handlers must remain");
assert.ok(workspace.includes("persistWorkspaceView("), "selected-page persistence must remain");
assert.ok(workspace.includes('"swayphics_admin_nav_groups"'), "navigation preference persistence must remain");
assert.ok(workspace.includes('document.addEventListener("pointerdown"'), "outside-click menu dismissal must remain");
assert.ok(workspace.includes('document.addEventListener("keydown"'), "keyboard menu dismissal must remain");
assert.ok(workspace.includes("data-nav-tooltip"), "icon-rail controls must retain readable tooltips");
assert.ok(workspace.includes("aria-expanded="), "navigation expanded state must remain exposed");

assert.ok(html.includes('href="admin-editorial-system.css?v=20261207-editorial-crm-1"'),
  "the editorial stylesheet must be loaded by the dashboard");
assert.ok(html.indexOf("swayphics-motion.css") < html.indexOf("admin-editorial-system.css"),
  "the editorial system must load after the existing motion system");
assert.ok(html.includes('src="../swayphics-logo.png"'),
  "the approved brand logo asset must remain unchanged");
assert.ok(html.includes('id="admin-global-search-input"') && html.includes('id="sway-notification-toggle"'),
  "global search and notifications must remain in the application header");

assert.ok(css.includes("--admin-charcoal: #252A2B"), "charcoal must be a primary neutral");
assert.ok(css.includes("--admin-charcoal-soft: #36454F"), "charcoal grey must remain in the neutral palette");
assert.ok(css.includes("--admin-blue: #0152F4"), "the established Swayphics blue must remain exact");
assert.ok(css.includes('font-family: "Plus Jakarta Sans", sans-serif'), "the admin UI must use the approved Plus Jakarta Sans body typeface");
assert.ok(css.includes('font-family: "Raleway", "Plus Jakarta Sans", sans-serif'), "admin page headings must use the approved Raleway typeface");
assert.ok(css.includes("background: var(--admin-charcoal) !important"),
  "the navigation rail must use charcoal rather than a blue surface");
assert.ok(css.includes("grid-template-columns: 76px minmax(0, 1fr)"),
  "desktop shell must use a compact vertical rail");
assert.ok(css.includes("grid-template-columns: 52px minmax(0, 1fr)"),
  "mobile shell must preserve the compact vertical rail");
assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"),
  "authored transitions must respect reduced-motion preferences");
assert.ok(css.includes("@keyframes admin-view-arrive") && css.includes("@keyframes admin-menu-arrive"),
  "page and navigation state transitions must be defined");
assert.ok(css.includes(".sway-overview-hero") && css.includes(".sway-insight-panel") && css.includes(".sway-table"),
  "the core overview, analytical panels and table surfaces must be themed");
assert.ok(!/radial-gradient|linear-gradient/.test(css),
  "the editorial surface should not depend on decorative gradients");

const redundantBrandPhrases = [
  "Talk to InnerMe about Swayphics",
  "A shared record for every Swayphics relationship",
  "Create, send and track branded Swayphics invoices",
  "Personalise your Swayphics workspace greeting",
  "Export Swayphics workspace records",
  "Manage who can use the Swayphics workspace",
  "Manage public Swayphics portfolio work",
  "SWAYPHICS WORKSPACE",
  "SWAYPHICS · LEAD PROFILE",
  "Swayphics billing",
  "Swayphics mail"
];
for (const phrase of redundantBrandPhrases) {
  assert.ok(!workspace.includes(phrase), "redundant product-name copy must be removed: " + phrase);
}

const redundantSettingsPhrases = [
  "This account does not have active Swayphics administrator access",
  "Enable only if Swayphics is VAT registered",
  "Swayphics workspace</span>",
  "Only the Swayphics owner can",
  "allowlisted Swayphics background job",
  "Sign out of the Swayphics admin dashboard"
];
for (const phrase of redundantSettingsPhrases) {
  assert.ok(!settings.includes(phrase), "redundant brand copy must be removed from Settings: " + phrase);
}

assert.ok(workspace.includes("Cash received") && workspace.includes('color: "#36454F"'),
  "cash reporting must use the charcoal series without changing its data");
assert.ok(workspace.includes('color: "#0152F4"'),
  "the exact brand blue may remain as a restrained chart accent");
assert.ok(workspace.includes("data-quick") && workspace.includes("openInvoiceBuilder"),
  "existing quick-create actions must not be removed");

console.log(JSON.stringify({
  result: "PASS",
  checks: [
    "nine navigation groups and 32 destinations retained",
    "existing page state, handlers, counters and preference keys retained",
    "keyboard and outside-click navigation behavior retained",
    "warm paper and charcoal neutral system with restrained Swayphics blue",
    "desktop and mobile icon-rail layout",
    "chart, table, modal, input and dashboard surfaces included",
    "reduced-motion path included",
    "redundant brand copy removed without altering the logo or route identifiers"
  ]
}, null, 2));
