"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const workspace = read("admin-dashboard/admin-workspace.js");
const homepage = read("index.html");
const companyRegistrationPage = read("services/company-registration/index.html");
const websiteDesignPage = read("services/website-design/index.html");
const invoicingBootstrap = read("supabase/swayphics-invoicing.sql");
const websiteEssentialsMigration = read("supabase/migrations/20261228160000_swayphics_website_essentials_packages.sql");
const launchPageRestoreMigration = read("supabase/migrations/20261228180000_restore_swayphics_launch_page_package.sql");
const packageValueAlignmentMigration = read("supabase/migrations/20261228190000_swayphics_website_package_value_alignment.sql");

function functionBody(source, marker) {
    const start = source.indexOf(marker);
    assert.ok(start >= 0, "Expected function to exist: " + marker);
    const next = /\n    (?:async )?function [A-Za-z_$][\w$]*\(/g;
    next.lastIndex = start + marker.length;
    const match = next.exec(source);
    assert.ok(match, "Expected a following function boundary after: " + marker);
    return source.slice(start, match.index);
}

const catalogue = functionBody(
    workspace,
    "    async function ensureDefaultServiceCatalogue("
);

const contracts = [
    ["Logo Design", "range", 2150, 1800, 2500, "R1,800–R2,500", "none"],
    ["Brand Identity Starter", "range", 5500, 4500, 6500, "R4,500–R6,500", "none"],
    ["Complete Brand Identity System", "range", 11500, 8000, 15000, "R8,000–R15,000", "none"],
    ["Business Card Design", "range", 550, 450, 650, "R450–R650", "none"],
    ["Business Letterhead Design", "range", 450, 350, 550, "R350–R550", "none"],
    ["Flyer Design", "range", 675, 500, 850, "R500–R850", "none"],
    ["Poster Design", "range", 825, 650, 1000, "R650–R1,000", "none"],
    ["Packaging Design", "from", 1500, 1500, null, "From R1,500", "none"],
    ["Apparel Design", "range", 675, 450, 900, "R450–R900", "none"],
    ["Company Registration", "range", 800, 650, 950, "R650–R950", "none"],
    ["Google Business Profile", "range", 1200, 900, 1500, "R900–R1,500", "none"],
    ["Professional Email Setup", "range", 650, 450, 850, "R450–R850", "none"],
    ["Digital Business Card / Link-in-Bio", "range", 650, 450, 850, "R450–R850", "none"],
    ["Appointment / Booking System", "range", 2250, 1500, 3000, "R1,500–R3,000", "none"],
    ["AI Customer Reply Setup", "range", 3500, 2500, 4500, "R2,500–R4,500", "none"],
    ["Review Collection System", "range", 1175, 850, 1500, "R850–R1,500", "none"],
    ["Website Design — Essentials", "fixed", 1950, 1950, 1950, "R1,950", "none"],
    ["Website Design — Launch Page", "fixed", 4500, 4500, 4500, "R4,500", "none"],
    ["Website Design — Essentials Plus", "fixed", 2950, 2950, 2950, "R2,950", "none"],
    ["Website Design — Essential Business", "fixed", 8500, 8500, 8500, "R8,500", "none"],
    ["Website Design — Professional Business", "fixed", 13500, 13500, 13500, "R13,500", "none"],
    ["Website Design — Advanced Business", "from", 20000, 20000, null, "From R20,000", "none"],
    ["E-commerce Website", "from", 19500, 19500, null, "From R19,500", "none"],
    ["Basic Website Care", "range", 825, 650, 1000, "R650–R1,000/month", "monthly"],
    ["Managed Website & Digital Support", "range", 1875, 1250, 2500, "R1,250–R2,500/month", "monthly"],
    ["Social Media Management", "fixed", 1500, 1500, 1500, "R1,500 / month", "monthly"],
    ["Starter Package", "fixed", 3499, 3499, 3499, "R3,499", "none"],
    ["Launch Package", "fixed", 9499, 9499, 9499, "R9,499", "none"],
    ["Growth Package", "fixed", 15499, 15499, 15499, "R15,499", "none"]
];

function entryFor(name) {
    const marker = 'name: "' + name + '"';
    const start = catalogue.indexOf(marker);
    assert.ok(start >= 0, "Catalogue must include " + name);
    const commaEnd = catalogue.indexOf("\n            },", start);
    const finalEnd = catalogue.indexOf("\n            }\n        ];", start);
    const endings = [commaEnd, finalEnd].filter((index) => index > start);
    const end = endings.length ? Math.min(...endings) : -1;
    assert.ok(end > start, "Catalogue entry must close for " + name);
    return catalogue.slice(start, end);
}

const essentialsPlusEntry = entryFor("Website Design — Essentials Plus");
assert.match(essentialsPlusEntry, /R2,950 total[\s\S]*?Select this instead of, not in addition to, Website Design — Essentials/,
    "Essentials Plus must be quoted as an alternative total package, not stacked on Essentials");
assert.match(essentialsPlusEntry, /client supplies the final approved copy, logo and images[\s\S]*?conversion strategy, copywriting, enquiry forms and advanced integrations are excluded/i,
    "Essentials Plus must remain a straightforward client-content-supplied multi-page website");
const launchPageEntry = entryFor("Website Design — Launch Page");
assert.match(launchPageEntry, /bespoke conversion-focused landing page[\s\S]*?up to 600 words[\s\S]*?two consolidated revision rounds/i,
    "Launch Page must deliver distinct conversion planning, copy and review value");
assert.match(invoicingBootstrap, /Website Design — Essentials Plus[\s\S]*?client supplies the final approved copy, logo and images[\s\S]*?conversion strategy, copywriting, enquiry forms and advanced integrations are excluded/i,
    "the invoicing bootstrap must seed the same Essentials Plus scope as the live admin catalogue");

for (const [name, type, price, min, max, label, interval] of contracts) {
    const entry = entryFor(name);
    assert.ok(entry.includes('pricing_type: "' + type + '"'), name + " pricing type");
    assert.ok(entry.includes("default_price: " + price), name + " default price");
    assert.ok(entry.includes("minimum_price: " + min), name + " minimum price");
    assert.ok(entry.includes("maximum_price: " + (max === null ? "null" : max)), name + " maximum price");
    assert.ok(entry.includes('price_label: "' + label + '"'), name + " customer-facing price label");
    assert.ok(entry.includes('recurring_interval: "' + interval + '"'), name + " billing cadence");
}

for (const retiredName of [
    "Logo",
    "Business Identity Kit",
    "Business Card",
    "Letterhead",
    "Flyer / Poster",
    "Packaging",
    "Apparel",
    "Google Business Profile Setup",
    "Appointment / Booking Setup",
]) {
    assert.equal(
        catalogue.includes('name: "' + retiredName + '"'),
        false,
        "the retired service alias must not be seeded: " + retiredName
    );
}
assert.equal(
    catalogue.includes('name: "Website Design",'),
    false,
    "the retired single Website Design service must not be seeded"
);

assert.match(catalogue, /existingNames/);
assert.match(catalogue, /const missing = defaults\.filter/);
assert.match(catalogue, /if \(!missing\.length\)/);
assert.doesNotMatch(catalogue, /method:\s*"PATCH"/,
    "startup seeding only inserts missing canonical rows; the explicit migration owns existing-row sync");

const priceFunction = functionBody(workspace, "    function invoiceServicePrice(");
const executablePriceFunction = priceFunction.slice(priceFunction.indexOf("function invoiceServicePrice(")).trim();
const invoiceServicePrice = vm.runInNewContext("(" + executablePriceFunction + ")", {});

assert.equal(invoiceServicePrice({ default_price: 2150, minimum_price: 1800 }), 2150,
    "range-based invoice defaults use the catalogue midpoint");
assert.equal(invoiceServicePrice({ default_price: null, minimum_price: 1500 }), 1500,
    "from-price services default to their starting price");
assert.equal(invoiceServicePrice({ default_price: null, minimum_price: null }), 0,
    "custom services never receive an invented default price");

const invoiceBuilder = functionBody(workspace, "    async function openInvoiceBuilder(");
const quoteEditor = functionBody(workspace, "    async function openQuoteEditor(");
assert.match(invoiceBuilder, /invoiceServicePrice\(\s*service\s*\)/,
    "invoice service selection must use the shared catalogue default helper");
assert.match(quoteEditor, /invoiceServicePrice\(service\)/,
    "quote service selection must use the shared catalogue default helper");
assert.match(invoiceBuilder, /data-line-price/,
    "invoice unit prices remain editable for the agreed client amount");
assert.match(quoteEditor, /data-quote-line-price/,
    "quote unit prices remain editable for the agreed client amount");
assert.match(workspace, /Catalogue prices are starting references; saved investment values are quote-specific snapshots\./,
    "the proposal builder explains that catalogue prices are references and each quote stores its agreed investment");
assert.match(workspace, /Confirm range or starting prices against the agreed scope before sending\./,
    "the invoice editor tells staff to confirm range and starting prices before issuing");

assert.ok(homepage.includes("<strong>From R1,950</strong>"),
    "homepage must display the new one-page Essentials starting price");
assert.ok(homepage.replace(/\s+/g, " ").includes("option to upgrade to up to three pages for R2,950 total."),
    "homepage must explain the three-page upgrade and its total price");
assert.ok(websiteDesignPage.includes("<h3>Essentials</h3>"),
    "website design page must present the one-page Essentials package");
assert.ok(websiteDesignPage.includes("One mobile-responsive page with up to five content sections"),
    "Essentials must remain strictly one page with a five-section limit");
assert.ok(websiteDesignPage.includes("<h3>Essentials Plus</h3>"),
    "website design page must present the optional Essentials Plus upgrade");
assert.ok(websiteDesignPage.includes("Up to three standard mobile-responsive pages"),
    "Essentials Plus must be limited to up to three pages");
assert.ok(websiteDesignPage.includes("R2,950 is the total once-off package price"),
    "the three-page upgrade price must be clear as the total package fee");
assert.ok(websiteDesignPage.includes("The difference is the strategy and production effort, not the page count alone."),
    "the service page must explain why Launch Page has a higher price despite having fewer pages");
assert.ok(websiteDesignPage.includes("Up to 600 words of conversion-focused copywriting"),
    "Launch Page must include a defined, capped copywriting deliverable");
assert.ok(websiteDesignPage.includes("Two consolidated revision rounds"),
    "Launch Page must include two clearly stated revision rounds");
assert.ok(websiteDesignPage.includes("<h3>Launch Page</h3>"),
    "the existing Launch Page package must remain available alongside Essentials");
assert.ok(websiteDesignPage.includes("<strong>R4,500</strong>"),
    "the existing Launch Page price must remain visible");
assert.equal((websiteDesignPage.match(/<article class="sp-package-row(?: sp-package-row--featured)?">/g) || []).length, 6,
    "the website page must retain all four original website packages and add both Essentials options");
assert.ok(websiteEssentialsMigration.includes("Website Design — Launch Page"),
    "the database migration must retire the previous Launch Page catalogue entry");
assert.ok(websiteEssentialsMigration.includes("Website Design — Essentials Plus"),
    "the database migration must add the three-page upgrade");
assert.ok(websiteEssentialsMigration.includes("active = false"),
    "the original Essentials migration history still records the initial Launch Page deactivation");
assert.ok(launchPageRestoreMigration.includes("Website Design — Launch Page"));
assert.ok(launchPageRestoreMigration.includes("active = true"),
    "the corrective migration must restore Launch Page for new quotes and invoices");
assert.ok(launchPageRestoreMigration.includes("4500"),
    "the corrective migration must preserve the original R4,500 price");
assert.ok(packageValueAlignmentMigration.includes("Website Design — Essentials Plus") && packageValueAlignmentMigration.includes("Website Design — Launch Page"),
    "the forward-only package alignment migration must update both existing catalogue descriptions");
assert.ok(packageValueAlignmentMigration.includes("up to 600 words") && packageValueAlignmentMigration.includes("conversion strategy"),
    "the package alignment migration must persist the new value distinction");

assert.ok(homepage.includes("<strong>R650–R950</strong>"),
    "homepage must display the revised Company Registration service-fee range");
assert.ok(homepage.includes("separate from CIPC, statutory and third-party"),
    "homepage must disclose that statutory and third-party charges are separate");
assert.ok(companyRegistrationPage.includes('<strong class="sp-price-value">R650–R950</strong>'),
    "Company Registration service page must display the revised range");
assert.ok(companyRegistrationPage.includes("Applicable CIPC registration, name-reservation (where applicable), statutory and other third-party charges are additional"),
    "Company Registration service page must clearly exclude statutory and third-party charges from the Swayphics fee");
assert.equal(companyRegistrationPage.includes("R500"), false,
    "Company Registration service page must not retain the superseded R500 price or FAQ");
assert.ok(homepage.replace(/\s+/g, " ").includes("Starter, Launch and Growth include administrative company-registration assistance;"),
    "homepage must clarify that Starter, Launch and Growth include administrative company-registration assistance");
assert.ok(homepage.replace(/\s+/g, " ").includes("Any applicable external charges will be confirmed before work begins or an application is submitted."),
    "homepage must explain when applicable external charges are confirmed");
for (const packageName of ["Starter Package", "Launch Package", "Growth Package"]) {
    assert.ok(entryFor(packageName).includes("applicable CIPC, statutory and other third-party charges are additional"),
        packageName + " admin quote description must clarify that statutory registration costs are additional");
}

console.log("Admin service catalogue, quote and invoice pricing contracts passed (" + contracts.length + " catalogue defaults).");
