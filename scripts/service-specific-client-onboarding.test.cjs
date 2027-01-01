"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const portal = fs.readFileSync(path.join(root, "client-portal", "index.html"), "utf8");
const admin = fs.readFileSync(path.join(root, "admin-dashboard", "admin-workspace.js"), "utf8");
const migration = fs.readFileSync(path.join(root, "supabase", "migrations", "20270101090000_swayphics_service_specific_client_onboarding.sql"), "utf8");

for (const step of ["service-selection", "business", "catalogue", "offers", "journey", "story", "service-details", "assets", "review"]) {
  assert.ok(portal.includes('data-onboarding-step="' + step + '"'), "missing onboarding step: " + step);
}

for (const service of ["google_business_profile", "website", "brand_identity", "social_media", "graphic_design", "content_creation", "digital_marketing", "other"]) {
  assert.ok(portal.includes(service + ":{"), "missing service template: " + service);
  assert.ok(portal.includes("data-service-module=\"'+id+'\""), "service module renderer must bind its module ID dynamically.");
}

assert.match(portal, /function refreshSteps\(\)/);
assert.match(portal, /function serviceAnswersFromForm\(\)/);
assert.match(portal, /payload\.service_context=\{version:1/);
assert.match(portal, /serviceSelectionMarkup\(data,o\)/);
assert.match(portal, /serviceRequirementsMarkup\(o\)/);
assert.doesNotMatch(portal, /<h3>Website onboarding<\/h3>/);
assert.doesNotMatch(portal, /Business address or service area \*/);
assert.match(portal, /data-service-relevant="website,brand_identity,social_media,graphic_design,content_creation,digital_marketing"/);
assert.match(portal, /if\(key==="catalogue"\)return has\(\["website","social_media","digital_marketing","content_creation"\]\)/);
assert.match(portal, /if\(key==="offers"\)return has\(\["website","social_media","content_creation","digital_marketing"\]\)/);
assert.match(portal, /if\(key==="journey"\)return has\(\["website","social_media","digital_marketing"\]\)/);

const selectionStart = portal.indexOf("function selectedOnboardingServices(");
const selectionEnd = portal.indexOf("\nfunction serviceSelectionMarkup", selectionStart);
assert.ok(selectionStart >= 0 && selectionEnd > selectionStart, "service preselection helper must be independently testable.");
const selectionContext = {
  SERVICE_ONBOARDING_FIELDS: {
    google_business_profile: {}, website: {}, brand_identity: {}, social_media: {},
    graphic_design: {}, content_creation: {}, digital_marketing: {}, other: {}
  }
};
vm.runInNewContext(
  portal.slice(selectionStart, selectionEnd) + "\nthis.select = selectedOnboardingServices;",
  selectionContext
);
assert.deepEqual(
  Array.from(selectionContext.select({ client: {} }, { status: "draft", service_context: { selected_services: [] } })),
  [],
  "new prospects must choose a service rather than inherit a website default."
);
assert.deepEqual(
  Array.from(selectionContext.select({ client: { service_interest: "Google Business Profile optimisation" } }, { status: "draft", service_context: { selected_services: [] } })),
  ["google_business_profile"],
  "known GBP interest must preselect the GBP module."
);
assert.deepEqual(
  Array.from(selectionContext.select({ client: {} }, { id: "legacy-onboarding", service_context: {} })),
  ["website"],
  "legacy website onboarding must retain its historical classification."
);

assert.match(migration, /add column if not exists service_context jsonb/);
assert.match(migration, /jsonb_array_elements_text\(v_selected\)/);
assert.match(migration, /google_business_profile/);
assert.match(migration, /service_context=excluded\.service_context/);
assert.match(migration, /set service_context=jsonb_build_object/);
assert.match(migration, /where service_context->'selected_services'='\[\]'::jsonb/);
assert.match(migration, /v_legacy_payload boolean:=false/);
assert.match(migration, /if not v_legacy_payload then/);

assert.match(admin, /serviceContext = row && row\.service_context/);
assert.match(admin, /serviceRequirementsHtml/);
assert.match(admin, /Service-specific requirements/);
assert.match(admin, /selectedServiceIds/);

for (const [index, match] of Array.from(portal.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)).entries()) {
  if (match[1].trim()) new vm.Script(match[1], { filename: "client-portal-inline-" + index + ".js" });
}
new vm.Script(admin, { filename: "admin-workspace.js" });

console.log("Service-specific client onboarding tests passed.");
