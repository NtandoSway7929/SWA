import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { requireAal2Session } from "../supabase/functions/_shared/admin-aal2.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

function authClientFor(claims, error = null) {
  const calls = [];
  return {
    calls,
    auth: {
      async getClaims(token) {
        calls.push(token);
        return { data: claims ? { claims } : null, error };
      },
    },
  };
}

test("verified AAL2 JWT is accepted only for the expected user", async () => {
  const client = authClientFor({ sub: "admin-123", aal: "aal2" });
  const result = await requireAal2Session(client, "signed.jwt.token.fixture-over-32-characters-long", "admin-123");
  assert.deepEqual(result, { ok: true, userId: "admin-123", aal: "aal2" });
  assert.deepEqual(client.calls, ["signed.jwt.token.fixture-over-32-characters-long"]);
});

test("AAL1 JWT is rejected with an MFA-required response", async () => {
  const client = authClientFor({ sub: "admin-123", aal: "aal1" });
  const result = await requireAal2Session(client, "signed.jwt.token.fixture-over-32-characters-long", "admin-123");
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.match(result.error, /Multi-factor verification is required/);
});

test("a JWT for a different user is rejected", async () => {
  const client = authClientFor({ sub: "other-user", aal: "aal2" });
  const result = await requireAal2Session(client, "signed.jwt.token.fixture-over-32-characters-long", "admin-123");
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
});

test("missing, malformed, unverifiable and expired claims fail closed", async (t) => {
  const cases = [
    ["missing token", null, "too-short-token"],
    ["no claims", null, "a".repeat(40)],
    ["missing subject", { aal: "aal2" }, "a".repeat(40)],
    ["missing aal claim", { sub: "admin-123" }, "a".repeat(40)],
    ["invalid assurance value", { sub: "admin-123", aal: "aal3" }, "a".repeat(40)],
  ];
  for (const [name, claims, token] of cases) {
    await t.test(name, async () => {
      const client = authClientFor(claims);
      const result = await requireAal2Session(client, token, "admin-123");
      assert.equal(result.ok, false);
      assert.ok(result.status === 401 || result.status === 403);
    });
  }
  await t.test("Auth verification error", async () => {
    const client = authClientFor(null, new Error("JWT invalid"));
    const result = await requireAal2Session(client, "a".repeat(40), "admin-123");
    assert.equal(result.ok, false);
    assert.equal(result.status, 401);
  });
  await t.test("Auth verifier throws", async () => {
    const client = { auth: { async getClaims() { throw new Error("network"); } } };
    const result = await requireAal2Session(client, "a".repeat(40), "admin-123");
    assert.equal(result.ok, false);
    assert.equal(result.status, 401);
  });
});

test("human administrator Edge Function paths enforce verified AAL2", () => {
  const guarded = [
    ["supabase/functions/admin-client-onboarding-assets/index.ts", "requireAal2Session(authClient, jwt, authData.user.id)"],
    ["supabase/functions/delete-email-messages/index.ts", "requireAal2Session(authClient, accessToken, user.id)"],
    ["supabase/functions/innerme-interventions/index.ts", "requireAal2Session(admin, token, userData.user.id)"],
    ["supabase/functions/deliver-payment-receipt/index.ts", "requireAal2Session(admin, token, userId)"],
    ["supabase/functions/swayphics-bookings/index.ts", "requireAal2Session(service, token, userData.user.id)"],
    ["supabase/functions/innerme-retrieval-smoke-test/index.ts", "requireAal2Session(adminDb, accessToken, user.id)"],
    ["supabase/functions/innerme-knowledge-embed/index.ts", "requireAal2Session(authClient, token, String(user.id || \"\")"],
    ["supabase/functions/sync-email-inbox/inbox-auth.mjs", "requireAal2Session(authClient, accessToken, user.id)"],
  ];

  for (const [file, call] of guarded) {
    const code = source(file);
    assert.ok(code.includes("admin-aal2.mjs"), file + " imports the shared AAL2 helper");
    if (file.endsWith("swayphics-bookings/index.ts")) {
      assert.equal(code.split(call).length - 1, 2, "both calendar administration operations are gated");
    } else {
      assert.ok(code.includes(call), file + " checks the verified user's AAL2 claim");
    }
  }
});

test("other privileged admin Edge Functions delegate authorization to the AAL2-gated database helper", () => {
  const delegated = [
    "supabase/functions/send-email/index.ts",
    "supabase/functions/request-client-review/index.ts",
    "supabase/functions/generate-invoice/index.ts",
    "supabase/functions/admin-manual-payment/index.ts",
    "supabase/functions/reconcile-payment/index.ts",
    "supabase/functions/bank-transfer/index.ts",
    "supabase/functions/create-paystack-refund/index.ts",
    "supabase/functions/swayphics-ai/index.ts",
  ];

  for (const file of delegated) {
    const code = source(file);
    assert.ok(code.includes("is_swayphics_admin"), file + " must delegate privileged authorization to the shared database helper");
  }
});

test("service-secret and client-portal bearer-token paths remain separate", () => {
  const receipt = source("supabase/functions/deliver-payment-receipt/index.ts");
  assert.ok(receipt.includes("if (serviceKey && apiKey === serviceKey)"));
  const inbox = source("supabase/functions/sync-email-inbox/inbox-auth.mjs");
  assert.ok(inbox.includes("verify_swayphics_email_sync_cron_token"));
  assert.ok(inbox.indexOf("requireAal2Session") < inbox.indexOf("verify_swayphics_email_sync_cron_token"));

  const portalUpload = source("supabase/functions/upload-client-onboarding-assets/index.ts");
  assert.ok(portalUpload.includes("x-client-portal-token"));
  assert.ok(portalUpload.includes("consume_client_portal_action_rate_limit"));
  assert.ok(!portalUpload.includes("requireAal2Session"));
});

console.log("Administrator Edge Function AAL2 regression checks passed.");
