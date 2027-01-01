"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const portal=fs.readFileSync(path.join(root,"client-portal","index.html"),"utf8");
const admin=fs.readFileSync(path.join(root,"admin-dashboard","admin-workspace.js"),"utf8");
const migration=fs.readFileSync(path.join(root,"supabase","migrations","20270101090000_swayphics_service_specific_client_onboarding.sql"),"utf8");

for(const key of ["service-selection","service-details","business","catalogue","offers","journey","story","assets","review"]) {
  assert.ok(portal.includes('data-onboarding-step="'+key+'"'),"missing onboarding step "+key);
}
for(const key of ["google_business_profile","website","brand_identity","social_media","graphic_design","content_creation","digital_marketing","other"]) {
  assert.ok(portal.includes(key+':{'),"missing service onboarding template "+key);
}
assert.match(portal,/function refreshSteps\(\)/);
assert.match(portal,/function serviceAnswersFromForm/);
assert.match(portal,/payload\.service_context=\{version:1/);
assert.match(portal,/serviceSelectionMarkup\(data,o\)/);
assert.match(portal,/serviceRequirementsMarkup\(o\)/);
assert.doesNotMatch(portal,/<h3>Website onboarding<\/h3>/);
assert.doesNotMatch(portal,/Business address or service area \*/);
assert.match(migration,/add column if not exists service_context jsonb/);
assert.match(migration,/jsonb_array_elements_text\(v_selected\)/);
assert.match(migration,/google_business_profile/);
assert.match(migration,/service_context=excluded\.service_context/);
assert.match(admin,/serviceContext = row && row\.service_context/);
assert.match(admin,/serviceRequirementsHtml/);
assert.match(admin,/Service-specific requirements/);

for(const [index,match] of Array.from(portal.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)).entries()) {
  if(match[1].trim()) new vm.Script(match[1],{filename:"client-portal-inline-"+index+".js"});
}
console.log("Service-specific client onboarding tests passed.");
