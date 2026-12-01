"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const config = read("supabase/config.toml");
const functionSource = read("supabase/functions/inspect-business-assessment/index.ts");
const provider = read("supabase/functions/_shared/business-assessment-evidence.mjs");
const providerFacade = read("supabase/functions/inspect-business-assessment/provider.mjs");
const migration = read("supabase/migrations/20261126193000_business_assessment_evidence_inspection.sql");
const submissionRules = read("supabase/functions/submit-business-assessment/rules.mjs");
const publicForm = read("business-opportunity-finder/index.html");
const privacyPolicy = read("privacy-policy/index.html");
const publicScript = read("business-opportunity-finder/business-opportunity-finder.js");
const adminScript = read("admin-dashboard/business-assessments.js");
const adminCss = read("admin-dashboard/business-assessments.css");
const adminAssessmentsPage = read("admin-dashboard/business-assessments.html");

new Function(publicScript);
new Function(adminScript);

assert.match(config, /\[functions\.inspect-business-assessment\]\s*\nverify_jwt = true/,
    "The inspection function must use Supabase gateway JWT verification");
assert.match(functionSource, /BOF_OPEN_SOURCE_PROVIDER_ENABLED/,
    "Open-source provider activation must be controlled by a server-side feature flag");
assert.match(functionSource, /Deno\.env\.get\("BOF_OPEN_SOURCE_PROVIDER_ENABLED"\) === "true"/,
    "Open-source provider activation must default off");
assert.match(functionSource, /BOF_OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE/,
    "The provider review reference must be required for activation and recorded on each run");
assert.match(functionSource, /const RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED = false/,
    "External processing of real assessment data must remain hard-disabled in this build");
assert.match(functionSource, /RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED &&\\s*\\n\\s*OPEN_SOURCE_PROVIDER_ENABLED/,
    "Environment variables and review references must not override the respondent-data egress block");

assert.match(functionSource, /provider_review_reference: OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE/,
    "Each inspection run must retain the approved provider review reference");
assert.match(functionSource, /BOF_SEARCH_BASE_URL/);
assert.match(functionSource, /BOF_CRAWL_BASE_URL/);
assert.match(functionSource, /BOF_CRAWL_API_TOKEN/);
assert.match(functionSource, /BOF_CLOUDFLARE_ACCESS_CLIENT_ID/);
assert.match(functionSource, /BOF_CLOUDFLARE_ACCESS_CLIENT_SECRET/);
const approvalGateIndex = functionSource.indexOf("if (!OPEN_SOURCE_PROVIDER_APPROVED)");
const inspectionRunInsertIndex = functionSource.search(/\.from\("business_assessment_inspections"\)\s*\.insert\(/);
assert.ok(approvalGateIndex >= 0 && approvalGateIndex < inspectionRunInsertIndex,
    "The provider review gate must run before an inspection record is created or provider work is scheduled");
const handlerSource = functionSource.slice(functionSource.indexOf("Deno.serve("));
const handlerProviderGate = handlerSource.indexOf("if (!OPEN_SOURCE_PROVIDER_APPROVED)");
const handlerProviderCreate = handlerSource.indexOf("inspectionProvider = createInspectionProvider()");
const handlerRunInsert = handlerSource.search(/\\.from\\("business_assessment_inspections"\\)\\s*\\.insert\\(/);
assert.ok(handlerProviderGate >= 0 && handlerProviderGate < handlerProviderCreate &&
    handlerProviderCreate < handlerRunInsert,
    "The hard-disabled provider gate must run before provider construction and queue insertion");
assert.match(functionSource, /createOpenSourceInspectionProvider/,
    "The inspection worker must use the separately tested SearXNG/Crawl4AI adapter");
assert.match(functionSource, /provider\.search\(/,
    "The worker must discover candidate public pages through SearXNG");
assert.match(functionSource, /provider\.fetch\(/,
    "The worker must fetch only the bounded selected public URLs through Crawl4AI");
assert.doesNotMatch(functionSource, /TinyFish|tinyfish|TINYFISH/i,
    "The live BOF inspection worker must not call TinyFish or read TinyFish secrets");
assert.match(functionSource, /auth\.getUser/,
    "The inspection function must verify the caller's Supabase identity");
assert.match(functionSource, /rpc\("is_swayphics_admin"\)/,
    "The inspection function must verify the Swayphics administrator role");
assert.match(functionSource, /presence\.inspection_consent !== true/,
    "The server must independently enforce inspection consent");
assert.match(functionSource, /presence\.inspection_consent_version !== CONSENT_VERSION/,
    "The server must enforce the current consent version");
assert.match(functionSource, /EdgeRuntime\.waitUntil\(task\)/,
    "The function must persist a run and schedule its bounded background worker");
assert.match(functionSource, /business_assessment_inspections/,
    "The function must persist inspection run state");
assert.match(functionSource, /business_assessment_evidence/,
    "The function must persist source-specific evidence");
assert.match(functionSource, /let evidencePersisted = false/,
    "The worker must track whether its evidence batch has already been persisted");
assert.match(functionSource, /evidenceRows\.length && !evidencePersisted/,
    "A later run-status failure must not insert the same evidence batch a second time");
assert.match(functionSource, /if \(completionUpdateError\) throw new Error/,
    "A failed completion-status write must be treated as an inspection failure");
assert.match(functionSource, /not_found_in_search/,
    "A search miss must be represented as a source status, not a factual absence claim");
assert.ok(functionSource.includes("google.co.za"),
    "South African Google Maps URLs must be included in profile discovery");
assert.match(functionSource, /needs_admin_review/,
    "Ambiguous source identities must be flagged for administrator review");
assert.match(functionSource, /stale_worker/,
    "An abandoned active run must be detectable and retryable");
assert.doesNotMatch(functionSource, /console\.(log|error)\([^)]*(TINYFISH_API_KEY|SERVICE_ROLE_KEY)/,
    "Provider and service credentials must never be logged");

assert.ok(providerFacade.includes('export * from "../_shared/business-assessment-evidence.mjs"'),
    "The inspection-local facade must re-export the canonical shared module");
assert.match(provider, /export function normalisePublicUrl/,
    "User-supplied URLs must pass server-side public URL validation");
assert.match(provider, /export function matchBusinessIdentity/,
    "Source identity matching must be explicit and testable");
assert.match(provider, /sourceType === "website"/,
    "A website must have an independent registered-domain identity signal");
assert.match(provider, /sourceType === "social_profile"/,
    "A social profile must have an independent profile-URL identity signal");
assert.match(provider, /url\.search = ""/,
    "Stored non-Google source URLs must not retain query tokens or tracking parameters");
assert.match(functionSource, /missingSocialPlatforms/,
    "Supplying one social URL must not disable discovery of missing supported platforms");
assert.match(functionSource, /const candidateUrl = safePublicUrl\(item\.url\)/,
    "Malformed search-result URLs must be skipped instead of aborting inspection");
assert.match(functionSource, /sourceType: candidate\.source_type/,
    "The source type and final URL must be used for identity validation");
assert.match(provider, /export function sanitiseExcerpt/,
    "Stored evidence excerpts must be sanitised and bounded");
assert.match(provider, /export function mapInspectionFetchError/,
    "Open-source crawler errors must map to explicit source statuses");

assert.match(migration, /alter table public\.business_assessment_inspections enable row level security/i);
assert.match(migration, /alter table public\.business_assessment_evidence enable row level security/i);
assert.match(migration, /revoke all on table public\.business_assessment_inspections from public, anon, authenticated/i);
assert.match(migration, /revoke all on table public\.business_assessment_evidence from public, anon, authenticated/i);
assert.match(migration, /is_swayphics_admin\(\)/i,
    "Only authenticated Swayphics admins may read inspection evidence");
assert.match(migration, /unique \(assessment_id, idempotency_key\)/i,
    "An inspection request must be idempotent at the database level");
assert.match(migration, /provider_review_reference text not null/i,
    "Every stored inspection run must identify the approved open-source provider review");
assert.match(migration, /provider text not null default .open_source./i,
    "New inspection runs must record the open-source provider");

assert.match(submissionRules, /normalizePublicPresence/,
    "Assessment submission must normalise the optional public-presence permission");
assert.match(submissionRules, /inspection_consent_version/,
    "Assessment submission must preserve the consent version");
assert.match(submissionRules, /detectPlatform/,
    "Submitted social links must be checked against their claimed platform");

assert.match(publicForm, /bof-inspection-consent/,
    "The public assessment must present a separate inspection permission control");
assert.match(publicForm, /separate from any request for Swayphics to contact me/i,
    "The public notice must explicitly separate inspection consent from contact permission");
assert.match(publicForm, /SearXNG/,
    "The consent notice must identify the discovery service");
assert.match(publicForm, /Crawl4AI/,
    "The consent notice must identify the page-retrieval service");
assert.match(publicForm, /public search engines configured in that service/i,
    "The consent notice must explain that external search engines may receive search terms");
assert.match(publicForm, /assessment answers, email address, telephone number and contact-request details are not sent/i,
    "The consent notice must disclose the narrow data flow");
assert.match(publicForm, /currently disabled/i,
    "The consent notice must not imply that live inspection is active");
assert.match(publicForm, /separate from any request for Swayphics to contact me/i,
    "The public notice must keep inspection consent separate from contact permission");
assert.match(privacyPolicy, /Business Opportunity Finder public-presence inspection is currently disabled/i,
    "The Privacy Policy must state that live open-source inspection is not yet enabled");
assert.match(privacyPolicy, /SearXNG discovery service/i);
assert.match(privacyPolicy, /Crawl4AI page-retrieval service/i);
assert.match(privacyPolicy, /specific enabled search engines will be identified in this Policy before live inspection is activated/i,
    "The Privacy Policy must require disclosure of the actual enabled search engine list");
assert.doesNotMatch(privacyPolicy, /TinyFish/i,
    "The current provider disclosure must not describe TinyFish as the BOF inspection provider");
assert.equal((provider.match(/bof-public-presence-open-source-v1/) || []).length, 1,
    "The shared source consent version must be explicitly versioned");
assert.match(publicScript, /bof-public-presence-open-source-v1/,
    "The browser consent version must match the server-side version");
assert.match(publicScript, /buildPublicPresencePayload/,
    "The public page must only submit the optional public-presence payload through the assessment flow");
assert.match(publicScript, /inspection_consent: false/,
    "Without explicit consent, no inspection permission is sent");
assert.match(adminScript, /provider_review_reference/,
    "The admin evidence viewer must read the open-source provider review reference");
assert.match(adminScript, /Provider review reference:/,
    "The admin evidence viewer must display the provider review reference");
assert.doesNotMatch(publicScript, /TINYFISH_API_KEY|SERVICE_ROLE_KEY/,
    "The public browser must not contain provider or service-role credentials");

assert.ok(adminAssessmentsPage.includes("business-assessments.css?v=20261126-phase4-inspection-1"));
assert.ok(adminAssessmentsPage.includes("business-assessments.js?v=20261201-open-source-inspection-1"));
assert.match(adminScript, /functions\/v1\/inspect-business-assessment/,
    "The private admin viewer must trigger the inspection Edge Function");
assert.match(adminScript, /window\.confirm/,
    "The admin must confirm the public source groups before inspection");
assert.match(adminScript, /business_assessment_inspections\?select=/,
    "The admin viewer must read the versioned inspection run history");
assert.match(adminScript, /business_assessment_evidence\?select=/,
    "The admin viewer must read source-specific evidence");
assert.match(adminScript, /renderInspectionSection/,
    "The admin viewer must render the evidence panel");
assert.doesNotMatch(adminScript, /SERVICE_ROLE_KEY|service_role/i,
    "The browser must not use the service-role credential");
assert.match(adminCss, /\.bfa-inspection-status/,
    "Inspection statuses must have a readable text-first presentation");

console.log("Business Opportunity Finder evidence inspection access, consent and privacy contract tests passed.");

// Runtime privacy regression: without explicit, current-version inspection consent,
// submitted URLs must be discarded rather than retained for later inspection.
async function verifyPublicPresenceConsentPrivacy() {
    const { normalizeAssessmentPayload, ASSESSMENT_VERSION } = await import(
        "../supabase/functions/submit-business-assessment/rules.mjs"
    );
    const basePayload = (publicPresence) => ({
        assessment_version: ASSESSMENT_VERSION,
        submission_key: "00000000-0000-4000-8000-000000000001",
        business_profile: {
            business_name: "Consent Test Studio",
            location: "Pretoria",
            ...(publicPresence === undefined ? {} : { public_presence: publicPresence })
        },
        responses: [
            { question_id: "industry", answer: "beauty_personal_care" },
            { question_id: "discovery", answer: ["instagram"] },
            { question_id: "contactMethods", answer: ["whatsapp"] },
            { question_id: "friction", answer: ["missed_followups"] },
            { question_id: "priority", answer: "enquiries" }
        ]
    });

    const unconsented = normalizeAssessmentPayload(basePayload({
        inspection_consent: false,
        inspection_consent_version: "stale-or-irrelevant",
        website_url: "https://example.com/?private_tracking=1",
        google_business_profile_url: "https://maps.app.goo.gl/example",
        social_profile_urls: [
            { platform: "instagram", url: "https://www.instagram.com/example/?token=private" }
        ]
    }));
    assert.deepEqual(unconsented.businessProfile.public_presence, {
        inspection_consent: false
    }, "Without inspection consent, all submitted public URLs and consent metadata must be discarded");

    const omitted = normalizeAssessmentPayload(basePayload(undefined));
    assert.deepEqual(omitted.businessProfile.public_presence, {
        inspection_consent: false
    }, "Omitting the optional consent must not retain any public-presence data");

    assert.throws(
        () => normalizeAssessmentPayload(basePayload({
            inspection_consent: true,
            inspection_consent_version: "outdated-consent-version"
        })),
        /consent version is not supported/,
        "An unsupported consent version must be rejected"
    );

    console.log("Business Opportunity Finder public-presence consent privacy runtime tests passed.");
}

verifyPublicPresenceConsentPrivacy().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

