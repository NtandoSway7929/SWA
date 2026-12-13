"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const adminHtml = fs.readFileSync(path.join(root, "admin-dashboard", "index.html"), "utf8");
const page = fs.readFileSync(path.join(root, "admin-dashboard", "business-assessments.html"), "utf8");
const script = fs.readFileSync(path.join(root, "admin-dashboard", "business-assessments.js"), "utf8");
const nav = fs.readFileSync(path.join(root, "admin-dashboard", "business-assessments-nav.js"), "utf8");
const css = fs.readFileSync(path.join(root, "admin-dashboard", "business-assessments.css"), "utf8");

new Function(script);
new Function(nav);

for (const [surface, source] of [["assessment viewer", script], ["assessment navigation", nav]]) {
    assert.doesNotMatch(
        source,
        /\.(?:innerHTML|outerHTML)\s*(?:=|\+=|-=)|insertAdjacentHTML\s*\(|document\.write\s*\(/,
        surface + " must not write dynamic values through HTML-string parsing sinks"
    );
}
assert.match(script, /node\.textContent = String\(text\)/,
    "the viewer's shared element helper must render dynamic labels as text");

assert.match(adminHtml, /business-assessments-nav\.js/,
    "The admin workspace must load the assessment navigation module");
assert.match(page, /name="robots" content="noindex, nofollow, noarchive"/,
    "The private review screen must not be indexed");
assert.match(page, /business-assessments\.js/,
    "The private review screen must load its reader module");
assert.match(script, /swayphics_admin_access_token/,
    "The assessment viewer must use the existing admin session");
assert.match(script, /auth\/v1\/user/,
    "The viewer must verify the Supabase user before reading data");
assert.match(script, /rpc\/is_swayphics_admin/,
    "The viewer must verify Swayphics admin permissions");
assert.match(script, /business_assessments\?select=/,
    "The viewer must read assessment records through the authenticated Data API");
assert.match(script, /website_enquiries\?select=/,
    "The viewer must show a separately linked contact request when one exists");
assert.doesNotMatch(script, /submission_key/,
    "The private idempotency key must not be retrieved or exposed by the admin viewer");
assert.doesNotMatch(script, /SUPABASE_SERVICE_ROLE_KEY|service_role/i,
    "The admin browser must not use a service-role credential");

// The candidate preview must never inherit the production Supabase project implicitly.
const configStart = script.indexOf("    const PRODUCTION_SUPABASE_CONFIG =");
const configEnd = script.indexOf("\n    const runtimeSupabaseConfig", configStart);
assert.ok(configStart >= 0 && configEnd > configStart,
    "The admin viewer must expose an isolated runtime Supabase configuration resolver");
const configSource = script.slice(configStart, configEnd);
const resolveSupabaseConfig = new Function(configSource + "\nreturn resolveSupabaseConfig;")();
assert.equal(
    resolveSupabaseConfig("https://swayphics.co.za", null).url,
    "https://sqifhribgsqfaxgtobsa.supabase.co",
    "The canonical production origin must retain its existing project"
);
assert.equal(
    resolveSupabaseConfig("https://preview.example.net", null),
    null,
    "A preview without explicit backend configuration must fail closed"
);
assert.equal(
    resolveSupabaseConfig("https://preview.example.net", {
        url: "https://sqifhribgsqfaxgtobsa.supabase.co",
        publishableKey: "sb_publishable_kV_YWij7nHIHjyr3Uv2iIA_PIhr-QhB"
    }),
    null,
    "A preview must reject the production project even when explicitly configured"
);
assert.deepEqual(
    resolveSupabaseConfig("https://preview.example.net", {
        url: "https://staging-project.supabase.co",
        publishableKey: "sb_publishable_stage_test_key"
    }),
    { url: "https://staging-project.supabase.co", publishableKey: "sb_publishable_stage_test_key" },
    "A preview may use an explicitly configured, separate Supabase project"
);
assert.match(script, /No assessment data was requested/,
    "A preview without isolated backend configuration must stop before making requests");
assert.match(page, /Assessment answers and reports are read-only/i,
    "The viewer must disclose that assessment answers and reports remain read-only");
assert.match(nav, /getElementById\("sway-nav-menu-crm"\)/,
    "The destination must target the actual CRM dropdown container in the dashboard");
assert.match(nav, /Business assessments/,
    "A Business assessments destination must be injected into the CRM navigation");
assert.match(nav, /sessionVerified/,
    "Assessment navigation must wait for the verified administrator session");
assert.match(nav, /embeddedAssessmentId/,
    "Assessment-linked enquiry protection must inspect the embedded reference immediately");
assert.match(nav, /directAssessmentId[\s\S]*attachAssessmentReviewAction/,
    "The legacy enquiry conversion action must be removed before the asynchronous lookup");
assert.match(nav, /data-enquiry-status\]\[data-status-next='contacted'\]/,
    "The generic Contacted-to-Lead action must be removed for assessment enquiries");
assert.match(script, /convert_business_assessment_to_lead/, "The viewer must call the dedicated admin conversion RPC");
assert.match(script, /last-contacted timestamp/, "The viewer must disclose the new-lead contact-history rule");
assert.match(script, /link_existing|create_new/, "The viewer must support explicit link-existing and create-new actions");
assert.match(nav, /Review assessment/,
    "Assessment enquiries must route to the linked report");
assert.match(css, /\.bfa-workspace/,
    "The admin review screen must have a responsive assessment workspace layout");



// Retention controls must refresh against the assessment passed to each evidence card.
const retentionCardStart = script.indexOf("function renderManualEvidenceCard(parent, row, assessment, options = {})");
const retentionCardEnd = script.indexOf("\n    function appendManualSelect", retentionCardStart);
assert.ok(retentionCardStart >= 0 && retentionCardEnd > retentionCardStart,
    "Evidence cards must receive their parent assessment explicitly");
const retentionCard = script.slice(retentionCardStart, retentionCardEnd);
assert.equal(
    retentionCard.split("replaceManualEvidenceSection(parent.parentNode, parent, assessment)").length - 1,
    2,
    "Both setting and releasing a retention hold must refresh using the explicit assessment argument"
);
assert.ok(script.includes("renderManualEvidenceCard(section, row, item, {"),
    "The evidence history renderer must pass the current assessment into each evidence card");

// Provider-free manual evidence review contract.
const manualStart = script.indexOf("async function renderManualEvidenceSection(parent, item)");
const manualEnd = script.indexOf("async function showAssessment(id)", manualStart);
assert.ok(manualStart >= 0 && manualEnd > manualStart,
    "The admin viewer must render its provider-free manual evidence panel");
const manualPanel = script.slice(manualStart, manualEnd);
const manualConsentGuard = manualPanel.indexOf('if (!hasCurrentManualConsent)');
const manualWithdrawalLookup = manualPanel.indexOf('business_assessment_manual_evidence_withdrawals?select=');
const manualHistoryLookup = manualPanel.indexOf('const readEvidenceHistory = async () =>');
const manualForm = manualPanel.indexOf('element("form", "bfa-manual-evidence-form")');
const noConsentBranch = manualPanel.indexOf('if (!hasCurrentManualConsent)');
assert.ok(manualWithdrawalLookup >= 0 && manualWithdrawalLookup < manualConsentGuard &&
    manualConsentGuard < manualForm,
    "The withdrawal ledger must remain visible even if the current consent snapshot is absent");
assert.ok(manualHistoryLookup >= 0 && noConsentBranch > manualHistoryLookup &&
    manualConsentGuard < manualForm,
    "Prior evidence must remain available in a read-only view when consent is no longer current");
const noConsentSection = manualPanel.slice(manualConsentGuard, manualForm);
assert.match(noConsentSection, /await renderEvidenceHistory\(historicalRows, true\)/,
    "Historical evidence links must be hidden when the assessment lacks current manual consent");
assert.match(noConsentSection, /no new evidence can be added/i,
    "The no-consent view must explicitly disable further manual evidence capture");
assert.match(manualPanel, /bof-public-presence-manual-v2/,
    "The manual review panel must enforce the new consent version");
assert.match(manualPanel, /not_supplied/,
    "The manual review panel must support an explicit not-supplied status");
assert.match(manualPanel, /No search or external page lookup was performed/,
    "The not-supplied status must never imply an automatic search");
assert.match(manualPanel, /manualEvidenceUrl/,
    "Manual evidence URLs must pass safe public HTTP/HTTPS validation");
assert.match(manualPanel, /window\.open\(safeUrl, "_blank", "noopener,noreferrer"\)/,
    "A public page must open directly in the administrator's browser without opener or referrer access");
assert.match(manualPanel, /dedicated profile signed out of the destination platform/i,
    "The manual review panel must tell reviewers to use a dedicated signed-out browser profile");
assert.match(manualPanel, /not a network sandbox/i,
    "The admin reviewer must understand that a signed-out profile is not network isolation");
assert.match(manualPanel, /private\/local network/i,
    "The admin reviewer must be warned about public hosts that resolve or redirect to private networks");
assert.match(manualPanel, /cookies or session identifiers/i,
    "The manual review panel must disclose that normal browser cookies/session state may be sent");
assert.match(manualPanel, /\/auth\/v1\/user/,
    "The manual evidence insert must identify the authenticated administrator");
assert.match(manualPanel, /captured_by: user\.id/,
    "Each manual evidence record must be attributed to its author");
assert.match(manualPanel, /\/rest\/v1\/business_assessment_manual_evidence/,
    "Manual evidence must be written only to the dedicated evidence ledger");
assert.match(manualPanel, /identity_match_basis: matchBasis/,
    "The manual identity decision must retain its human-authored basis");
assert.doesNotMatch(manualPanel, /fetch\(|functions\/v1|SearXNG|Crawl4AI|TinyFish|provider\.search|provider\.fetch/i,
    "Opening or saving manual review must not call an external search, crawl, scrape or AI provider");
assert.match(manualPanel, /business_assessment_manual_evidence_withdrawals/,
    "The manual review panel must check for and record consent withdrawal");
assert.match(manualPanel, /identity_verified: true/,
    "A withdrawal record must state that the requester identity or authority was verified");
assert.match(manualPanel, /verificationCheckbox\.checked/,
    "The admin must explicitly confirm identity verification before recording withdrawal");
assert.match(manualPanel, /hideSourceLinks: hideSourceLinks === true/,
    "The shared evidence renderer must support suppressing destination links");
assert.match(manualPanel, /renderEvidenceHistory\(historicalRows, true\)/,
    "A withdrawn assessment must not offer links that would trigger further destination requests");
assert.match(manualPanel, /correctionTarget\.required = false/,
    "The optional correction selector must not block a new evidence observation");
assert.match(manualPanel, /supersedes_evidence_id/,
    "A new evidence record must be able to reference the record it corrects");
assert.match(manualPanel, /correction_reason/,
    "Corrections must include a reason linked to the earlier evidence record");
assert.doesNotMatch(manualPanel, /observed_at: new Date\(\)\.toISOString\(\)/,
    "The browser must not author the evidence review timestamp");
assert.doesNotMatch(script, /functions\/v1\/inspect-business-assessment/,
    "The admin viewer must no longer call the disabled automated inspection function");
assert.match(script, /noopener noreferrer nofollow/,
    "Stored public URLs must open without opener access or referrer disclosure");

// Exercise the production URL validator rather than only checking its source text.
const manualUrlStart = script.indexOf("    function manualEvidenceUrl(value) {");
const manualUrlEnd = script.indexOf("\n    function manualSourcePlatform", manualUrlStart);
assert.ok(manualUrlStart >= 0 && manualUrlEnd > manualUrlStart,
    "The manual evidence URL validator must be available for policy tests");
const manualUrlSource = script.slice(manualUrlStart, manualUrlEnd);
const validateManualEvidenceUrl = new Function(manualUrlSource + "\nreturn manualEvidenceUrl;")();
assert.equal(validateManualEvidenceUrl("https://example.co.za./path"), "https://example.co.za/path");
assert.equal(validateManualEvidenceUrl("https://localhost./admin"), null,
    "A DNS root dot must not bypass localhost rejection");
assert.equal(validateManualEvidenceUrl("https://metadata.google.internal./"), null,
    "A DNS root dot must not bypass metadata host rejection");
assert.equal(validateManualEvidenceUrl("https://printer.home.arpa./"), null,
    "Private home.arpa destinations must be rejected");
assert.equal(validateManualEvidenceUrl("https://store.lan/admin"), null,
    "Private .lan destinations must be rejected");
assert.equal(validateManualEvidenceUrl("https://intranet.corp/admin"), null,
    "Private .corp destinations must be rejected");
assert.equal(validateManualEvidenceUrl("https://router.home/admin"), null,
    "Private .home destinations must be rejected");
assert.equal(validateManualEvidenceUrl("http://2130706433/admin"), null,
    "Decimal-integer loopback addresses must be normalised and rejected");
assert.equal(validateManualEvidenceUrl("http://0x7f000001/admin"), null,
    "Hexadecimal loopback addresses must be normalised and rejected");
assert.equal(validateManualEvidenceUrl("http://0177.0.0.1/admin"), null,
    "Octal-style loopback addresses must be normalised and rejected");

// Exercise the actual Google Business Profile URL classifier.
const sourceHelperStart = script.indexOf("    function manualSourcePlatform(value)");
const sourceHelperEnd = script.indexOf("\n    function renderManualEvidenceCard", sourceHelperStart);
assert.ok(sourceHelperStart >= 0 && sourceHelperEnd > sourceHelperStart,
    "Source-platform and Google Business URL helpers must be available for policy tests");
const sourceHelpers = new Function(
    script.slice(sourceHelperStart, sourceHelperEnd) +
    "\nreturn { manualSourcePlatform, isManualGoogleBusinessUrl };"
)();
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://maps.app.goo.gl/abc"), true);
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://g.page/swayphics"), true);
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://maps.google.com/maps/"), true);
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://www.google.co.za/maps/place/x"), true);
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://maps.attacker.com/listing/"), false);
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://maps.google.com.attacker.example/maps/"), false);
assert.equal(sourceHelpers.isManualGoogleBusinessUrl("https://www.google.com.attacker.example/maps/"), false);

console.log("Business Opportunity Finder admin access, navigation and inspection-panel tests passed.");
