"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const adminHtml = fs.readFileSync(
    path.join(root, "admin-dashboard", "index.html"),
    "utf8"
);

const helperStart = adminHtml.indexOf("    function escapeAdminHtml(value) {");
const helperEnd = adminHtml.indexOf("\n    function isAdminPortfolioVideo", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart,
    "The admin HTML escaping and media URL helpers must be present");

const helperSource = adminHtml.slice(helperStart, helperEnd);
const helpers = new Function(
    "window",
    helperSource + "\nreturn { escapeAdminHtml, safeAdminMediaUrl };"
)({
    location: { origin: "https://swayphics.test" }
});

assert.equal(
    helpers.escapeAdminHtml("<img src=x onerror=\"alert(1)\">'" ),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;&#039;",
    "HTML text and attribute values must escape markup, quotes and apostrophes"
);

assert.equal(
    helpers.safeAdminMediaUrl("https://cdn.example.test/portfolio.webp"),
    "https://cdn.example.test/portfolio.webp",
    "HTTPS media sources may be rendered"
);
assert.equal(
    helpers.safeAdminMediaUrl("/storage/v1/object/public/portfolio/example.webp"),
    "https://swayphics.test/storage/v1/object/public/portfolio/example.webp",
    "Same-origin media paths may be rendered"
);
assert.equal(
    helpers.safeAdminMediaUrl("javascript:alert(1)"),
    "",
    "Script URL schemes must be rejected"
);
assert.equal(
    helpers.safeAdminMediaUrl("data:image/svg+xml,<svg onload=alert(1)>"),
    "",
    "Data URLs must be rejected"
);
assert.equal(
    helpers.safeAdminMediaUrl("http://cdn.example.test/portfolio.webp"),
    "",
    "Insecure cross-origin HTTP media must be rejected"
);
assert.equal(
    helpers.safeAdminMediaUrl("https://user:password@cdn.example.test/image.webp"),
    "",
    "Credential-bearing media URLs must be rejected"
);

const portfolioStart = adminHtml.indexOf("    async function loadAdminPortfolio() {");
const testimonialsStart = adminHtml.indexOf("    async function loadAdminTestimonials() {", portfolioStart);
assert.ok(portfolioStart >= 0 && testimonialsStart > portfolioStart,
    "The portfolio and testimonial renderers must be present");

const portfolioRenderer = adminHtml.slice(portfolioStart, testimonialsStart);
assert.match(portfolioRenderer, /escapeAdminHtml\(project\.id\)/,
    "Portfolio IDs must be escaped before entering data attributes");
assert.match(portfolioRenderer, /const title = escapeAdminHtml\(titleValue\)/,
    "Portfolio titles must be escaped before entering HTML");
assert.match(portfolioRenderer, /escapeAdminHtml\(project\.category/,
    "Portfolio categories must be escaped before entering HTML");
assert.match(portfolioRenderer, /escapeAdminHtml\(project\.year\)/,
    "Portfolio years must be escaped before entering HTML");
assert.match(portfolioRenderer, /safeAdminMediaUrl\(project\.image_url\)/,
    "Portfolio image and video sources must pass the media URL validator");
assert.match(portfolioRenderer, /escapeAdminHtml\(mediaUrl\)/,
    "Validated portfolio media URLs must still be HTML-escaped");
assert.doesNotMatch(portfolioRenderer, /\$\{\s*project\.(?:id|title|category|year|image_url)\s*\}/,
    "Portfolio fields must not be interpolated directly into HTML templates");
assert.doesNotMatch(portfolioRenderer, /\$\{\s*error\.message\s*\}/,
    "Raw portfolio backend errors must not be rendered as HTML");

const testimonialEnd = adminHtml.indexOf("loadAdminPortfolio();", testimonialsStart);
assert.ok(testimonialEnd > testimonialsStart,
    "The testimonial renderer must end before the admin portfolio initialisation");
const testimonialRenderer = adminHtml.slice(testimonialsStart, testimonialEnd);
const testimonialMapStart = testimonialRenderer.indexOf("testimonialsList.innerHTML = testimonials.map");
const testimonialCatchStart = testimonialRenderer.indexOf("    } catch (error) {", testimonialMapStart);
assert.ok(testimonialMapStart >= 0 && testimonialCatchStart > testimonialMapStart,
    "The testimonial HTML renderer and its error handler must be present");

const testimonialMap = testimonialRenderer.slice(testimonialMapStart, testimonialCatchStart);
assert.match(testimonialMap, /escapeAdminHtml\(testimonial\.id\)/,
    "Testimonial IDs must be escaped before entering data attributes");
assert.match(testimonialMap, /const name = escapeAdminHtml\(nameValue\)/,
    "Testimonial names must be escaped before entering HTML");
assert.match(testimonialMap, /escapeAdminHtml\(testimonial\.business/,
    "Testimonial business names must be escaped before entering HTML");
assert.match(testimonialMap, /escapeAdminHtml\(testimonial\.role\)/,
    "Testimonial roles must be escaped before entering HTML");
assert.match(testimonialMap, /escapeAdminHtml\(testimonial\.quote/,
    "Testimonial quotes must be escaped before entering HTML");
assert.match(testimonialMap, /safeAdminMediaUrl\(testimonial\.image_url\)/,
    "Testimonial image sources must pass the media URL validator");
assert.doesNotMatch(testimonialMap, /\$\{\s*testimonial\.(?:id|image_url|name|business|role|quote)\s*\}/,
    "Testimonial fields must not be interpolated directly into HTML templates");
assert.doesNotMatch(testimonialRenderer, /\$\{\s*error\.message\s*\}/,
    "Raw testimonial backend errors must not be rendered as HTML");

const adminWorkspace = fs.readFileSync(
    path.join(root, "admin-dashboard", "admin-workspace.js"),
    "utf8"
);
const reportStart = adminWorkspace.indexOf("    function exportLeadAssessment(leadId) {");
const reportEnd = adminWorkspace.indexOf("\n    async function draftLeadProposal", reportStart);
assert.ok(reportStart >= 0 && reportEnd > reportStart,
    "The lead assessment export renderer must be present");
const reportRenderer = adminWorkspace.slice(reportStart, reportEnd);
assert.match(reportRenderer, /esc\(formatDisplayText\(\s*item\.from_status\s*\)\)/,
    "Lead-history source statuses must be escaped before the exported report is written as HTML");

console.log("Admin portfolio and testimonial content-rendering security tests passed.");
