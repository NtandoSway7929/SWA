const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");

const upgrades = read("supabase/swayphics-dashboard-upgrades.sql");
const budgetMigration = read("supabase/migrations/20261118074618_budget_entry_receipts.sql");
const emailMigration = read("supabase/migrations/20261107085000_rich_inbound_email_rendering.sql");
const proofMigration = read("supabase/migrations/20261113084221_bank_transfer_submissions.sql");
const receiptMigration = read("supabase/migrations/202611210001_payment_receipt_email_delivery.sql");
const bankTransfer = read("supabase/functions/bank-transfer/index.ts");
const receiptFunction = read("supabase/functions/deliver-payment-receipt/index.ts");
const emailSync = read("supabase/functions/sync-email-inbox/index.ts");
const fixture = read("supabase/tests/storage-access-control-baseline.sql");

function policyBlock(source, policyName) {
  const escaped = policyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(new RegExp(
    String.raw`create policy\\s+"${escaped}"[\\s\\S]*?;`,
    "i",
  ));
  assert.ok(match, `Missing production policy: ${policyName}`);
  return match[0];
}

test("portfolio bucket remains public, while metadata and uploads stay folder-scoped", () => {
  const readPolicy = policyBlock(upgrades, "Admin can view portfolio object metadata");
  const uploadPolicy = policyBlock(upgrades, "Admin can upload portfolio images");

  for (const policy of [readPolicy, uploadPolicy]) {
    assert.match(policy, /bucket_id\\s*=\\s*'portfolio'/i);
    assert.match(policy, /storage\\.foldername\\(name\\)\\)\\[1\\]\\s*=\\s*'projects'/i);
    assert.match(policy, /auth\\.uid\\(\\)\\s*=\\s*'[0-9a-f-]{36}'::uuid/i);
    assert.match(policy, /to authenticated/i);
  }

  assert.match(fixture, /'portfolio',\\s*'portfolio',\\s*true/i);
  assert.match(fixture, /storage\\.foldername\\(name\\)\\)\\[1\\]\\s*=\\s*'projects'/i);
});

test("client-file CRUD policies all require an active Swayphics administrator", () => {
  const names = [
    "Swayphics admins can read client files",
    "Swayphics admins can upload client files",
    "Swayphics admins can update client files",
    "Swayphics admins can delete client files",
  ];

  for (const name of names) {
    const policy = policyBlock(upgrades, name);
    assert.match(policy, /bucket_id\\s*=\\s*'swayphics-client-files'/i);
    assert.match(policy, /public\\.is_swayphics_admin\\(\\)/i);
    assert.match(policy, /to authenticated/i);
  }
});

test("email attachment direct reads are admin-scoped and no user write policy is defined", () => {
  const policy = policyBlock(emailMigration, "Swayphics admins can read email attachments");
  assert.match(policy, /for select/i);
  assert.match(policy, /to authenticated/i);
  assert.match(policy, /bucket_id\\s*=\\s*'swayphics-email-attachments'/i);
  assert.match(policy, /public\\.is_swayphics_admin\\(\\)/i);
  assert.doesNotMatch(emailMigration, /create policy[\\s\\S]{0,160}swayphics-email-attachments[\\s\\S]{0,160}for (?:insert|update|delete)/i);
});

test("budget receipt read, upload and delete remain owner-only", () => {
  const names = [
    "Swayphics owners can read budget receipt files",
    "Swayphics owners can upload budget receipt files",
    "Swayphics owners can delete budget receipt files",
  ];

  for (const name of names) {
    const policy = policyBlock(budgetMigration, name);
    assert.match(policy, /bucket_id\\s*=\\s*'swayphics-budget-receipts'/i);
    assert.match(policy, /public\\.is_swayphics_owner\\(\\)/i);
    assert.match(policy, /to authenticated/i);
  }

  assert.doesNotMatch(budgetMigration, /create policy[\\s\\S]{0,180}for update[\\s\\S]{0,180}swayphics-budget-receipts/i);
});

test("payment proof and receipt buckets stay private and have no direct user Storage policies", () => {
  assert.match(
    proofMigration,
    /'swayphics-payment-proofs'[\\s\\S]{0,100}'swayphics-payment-proofs'[\\s\\S]{0,80}false/i,
  );
  assert.match(
    receiptMigration,
    /values \\('swayphics-payment-receipts','swayphics-payment-receipts',false/i,
  );
  assert.doesNotMatch(proofMigration, /create policy[\\s\\S]*?on storage\\.objects/i);
  assert.doesNotMatch(receiptMigration, /create policy[\\s\\S]*?on storage\\.objects/i);
  assert.match(fixture, /swayphics-payment-proofs[\\s\\S]*?false/i);
  assert.match(fixture, /swayphics-payment-receipts[\\s\\S]*?false/i);
});

test("bank-transfer proof uploads require a valid active portal token", () => {
  const resolverStart = bankTransfer.indexOf("async function resolvePortalToken");
  const resolverEnd = bankTransfer.indexOf("function createServiceClient", resolverStart);
  assert.ok(resolverStart >= 0 && resolverEnd > resolverStart);
  const resolver = bankTransfer.slice(resolverStart, resolverEnd);

  assert.match(resolver, /rawToken\\.length\\s*<\\s*32/);
  assert.match(resolver, /rawToken\\.length\\s*>\\s*512/);
  assert.match(resolver, /\\.eq\\("active",\\s*true\\)/);

  const multipartStart = bankTransfer.indexOf('if (contentType.startsWith("multipart/form-data"))');
  const multipartEnd = bankTransfer.indexOf("const body = await req.json()", multipartStart);
  assert.ok(multipartStart >= 0 && multipartEnd > multipartStart);
  const multipartFlow = bankTransfer.slice(multipartStart, multipartEnd);
  assert.ok(multipartFlow.indexOf("deps.resolvePortal(admin, token)") < multipartFlow.indexOf("submitProof("));
});

test("payment-proof signed URL action is behind administrator authorization and expires after five minutes", () => {
  const authorization = bankTransfer.indexOf("const authorization = await authorizeAdmin(req, deps)");
  const proofAction = bankTransfer.indexOf('if (action === "proof")');
  assert.ok(authorization >= 0 && proofAction > authorization);
  assert.match(bankTransfer, /createSignedUrl\\(data\\.proof_storage_path,\\s*300\\)/);
});

test("payment-receipt delivery authorizes its caller before sending", () => {
  const serve = receiptFunction.indexOf("Deno.serve(async (req: Request) =>");
  const authorization = receiptFunction.indexOf("const authorization = await authorize(req, admin)", serve);
  const sending = receiptFunction.indexOf("return await sendReceipt(admin", authorization);
  assert.ok(serve >= 0 && authorization > serve && sending > authorization);
  assert.match(receiptFunction, /admin_users[\\s\\S]*?eq\\("active",\\s*true\\)/);
  assert.match(receiptFunction, /serviceKey && apiKey === serviceKey/);
});

test("email sync validates a user JWT or a Vault-backed cron token before mailbox access", () => {
  assert.match(emailSync, /authSupabase\\.auth\\.getUser\\(accessToken\\)/);
  assert.match(emailSync, /verify_swayphics_email_sync_cron_token/);
  assert.match(emailSync, /scheduledResult\\.data !== true/);
  assert.match(emailMigration, /public\\.is_swayphics_admin\\(\\)/);
});
