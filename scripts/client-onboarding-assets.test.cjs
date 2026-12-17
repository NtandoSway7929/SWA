const assert = require("node:assert/strict");
const fs = require("node:fs");
const portal = fs.readFileSync("client-portal/index.html", "utf8");
const upload = fs.readFileSync("supabase/functions/upload-client-onboarding-assets/index.ts", "utf8");
const admin = fs.readFileSync("supabase/functions/admin-client-onboarding-assets/index.ts", "utf8");
const adminUi = fs.readFileSync("admin-dashboard/admin-onboarding-assets.js", "utf8");

assert.match(portal, /functions\/v1\/upload-client-onboarding-assets/);
assert.match(portal, /"apikey":\s*SUPABASE_PUBLISHABLE_KEY/);
assert.match(portal, /"Authorization":\s*"Bearer "\s*\+\s*SUPABASE_PUBLISHABLE_KEY/);
assert.match(upload, /client_onboarding_assets/);
assert.match(upload, /uploadedPaths/);
assert.match(upload, /portal\.assets_uploaded/);
assert.match(upload, /MAX_BATCH_BYTES/);
assert.match(admin, /auth\.getUser\(jwt\)/);
assert.match(admin, /admin_users/);
assert.match(admin, /createSignedUrl/);
assert.match(adminUi, /Review business assets/);
assert.match(adminUi, /Preview/);
assert.match(adminUi, /Download/);
assert.match(adminUi, /data-file-action="preview"/);
assert.match(adminUi, /URL.createObjectURL/);
assert.doesNotMatch(adminUi, /target="_blank"/);
assert.doesNotMatch(adminUi, /window\.location\.href/);
console.log("Client onboarding asset delivery checks passed.");

assert.match(adminUi, /sway-client360-modal/);
assert.match(adminUi, /sway-client360-assets/);
assert.match(adminUi, /data-client360/);
assert.match(adminUi, /data-notification-entity-id/);

assert.match(portal, /"x-client-portal-token":\s*token/);
const uploadFormStart = portal.indexOf('const formData=new FormData();files.forEach(function(file){formData.append("files",file,file.name)});');
assert.notEqual(uploadFormStart, -1, "onboarding upload form must be present");
const uploadRequestEnd = portal.indexOf("const result=await response.json()", uploadFormStart);
const uploadRequest = portal.slice(uploadFormStart, uploadRequestEnd === -1 ? undefined : uploadRequestEnd);
assert.match(uploadRequest, /"x-client-portal-token":token/);
assert.doesNotMatch(uploadRequest, /formData\\.append\\("token",\\s*token\\)/);
assert.match(upload, /req\.headers\.get\("x-client-portal-token"\)/);
