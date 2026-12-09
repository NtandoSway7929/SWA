"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "admin-dashboard", "index.html"), "utf8");
const script = fs.readFileSync(path.join(root, "admin-dashboard", "business-assessment-lead-history.js"), "utf8");
const css = fs.readFileSync(path.join(root, "admin-dashboard", "business-assessment-lead-history.css"), "utf8");

new Function(script);

assert.match(html, /business-assessment-lead-history\.js/,
    "The admin workspace must load the linked-assessment history module");
assert.match(html, /business-assessment-lead-history\.css/,
    "The admin workspace must load the linked-assessment history styles");
assert.match(script, /swayphicsAdminSessionReady/,
    "The module must wait for the verified admin session");
assert.match(script, /rpc\/is_swayphics_admin/,
    "The module must independently confirm administrator access");
assert.match(script, /business_assessments\?/,
    "The module must query linked assessment records through the Data API");
assert.match(script, /lead_id:\s*"eq\." \+/,
    "The history query must use the exact lead id, not business-name matching");
assert.match(script, /business-assessments\.html\?assessment=/,
    "Each history item must link to the corresponding full assessment report");
assert.match(script, /SELF-REPORTED|self_reported/,
    "The UI must preserve respondent-reported evidence classification");
assert.doesNotMatch(script, /submission_key/,
    "The lead profile must not retrieve assessment idempotency keys");
assert.doesNotMatch(script, /email|phone|contact_name/i,
    "The history request must not include or render respondent contact details");
assert.doesNotMatch(script, /SUPABASE_SERVICE_ROLE_KEY|service_role/i,
    "The browser module must not use a service-role credential");
assert.match(script, /const PRODUCTION_CONFIG/,
    "Production backend configuration must be explicit");
assert.match(script, /const STAGING_HOSTS/,
    "The staging configuration must be host-scoped");
assert.match(script, /url\.origin !== PRODUCTION_CONFIG\.url/,
    "Staging must reject accidental use of the production project");
assert.match(script, /if \(!config\) return;/,
    "Unknown preview hosts must fail closed before making requests");
assert.match(script, /sway-lead-profile-modal/,
    "The history must attach to the existing lead profile modal");
assert.match(css, /\.bfa-lead-history-card/,
    "Linked assessment history must have dedicated styles");

const configStart = script.indexOf("    const PRODUCTION_CONFIG");
const configEnd = script.indexOf("    const config = resolveSupabaseConfig", configStart);
assert.ok(configStart >= 0 && configEnd > configStart,
    "A testable runtime configuration resolver must exist");
const configSource = script.slice(configStart, configEnd);
const resolveConfig = new Function(
    configSource + "\nreturn resolveSupabaseConfig;"
)();

assert.equal(
    resolveConfig("swayphics.co.za", null).url,
    "https://sqifhribgsqfaxgtobsa.supabase.co",
    "Canonical production must use the production project"
);
assert.equal(
    resolveConfig("preview.example.vercel.app", {
        url: "https://isolated-staging.supabase.co",
        publishableKey: "sb_publishable_valid_test_key"
    }),
    null,
    "Unknown preview hosts must fail closed"
);
assert.equal(
    resolveConfig("swayphics-phase4-staging-preview-swayphics.vercel.app", {
        url: "https://sqifhribgsqfaxgtobsa.supabase.co",
        publishableKey: "sb_publishable_valid_test_key"
    }),
    null,
    "The staging host must reject the production project"
);
assert.deepEqual(
    resolveConfig("swayphics-phase4-staging-preview-swayphics.vercel.app", {
        url: "https://isolated-staging.supabase.co",
        publishableKey: "sb_publishable_valid_test_key"
    }),
    {
        url: "https://isolated-staging.supabase.co",
        publishableKey: "sb_publishable_valid_test_key"
    },
    "The exact staging host may use its separate public project configuration"
);

console.log("Business Opportunity Finder lead-history tests passed.");
