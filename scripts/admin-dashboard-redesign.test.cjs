"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const workspacePath = path.join(root, "admin-dashboard", "admin-workspace.js");
const workspaceCssPath = path.join(root, "admin-dashboard", "admin-workspace.css");
const redesignCssPath = path.join(root, "admin-dashboard", "admin-dashboard-redesign.css");
const refinementCssPath = path.join(root, "admin-dashboard", "admin-experience-refinement.css");
const dashboardHtmlPath = path.join(root, "admin-dashboard", "index.html");
const settingsPath = path.join(root, "admin-dashboard", "admin-settings-expanded.js");
const budgetMigrationPath = path.join(root, "supabase", "migrations", "20261117170000_swayphics_budget_management.sql");

const workspace = fs.readFileSync(workspacePath, "utf8");
const workspaceCss = fs.readFileSync(workspaceCssPath, "utf8");
const redesignCss = fs.readFileSync(redesignCssPath, "utf8");
const refinementCss = fs.readFileSync(refinementCssPath, "utf8");
const dashboardHtml = fs.readFileSync(dashboardHtmlPath, "utf8");
const settings = fs.readFileSync(settingsPath, "utf8");
const budgetMigration = fs.readFileSync(budgetMigrationPath, "utf8");

function headingBlockIncludesPrimaryHeading(source) {
    const headingStart = source.indexOf("function heading(extraActions) {");
    const headingEnd = source.indexOf("function panel(", headingStart);
    if (headingStart < 0 || headingEnd < 0) return false;
    const block = source.slice(headingStart, headingEnd);
    return block.includes("<h1>") && !block.includes("<h2>");
}

function extractConstant(source, startMarker, endMarker, label) {
    const start = source.indexOf(startMarker);
    assert.ok(start >= 0, label + " start marker must exist");
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(end > start, label + " end marker must follow its start");
    return source.slice(start, end);
}

const navSource = extractConstant(
    workspace,
    "const navGroups = [",
    "const nav =",
    "navigation group source"
);

const groupMatches = [
    ...navSource.matchAll(
        /\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*icon:\s*"[^"]+",\s*items:\s*\[([\s\S]*?)\]\s*\}/g
    )
];

const expectedGroups = [
    ["overview", "Overview", ["overview", "insights", "reminders"]],
    ["crm", "Clients & Pipeline", ["appointments", "booking-email-health", "enquiries", "leads", "clients", "communications", "email", "documents", "followups"]],
    ["delivery", "Work & Portfolio", ["projects", "tasks", "portfolio"]],
    ["billing", "Sales & Billing", ["quotes", "invoices", "payments", "services", "invoice-settings"]],
    ["finance", "Finance", ["budget"]],
    ["website", "Website", ["content", "testimonials", "cookie-analytics"]],
    ["innerme", "InnerMe", ["swayphics-ai", "innerme-actions", "innerme-revenue", "innerme-intelligence", "innerme-provider-usage"]],
    ["admin", "Administration", ["activity", "portal-requests", "data-export", "team"]],
    ["settings", "Settings", ["settings"]]
];

assert.equal(groupMatches.length, expectedGroups.length, "all nine navigation groups must remain");
const actualViewIds = [];

groupMatches.forEach((match, index) => {
    const id = match[1];
    const label = match[2];
    const items = [
        ...match[3].matchAll(/\[\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\]/g)
    ].map(item => item[1]);

    assert.equal(id, expectedGroups[index][0], "group ID must remain stable at position " + index);
    assert.equal(label, expectedGroups[index][1], "group label must remain stable for " + id);
    assert.deepEqual(items, expectedGroups[index][2], "destination IDs must remain stable for " + id);
    actualViewIds.push(...items);
});

assert.equal(actualViewIds.length, 34, "all 34 current destinations must remain available");
assert.ok(
    navSource.match(/\{\s*id:\s*"settings",\s*label:\s*"Settings",\s*icon:\s*"settings"/),
    "the final Settings destination must declare its settings icon"
);
assert.ok(
    navSource.match(/\{\s*id:\s*"admin",\s*label:\s*"Administration",\s*icon:\s*"shield"/),
    "Administration must retain a distinct shield icon"
);
const navGroupIconRenderer = extractConstant(
    workspace,
    "function navGroupIcon(name) {",
    "\n    function token()",
    "navigation icon renderer"
);
assert.ok(
    navGroupIconRenderer.includes("shield:") &&
    navGroupIconRenderer.includes("settings:"),
    "both the Administration shield and Settings gear icons must resolve"
);
const settingsButtonRenderer = extractConstant(
    workspace,
    "function navButton(item) {",
    "\n    function setStandaloneManagerVisibility(",
    "Settings direct-navigation button renderer"
);
assert.ok(
    settingsButtonRenderer.includes('view === "settings"') &&
    settingsButtonRenderer.includes('navGroupIcon("settings")') &&
    settingsButtonRenderer.includes('class="sway-settings-direct-label"') &&
    settingsButtonRenderer.includes("aria-current"),
    "the standalone Settings tab must render its gear icon before its label"
);
assert.equal(new Set(actualViewIds).size, 34, "navigation destination IDs must be unique");

const renderShell = extractConstant(
    workspace,
    "function renderShell() {",
    "\n    function heading(",
    "workspace shell renderer"
);

assert.ok(
    renderShell.includes('<nav class="sway-workspace-sidebar sway-sidebar-nav"'),
    "the workspace must use a semantic, persistent sidebar navigation"
);
assert.ok(
    renderShell.includes('class="sway-workspace-sidebar-head"') &&
    renderShell.includes('class="sway-workspace-nav-scroll" role="group"'),
    "the sidebar must have a distinct header and independently scrollable navigation"
);
assert.ok(
    renderShell.includes('data-nav-menu="') &&
    renderShell.includes('id="sway-nav-menu-') &&
    renderShell.includes('aria-controls="sway-nav-menu-'),
    "each accordion group must be associated with its nested destination panel"
);
assert.ok(
    renderShell.includes('class="sway-settings-direct-nav') &&
    renderShell.includes('data-view="settings"') &&
    renderShell.includes('navGroupIcon("settings")') &&
    !renderShell.includes("sway-settings-nav-source"),
    "Settings must render once as a direct destination at the bottom of the sidebar"
);
assert.ok(
    renderShell.includes("activeGroup") &&
    renderShell.includes("state.currentView"),
    "the navigation group containing the active view must open automatically"
);
assert.ok(
    renderShell.includes("setupMobileSidebarInteractions(") &&
    renderShell.includes("admin-mobile-sidebar-toggle") &&
    renderShell.includes("sway-workspace-mobile-close"),
    "the existing mobile menu trigger, drawer close control and swipe/escape handlers must be wired"
);
assert.ok(
    renderShell.includes("preserveNavScrollTop") &&
    renderShell.includes("scrollTop"),
    "vertical sidebar scroll position must be preserved when the active view rerenders"
);
assert.ok(
    renderShell.includes("data-nav-group-toggle") &&
    renderShell.includes("localStorage.setItem") &&
    renderShell.includes("swayphics_admin_nav_groups"),
    "accordion state must remain persisted without changing destination IDs"
);
assert.ok(
    workspace.includes('button.dataset.view') && workspace.includes("persistWorkspaceView("),
    "existing data-view navigation and selected-view persistence must remain"
);
assert.ok(
    workspace.includes("count = state.leads.filter") &&
    workspace.includes("count = state.followups.filter") &&
    workspace.includes("count = state.enquiries.filter") &&
    workspace.includes("count = state.portalRequests.filter"),
    "existing dynamic navigation counters must remain data-backed"
);
assert.ok(
    workspace.includes('document.addEventListener("pointerdown"') &&
    workspace.includes('document.addEventListener("keydown"') &&
    workspace.includes('event.key !== "Escape"'),
    "navigation must support outside-click dismissal and Escape"
);

const navClickHandler = extractConstant(
    workspace,
    '.querySelectorAll("[data-view]")',
    "function heading(",
    "workspace navigation click handler"
);

assert.ok(
    navClickHandler.includes("openNavigationGroup.classList.remove(\"open\")") &&
    navClickHandler.includes("if (openMenu) openMenu.hidden = true") &&
    navClickHandler.includes('localStorage.setItem(\n                                    "swayphics_admin_nav_groups",\n                                    JSON.stringify({})'),
    "selecting a destination must dismiss its open dropdown before rendering the selected view"
);

assert.ok(
    settings.includes('var group = workspace.querySelector(\'[data-nav-group="settings"]\')') &&
    settings.includes('group.parentNode.insertBefore(button, group)') &&
    settings.includes("group.remove();"),
    "the Settings module's direct-navigation normalizer must remain available"
);
assert.ok(
    renderShell.includes('data-view="settings"') &&
    renderShell.includes("sway-settings-direct-nav"),
    "the Settings destination must remain discoverable through its stable view identifier"
);

assert.ok(
    dashboardHtml.includes('href="admin-dashboard-redesign.css?v=20261222-mobile-drawer-transition-disabled-7"'),
    "the consolidated responsive experience stylesheet must be linked"
);
assert.ok(
    !dashboardHtml.includes("admin-top-navigation-refinement.css"),
    "the superseded top-navigation refinement sheet must not be loaded"
);
assert.ok(
    !dashboardHtml.includes('id="sway-mobile-swipe-only-final"') &&
    !dashboardHtml.includes('id="sway-mobile-drawer-final"') &&
    !dashboardHtml.includes('id="admin-mobile-sidebar-toggle-style"') &&
    !dashboardHtml.includes('id="sway-mobile-swipe-only"'),
    "retired swipe-only and mobile-header rules must not suppress the accessible drawer trigger"
);
assert.ok(
    dashboardHtml.indexOf("admin-dashboard-redesign.css") > dashboardHtml.indexOf("admin-quick-create-accessibility.css"),
    "the experience system must load after shared feature and interaction styles"
);
assert.ok(
    dashboardHtml.includes('tender-corporate-groups.js?v=20261221-heading-hierarchy-1'),
    "the campaign module must refresh its cache after adopting the H1 page heading"
);
assert.ok(
    dashboardHtml.includes("family=Plus+Jakarta+Sans") &&
    dashboardHtml.includes("family=Raleway"),
    "the interface and heading typefaces must be available"
);
assert.ok(
    !dashboardHtml.includes('<section class="admin-intro">'),
    "the retired static welcome panel must not duplicate the active page heading"
);

assert.ok(
    redesignCss.includes(".sway-sidebar-shell") &&
    redesignCss.includes("grid-template-columns: 256px minmax(0, 1fr)") &&
    redesignCss.includes(".sway-workspace-nav-items[hidden]"),
    "desktop navigation must use a measured sidebar with inline accordion destinations"
);
assert.ok(
    redesignCss.includes("font-size: 13.5px") &&
    redesignCss.includes("font-size: 12.5px") &&
    redesignCss.includes("line-height: 1.6"),
    "shared body, navigation and supporting copy must use readable typography"
);
assert.ok(
    redesignCss.includes("--admin-text: #10203A") &&
    redesignCss.includes("--admin-muted: #52627A") &&
    redesignCss.includes("--admin-border: #E1E7F0"),
    "the interface must use a consistent high-contrast neutral and brand palette"
);
assert.ok(
    redesignCss.includes(":focus-visible") &&
    redesignCss.includes("outline: 3px solid rgba(1, 82, 244, 0.45)"),
    "keyboard focus must remain visibly identifiable"
);
assert.ok(
    redesignCss.includes("@media (max-width: 1180px)") &&
    redesignCss.includes("grid-template-columns: 40px auto minmax(180px, 1fr) auto !important") &&
    redesignCss.includes("@media (max-width: 760px)") &&
    redesignCss.includes("@media (max-width: 520px)"),
    "the shell must adapt at tablet, mobile and narrow-mobile breakpoints"
);
assert.ok(
    redesignCss.includes("max-width: 100% !important") &&
    redesignCss.includes("box-sizing: border-box !important"),
    "sidebar navigation items must be width-constrained to prevent horizontal overflow"
);
assert.ok(
    redesignCss.includes(".sway-workspace-nav-button > span:not(.sway-workspace-count)") &&
    redesignCss.includes("overflow-wrap: anywhere !important") &&
    redesignCss.includes("white-space: normal !important"),
    "navigation labels must shrink and wrap instead of forcing their intrinsic width"
);
assert.ok(
    redesignCss.includes(".admin-header .admin-header-inner.swayphics-has-welcome") &&
    redesignCss.includes('"welcome welcome welcome"') &&
    redesignCss.includes('"search search search"') &&
    redesignCss.includes('grid-row: 2 !important') &&
    redesignCss.includes('grid-row: 3 !important'),
    "the mobile welcome greeting and global search must retain separate dedicated rows"
);
assert.ok(
    redesignCss.includes('"toggle brand search controls"') &&
    redesignCss.includes('"welcome welcome welcome welcome"'),
    "the tablet header must reserve explicit grid areas for the drawer toggle, brand, search, controls and welcome row"
);
assert.ok(
    redesignCss.includes(".admin-mobile-sidebar-toggle") &&
    redesignCss.includes("display: inline-flex !important") &&
    redesignCss.includes(".sway-workspace-sidebar.sway-sidebar-nav.mobile-open"),
    "mobile navigation must expose a usable trigger and off-canvas drawer"
);
assert.ok(
    redesignCss.includes("body.sway-dark-mode") &&
    redesignCss.includes("color-scheme: dark"),
    "the redesigned workspace must retain a readable dark theme"
);
assert.ok(
    redesignCss.includes(".admin-header .admin-theme-toggle") &&
    !redesignCss.includes(".admin-theme-toggle {\n        display: none !important;"),
    "the dark-theme control must remain available on narrow mobile screens"
);
assert.ok(
    workspaceCss.includes(".sway-workspace-nav-button"),
    "the existing destination button component styles must remain in place"
);

const overviewSource = extractConstant(
    workspace,
    "function renderOverview() {",
    "\n    const adminTableControls",
    "Overview renderer"
);

assert.ok(
    overviewSource.includes('class="sway-overview-hero"') &&
    overviewSource.includes('aria-labelledby="sway-overview-hero-title"') &&
    overviewSource.includes('<h1 id="sway-overview-hero-title">'),
    "Overview must render one accessible primary page heading"
);
assert.ok(
    headingBlockIncludesPrimaryHeading(workspace),
    "all managed views must use a consistent primary h1 heading"
);
assert.ok(
    overviewSource.includes("esc(currentUserName())"),
    "hero greeting must use the authenticated workspace user's configured name"
);
assert.ok(
    overviewSource.includes("myOpenTasks.length") &&
    overviewSource.includes("followupsToday") &&
    overviewSource.includes("money(pipeline)") &&
    overviewSource.includes("money(outstanding)"),
    "hero metrics must use existing live workspace calculations"
);

assert.ok(
    overviewSource.includes('return !["won", "lost", "follow-up"].includes(item.status);') &&
    overviewSource.includes('return !["won", "lost"].includes(item.status);'),
    "pipeline valuation and active-lead count must retain their distinct pre-redesign definitions"
);
assert.ok(
    overviewSource.includes('data-quick="task"') &&
    overviewSource.includes('data-quick="lead"'),
    "hero quick actions must reuse existing task and lead handlers"
);
assert.ok(
    overviewSource.includes("renderInsightsOverview()") &&
    overviewSource.includes("renderNeedsAttention()") &&
    overviewSource.includes("renderFollowupAutomation()") &&
    overviewSource.includes('"My work"') &&
    overviewSource.includes('"Recent activity"'),
    "existing Overview panels must remain below the hero"
);
assert.equal(
    overviewSource.split("Good day, ").length - 1,
    1,
    "the previous inline greeting must be consolidated into one hero greeting"
);

assert.ok(
    !overviewSource.includes("heading(") &&
    !overviewSource.includes("sway-heading-action"),
    "the Overview hero must replace the previous heading and avoid duplicate quick actions"
);
assert.ok(
    overviewSource.includes("sway-overview-accent-dot") &&
    !overviewSource.includes("sway-overview-live-dot"),
    "the decorative hero accent must not imply a verified live connection"
);
assert.ok(
    redesignCss.includes(".sway-overview-hero") &&
    redesignCss.includes("@media (max-width: 760px)") &&
    redesignCss.includes("body.sway-dark-mode #sway-admin-workspace .sway-overview-hero"),
    "the hero must have responsive and dark-theme styles"
);


assert.ok(
    !workspaceCss.includes(".sway-lead-assessment-status::before"),
    "lead assessment status pills must not render an inner circle"
);
const liveBadgeRule = workspaceCss.match(/\.sway-live-badge\s*\{[^}]*\}/)?.[0] || "";
assert.ok(
    workspaceCss.includes(".sway-live-badge i {\n    display: none;") &&
    liveBadgeRule.includes("gap: 0;"),
    "live status pills must hide the indicator circle and remove its reserved gap"
);
assert.ok(
    !dashboardHtml.includes(".sway-chip::before") &&
    !dashboardHtml.includes(".testimonial-admin-status::before") &&
    !dashboardHtml.includes(".portfolio-admin-status::before"),
    "shared status chips, testimonial statuses and portfolio statuses must remain text-only"
);
assert.ok(
    !dashboardHtml.includes("admin-status-dot"),
    "the authenticated-state pill must not render an inner circle"
);
assert.ok(
    dashboardHtml.includes(".sway-chip.success") &&
    dashboardHtml.includes(".sway-chip.warning") &&
    dashboardHtml.includes(".sway-chip.danger"),
    "status colour variants must be retained after removing the decorative circles"
);

const budgetReceivables = extractConstant(
    workspace,
    "function budgetReceivableSummary(invoices) {",
    "\n    function renderBudget()",
    "Budget receivable aggregation"
);
const receivableSummary = new Function(
    budgetReceivables + "\nreturn budgetReceivableSummary(arguments[0]);"
)([
    { status: "draft", currency: "ZAR", total: 650, amount_outstanding: 650 },
    { status: "sent", currency: "ZAR", total: 900, amount_outstanding: 900 },
    { status: "partially paid", currency: "ZAR", total: 500, amount_paid: 200, amount_outstanding: null },
    { status: "overdue", currency: "USD", total: 100, amount_outstanding: 100 },
    { status: "paid", currency: "ZAR", total: 300, amount_outstanding: 0 },
    { status: "cancelled", currency: "ZAR", total: 400, amount_outstanding: 400 }
]);
assert.deepEqual(
    receivableSummary,
    { zarAmount: 1200, nonZarCount: 1 },
    "receivables must include only issued unpaid invoices and exclude non-ZAR amounts from ZAR totals"
);

const budgetRenderer = extractConstant(
    workspace,
    "function renderBudget() {",
    "\n    function renderPayments()",
    "Budget renderer"
);
const budgetLedger = extractConstant(
    workspace,
    "function budgetTransactionRows() {",
    "\n    function budgetTotal(",
    "Budget transaction aggregation"
);
const budgetOwnerGuard = extractConstant(
    workspace,
    "function isBudgetOwner() {",
    "\n    function budgetDateKey(",
    "Budget owner permission guard"
);
assert.ok(
    navSource.includes('id: "finance"') && navSource.includes('["budget", "Budget"]'),
    "Finance → Budget must remain a dedicated navigation destination"
);
assert.ok(
    budgetOwnerGuard.includes('state.currentAdmin.role === "owner"') &&
    budgetOwnerGuard.includes("state.currentAdmin.active === true"),
    "Budget must be restricted to an active owner account"
);
assert.ok(
    budgetLedger.includes('payment.status || "").toLowerCase() !== "paid"') &&
    budgetLedger.includes('linkedAttempt.environment || "").toLowerCase() !== "live"') &&
    budgetLedger.includes('linkedAttempt.status || "").toLowerCase() !== "succeeded"'),
    "Yoco receipts must be excluded unless their linked payment attempt succeeded in live mode"
);
assert.ok(
    budgetLedger.includes('refund.status || "").toLowerCase() !== "succeeded"') &&
    budgetLedger.includes('refund.environment || "").toLowerCase() !== "live"'),
    "only successful live Yoco refunds may enter cash-outflow reporting"
);
assert.ok(
    budgetRenderer.includes("Client payments received") &&
    budgetRenderer.includes("Client refunds") &&
    budgetRenderer.includes("Operating expenses") &&
    budgetRenderer.includes("Net cash movement"),
    "the cash-basis statement must separate receipts, refunds, expenses and net movement"
);
assert.ok(
    budgetRenderer.includes("Receivables, not cash received") &&
    budgetRenderer.includes("This is a cash-movement view, not a bank balance") &&
    budgetRenderer.includes("non-ZAR invoice"),
    "invoice receivables must be distinguished from cash and non-ZAR invoice values must be disclosed"
);
assert.ok(
    workspace.includes('"/rest/v1/budget_entries"') &&
    workspace.includes('status: "void"') &&
    !workspace.includes('voided_by: state.currentUser.id'),
    "manual entries must persist and void through the ledger without client-supplied audit identity"
);
assert.ok(
    budgetMigration.includes("alter table public.budget_entries enable row level security") &&
    budgetMigration.includes("Swayphics owners can manage budget entries") &&
    budgetMigration.includes("Swayphics owners can view payment refunds") &&
    budgetMigration.includes("Swayphics owners can view payment attempts"),
    "budget, refunds and payment-attempt reads must be owner-protected by RLS"
);
assert.ok(
    budgetMigration.includes("new.voided_at := now()") &&
    budgetMigration.includes("new.voided_by := auth.uid()") &&
    budgetMigration.includes("Posted budget entry details are immutable"),
    "the database must preserve immutable posted entries and assign the void audit fields"
);
assert.ok(
    workspaceCss.includes("body.sway-dark-mode #sway-admin-workspace .sway-budget-metric") &&
    workspaceCss.includes("@media (max-width: 680px)"),
    "Budget cards and controls must retain dark-theme and mobile layouts"
);

assert.ok(
    redesignCss.includes("--admin-signature-gradient: linear-gradient(100deg, #002096 0%, #0031C5 48%, #2C91FC 100%)") &&
    redesignCss.includes("--admin-action-gradient: linear-gradient(125deg, #002096 0%, #003FCB 52%, #0152F4 100%)"),
    "admin heading and primary actions use Swayphics gradients"
);
assert.ok(
    redesignCss.includes(".sway-workspace-nav-group-toggle::after") &&
    redesignCss.includes(".sway-ai-record-link-arrow") &&
    redesignCss.includes(".sway-notification-arrow") &&
    redesignCss.includes("display: none !important;"),
    "decorative arrows are removed without removing the navigation controls"
);
assert.ok(
    dashboardHtml.includes("admin-dashboard-redesign.css?v=20261222-mobile-drawer-transition-disabled-7") &&
    dashboardHtml.includes("admin-experience-refinement.css?v=20261227-admin-experience-2"),
    "the browser must load the consolidated visual system and the final refinement stylesheet"
);
assert.ok(!dashboardHtml.includes(">Authenticated<"), "the top bar must not display a redundant authenticated label");
assert.ok(!dashboardHtml.includes('<span class="admin-theme-toggle-text">'), "the theme control must remain icon-only");
assert.ok(!settings.includes("Swayphics workspace</span>") && !settings.includes("Control the business workflow, invoice identity"), "Settings must not render a duplicate inner-page heading");
assert.ok(
    refinementCss.includes(".sway-settings-direct-nav") &&
    refinementCss.includes("margin: auto 0 0 !important") &&
    refinementCss.includes("stroke-width: 1.7 !important"),
    "Settings must sit at the bottom of the sidebar and all navigation icons must share one line-icon treatment"
);
assert.ok(
    refinementCss.includes(".sway-live-badge") &&
    refinementCss.includes("Realtime connected") === false &&
    refinementCss.includes("box-shadow: none !important") &&
    refinementCss.includes(".sway-overview-accent-dot") &&
    refinementCss.includes(".sway-social-summary::after") &&
    refinementCss.includes(".sway-email-summary::after"),
    "the final refinement sheet must remove ornamental glow treatments and keep status presentation understated"
);
assert.ok(
    refinementCss.includes("#sway-admin-notes-layer .sway-notes-window") &&
    refinementCss.includes("@media (max-width: 620px)") &&
    refinementCss.includes("flex-direction: column !important"),
    "Notes must use the shared dashboard styling and stack header controls on narrow screens"
);
assert.ok(
    refinementCss.includes("#sway-admin-workspace.nav-open .sway-workspace-mobile-backdrop") &&
    refinementCss.includes("z-index: 2310 !important"),
    "mobile drawer and popovers must have explicit, non-overlapping stacking layers"
);

assert.ok(
    redesignCss.includes("transition: none !important;") &&
    redesignCss.includes("overflow-anchor: none !important;"),
    "sidebar accordion must not animate layout or shift its scroll anchor"
);
assert.ok(
    redesignCss.includes("padding-right: 11px !important;") &&
    redesignCss.includes("box-sizing: border-box !important;") &&
    redesignCss.includes(".sway-workspace-nav-group-label {"),
    "sidebar contents must remain width-contained at drawer breakpoints"
);

const mobileBackdropMarkup = '<div class="sway-workspace-mobile-backdrop" aria-hidden="true"></div>';
const mobileBackdropIndex = workspace.indexOf(mobileBackdropMarkup);
const sidebarMarkupIndex = workspace.indexOf('<nav class="sway-workspace-sidebar sway-sidebar-nav"');
assert.ok(
    mobileBackdropIndex >= 0 && sidebarMarkupIndex > mobileBackdropIndex,
    "the mobile backdrop must be a dedicated sibling before the navigation drawer"
);
assert.ok(
    redesignCss.includes("#sway-admin-workspace.nav-open::before") &&
    redesignCss.includes("#sway-admin-workspace.nav-open::after") &&
    redesignCss.includes("#sway-admin-workspace.nav-open .sway-workspace-mobile-backdrop") &&
    redesignCss.includes("#sway-admin-workspace.nav-open {") &&
    redesignCss.includes("transform: none !important") &&
    redesignCss.includes("transition: none !important") &&
    redesignCss.includes("will-change: auto !important") &&
    redesignCss.includes("content: none !important") &&
    redesignCss.includes("display: none !important") &&
    redesignCss.includes("z-index: 1 !important") &&
    redesignCss.includes("z-index: 2 !important") &&
    redesignCss.includes("pointer-events: auto !important") &&
    redesignCss.includes("pointer-events: none !important"),
    "legacy workspace pseudo-backdrops must be disabled so only the sibling backdrop sits beneath the interactive drawer"
);

console.log(JSON.stringify({
    result: "PASS",
    checks: [
        "nine navigation groups and all 33 destination IDs preserved",
        "persistent grouped sidebar with active section expanded",
        "nested accordion navigation with accessible expanded/controls state",
        "existing view identifiers, counters and selected-view persistence preserved",
        "mobile drawer trigger, close control, touch gestures and Escape handling",
        "Settings direct-navigation compatibility preserved",
        "single page-level heading and no duplicate welcome panel",
        "consistent typography, contrast, focus visibility and responsive layout",
        "dark-theme presentation and existing feature styles preserved"
    ]
}, null, 2));
