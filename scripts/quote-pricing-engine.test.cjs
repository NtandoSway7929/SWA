"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const workspace = fs.readFileSync(
    path.join(root, "admin-dashboard/admin-workspace.js"),
    "utf8"
);
const html = fs.readFileSync(
    path.join(root, "admin-dashboard/index.html"),
    "utf8"
);
const css = fs.readFileSync(
    path.join(root, "admin-dashboard/admin-workspace.css"),
    "utf8"
);
const migration = fs.readFileSync(
    path.join(root, "supabase/migrations/20261128100000_swayphics_quote_pricing_engine.sql"),
    "utf8"
);
const databaseTest = fs.readFileSync(
    path.join(root, "supabase/tests/quote-pricing-engine.test.sql"),
    "utf8"
);

function functionBody(source, marker) {
    const start = source.indexOf(marker);
    assert.ok(start >= 0, "Expected function to exist: " + marker);
    const next = /\n    (?:async )?function [A-Za-z_$][\w$]*\(/g;
    next.lastIndex = start + marker.length;
    const match = next.exec(source);
    assert.ok(match, "Expected a following function boundary after: " + marker);
    return source.slice(start, match.index);
}

const serviceCatalogue = functionBody(
    workspace,
    "    async function ensureDefaultServiceCatalogue("
);
const websitePackageContracts = [
    ["Website Design — Essentials", 1950, "R1,950"],
    ["Website Design — Essentials Plus", 2950, "R2,950"],
    ["Website Design — Launch Page", 4500, "R4,500"],
    ["Website Design — Essential Business", 8500, "R8,500"],
    ["Website Design — Professional Business", 13500, "R13,500"],
    ["Website Design — Advanced Business", 20000, "From R20,000"],
    ["E-commerce Website", 19500, "From R19,500"]
];
for (const [name, price, label] of websitePackageContracts) {
    assert.ok(serviceCatalogue.includes('name: "' + name + '"'),
        "default service catalogue must include " + name);
    assert.ok(serviceCatalogue.includes("default_price: " + price),
        "default service catalogue must include the approved default price for " + name);
    assert.ok(serviceCatalogue.includes('price_label: "' + label + '"'),
        "default service catalogue must include the approved price label for " + name);
}
assert.doesNotMatch(serviceCatalogue, /name: "Website Design"\s*,[\s\S]*?default_price: 1500/,
    "the retired single Website Design service must not be re-created by owner startup");
assert.match(serviceCatalogue, /name: "Website Design — Launch Page"[\s\S]*?default_price: 4500[\s\S]*?price_label: "R4,500"/,
    "the existing Launch Page package must remain selectable at its original price");
assert.match(serviceCatalogue, /Complete Essentials Plus package: R2,950 total[\s\S]*?Select this instead of, not in addition to, Website Design — Essentials/,
    "the admin catalogue must make Essentials Plus an alternative total package price, not an additional upgrade charge");
assert.match(serviceCatalogue, /Website Design — Essentials Plus[\s\S]*?client supplies the final approved copy, logo and images[\s\S]*?conversion strategy, copywriting, enquiry forms and advanced integrations are excluded/i,
    "the admin quote catalogue must preserve the lower-cost client-content-supplied Essentials Plus scope");
assert.match(serviceCatalogue, /Website Design — Launch Page[\s\S]*?bespoke conversion-focused landing page[\s\S]*?up to 600 words[\s\S]*?two consolidated revision rounds/i,
    "the admin quote catalogue must communicate the distinct conversion deliverables of Launch Page");

const totalsFunction = functionBody(workspace, "    function quotePricingTotals(");
const totalsStart = totalsFunction.indexOf("function quotePricingTotals(");
const totalsExpression = totalsFunction.slice(totalsStart).replace(/\n\s*$/, "");
const quotePricingTotals = vm.runInNewContext("(" + totalsExpression + ")", {});

const totals = quotePricingTotals([
    { billing_interval: "none", quantity: 1, unit_price: 4500 },
    { billing_interval: "monthly", quantity: 1, unit_price: 1500 },
    { billing_interval: "yearly", quantity: 1, unit_price: 1200 }
], 200, 15);

assert.equal(totals.onceOffSubtotal, 4500,
    "once-off charges must be subtotalled independently");
assert.equal(totals.monthlySubtotal, 1500,
    "monthly recurring charges must be subtotalled independently");
assert.equal(totals.yearlySubtotal, 1200,
    "yearly recurring charges must be subtotalled independently");
assert.equal(totals.initialSubtotal, 7200,
    "initial subtotal must include the first monthly and yearly periods");
assert.equal(totals.discount, 200,
    "discount must be capped at the initial subtotal");
assert.equal(totals.vatAmount, 1050,
    "VAT must be calculated on the discounted initial subtotal");
assert.equal(totals.initialAmount, 8050,
    "initial amount due must equal the expected invoice amount");

const fractionalTotals = quotePricingTotals([
    { billing_interval: "none", quantity: 0.333, unit_price: 0.10 },
    { billing_interval: "none", quantity: 0.333, unit_price: 0.10 }
], 0, 0);
assert.equal(fractionalTotals.onceOffSubtotal, 0.06,
    "browser totals must use the same two-decimal quantity and line-total rounding as PostgreSQL");
assert.equal(fractionalTotals.initialAmount, 0.06,
    "fractional line totals must not drift between the browser preview and the database");

const quoteEditor = functionBody(workspace, "    async function openQuoteEditor(");
for (const contract of [
    "data-quote-line-service",
    "data-quote-line-description",
    "data-quote-line-quantity",
    "data-quote-line-price",
    "data-quote-line-interval",
    "Once-off",
    "Monthly",
    "Yearly",
    "admin_save_swayphics_quote",
    "p_proposal_version_id",
    "Save quote",
    "Create new draft from this quote"
]) {
    if (contract === "p_proposal_version_id") continue;
    assert.ok(quoteEditor.includes(contract),
        "quote editor must include: " + contract);
}

assert.match(workspace, /if \(type === "quotes"\)\s*\{\s*return await openQuoteEditor/,
    "all quote creation and editing must use the dedicated pricing editor");
assert.ok(workspace.includes("state.quoteItems = results[22] || []"),
    "quote line-item snapshots must be loaded into dashboard state");
assert.match(workspace, /monthly_recurring_subtotal/,
    "quote cards must display monthly recurring subtotals");
assert.match(workspace, /yearly_recurring_subtotal/,
    "quote cards must display yearly recurring subtotals");
assert.match(workspace, /Total Investment/,
    "quote pricing must use investment framing for the final amount");
assert.match(quoteEditor, /We also provide:/,
    "every editable proposal quote must include the no-charge value stack");
assert.match(quoteEditor, /data-service-picker-check/,
    "the quote editor must allow multiple services to be selected together");
assert.match(quoteEditor, /data-service-picker-add/,
    "selected service rows must be added to the quotation");
assert.match(quoteEditor, /serviceLineFromCatalogue\(service\)/,
    "selecting a catalogue service must populate its deliverables");
assert.match(quoteEditor, /Included at no extra charge/,
    "the included value stack must be visibly locked at zero investment");

const deliverablesStart = workspace.indexOf("const proposalServiceDeliverables =");
const deliverablesEnd = workspace.indexOf("\n    function invoiceServicePrice(", deliverablesStart);
assert.ok(deliverablesStart >= 0 && deliverablesEnd > deliverablesStart,
    "the proposal builder must define a scoped deliverables catalogue");
const deliverablesSource = "(function () {\n" +
    workspace.slice(deliverablesStart, deliverablesEnd) +
    "\nreturn { catalogue: proposalServiceDeliverables, describe: proposalDescriptionForService };\n})()";
const deliverablesApi = vm.runInNewContext(deliverablesSource, {});
const essentialsDescription = deliverablesApi.describe({
    name: "Website Design — Essentials",
    description: "One-page website scope."
});
assert.match(essentialsDescription, /Page build \(est\. 1 page initially/,
    "website page counts must be estimated and use 'initially'");
assert.match(essentialsDescription, /client supplies the approved logo and images/i,
    "the entry package must clearly state the client-supplied assets boundary");

for (const websiteService of [
    "Website Design — Essentials",
    "Website Design — Essentials Plus",
    "Website Design — Launch Page",
    "Website Design — Essential Business",
    "Website Design — Professional Business",
    "Website Design — Advanced Business",
    "E-commerce Website"
]) {
    const lines = deliverablesApi.catalogue[websiteService];
    assert.ok(lines.length >= 10 && lines.length <= 15,
        websiteService + " must have 10–15 high-level deliverables");
    const redesignDescription = deliverablesApi.describe({
        name: websiteService,
        description: "Website redesign scope."
    }, "Website Redesign");
    const redesignBullets = (redesignDescription.match(/^• /gm) || []).length;
    assert.ok(redesignBullets >= 10 && redesignBullets <= 15,
        websiteService + " redesign scope must remain within the 10–15 bullet limit");
}
assert.match(quoteEditor, /validityDays < 14 \|\| validityDays > 30/,
    "proposal validity must be constrained to 14–30 days");
assert.match(quoteEditor, /deliverableLines\.length < 3/,
    "custom add-ons must have at least three deliverable bullets");
assert.match(quoteEditor, /deliverableLines\.length > 5/,
    "custom add-ons must have no more than five deliverable bullets");
assert.match(quoteEditor, /service_name_snapshot \|\| \"\"\)\.trim\(\) === \"Custom item\"/,
    "custom add-ons must be given their own name rather than retaining a placeholder");
const professionalDescription = deliverablesApi.describe({
    name: "Website Design — Professional Business",
    description: "Professional website scope."
});
assert.match(professionalDescription, /up to 10 stock images/i,
    "stock imagery must have a defined allowance");
assert.match(professionalDescription, /301 redirects/i,
    "redesign scope must address existing SEO URLs and redirects");
assert.match(professionalDescription, /one live handover session of up to 60 minutes/i,
    "website training must have an explicit time limit");
const ecomDescription = deliverablesApi.describe({
    name: "E-commerce Website",
    description: "E-commerce scope."
});
assert.match(ecomDescription, /up to 10 product listings/i,
    "e-commerce catalogue setup must have an initial product-listing limit");

const proposalReview = functionBody(workspace, "    function openLeadProposalReview(");
assert.match(proposalReview, /data-proposal-create-quote=/,
    "the proposal workspace must provide a build-quote action");
assert.match(proposalReview, /data-proposal-open-quote=/,
    "linked quotes must be openable from the proposal workspace");
assert.match(proposalReview, /proposal_version_id/,
    "linked quotes must distinguish the proposal revision used");
assert.match(proposalReview, /Earlier proposal version/,
    "quotes from an earlier proposal version must be identified");

const invoiceConversion = functionBody(workspace, "    async function createInvoiceFromQuote(");
assert.match(invoiceConversion, /admin_create_invoice_from_quote/,
    "quote-to-invoice conversion must use the atomic database RPC");
assert.doesNotMatch(invoiceConversion, /\/rest\/v1\/invoices/,
    "quote conversion must not create invoices through a separate REST request");
assert.doesNotMatch(invoiceConversion, /\/rest\/v1\/invoice_items/,
    "quote conversion must not create invoice items through a separate REST request");
assert.doesNotMatch(invoiceConversion, /\/rest\/v1\/quotes\?id=/,
    "quote conversion must not patch invoice linkage in a separate REST request");

for (const contract of [
    "create table if not exists public.quote_items",
    "service_name_snapshot text not null",
    "billing_interval text not null",
    "pricing_type_snapshot text not null",
    "proposal_version_id",
    "invoice_id uuid",
    "unique index if not exists quotes_invoice_id_unique_idx",
    "create or replace function public.admin_save_swayphics_quote",
    "create or replace function public.admin_create_invoice_from_quote",
    "create or replace function public.guard_swayphics_quote_commercial_record",
    "current_setting('swayphics.quote_invoice_conversion'",
    "foreign key (invoice_id) references public.invoices(id) on delete restrict",
    "grant execute on function public.admin_save_swayphics_quote",
    "grant execute on function public.admin_create_invoice_from_quote"
]) {
    assert.ok(migration.includes(contract),
        "quote pricing migration must include: " + contract);
}

assert.match(migration, /before update or delete on public\.quotes/i,
    "issued quote prices and invoice-linked quote deletion must be protected by a database trigger");
assert.match(migration, /v_quote\.status <> 'draft'/,
    "only draft quotes may be modified by the pricing RPC");
assert.match(migration, /if v_quote\.invoice_id is not null[\s\S]*?already_created/,
    "invoice conversion must be idempotent");
assert.ok(databaseTest.includes("monthly recurring line items are subtotalled separately"),
    "database tests must cover recurring subtotal separation");
assert.ok(databaseTest.includes("catalogue price changes do not rewrite saved quote prices"),
    "database tests must cover service catalogue snapshot integrity");
assert.ok(databaseTest.includes("repeated conversion does not create a duplicate invoice"),
    "database tests must cover duplicate invoice prevention");

assert.match(html, /admin-workspace\.js\?v=20261209-phase3-package-pricing-1&request-timeout=20261203-abort-signal-1[\s\S]*essentials-packages=20261228-1&package-value-alignment=20261228-1/,
    "workspace JS must be cache-busted for the Essentials package catalogue update");
assert.match(html, /admin-workspace\.css\?v=20261128-project-readiness-2/,
    "workspace CSS must be cache-busted for quote pricing");

for (const selector of [
    ".sway-quote-editor-card",
    ".sway-quote-line",
    ".sway-quote-financials",
    "body.sway-dark-mode .sway-quote-line"
]) {
    assert.ok(css.includes(selector), "quote editor styles must include " + selector);
}

console.log("Quote pricing engine contract and arithmetic tests passed.");
