"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const htmlPath = path.join(root, "admin-dashboard", "index.html");
const html = fs.readFileSync(htmlPath, "utf8");
const publicHtmlPath = path.join(root, "index.html");
const publicHtml = fs.readFileSync(publicHtmlPath, "utf8");
const reconciliationPath = path.join(root, "admin-dashboard", "bank-reconciliation-import.js");
const reconciliation = fs.readFileSync(reconciliationPath, "utf8");
const portalHtmlPath = path.join(root, "client-portal", "index.html");
const portalHtml = fs.readFileSync(portalHtmlPath, "utf8");
const publicTextHelperSource = sliceBetween(
    publicHtml,
    "function escapeTestimonialsHTML(value) {",
    "async function loadTestimonials()"
);
const publicUrlSource = sliceBetween(
    publicHtml,
    "function getSafePortfolioURL(value) {",
    "/* =========================================================\n   PORTFOLIO MEDIA HELPERS"
);
const publicHelpers = new Function(
    "window",
    "URL",
    publicTextHelperSource + "\n" + publicUrlSource +
        "\nreturn { escapeTestimonialsHTML, getSafePortfolioURL };"
)({ location: { origin: "https://swayphics.co.za" } }, URL);

const portalUrlSource = sliceBetween(
    portalHtml,
    "function validatedPortalSignedUrl(value){",
    "async function downloadPortalBlob"
);
const validatePortalSignedUrl = new Function(
    "URL",
    "SUPABASE_URL",
    portalUrlSource + "\nreturn validatedPortalSignedUrl;"
)(URL, "https://sqifhribgsqfaxgtobsa.supabase.co");


function sliceBetween(source, startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    assert.notEqual(start, -1, "Expected source marker: " + startMarker);
    const end = source.indexOf(endMarker, start);
    assert.notEqual(end, -1, "Expected end marker: " + endMarker);
    return source.slice(start, end);
}

const escapeHtmlSource = sliceBetween(
    html,
    "        function escapeDialogHtml(value) {",
    "        function escapeDialogAttribute(value)"
);
const escapeAttributeSource = sliceBetween(
    html,
    "        function escapeDialogAttribute(value)",
    "        window.swayAlert ="
);
const mediaUrlSource = sliceBetween(
    html,
    "    function safeAdminMediaUrl(value) {",
    "    async function loadAdminPortfolio()"
);

const sandbox = {
    URL,
    window: {
        location: {
            href: "https://swayphics.co.za/admin-dashboard/"
        }
    }
};
vm.runInNewContext(
    escapeHtmlSource + "\n" + escapeAttributeSource + "\n" +
    mediaUrlSource + "\nthis.helpers = { escapeDialogHtml, escapeDialogAttribute, safeAdminMediaUrl };",
    sandbox
);

const escapeHtml = sandbox.helpers.escapeDialogHtml;
const safeMediaUrl = sandbox.helpers.safeAdminMediaUrl;
const payload = '<img src=x onerror="alert(1)"> & "quoted"';
assert.equal(
    escapeHtml(payload),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;quoted&quot;",
    "HTML text escaping must neutralise markup and attribute delimiters"
);
assert.equal(
    sandbox.helpers.escapeDialogAttribute(payload),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;quoted&quot;",
    "Attribute escaping must neutralise quotes and markup"
);

assert.equal(safeMediaUrl("javascript:alert(1)"), "",
    "JavaScript URLs must not be accepted as media sources");
assert.equal(safeMediaUrl("data:text/html,<script>alert(1)</script>"), "",
    "Data URLs must not be accepted as media sources");
assert.equal(safeMediaUrl("https://user:secret@example.com/image.png"), "",
    "Credential-bearing media URLs must be rejected");
assert.equal(
    safeMediaUrl("https://cdn.example/image.png?first=1&second=2"),
    "https://cdn.example/image.png?first=1&amp;second=2",
    "HTTP(S) media URLs must be returned with HTML-safe attribute encoding"
);
assert.equal(
    safeMediaUrl("/storage/v1/object/public/project.png"),
    "https://swayphics.co.za/storage/v1/object/public/project.png",
    "Same-origin relative media URLs should remain usable"
);

const portfolio = sliceBetween(
    html,
    "    async function loadAdminPortfolio()",
    "    async function loadAdminTestimonials()"
);
const testimonials = sliceBetween(
    html,
    "    async function loadAdminTestimonials()",
    "\n\n\nloadAdminPortfolio();"
);
const interpolation = "$" + "{";

function countOccurrences(source, needle) {
    return source.split(needle).length - 1;
}

assert.equal(
    countOccurrences(portfolio, 'data-project-id="' + interpolation + 'escapeDialogAttribute(project.id)}"'),
    4,
    "Every portfolio DOM identifier must be attribute-escaped"
);
assert.ok(portfolio.includes("safeAdminMediaUrl(project.image_url)"),
    "Portfolio media must pass through the URL validator");
assert.ok(portfolio.includes(interpolation + 'escapeDialogHtml(project.category || "Uncategorized")}'),
    "Portfolio category text must be escaped");
assert.ok(portfolio.includes(interpolation + 'escapeDialogHtml(project.title || "Untitled project")}'),
    "Portfolio title text must be escaped");
assert.ok(portfolio.includes('alt="' + interpolation + 'escapeDialogAttribute(project.title || "Portfolio project")}"'),
    "Portfolio image alt text must be attribute-escaped");
assert.ok(portfolio.includes('' + interpolation + 'escapeDialogHtml(error.message || "Unable to load portfolio projects.")}'),
    "Portfolio request errors must be escaped before rendering");

assert.equal(
    countOccurrences(testimonials, 'data-testimonial-id="' + interpolation + 'escapeDialogAttribute(testimonial.id)}"'),
    4,
    "Every testimonial DOM identifier must be attribute-escaped"
);
assert.ok(testimonials.includes("safeAdminMediaUrl(testimonial.image_url)"),
    "Testimonial media must pass through the URL validator");
assert.ok(testimonials.includes('escapeDialogHtml(testimonial.business || "Client testimonial")'),
    "Testimonial business text must be escaped");
assert.ok(testimonials.includes(interpolation + 'escapeDialogHtml(testimonial.role)}'),
    "Testimonial role text must be escaped");
assert.ok(testimonials.includes('escapeDialogHtml(testimonial.name || "Unnamed client")'),
    "Testimonial name text must be escaped");
assert.ok(testimonials.includes(interpolation + 'escapeDialogHtml(testimonial.quote || "")}'),
    "Testimonial quote text must be escaped");
assert.ok(testimonials.includes('alt="' + interpolation + 'escapeDialogAttribute(testimonial.name || "Client")}"'),
    "Testimonial image alt text must be attribute-escaped");
assert.ok(testimonials.includes(interpolation + 'escapeDialogHtml(error.message || "Unable to load testimonials.")}'),
    "Testimonial request errors must be escaped before rendering");

assert.ok(reconciliation.includes("esc(x.type)+':'+esc(x.id)"),
    "Bank reconciliation candidate type and ID must be escaped in option values");
assert.ok(reconciliation.includes("of '+esc(record.row_count)+'</span>"),
    "Bank reconciliation row count must be escaped before rendering");

const publicEnquiryHandler = sliceBetween(
    publicHtml,
    "const errorMessage =",
    "formStatus.hidden = false;"
);
assert.ok(publicEnquiryHandler.includes(interpolation + "escapeTestimonialsHTML(errorMessage)}"),
    "Public enquiry error messages must be escaped before HTML rendering");
assert.ok(publicHtml.includes("getSafePortfolioURL(\n                            testimonial.image_url"),
    "Public testimonial image URLs must pass through the HTTP(S) validator");

assert.equal(
    publicHelpers.escapeTestimonialsHTML(payload),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &quot;quoted&quot;",
    "Public text escaping must neutralise HTML markup"
);
assert.equal(publicHelpers.getSafePortfolioURL("javascript:alert(1)"), "",
    "Public media validator must reject JavaScript URLs");
assert.equal(publicHelpers.getSafePortfolioURL("data:text/html,hi"), "",
    "Public media validator must reject data URLs");
assert.equal(publicHelpers.getSafePortfolioURL("https://user:pass@cdn.example/a.png"), "",
    "Public media validator must reject credential-bearing URLs");
assert.equal(
    publicHelpers.getSafePortfolioURL("/storage/a.png"),
    "https://swayphics.co.za/storage/a.png",
    "Public media validator must retain same-origin relative URLs"
);

assert.equal(
    validatePortalSignedUrl("https://sqifhribgsqfaxgtobsa.supabase.co/storage/v1/object/sign/swayphics-client-files/client-a/report.pdf?token=signature"),
    "https://sqifhribgsqfaxgtobsa.supabase.co/storage/v1/object/sign/swayphics-client-files/client-a/report.pdf?token=signature",
    "Client portal must accept its own signed storage URL and preserve signature query parameters"
);
assert.throws(
    () => validatePortalSignedUrl("https://attacker.example/storage/v1/object/sign/swayphics-client-files/client-a/report.pdf?token=x"),
    /secure file link/,
    "Client portal must reject signed URLs from other origins"
);
assert.throws(
    () => validatePortalSignedUrl("https://sqifhribgsqfaxgtobsa.supabase.co/prefix/storage/v1/object/sign/swayphics-client-files/client-a/report.pdf?token=x"),
    /secure file link/,
    "Client portal must require the exact storage path prefix"
);
assert.throws(
    () => validatePortalSignedUrl("https://user:pass@sqifhribgsqfaxgtobsa.supabase.co/storage/v1/object/sign/swayphics-client-files/client-a/report.pdf?token=x"),
    /secure file link/,
    "Client portal must reject credentials embedded in signed URLs"
);
assert.throws(
    () => validatePortalSignedUrl("https://sqifhribgsqfaxgtobsa.supabase.co/storage/v1/object/sign/swayphics-client-files/client-a/report.pdf?token=x#fragment"),
    /secure file link/,
    "Client portal must reject fragments in signed URLs"
);
assert.throws(
    () => validatePortalSignedUrl("javascript:alert(1)"),
    /secure file link/,
    "Client portal must reject unsafe URL schemes"
);
const portalPreview = sliceBetween(
    portalHtml,
    "function openPortalDocumentPreview(item,signedUrl){",
    "function renderPortalDocumentsSection"
);
assert.ok(portalPreview.includes("validatedPortalSignedUrl(signedUrl)"),
    "Client portal preview must validate its signed URL before rendering");
assert.ok(portalPreview.includes("window.URL.createObjectURL(blob)"),
    "Client portal preview must render the verified response blob locally");
assert.ok(portalPreview.includes("src=\"'+esc(objectUrl)+'\""),
    "Client portal preview source must use an escaped local object URL");
assert.ok(!portalPreview.includes("src=\"'+esc(href)+'\""),
    "Client portal preview must not embed the remote signed URL in markup");
assert.ok(portalPreview.includes("window.URL.revokeObjectURL(objectUrl)"),
    "Client portal preview must revoke its local object URL when closed");
assert.ok(portalPreview.includes("title=\"'+esc(item.file_name||\"Shared PDF\")+'\""),
    "Client portal PDF title must be attribute-escaped");
const portalReview = sliceBetween(
    portalHtml,
    "function renderReview(){",
    "function showStep("
);
assert.ok(portalReview.includes("esc(value)"),
    "Client portal onboarding review values must use HTML escaping");
assert.ok(portalReview.includes("esc(item.description)"),
    "Client portal onboarding service descriptions must use HTML escaping");

console.log("Admin, public-site and client-portal rendering security tests passed.");
