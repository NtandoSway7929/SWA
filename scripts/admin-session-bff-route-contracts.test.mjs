import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const contracts = readFileSync(
  new URL("../docs/admin-session-bff-route-contracts.md", import.meta.url),
  "utf8"
);
const financialAudit = readFileSync(
  new URL("../docs/admin-bff-financial-permission-audit.md", import.meta.url),
  "utf8"
);
const bffCore = readFileSync(
  new URL("../cloudflare/workers/admin-domain/admin-session-core.mjs", import.meta.url),
  "utf8"
);
const bffRouter = readFileSync(
  new URL("../cloudflare/workers/admin-domain/admin-session-router.mjs", import.meta.url),
  "utf8"
);
const receiptEdge = readFileSync(
  new URL("../supabase/functions/deliver-payment-receipt/index.ts", import.meta.url),
  "utf8"
);
const reconciliationEdge = readFileSync(
  new URL("../supabase/functions/reconcile-payment/index.ts", import.meta.url),
  "utf8"
);
const budgetReceiptMigration = readFileSync(
  new URL("../supabase/migrations/20261118074618_budget_entry_receipts.sql", import.meta.url),
  "utf8"
);
const budgetLedgerMigration = readFileSync(
  new URL("../supabase/migrations/20261117170000_swayphics_budget_management.sql", import.meta.url),
  "utf8"
);
const budgetReceiptAudit = readFileSync(
  new URL("../docs/admin-bff-budget-receipts-permission-audit.md", import.meta.url),
  "utf8"
);
const commercialReadAudit = readFileSync(
  new URL("../docs/admin-bff-commercial-read-permission-audit.md", import.meta.url),
  "utf8"
);
const leadConsentMigration = readFileSync(
  new URL("../supabase/migrations/20261127140000_standard_lead_email_consent.sql", import.meta.url),
  "utf8"
);
const leadConsentUi = readFileSync(
  new URL("../admin-dashboard/standard-lead-email-consent.js", import.meta.url),
  "utf8"
);

function sourceBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, "Source block start marker was not found: " + startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, "Source block end marker was not found: " + endMarker);
  return source.slice(start, end);
}

const leadConsentBffBlock = sourceBlock(
  bffCore,
  "  async function leadConsentFailure(",
  "  function readReconciliationOffset("
);
const tenderReadBffBlock = sourceBlock(
  bffCore,
  "  async function tenderCampaignFailure(",
  "  async function commercialReadFailure("
);
const tenderCampaignMigration = readFileSync(
  new URL("../supabase/migrations/20261125110000_tender_corporate_groups_campaign.sql", import.meta.url),
  "utf8"
);
const tenderEvidenceMigration = readFileSync(
  new URL("../supabase/migrations/20261126153000_preserve_tender_workbook_detail.sql", import.meta.url),
  "utf8"
);
const tenderCampaignUi = readFileSync(
  new URL("../admin-dashboard/tender-corporate-groups.js", import.meta.url),
  "utf8"
);
const bankStatementSchema = readFileSync(
  new URL("../supabase/migrations/20261118060043_bank_statement_reconciliation.sql", import.meta.url),
  "utf8"
);
const bankStatementImport = readFileSync(
  new URL("../supabase/migrations/20261118061550_bank_statement_atomic_import.sql", import.meta.url),
  "utf8"
);
const bankStatementReview = readFileSync(
  new URL("../supabase/migrations/20261118072204_bank_statement_line_review.sql", import.meta.url),
  "utf8"
);
const yocoCleanupMigration = readFileSync(
  new URL("../supabase/migrations/20261127110000_admin_yoco_test_payment_cleanup.sql", import.meta.url),
  "utf8"
);
const manualEftVoidMigration = readFileSync(
  new URL("../supabase/migrations/20261127115000_admin_void_manual_test_eft.sql", import.meta.url),
  "utf8"
);
const paymentReceiptsUi = readFileSync(
  new URL("../admin-dashboard/payment-receipts.js", import.meta.url),
  "utf8"
);

const requiredConsumers = [
  "innerme-workspace-health.js",
  "admin-manual-payments.js",
  "bank-transfer-review.js",
  "yoco-invoice-settings.js",
  "payment-receipts.js",
  "yoco-reconciliation.js",
  "bank-reconciliation-import.js",
  "innerme-autonomy.js",
  "innerme-provider-usage.js",
  "proposal-delivery.js",
  "innerme-incidents.js",
  "proposal-sales-handoff.js",
  "admin-onboarding-assets.js",
  "admin-budget-receipts.js",
  "tender-corporate-groups.js",
  "innerme-trust-calibration.js",
  "standard-lead-email-consent.js",
  "innerme-predictive-intelligence.js",
  "innerme-knowledge-intelligence.js",
  "admin-settings-expanded.js"
];

test("every existing admin token consumer is mapped to a named BFF contract section", () => {
  for (const consumer of requiredConsumers) {
    assert.ok(contracts.includes("admin-dashboard/" + consumer), consumer + " is missing");
  }
});

test("the route catalogue contains named routes and no generic upstream proxy route", () => {
  const routes = contracts.split("\n").filter(line =>
    /^\|\s+(GET|POST|PUT|PATCH|DELETE)\s+\/api\//.test(line)
  );
  assert.ok(routes.length >= 40, "Expected the module inventory to produce a substantive named route catalogue");

  for (const row of routes) {
    const match = row.match(/^\|\s+(?:GET|POST|PUT|PATCH|DELETE)\s+(\/api\/[^|]+)/);
    assert.ok(match, "Route row must contain a path: " + row);
    const path = match[1].trim();
    assert.ok(!path.includes("*"), "Wildcard route is not allowed: " + path);
    assert.ok(!/:[a-z_]*(?:table|rpc|function|path)/i.test(path), "Generic upstream selector is not allowed: " + path);
  }

  assert.match(contracts, /must never accept a client-supplied upstream path, table, RPC name, Edge Function name/i);
  assert.match(contracts, /No service-role key/i);
});

test("protected routes preserve server-side admin verification, user JWT and RLS", () => {
  assert.match(contracts, /public\.is_swayphics_admin\(\)/);
  assert.match(contracts, /Supabase RLS remains an independent authorization boundary/);
  assert.match(contracts, /only that session's Supabase user access token/i);
  assert.match(contracts, /exact Origin and Fetch Metadata checks/i);
  assert.match(contracts, /server-enforced operation-specific permission check/i);
});

test("sensitive email, financial and InnerMe actions have explicit safety gates", () => {
  assert.match(contracts, /one-way DNC/i);
  assert.match(contracts, /idempotency or duplicate-send protection/i);
  assert.match(contracts, /human approval and execution remain distinct actions/i);
  assert.match(contracts, /current policy result of ready, recorded approval, explicit confirmation/i);
});

test("unapproved BOF evidence and privacy workflows remain withheld", () => {
  assert.match(contracts, /No route is approved for:/);
  assert.match(contracts, /manual evidence create\/update\/withdrawal/);
  assert.match(contracts, /privacy request intake\/identity verification\/status changes/);
  assert.match(contracts, /not deployed in the verified production schema/i);
});

test("the manual-payment BFF slice uses only fixed Edge Function actions and the session user token", () => {
  assert.match(bffRouter, /\/api\/admin\/manual-payments\/queue/);
  assert.match(bffRouter, /\/api\/admin\/manual-payments/);
  assert.match(bffCore, /\/functions\/v1\/admin-manual-payment/);
  assert.match(bffCore, /accessToken: currentSession\.accessToken/);
  assert.match(bffCore, /body: \{ action: "list" \}/);
  assert.match(bffCore, /action: "record"/);
  assert.match(bffCore, /"idempotency_key"/);
  assert.match(bffCore, /Object\.keys\(body\)\.some\(\(key\) => !allowedKeys\.has\(key\)\)/);
  assert.doesNotMatch(bffCore, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("the finance permission audit preserves service-role-only, RLS and owner-only boundaries", () => {
  assert.match(financialAudit, /service_role and postgres, not authenticated/i);
  assert.match(financialAudit, /confirmed RLS is enabled on all of these inspected tables/i);
  assert.match(financialAudit, /must not attempt to read them directly/i);
  assert.match(financialAudit, /is_swayphics_owner\(\)/);
  assert.match(contracts, /\| R4 \| Owner-only controlled financial operations/);
  assert.match(financialAudit, /manual test-EFT void is fixed to one reviewed R700 test transaction/i);
});

test("bank-transfer review exposes only named administrator actions and validates proof origin", () => {
  assert.match(bffRouter, /\/api\/admin\/bank-transfers\/queue/);
  assert.ok(bffRouter.includes("/proof$/i.test(pathname)"));
  assert.ok(bffRouter.includes("/approve$/i.test(pathname)"));
  assert.ok(bffRouter.includes("/reject$/i.test(pathname)"));
  assert.match(bffCore, /\/functions\/v1\/bank-transfer/);
  assert.match(bffCore, /action: "proof"/);
  assert.match(bffCore, /action: "approve"/);
  assert.match(bffCore, /action: "reject"/);
  assert.match(bffCore, /storage\/v1\/object\/sign\/swayphics-payment-proofs\//);
  assert.match(bffCore, /parsed\.origin !== config\.baseUrl/);
  assert.doesNotMatch(bffCore, /body: \{ action: "details"/);
});

test("receipt BFF exposes only the verified list/send actions and preserves delivery claims", () => {
  assert.match(bffRouter, /\/api\/admin\/payment-receipts\/queue/);
  assert.ok(bffRouter.includes("/send$/i.test(pathname)"));
  assert.match(bffCore, /\/functions\/v1\/deliver-payment-receipt/);
  assert.match(bffCore, /body: \{ action: "list" \}/);
  assert.match(bffCore, /action: "send"/);
  assert.match(bffCore, /payment_id: paymentId/);
  assert.match(receiptEdge, /if \(action === "list"\)/);
  assert.match(receiptEdge, /if \(action !== "send"\)/);
  assert.match(receiptEdge, /claim_payment_receipt_delivery/);
  assert.match(receiptEdge, /Idempotency-Key/);
  assert.ok(!bffRouter.includes("/api/admin/payment-receipts/test"));
  assert.doesNotMatch(bffCore, /action: "test"/);
});

test("Yoco reconciliation BFF exposes only bounded read-only test-environment routes", () => {
  assert.ok(bffRouter.includes("/api/admin/payment-reconciliation/overview"));
  assert.ok(bffRouter.includes("/history$/i.test(pathname)"));
  assert.match(bffCore, /\/functions\/v1\/reconcile-payment/);
  assert.match(bffCore, /getReconciliationPayload\(\s*\{\s*limit:\s*100\s*\}\s*,/);
  assert.match(bffCore, /history_case_id: caseId/);
  assert.match(bffCore, /evidence_offset: evidenceOffset/);
  assert.match(bffCore, /action_offset: actionOffset/);
  assert.match(bffCore, /read_only_manual_reconciliation/);
  assert.match(bffCore, /data\.environment !== "test"/);
  assert.match(reconciliationEdge, /mode: "read_only_manual_reconciliation"/);
  assert.match(reconciliationEdge, /environment: "test"/);
  assert.doesNotMatch(reconciliationEdge, /admin_add_payment_reconciliation_evidence/);
  assert.doesNotMatch(reconciliationEdge, /admin_set_payment_reconciliation_status_v2/);
});

test("reconciliation write BFF exposes only fixed evidence/status RPC operations with database concurrency gates", () => {
  assert.ok(bffRouter.includes("/evidence$/i.test(pathname)"));
  assert.ok(bffRouter.includes("/status$/i.test(pathname)"));
  assert.match(bffCore, /\/rest\/v1\/rpc\/admin_add_payment_reconciliation_evidence/);
  assert.match(bffCore, /\/rest\/v1\/rpc\/admin_set_payment_reconciliation_status_v2/);
  assert.match(bffCore, /p_expected_updated_at: expectedUpdatedAt/);
  assert.match(bffCore, /result\.data\?\.code === "40001"/);
  assert.match(bffCore, /provider_dashboard/);
  assert.match(bffCore, /client_confirmation/);
  assert.match(financialAudit, /auth\.uid\(\) and is_swayphics_admin\(\)/);
  assert.match(financialAudit, /locks the case/i);
  assert.match(financialAudit, /p_expected_updated_at/);
  assert.match(financialAudit, /action row with actor_user_id/);
  assert.doesNotMatch(bffCore, /rpcName|clientRpc|body\.rpc/);
});

test("bank-statement BFF exposes owner-only fixed routes and isolates the large import limit", () => {
  assert.ok(bffRouter.includes("/api/admin/bank-statements/imports"));
  assert.ok(bffRouter.includes("/review-pool$/i.test(pathname)"));
  assert.match(bffRouter, /bank-statements.*lines.*review/);
  assert.match(bffCore, /requireSwayphicsOwner\(\)/);
  assert.match(bffCore, /\/rest\/v1\/rpc\/is_swayphics_owner/);
  assert.match(bffCore, /\/rest\/v1\/rpc\/import_bank_statement/);
  assert.match(bffCore, /\/rest\/v1\/rpc\/review_bank_statement_line/);
  assert.match(bffCore, /MAX_BANK_STATEMENT_IMPORT_BODY_BYTES = 12 \* 1024 \* 1024/);
  assert.match(bffCore, /readJsonBody\(request, MAX_BANK_STATEMENT_IMPORT_BODY_BYTES\)/);
  assert.match(bffRouter, /MAX_BANK_STATEMENT_IMPORT_BODY_BYTES = 12 \* 1024 \* 1024/);
  assert.match(bffRouter, /pathname === "\/api\/admin\/bank-statements\/imports" && method === "POST"/);
  assert.match(bankStatementImport, /is_swayphics_owner\(\)/);
  assert.match(bankStatementImport, /security invoker/i);
  assert.match(bankStatementReview, /is_swayphics_owner\(\)/);
  assert.match(bankStatementReview, /security invoker/i);
  assert.match(bankStatementSchema, /bank_statement_imports_file_once/);
  assert.match(bankStatementSchema, /unique \(import_id, row_number\)/);
  assert.doesNotMatch(bffCore, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("invoice partial-payment BFF routes bind invoice IDs and fix Paystack online-payment settings server-side", () => {
  assert.ok(bffRouter.includes("/api/admin/invoices/partial-payment"));
  assert.ok(bffRouter.includes("partial-payment$/i.test(pathname)"));
  assert.match(bffCore, /\/rest\/v1\/invoices\?select=id,invoice_number,total,amount_outstanding,status,currency,partial_payment_enabled,deposit_amount/);
  assert.match(bffCore, /\/rest\/v1\/rpc\/admin_set_invoice_payment_settings/);
  assert.match(bffCore, /p_online_payment_enabled: true/);
  assert.match(bffCore, /p_provider: "paystack"/);
  assert.match(bffCore, /new Set\(\["partial_payment_enabled", "deposit_amount"\]\)/);
  assert.match(bffCore, /settings\.online_payment_provider !== "paystack"/);
});

test("owner-only test payment maintenance routes preserve hard-pinned transaction controls", () => {
  assert.ok(bffRouter.includes("/api/admin/yoco-test-payments/cleanup-candidates"));
  assert.ok(bffRouter.includes("/api/admin/manual-test-eft/void-status"));
  assert.ok(bffRouter.includes("/api/admin/manual-test-eft/void"));
  assert.ok(bffRouter.includes("/cleanup$/i.test(pathname)"));
  assert.match(bffCore, /requireSwayphicsOwner\("test-payment cleanup"\)/);
  assert.match(bffCore, /requireSwayphicsOwner\("manual test-EFT void"\)/);
  assert.match(bffCore, /admin_list_yoco_test_payment_cleanup_candidates/);
  assert.match(bffCore, /admin_get_manual_test_eft_void_status/);
  assert.match(bffCore, /admin_void_manual_test_eft/);
  assert.match(bffCore, /admin_cleanup_yoco_test_payment/);
  assert.match(bffCore, /4e8761b0-feec-429a-a690-7085b59aedcd/);
  assert.match(bffCore, /19c2cc60-89d9-4a7e-b609-a33ca33b2dbb/);
  assert.match(bffCore, /1eca46ef-3c9e-4e04-a72e-907431ad7bc6/);
  assert.match(yocoCleanupMigration, /not coalesce\(public\.is_swayphics_owner\(\), false\)/);
  assert.match(yocoCleanupMigration, /pa\.environment = 'test'/);
  assert.match(yocoCleanupMigration, /e\.signature_verified is true/);
  assert.match(yocoCleanupMigration, /DELETE TEST PAYMENT/);
  assert.match(yocoCleanupMigration, /yoco_test_payment_cleanup_audit/);
  assert.match(manualEftVoidMigration, /not coalesce\(public\.is_swayphics_owner\(\), false\)/);
  assert.match(manualEftVoidMigration, /4e8761b0-feec-429a-a690-7085b59aedcd/);
  assert.match(manualEftVoidMigration, /VOID TEST EFT PAYMENT/);
  assert.match(manualEftVoidMigration, /SWY-2026-0010/);
  assert.match(manualEftVoidMigration, /manual_test_eft_void_audit/);
  assert.match(paymentReceiptsUi, /admin_list_yoco_test_payment_cleanup_candidates/);
  assert.match(paymentReceiptsUi, /admin_void_manual_test_eft/);
  assert.match(paymentReceiptsUi, /admin_cleanup_yoco_test_payment/);
  assert.doesNotMatch(bffCore, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("the router expires cookies for invalid sessions but preserves valid sessions after owner-only 403", () => {
  assert.match(bffCore, /function invalidAdminSessionResponse\(message, status = 401\)/);
  assert.match(bffCore, /"X-Admin-Session-Invalid": "true"/);
  assert.match(bffCore, /invalidAdminSessionResponse\("Active Swayphics administrator access is required\.", 403\)/);
  assert.match(bffRouter, /response\.headers\.get\("X-Admin-Session-Invalid"\) === "true"/);
  assert.match(bffRouter, /response\.status === 401 \|\| invalidSession/);
  assert.doesNotMatch(bffRouter, /response\.status === 401 \|\| response\.status === 403/);
  assert.match(bffCore, /restricted to the active Swayphics owner/);
});


test("Standard Lead consent BFF exposes only the fixed queue and consent-record operations", () => {
  assert.ok(bffRouter.includes("/api/admin/leads/email-consent"));
  assert.ok(bffRouter.includes("/email-consent$/i.test(pathname)"));
  assert.match(bffCore, /\/rest\/v1\/leads\?select=id,business_name,contact_name,email,phone,email_consent_required,email_consent_status,email_consent_requested_at,email_consent_granted_at,email_consent_channel/);
  assert.match(bffCore, /email_consent_required=eq\.true/);
  assert.match(bffCore, /order=business_name\.asc&limit=100/);
  assert.match(bffCore, /\/rest\/v1\/rpc\/record_swayphics_lead_email_consent/);
  assert.match(bffCore, /p_lead_id: leadId/);
  assert.match(bffCore, /p_decision: decision/);
  assert.match(bffCore, /p_response_name: responseName/);
  assert.match(bffCore, /p_response_role: responseRole/);
  assert.match(bffCore, /p_evidence: evidence/);
  assert.match(bffCore, /new Set\(\[\s*"decision",\s*"response_name",\s*"response_role",\s*"evidence"/);
  assert.doesNotMatch(bffRouter, /send-permission-request|send-marketing-email/);
  assert.doesNotMatch(leadConsentBffBlock, /\/functions\/v1\/send-email/);
  assert.doesNotMatch(bffCore, /p_actor_id|actor_id:/);
  assert.doesNotMatch(bffCore, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("Standard Lead consent RPC enforces active-admin, row-lock, evidence and immutable audit rules", () => {
  assert.match(leadConsentMigration, /create or replace function public\.record_swayphics_lead_email_consent/i);
  assert.match(leadConsentMigration, /security definer/i);
  assert.match(leadConsentMigration, /set search_path = ''/i);
  assert.match(leadConsentMigration, /auth\.uid\(\) is null or not public\.is_swayphics_admin\(\)/i);
  assert.match(leadConsentMigration, /for update/i);
  assert.match(leadConsentMigration, /v_decision not in \('grant', 'decline', 'revoke'\)/i);
  assert.match(leadConsentMigration, /length\(v_evidence\) < 8 or length\(v_evidence\) > 8000/i);
  assert.match(leadConsentMigration, /v_lead\.email_consent_status <> 'requested'/i);
  assert.match(leadConsentMigration, /v_lead\.email_consent_status <> 'granted'/i);
  assert.match(leadConsentMigration, /lead_email_consent_events/i);
  assert.match(leadConsentMigration, /actor_id, created_at/i);
  assert.match(leadConsentMigration, /from public, anon/i);
  assert.match(leadConsentMigration, /to authenticated/i);
  assert.match(leadConsentMigration, /guard_lead_email_consent_fields/i);
  assert.match(leadConsentUi, /record_swayphics_lead_email_consent/);
});


test("Tender & Corporate Groups BFF exposes only the fixed campaign read route", () => {
  assert.ok(bffRouter.includes("/api/admin/tender-corporate-groups"));
  assert.match(bffCore, /campaign_key=eq\.tender-corporate-groups-2026/);
  assert.match(bffCore, /lead_campaign_prospects\?select=/);
  assert.match(bffCore, /lead_campaign_tender_evidence\?select=/);
  assert.match(bffCore, /limit=251/);
  assert.match(bffCore, /limit=1001/);
  assert.match(bffCore, /response exceeds the safe read size/);
  assert.doesNotMatch(bffCore, /research_snapshot:\s*row\.research_snapshot/);
  assert.doesNotMatch(bffCore, /source_snapshot:\s*row\.source_snapshot/);
  assert.doesNotMatch(bffCore, /lead_campaign_prospects\?select=\*/);
  assert.doesNotMatch(bffRouter, /tender-prospects/);
  assert.doesNotMatch(tenderReadBffBlock, /\/functions\/v1\/send-email/);
  assert.doesNotMatch(bffCore, /promote-to-crm|consent-request-record|consent-grant-record|do-not-contact/);
});

test("Tender & Corporate Groups source schema remains active-admin RLS with no database trigger or campaign RPC", () => {
  assert.match(tenderCampaignMigration, /alter table public\.lead_campaigns enable row level security/i);
  assert.match(tenderCampaignMigration, /alter table public\.lead_campaign_prospects enable row level security/i);
  assert.match(tenderCampaignMigration, /to authenticated[\s\S]*using \(\(select public\.is_swayphics_admin\(\)\)\)[\s\S]*with check \(\(select public\.is_swayphics_admin\(\)\)\)/i);
  assert.match(tenderCampaignMigration, /lead_campaign_prospects_no_contact_after_optout/i);
  assert.match(tenderCampaignMigration, /qualification_status text not null default/i);
  assert.match(tenderCampaignMigration, /email_consent_status text not null default/i);
  assert.match(tenderCampaignMigration, /unique \(campaign_id, source_prospect_id\)/i);
  assert.match(tenderCampaignMigration, /lead_campaign_prospects_campaign_lead_uidx/i);
  assert.match(tenderEvidenceMigration, /alter table public\.lead_campaign_tender_evidence enable row level security/i);
  assert.match(tenderEvidenceMigration, /using \(\(select public\.is_swayphics_admin\(\)\)\)[\s\S]*with check \(\(select public\.is_swayphics_admin\(\)\)\)/i);
  assert.match(tenderEvidenceMigration, /lead_campaign_tender_evidence_unique/i);
  assert.doesNotMatch(tenderCampaignMigration, /create trigger/i);
  assert.doesNotMatch(tenderEvidenceMigration, /create trigger/i);
  assert.match(tenderCampaignUi, /async function promoteToCrm/);
  assert.match(tenderCampaignUi, /await updateProspect\(id, \{ lead_id: leadId \}\)/);
});


test("Tender & Corporate Groups route catalogue distinguishes the read-only slice from blocked writes", () => {
  assert.match(contracts, /GET \/api\/admin\/tender-corporate-groups[^\n]*Implemented\/tested/i);
  assert.match(contracts, /PATCH \/api\/admin\/tender-prospects\/[^\n]*Proposed only, not exposed/i);
  assert.match(contracts, /consent-request-record[^\n]*Proposed only, not exposed/i);
  assert.match(contracts, /consent-grant-record[^\n]*Proposed only, not exposed/i);
  assert.match(contracts, /do-not-contact[^\n]*Proposed only, not exposed/i);
  assert.match(contracts, /promote-to-crm[^\n]*Proposed only, not exposed/i);
  assert.match(contracts, /send-permission-request[^\n]*Not implemented/i);
  assert.match(contracts, /docs\/admin-bff-tender-corporate-groups-permission-audit\.md/);
});

test("proposal and sales handoff BFF reads use explicit active-admin RLS projections and safe relationship bounds", () => {
  assert.ok(bffRouter.includes("/api/admin/proposals/review-board"));
  assert.ok(bffRouter.includes("/api/admin/sales-handoff"));
  assert.ok(bffRouter.includes("quotes"));
  assert.match(bffCore, /\/rest\/v1\/quotes\?select=id,status,quote_number,proposal_id,proposal_version_id,valid_until/);
  assert.match(bffCore, /\/rest\/v1\/quote_review_responses\?select=quote_id,decision,respondent_name,respondent_email,message,submitted_at/);
  assert.match(bffCore, /\/rest\/v1\/quote_review_links\?select=id,quote_id,expires_at,revoked_at,responded_at/);
  assert.doesNotMatch(bffCore, /quote_review_links\?select=[^\n"]*token_hash/i);
  assert.match(bffCore, /\/rest\/v1\/swayphics_project_agreements\?select=/);
  assert.match(bffCore, /\/rest\/v1\/client_projects\?select=/);
  assert.match(bffCore, /\/rest\/v1\/quote_items\?select=service_name_snapshot,description,quantity,billing_interval,position/);
  assert.match(bffCore, /limit=101/);
  assert.match(bffCore, /byteLength > 2 \* 1024 \* 1024/);
  assert.match(bffCore, /sourceAgreement\.quote_id !== sourceQuoteId/);
  assert.match(bffCore, /sourceAgreement\.client_id !== String\(row\.client_id\)/);
  assert.match(bffCore, /sourceQuote\.client_id !== String\(row\.client_id\)/);
  assert.match(commercialReadAudit, /Each table's inspected authenticated policy uses/);
  assert.match(commercialReadAudit, /quote_review_links\.token_hash/);
  assert.match(commercialReadAudit, /does not call any commercial write RPC/);
  assert.match(commercialReadAudit, /zero rows in these six tables at audit time/);
});


test("budget receipt BFF exposes only owner-checked list and receipt-ID signed-preview reads", () => {
  assert.ok(bffRouter.includes("/api/admin/budget/expenses-and-receipts"));
  assert.ok(bffRouter.includes("/download$/i.test(pathname)"));
  assert.match(bffCore, /requireSwayphicsOwner\("budget receipts"\)/);
  assert.match(bffCore, /requireSwayphicsOwner\("budget receipt"\)/);
  assert.match(bffCore, /budget_entry_receipts\?select=id,budget_entry_id,original_filename,mime_type,size_bytes,uploaded_at/);
  assert.match(bffCore, /budget_entries\?select=id,entry_type,status/);
  assert.match(bffCore, /safeBudgetReceiptStoragePath/);
  assert.match(bffCore, /storage\/v1\/object\/sign\/swayphics-budget-receipts/);
  assert.match(bffCore, /expiresIn: 120/);
  assert.match(bffCore, /signedUrl\.origin !== base\.origin/);
  assert.match(bffCore, /decodedObjectPath !== storagePath/);
  assert.doesNotMatch(bffRouter, /budget\/receipts\/upload/);
  assert.doesNotMatch(bffRouter, /budget\/receipts\\/\[0-9a-f-\\]\+\\/download.*DELETE/);
  assert.match(budgetReceiptMigration, /insert into storage\.buckets/);
  assert.match(budgetReceiptMigration, /swayphics-budget-receipts/);
  assert.match(budgetReceiptMigration, /public = false/);
  assert.match(budgetReceiptMigration, /10485760/);
  assert.match(budgetReceiptMigration, /public\.is_swayphics_owner\(\)/);
  assert.match(budgetReceiptMigration, /trg_validate_budget_entry_receipt/);
  assert.match(budgetLedgerMigration, /trg_guard_budget_entry_ledger/);
  assert.match(budgetLedgerMigration, /Posted budget entry details are immutable/);
  assert.match(budgetReceiptAudit, /upload and deletion are \*\*not\*\* included/i);
  assert.match(budgetReceiptAudit, /The production permission audit is read-only/i);
});
