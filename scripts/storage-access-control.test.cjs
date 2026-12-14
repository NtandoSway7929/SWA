const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(root, relativePath), "utf8");
const compact = (value) => value.toLowerCase().replace(/\s+/g, " ");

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
  const marker = `create policy "${policyName}"`.toLowerCase();
  const start = source.toLowerCase().indexOf(marker);
  assert.ok(start >= 0, `Missing production policy: ${policyName}`);
  const end = source.indexOf(";", start);
  assert.ok(end > start, `Unterminated production policy: ${policyName}`);
  return compact(source.slice(start, end + 1));
}

test("portfolio fixture preserves the observed public bucket and folder-scoped metadata/upload policies", () => {
  const readPolicy = policyBlock(fixture, "Admin can view portfolio object metadata");
  const uploadPolicy = policyBlock(fixture, "Admin can upload portfolio images");

  for (const policy of [readPolicy, uploadPolicy]) {
    assert.ok(policy.includes("bucket_id='portfolio'"));
    assert.ok(policy.includes("(storage.foldername(name))[1]='projects'"));
    assert.ok(policy.includes("auth.uid()='11111111-1111-4111-8111-111111111111'::uuid"));
    assert.ok(policy.includes("to authenticated"));
  }

  assert.ok(compact(fixture).includes("'portfolio', 'portfolio', true"));
  assert.ok(compact(fixture).includes("create table public.storage_access_control_objects"));
  assert.ok(compact(fixture).includes("alter table public.storage_access_control_objects enable row level security"));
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
    assert.ok(policy.includes("bucket_id = 'swayphics-client-files'"));
    assert.ok(policy.includes("public.is_swayphics_admin()"));
    assert.ok(policy.includes("to authenticated"));
  }
});

test("email attachment direct reads are admin-scoped and no user write policy is defined", () => {
  const policy = policyBlock(emailMigration, "Swayphics admins can read email attachments");
  assert.ok(policy.includes("for select"));
  assert.ok(policy.includes("to authenticated"));
  assert.ok(policy.includes("bucket_id = 'swayphics-email-attachments'"));
  assert.ok(policy.includes("public.is_swayphics_admin()"));
  assert.equal(compact(emailMigration).includes("create policy") &&
    /create policy[\s\S]*?for (insert|update|delete)/i.test(emailMigration), false);
});

test("budget receipt read, upload and delete remain owner-only", () => {
  const names = [
    "Swayphics owners can read budget receipt files",
    "Swayphics owners can upload budget receipt files",
    "Swayphics owners can delete budget receipt files",
  ];

  for (const name of names) {
    const policy = policyBlock(budgetMigration, name);
    assert.ok(policy.includes("bucket_id = 'swayphics-budget-receipts'"));
    assert.ok(policy.includes("public.is_swayphics_owner()"));
    assert.ok(policy.includes("to authenticated"));
  }

  assert.equal(/create policy[\s\S]*?for update[\s\S]*?swayphics-budget-receipts/i.test(budgetMigration), false);
});

test("payment proof and receipt buckets stay private and have no direct user Storage policies", () => {
  assert.ok(compact(proofMigration).includes("'swayphics-payment-proofs', 'swayphics-payment-proofs', false"));
  assert.ok(compact(receiptMigration).includes("values ('swayphics-payment-receipts','swayphics-payment-receipts',false"));
  assert.equal(proofMigration.toLowerCase().includes("create policy"), false);
  assert.equal(receiptMigration.toLowerCase().includes("create policy"), false);
  assert.ok(compact(fixture).includes("'swayphics-payment-proofs', 'swayphics-payment-proofs', false"));
  assert.ok(compact(fixture).includes("'swayphics-payment-receipts', 'swayphics-payment-receipts', false"));
});

test("bank-transfer proof uploads require a valid active portal token", () => {
  const resolverStart = bankTransfer.indexOf("async function resolvePortalToken");
  const resolverEnd = bankTransfer.indexOf("function createServiceClient", resolverStart);
  assert.ok(resolverStart >= 0 && resolverEnd > resolverStart);
  const resolver = bankTransfer.slice(resolverStart, resolverEnd);

  assert.ok(resolver.includes("rawToken.length < 32"));
  assert.ok(resolver.includes("rawToken.length > 512"));
  assert.ok(resolver.includes('.eq("active", true)'));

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
  assert.ok(bankTransfer.includes("createSignedUrl(data.proof_storage_path, 300)"));
});

test("payment-receipt delivery authorizes its caller before sending", () => {
  const serve = receiptFunction.indexOf("Deno.serve(async (req: Request) =>");
  const authorization = receiptFunction.indexOf("const authorization = await authorize(req, admin)", serve);
  const sending = receiptFunction.indexOf("return await sendReceipt(admin", authorization);
  assert.ok(serve >= 0 && authorization > serve && sending > authorization);
  assert.ok(receiptFunction.includes('.eq("active", true)'));
  assert.ok(receiptFunction.includes("serviceKey && apiKey === serviceKey"));
});

test("email sync validates a user JWT or a Vault-backed cron token before mailbox access", () => {
  assert.ok(emailSync.includes("authSupabase.auth.getUser(accessToken)"));
  assert.ok(emailSync.includes("verify_swayphics_email_sync_cron_token"));
  assert.ok(emailSync.includes("scheduledResult.data !== true"));
  assert.ok(emailMigration.includes("public.is_swayphics_admin()"));
});
