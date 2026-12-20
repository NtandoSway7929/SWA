"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const adminOrigin = "https://admin.swayphics.co.za";

const corsWrappedFunctions = [
  "supabase/functions/send-email/index.ts",
  "supabase/functions/reconcile-payment/index.ts",
  "supabase/functions/deliver-payment-receipt/index.ts",
  "supabase/functions/admin-manual-payment/index.ts",
  "supabase/functions/bank-transfer/index.ts",
  "supabase/functions/admin-client-onboarding-assets/index.ts",
  "supabase/functions/delete-email-messages/index.ts",
  "supabase/functions/sync-email-inbox/index.ts",
];

for (const file of corsWrappedFunctions) {
  test(file + " supports restricted CORS for the admin subdomain", () => {
    const source = read(file);
    assert.ok(source.includes(adminOrigin), "admin origin is missing");
    assert.match(source, /withAdminSubdomainCors/);
    assert.match(source, /Access-Control-Allow-Origin/);
    assert.match(source, /Vary.*Origin/);
    assert.match(source, /Origin not allowed/);
  });
}

test("booking calendar function adds admin origin and retains the existing website origins", () => {
  const source = read("supabase/functions/swayphics-bookings/index.ts");
  for (const origin of [
    "https://swayphics.co.za",
    "https://www.swayphics.co.za",
    "https://booking.swayphics.co.za",
    adminOrigin,
  ]) {
    assert.ok(source.includes('"' + origin + '"'), "missing origin: " + origin);
  }
  assert.match(source, /ALLOWED_ORIGINS\.has\(origin\)/);
});

test("admin domain route and legacy path redirect checks remain enabled", () => {
  const workflow = read(".github/workflows/validate-site.yml");
  assert.match(workflow, /node --test scripts\/admin-domain\.test\.cjs/);
});


test("client portal subdomain is explicitly allowlisted for portal APIs", () => {
  const portalOrigin = "https://clients.swayphics.co.za";
  for (const file of ["supabase/functions/_shared/yoco.ts", "supabase/functions/client-portal-documents/index.ts", "supabase/functions/upload-client-onboarding-assets/index.ts", "supabase/functions/bank-transfer/index.ts"]) {
    assert.ok(read(file).includes(portalOrigin), "client portal origin is missing from " + file);
  }
  assert.match(read("supabase/functions/_shared/yoco.ts"), /ALLOWED_ORIGINS\.has\(origin\)/);
  assert.match(read("supabase/functions/_shared/yoco.ts"), /withAllowedOriginCors/);
});
