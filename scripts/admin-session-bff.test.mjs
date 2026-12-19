import test from "node:test";
import assert from "node:assert/strict";

import { createAdminSessionActor } from "../cloudflare/workers/admin-domain/admin-session-core.mjs";
import {
  handleAdminBffRequest,
  ADMIN_SESSION_COOKIE_NAME
} from "../cloudflare/workers/admin-domain/admin-session-router.mjs";
import { AdminSessionDO } from "../cloudflare/workers/admin-domain/admin-session-do.mjs";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ASSESSMENT_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LEAD_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const INVOICE_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const PAYMENT_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const BANK_TRANSFER_ID = "11111111-1111-4111-8111-111111111111";
const CLIENT_ID = "22222222-2222-4222-8222-222222222222";
const RECEIPT_PAYMENT_ID = "33333333-3333-4333-8333-333333333333";
const RECONCILIATION_CASE_ID = "44444444-4444-4444-8444-444444444444";
const MANUAL_TEST_EFT_PAYMENT_ID = "4e8761b0-feec-429a-a690-7085b59aedcd";
const MANUAL_TEST_EFT_INVOICE_ID = "19c2cc60-89d9-4a7e-b609-a33ca33b2dbb";
const MANUAL_TEST_EFT_SUBMISSION_ID = "1eca46ef-3c9e-4e04-a72e-907431ad7bc6";
const YOCOTEST_PAYMENT_ID = "12121212-1212-4121-8121-121212121212";
const RECONCILIATION_EVIDENCE_ID = "55555555-5555-4555-8555-555555555555";
const RELATED_PAYMENT_ID = "66666666-6666-4666-8666-666666666666";
const BUDGET_ENTRY_ID = "abababab-abab-4bab-8bab-abababababab";
const BUDGET_RECEIPT_ID = "bcbcbcbc-bcbc-4bcb-8bcb-bcbcbcbcbcbc";
const BANK_STATEMENT_IMPORT_ID = "77777777-7777-4777-8777-777777777777";
const BANK_STATEMENT_LINE_ID = "88888888-8888-4888-8888-888888888888";
const BANK_STATEMENT_SOURCE_ID = "99999999-9999-4999-8999-999999999999";
const TENDER_CAMPAIGN_ID = "a1111111-a111-4111-8111-111111111111";
const TENDER_PROSPECT_ID = "b2222222-b222-4222-8222-222222222222";
const TENDER_EVIDENCE_ID = "c3333333-c333-4333-8333-333333333333";
const COMMERCIAL_QUOTE_ID = "d1111111-1111-4111-8111-111111111111";
const COMMERCIAL_PROPOSAL_ID = "d2222222-2222-4222-8222-222222222222";
const COMMERCIAL_VERSION_ID = "d3333333-3333-4333-8333-333333333333";
const COMMERCIAL_REVIEW_LINK_ID = "d4444444-4444-4444-8444-444444444444";
const COMMERCIAL_AGREEMENT_ID = "d5555555-5555-4555-8555-555555555555";
const COMMERCIAL_PROJECT_ID = "d6666666-6666-4666-8666-666666666666";
const ADMIN_ORIGIN = "https://admin.swayphics.co.za";

function jwtWithExpiry(expiryMs) {
  const payload = btoa(JSON.stringify({
    sub: USER_ID,
    exp: Math.floor(expiryMs / 1000)
  })).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return "header." + payload + ".signature";
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

class MemoryStorage {
  constructor() {
    this.values = new Map();
    this.alarmAt = null;
    this.failNextPut = false;
  }
  async setAlarm(value) {
    this.alarmAt = value;
  }
  async deleteAlarm() {
    this.alarmAt = null;
  }
  async get(key) {
    return this.values.get(key) ?? null;
  }
  async put(key, value) {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error("Synthetic storage write failure.");
    }
    this.values.set(key, structuredClone(value));
  }
  async delete(key) {
    return this.values.delete(key);
  }
}

function createMockSupabase(options = {}) {
  let now = options.now ?? Date.now();
  let admin = options.admin !== false;
  let owner = options.owner !== false;
  let refreshCount = 0;
  let logoutCount = 0;
  const requests = [];
  const access1 = jwtWithExpiry(now + 30_000);
  const access2 = jwtWithExpiry(now + 60 * 60 * 1000);

  async function fetchMock(input, init = {}) {
    const url = new URL(typeof input === "string" ? input : input.url);
    const headers = new Headers(init.headers || {});
    const accessToken = (headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    let body = null;

    if (typeof init.body === "string") {
      try { body = JSON.parse(init.body); } catch {}
    }

    requests.push({
      path: url.pathname + url.search,
      method: init.method || "GET",
      accessToken,
      body
    });

    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      if (body?.email !== "admin@example.com" || body?.password !== "correct-password") {
        return json({ msg: "Invalid login" }, 400);
      }
      return json({
        access_token: access1,
        refresh_token: "refresh-token-1",
        token_type: "bearer",
        expires_in: 3600,
        user: { id: USER_ID, email: "admin@example.com" }
      });
    }

    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
      if (body?.refresh_token !== "refresh-token-1" && body?.refresh_token !== "refresh-token-2") {
        return json({ msg: "Invalid refresh token" }, 400);
      }
      refreshCount += 1;
      return json({
        access_token: access2,
        refresh_token: "refresh-token-2",
        token_type: "bearer",
        expires_in: 3600,
        user: { id: USER_ID, email: "admin@example.com" }
      });
    }

    if (url.pathname === "/auth/v1/user") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ msg: "Invalid token" }, 401);
      }
      return json({ id: USER_ID, email: "admin@example.com" });
    }

    if (url.pathname === "/rest/v1/rpc/is_swayphics_admin") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json(admin);
    }

    if (url.pathname === "/rest/v1/rpc/is_swayphics_owner") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json(owner);
    }

    if (url.pathname === "/rest/v1/budget_entries") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json(options.budgetEntries || [{
        id: BANK_STATEMENT_SOURCE_ID,
        amount: 125.5,
        transaction_date: "2026-11-03",
        entry_type: "expense",
        status: "posted",
        category: "Supplier",
        description: "Supplier payment",
        counterparty: "Example Supplier",
        reference: "BUD-REF-003",
        payment_method: "EFT"
      }]);
    }

    if (url.pathname === "/rest/v1/budget_entry_receipts") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json(options.budgetReceipts || []);
    }

    if (url.pathname.startsWith("/storage/v1/object/sign/swayphics-budget-receipts/")) {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      const objectPath = url.pathname.split("/storage/v1/object/sign/swayphics-budget-receipts/")[1];
      const signedURL = options.budgetSignedUrl ||
        "/object/sign/swayphics-budget-receipts/" + objectPath + "?token=synthetic-budget-receipt";
      return json({ signedURL });
    }

    if (url.pathname === "/rest/v1/quotes") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      const select = url.searchParams.get("select") || "";
      if (select.includes("quote_number") && !select.includes("title")) {
        return json([{
          id: COMMERCIAL_QUOTE_ID,
          status: "sent",
          quote_number: "SWY-2026-0042",
          proposal_id: COMMERCIAL_PROPOSAL_ID,
          proposal_version_id: COMMERCIAL_VERSION_ID,
          valid_until: "2026-12-31",
          notes: "must not be selected"
        }]);
      }
      if (select.includes("title") && select.includes("amount")) {
        return json([{
          id: COMMERCIAL_QUOTE_ID,
          title: "Website and brand proposal",
          amount: 12500,
          status: "accepted",
          quote_number: "SWY-2026-0042",
          lead_id: LEAD_ID,
          client_id: CLIENT_ID,
          invoice_id: null,
          proposal_id: COMMERCIAL_PROPOSAL_ID,
          notes: "not in the fixed projection"
        }]);
      }
      return json({ message: "Unexpected quote projection." }, 400);
    }

    if (url.pathname === "/rest/v1/quote_review_responses") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        quote_id: COMMERCIAL_QUOTE_ID,
        decision: "accepted",
        respondent_name: "Alex Example",
        respondent_email: "alex@example.com",
        message: "We accept the proposal.",
        submitted_at: "2026-12-18T09:00:00Z",
        terms_accepted: true
      }]);
    }

    if (url.pathname === "/rest/v1/quote_review_links") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: COMMERCIAL_REVIEW_LINK_ID,
        quote_id: COMMERCIAL_QUOTE_ID,
        expires_at: "2026-12-31T23:59:59Z",
        revoked_at: null,
        responded_at: "2026-12-18T09:00:00Z",
        token_hash: "must-not-be-returned"
      }]);
    }

    if (url.pathname === "/rest/v1/swayphics_project_agreements") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: COMMERCIAL_AGREEMENT_ID,
        agreement_number: "SWY-AGR-2026-0042",
        quote_id: options.salesAgreementQuoteMismatch ? LEAD_ID : COMMERCIAL_QUOTE_ID,
        proposal_id: COMMERCIAL_PROPOSAL_ID,
        proposal_version_id: COMMERCIAL_VERSION_ID,
        lead_id: LEAD_ID,
        client_id: CLIENT_ID,
        agreement_title: "Accepted website proposal",
        proposal_snapshot: { title: "Website and brand proposal", revision: 2 },
        commercial_snapshot: { total: 12500, currency: "ZAR", line_count: 2 },
        terms_url: "https://evil.example/terms",
        terms_document_sha: "a".repeat(64),
        terms_acceptance_statement: "I accept the terms.",
        accepted_by_name: "Alex Example",
        accepted_by_email: "alex@example.com",
        accepted_at: "2026-12-18T09:00:00Z",
        extra_private_snapshot: "not selected"
      }]);
    }

    if (url.pathname === "/rest/v1/client_projects") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: COMMERCIAL_PROJECT_ID,
        client_id: options.salesProjectClientMismatch ? LEAD_ID : CLIENT_ID,
        name: "Website build",
        status: "planning",
        due_date: "2027-01-31",
        value: 12500,
        payment_status: "not invoiced",
        source_quote_id: COMMERCIAL_QUOTE_ID,
        source_agreement_id: COMMERCIAL_AGREEMENT_ID,
        description: "not in the fixed projection"
      }]);
    }

    if (url.pathname === "/rest/v1/quote_items") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (url.searchParams.get("quote_id") !== "eq." + COMMERCIAL_QUOTE_ID) {
        return json({ message: "Quote scope was not fixed." }, 400);
      }
      return json([{
        service_name_snapshot: "Website Design",
        description: "A responsive business website.",
        quantity: 1,
        billing_interval: "once-off",
        position: 0,
        unit_price: 12500,
        line_total: 12500
      }]);
    }

    if (url.pathname === "/rest/v1/business_assessments") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (url.searchParams.get("id") === "eq." + ASSESSMENT_ID) {
        return json([{
          id: ASSESSMENT_ID,
          business_name: "Example Foods",
          status: "completed",
          report: { title: "Example report" }
        }]);
      }
      return json([{
        id: ASSESSMENT_ID,
        business_name: "Example Foods",
        status: "completed",
        contact_requested: true
      }]);
    }

    if (url.pathname === "/rest/v1/website_enquiries") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: "Alex Example",
        business_name: "Example Foods",
        email: "alex@example.com",
        phone: "+27123456789",
        service: "Business Opportunity Finder",
        message: "Please contact me.",
        status: "new",
        created_at: "2026-12-18T08:00:00Z",
        source: "Business Opportunity Finder",
        assessment_id: ASSESSMENT_ID
      }]);
    }

    if (url.pathname === "/rest/v1/invoices") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([
        {
          id: INVOICE_ID,
          invoice_number: "SWY-2026-0042",
          total: 2500,
          amount_outstanding: 1800,
          status: "partially paid",
          currency: "ZAR",
          partial_payment_enabled: false,
          deposit_amount: null
        },
        {
          id: ASSESSMENT_ID,
          invoice_number: "SWY-2026-DRAFT",
          total: 800,
          amount_outstanding: 800,
          status: "draft",
          currency: "ZAR",
          partial_payment_enabled: false,
          deposit_amount: null
        },
        {
          id: LEAD_ID,
          invoice_number: "SWY-2026-USD",
          total: 100,
          amount_outstanding: 100,
          status: "sent",
          currency: "USD",
          partial_payment_enabled: false,
          deposit_amount: null
        },
        {
          id: PAYMENT_ID,
          invoice_number: "SWY-2026-PAID",
          total: 500,
          amount_outstanding: 0,
          status: "paid",
          currency: "ZAR",
          partial_payment_enabled: false,
          deposit_amount: null
        },
        {
          id: CLIENT_ID,
          invoice_number: "SWY-2026-NULL-BALANCE",
          total: 725,
          amount_outstanding: null,
          status: "sent",
          currency: "ZAR",
          partial_payment_enabled: true,
          deposit_amount: 125
        }
      ]);
    }

    if (url.pathname === "/rest/v1/rpc/admin_set_invoice_payment_settings") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.invoiceSettingsError) {
        return json({
          code: options.invoiceSettingsError.code || "P0001",
          message: options.invoiceSettingsError.message
        }, options.invoiceSettingsError.status || 400);
      }
      return json(options.invoiceSettingsResult || {
        invoice_id: body?.p_invoice_id,
        online_payment_enabled: true,
        online_payment_provider: "paystack",
        partial_payment_enabled: body?.p_partial_payment_enabled,
        deposit_amount: body?.p_deposit_amount
      });
    }

    if (url.pathname === "/rest/v1/rpc/convert_business_assessment_to_lead") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json({
        status: "linked_existing",
        assessment_id: ASSESSMENT_ID,
        lead_id: LEAD_ID
      });
    }

    if (url.pathname === "/functions/v1/admin-manual-payment") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ error: "Invalid session." }, 401);
      }
      if (body?.action === "list") {
        return json({
          ok: true,
          invoices: [{
            id: INVOICE_ID,
            invoice_number: "SWY-2026-0042",
            status: "partially paid",
            currency: "ZAR",
            total: 2500,
            amount_paid: 500,
            amount_outstanding: 2000,
            due_date: "2026-12-31",
            partial_payment_enabled: true,
            client: {
              business_name: "Example Foods",
              contact_name: "Alex Example",
              email: "alex@example.com"
            }
          }]
        });
      }
      if (body?.action === "record") {
        if (options.manualPaymentError) {
          return json({
            ok: false,
            error: options.manualPaymentError.message
          }, options.manualPaymentError.status);
        }
        const duplicate = options.manualPaymentDuplicate === true;
        return json({
          ok: true,
          duplicate,
          payment_id: PAYMENT_ID,
          receipt_number: "SW-RCPT-2026-000123",
          amount: 125,
          currency: "ZAR",
          email_status: "pending"
        }, duplicate ? 200 : 201);
      }
      return json({ ok: false, error: "Unsupported action." }, 400);
    }

    if (url.pathname === "/rest/v1/rpc/admin_list_yoco_test_payment_cleanup_candidates") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.yocoCleanupCandidatesError) {
        return json({ message: options.yocoCleanupCandidatesError.message }, options.yocoCleanupCandidatesError.status || 400);
      }
      return json(options.yocoCleanupCandidatesResult || {
        ok: true,
        payments: [{
          payment_id: YOCOTEST_PAYMENT_ID,
          invoice_id: INVOICE_ID,
          invoice_number: "SWY-2026-TEST-0099",
          client_name: "Synthetic Yoco Test Client",
          amount: 450,
          currency: "ZAR",
          paid_at: "2026-12-18T09:00:00Z",
          receipt_number: "SW-RCPT-TEST-000099",
          provider: "yoco",
          environment: "test"
        }]
      });
    }

    if (url.pathname === "/rest/v1/rpc/admin_get_manual_test_eft_void_status") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.manualTestEftStatusError) {
        return json({ message: options.manualTestEftStatusError.message }, options.manualTestEftStatusError.status || 400);
      }
      return json(options.manualTestEftStatusResult || {
        ok: true,
        payment_id: MANUAL_TEST_EFT_PAYMENT_ID,
        payment_status: "paid",
        payment_provider: null,
        amount: 700,
        currency: "ZAR",
        method: "EFT",
        reference: "SWY",
        invoice_id: MANUAL_TEST_EFT_INVOICE_ID,
        invoice_number: "SWY-2026-0010",
        invoice_status: "paid",
        invoice_amount_paid: 700,
        invoice_amount_outstanding: 0,
        invoice_archived: true,
        receipt_number: "SW-RCPT-2026-000001",
        receipt_voided_at: null,
        receipt_void_reason: null,
        bank_transfer_submission_id: MANUAL_TEST_EFT_SUBMISSION_ID,
        bank_transfer_status: "approved",
        bank_transfer_voided_at: null,
        bank_transfer_void_reason: null,
        audit_id: null,
        audit_created_at: null
      });
    }

    if (url.pathname === "/rest/v1/rpc/admin_void_manual_test_eft") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.manualTestEftVoidError) {
        return json({ message: options.manualTestEftVoidError.message }, options.manualTestEftVoidError.status || 400);
      }
      return json(options.manualTestEftVoidResult || {
        ok: true,
        payment_id: MANUAL_TEST_EFT_PAYMENT_ID,
        invoice_id: MANUAL_TEST_EFT_INVOICE_ID,
        invoice_number: "SWY-2026-0010",
        receipt_number: "SW-RCPT-2026-000001",
        bank_transfer_submission_id: MANUAL_TEST_EFT_SUBMISSION_ID,
        audit_id: "abababab-abab-4bab-8bab-abababababab",
        amount_voided: 700,
        message: "The reviewed R700 test EFT was marked voided test."
      });
    }

    if (url.pathname === "/rest/v1/rpc/admin_cleanup_yoco_test_payment") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.yocoCleanupError) {
        return json({ message: options.yocoCleanupError.message }, options.yocoCleanupError.status || 400);
      }
      return json(options.yocoCleanupResult || {
        ok: true,
        payment_id: body?.p_payment_id,
        payment_attempt_id: "cdcdcdcd-cdcd-4ccd-8ccd-cdcdcdcdcdcd",
        receipt_number: "SW-RCPT-TEST-000099",
        audit_id: "dededede-dede-4ede-8ede-dededededede",
        message: "The verified Yoco test payment was removed and its audit snapshot retained."
      });
    }

    if (url.pathname === "/rest/v1/rpc/admin_add_payment_reconciliation_evidence") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.reconciliationEvidenceError) {
        return json({
          code: options.reconciliationEvidenceError.code || "P0001",
          message: options.reconciliationEvidenceError.message
        }, options.reconciliationEvidenceError.status || 400);
      }
      return json(options.reconciliationEvidenceResult || RECONCILIATION_EVIDENCE_ID);
    }

    if (url.pathname === "/rest/v1/rpc/admin_set_payment_reconciliation_status_v2") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.reconciliationStatusError) {
        return json({
          code: options.reconciliationStatusError.code || "P0001",
          message: options.reconciliationStatusError.message
        }, options.reconciliationStatusError.status || 400);
      }
      const requested = body?.p_new_status || "investigating";
      return json(options.reconciliationStatusResult || {
        reconciliation_id: body?.p_reconciliation_id,
        previous_status: requested === "investigating" ? "open" : "investigating",
        status: requested,
        outcome: body?.p_outcome ?? null
      });
    }

    if (url.pathname === "/functions/v1/reconcile-payment") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ ok: false, error: "Invalid administrator session." }, 401);
      }
      if (options.reconciliationError) {
        return json({
          ok: false,
          error: options.reconciliationError.message
        }, options.reconciliationError.status);
      }

      const historyCaseId = typeof body?.history_case_id === "string"
        ? body.history_case_id
        : null;
      const environment = options.reconciliationEnvironment || "test";
      return json({
        ok: true,
        mode: "read_only_manual_reconciliation",
        environment,
        generated_at: "2026-12-18T10:00:00.000Z",
        monitoring_thresholds: {
          checkout_attachment_warning_minutes: 15,
          webhook_processing_warning_minutes: 5
        },
        operational_summary: {
          alert_count: 0,
          high_severity_count: 0,
          medium_severity_count: 0,
          monitoring_scope: "latest queried records only"
        },
        operational_alerts: [],
        attempts: [],
        open_cases: [{
          id: RECONCILIATION_CASE_ID,
          status: "open",
          provider: "yoco",
          environment: "test",
          summary: "Runtime test reconciliation case"
        }],
        evidence: historyCaseId ? [{
          id: ASSESSMENT_ID,
          reconciliation_id: RECONCILIATION_CASE_ID,
          evidence_type: "provider_reference",
          reference: "Yoco test reference",
          note: "Synthetic evidence.",
          created_at: "2026-12-18T09:00:00Z"
        }] : [],
        case_actions: historyCaseId ? [{
          id: LEAD_ID,
          reconciliation_id: RECONCILIATION_CASE_ID,
          action: "created",
          previous_status: null,
          new_status: "open",
          created_at: "2026-12-18T09:00:00Z"
        }] : [],
        refunds: [],
        attempts_needing_attention: [],
        webhook_events_needing_attention: [],
        history_page: {
          case_id: historyCaseId,
          page_size: 100,
          evidence_offset: Number(body?.evidence_offset) || 0,
          action_offset: Number(body?.action_offset) || 0,
          evidence_has_more: false,
          actions_have_more: false
        },
        actions_taken: []
      });
    }

    if (url.pathname === "/functions/v1/deliver-payment-receipt") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ ok: false, error: "Invalid administrator session." }, 401);
      }
      if (body?.action === "list") {
        return json({
          ok: true,
          receipts: [{
            id: ASSESSMENT_ID,
            payment_id: RECEIPT_PAYMENT_ID,
            receipt_number: "SW-RCPT-2026-000125",
            issued_at: "2026-12-18T08:00:00Z",
            voided_at: null,
            voided_by: null,
            void_reason: null,
            payment_status: "paid",
            amount: 150,
            currency: "ZAR",
            method: "EFT",
            client: {
              id: CLIENT_ID,
              business_name: "Receipt Example Foods",
              contact_name: "Receipt Contact",
              email: "receipts@example.com"
            },
            delivery: {
              status: "failed",
              recipient_email: "receipts@example.com",
              provider_message_id: null,
              pdf_storage_path: "private/receipt.pdf",
              attempt_count: 1,
              last_attempt_at: "2026-12-18T08:10:00Z",
              sent_at: null,
              last_error: "Temporary provider failure.",
              provider_delivery_status: "unknown",
              provider_delivered_at: null
            }
          }]
        });
      }
      if (body?.action === "send") {
        if (options.receiptSendError) {
          return json({
            ok: false,
            error: options.receiptSendError.message
          }, options.receiptSendError.status);
        }
        if (options.receiptAlreadySent === true) {
          return json({
            ok: true,
            already_sent: true,
            receipt_number: "SW-RCPT-2026-000125"
          });
        }
        return json({
          ok: true,
          receipt_number: "SW-RCPT-2026-000125",
          recipient: "receipts@example.com",
          provider_message_id: "resend-message-000125"
        });
      }
      return json({ ok: false, error: "Unsupported receipt action." }, 400);
    }

    if (url.pathname === "/functions/v1/bank-transfer") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ ok: false, error: "Invalid administrator session." }, 401);
      }
      if (body?.action === "list") {
        return json({
          ok: true,
          count: 1,
          pending: [{
            id: BANK_TRANSFER_ID,
            invoice_id: ASSESSMENT_ID,
            client_id: CLIENT_ID,
            amount: 125.5,
            bank_reference: "BANK-REF-2042",
            proof_file_name: "deposit-proof.pdf",
            proof_mime_type: "application/pdf",
            proof_size_bytes: 8192,
            proof_storage_path: "must-not-be-returned",
            status: "pending_review",
            submitted_at: "2026-12-18T08:00:00Z",
            invoice: {
              id: ASSESSMENT_ID,
              invoice_number: "SWY-2026-0042",
              status: "sent",
              total: 2500,
              amount_outstanding: 2000
            },
            client: {
              id: CLIENT_ID,
              business_name: "Example Foods",
              contact_name: "Alex Example",
              email: "alex@example.com"
            }
          }]
        });
      }
      if (body?.action === "proof") {
        return json({
          ok: true,
          signed_url: options.bankTransferProofUrl ||
            "https://sqifhribgsqfaxgtobsa.supabase.co/storage/v1/object/sign/swayphics-payment-proofs/example.pdf?token=synthetic",
          file_name: "deposit-proof.pdf",
          expires_in: 300
        });
      }
      if (body?.action === "approve") {
        return json({
          ok: true,
          result: {
            ok: true,
            duplicate: options.bankTransferDuplicate === true,
            submission_id: BANK_TRANSFER_ID,
            payment_id: PAYMENT_ID,
            receipt_number: "SW-RCPT-2026-000124",
            amount: 125.5
          }
        });
      }
      if (body?.action === "reject") {
        if (options.bankTransferRejectError) {
          return json({
            ok: false,
            error: options.bankTransferRejectError.message
          }, options.bankTransferRejectError.status);
        }
        return json({
          ok: true,
          result: {
            ok: true,
            submission_id: BANK_TRANSFER_ID,
            status: "rejected"
          }
        });
      }
      return json({ ok: false, error: "Unsupported action." }, 400);
    }

    if (url.pathname === "/rest/v1/bank_statement_imports") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: BANK_STATEMENT_IMPORT_ID,
        account_label: "Business Cheque",
        source_file_name: "statement-nov-2026.csv",
        period_start: "2026-11-01",
        period_end: "2026-11-30",
        row_count: 2,
        status: "imported",
        imported_at: "2026-12-18T08:00:00Z"
      }]);
    }

    if (url.pathname === "/rest/v1/bank_statement_lines") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (url.searchParams.get("match_status") === "eq.matched") {
        return json([{
          matched_source_type: "payment",
          matched_source_id: BANK_STATEMENT_SOURCE_ID
        }]);
      }
      return json([{
        id: BANK_STATEMENT_LINE_ID,
        row_number: 2,
        transaction_date: "2026-11-03",
        description: "Supplier settlement",
        bank_reference: "BANK-2026-0003",
        amount: -125.5,
        match_status: "unmatched",
        matched_source_type: null,
        matched_source_id: null,
        ignore_reason: null
      }]);
    }

    if (url.pathname === "/rest/v1/payments") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: PAYMENT_ID,
        amount: 125.5,
        paid_at: "2026-11-03T10:00:00Z",
        reference: "PAY-REF-003",
        method: "EFT",
        invoice: { invoice_number: "SWY-2026-0033" }
      }]);
    }

    if (url.pathname === "/rest/v1/budget_entries") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json([{
        id: BANK_STATEMENT_SOURCE_ID,
        amount: 125.5,
        transaction_date: "2026-11-03",
        entry_type: "expense",
        category: "Supplier",
        description: "Supplier payment",
        counterparty: "Example Supplier",
        reference: "BUD-REF-003",
        payment_method: "EFT"
      }]);
    }

    if (url.pathname === "/rest/v1/rpc/import_bank_statement") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.bankStatementImportError) {
        return json({
          code: options.bankStatementImportError.code || "P0001",
          message: options.bankStatementImportError.message
        }, options.bankStatementImportError.status || 400);
      }
      return json({
        ok: true,
        import_id: BANK_STATEMENT_IMPORT_ID,
        row_count: Array.isArray(body?.p_rows) ? body.p_rows.length : 0
      });
    }

    if (url.pathname === "/rest/v1/rpc/review_bank_statement_line") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.bankStatementReviewError) {
        return json({
          code: options.bankStatementReviewError.code || "P0001",
          message: options.bankStatementReviewError.message
        }, options.bankStatementReviewError.status || 400);
      }
      return json({
        ok: true,
        line_id: body?.p_line_id,
        decision: body?.p_decision,
        source_type: body?.p_source_type ?? null,
        source_id: body?.p_source_id ?? null
      });
    }

    if (url.pathname === "/rest/v1/lead_campaigns") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (
        url.searchParams.get("campaign_key") !== "eq.tender-corporate-groups-2026" ||
        url.searchParams.get("limit") !== "2"
      ) {
        return json({ message: "Unexpected campaign query." }, 400);
      }
      return json(options.tenderCampaign || [{
        id: TENDER_CAMPAIGN_ID,
        campaign_key: "tender-corporate-groups-2026",
        name: "Tender & Corporate Groups",
        description: "Synthetic campaign.",
        status: "active",
        updated_at: "2026-12-18T12:00:00Z"
      }]);
    }

    if (url.pathname === "/rest/v1/lead_campaign_prospects") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (
        url.searchParams.get("campaign_id") !== "eq." + TENDER_CAMPAIGN_ID ||
        url.searchParams.get("order") !== "business_name.asc" ||
        url.searchParams.get("limit") !== "251" ||
        url.searchParams.get("select")?.includes("*")
      ) {
        return json({ message: "Unexpected prospect query." }, 400);
      }
      return json(options.tenderProspects || [{
        id: TENDER_PROSPECT_ID,
        campaign_id: TENDER_CAMPAIGN_ID,
        lead_id: null,
        source_prospect_id: "TENDER-001",
        business_name: "Example Group Holdings",
        registered_company_name: "Example Group Holdings (Pty) Ltd",
        business_category: "Holding company",
        industry: "Corporate services",
        province: "Gauteng",
        city: "Pretoria",
        website_url: "https://example-group.test",
        website_status: "Potential issues",
        website_issues: "The website has outdated contact information.",
        affected_urls: "/contact",
        email: "info@example-group.test",
        additional_email: null,
        phone: "+27123456789",
        whatsapp: null,
        physical_address: "Pretoria, Gauteng",
        tender_participation_evidence: "Participated in an advertised tender.",
        tender_award_history: "No verified awards recorded.",
        tender_reference: "TND-2026-001",
        procuring_entity: "Example Municipality",
        tender_award_value: "Not disclosed",
        verified_award_count: 0,
        tender_dependence_evidence: "Insufficient evidence.",
        digital_opportunity: "Website content requires review.",
        recommended_services: "Website design and development",
        original_priority: "Medium",
        original_score: 64,
        outreach_angle: "Digital presence review.",
        source_urls: "https://example-source.test/record",
        contact_verification_status: "Unverified",
        audit_status: "Not independently reviewed",
        audit_notes: "Synthetic audit note.",
        audit_evidence_urls: "https://example-source.test/audit",
        audit_outreach_disposition: "Hold",
        qualification_status: "research_required",
        stage: "research_required",
        email_consent_status: "not_requested",
        do_not_contact: false,
        contact_person: "Alex Example",
        contact_source: "Company website",
        website_audit_problem: "Outdated content.",
        website_audit_evidence: "Synthetic website evidence.",
        website_recommended_improvement: "Update content and contact details.",
        website_commercial_opportunity: "Potential website improvement.",
        website_audit_priority: "Medium",
        website_audit_score: 62,
        commercial_intelligence_assessment: "Insufficient evidence for qualification.",
        score_breakdown: "Historical source score.",
        recommended_outreach_approach: "Research further before contact.",
        updated_at: "2026-12-18T12:00:00Z",
        email_consent_evidence: "private evidence must not be returned",
        research_snapshot: { internal: "must not be returned" }
      }]);
    }

    if (url.pathname === "/rest/v1/lead_campaign_tender_evidence") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (
        url.searchParams.get("campaign_id") !== "eq." + TENDER_CAMPAIGN_ID ||
        url.searchParams.get("order") !== "tender_record_id.asc" ||
        url.searchParams.get("limit") !== "1001" ||
        url.searchParams.get("select")?.includes("source_snapshot")
      ) {
        return json({ message: "Unexpected tender-evidence query." }, 400);
      }
      return json(options.tenderEvidence || [{
        id: TENDER_EVIDENCE_ID,
        campaign_id: TENDER_CAMPAIGN_ID,
        prospect_id: TENDER_PROSPECT_ID,
        source_prospect_id: "TENDER-001",
        tender_record_id: "AWARD-001",
        company_name: "Example Group Holdings",
        tender_reference: "TND-2026-001",
        procuring_institution: "Example Municipality",
        tender_description: "Supply of office equipment.",
        award_value: "R250,000",
        award_date: "2026-08-14",
        procurement_role: "Awardee",
        company_award_count: 1,
        evidence_url: "https://example-source.test/award",
        source_snapshot: { internal: "must not be returned" }
      }]);
    }

    if (url.pathname === "/rest/v1/leads") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      return json(options.leadConsentQueue || [
        {
          id: LEAD_ID,
          business_name: "Example Foods",
          contact_name: "Alex Example",
          email: "alex@example.com",
          phone: "+27123456789",
          email_consent_required: true,
          email_consent_status: "not_requested",
          email_consent_requested_at: null,
          email_consent_granted_at: null,
          email_consent_channel: null,
          email_consent_evidence: "private evidence must not be returned"
        },
        {
          id: CLIENT_ID,
          business_name: "Second Example",
          contact_name: null,
          email: "second@example.com",
          phone: null,
          email_consent_required: true,
          email_consent_status: "requested",
          email_consent_requested_at: "2026-12-18T12:00:00Z",
          email_consent_granted_at: null,
          email_consent_channel: "Email"
        }
      ]);
    }

    if (url.pathname === "/rest/v1/rpc/record_swayphics_lead_email_consent") {
      if (accessToken !== access1 && accessToken !== access2) {
        return json({ message: "Invalid token" }, 401);
      }
      if (options.leadConsentError) {
        return json({
          message: options.leadConsentError.message
        }, options.leadConsentError.status || 400);
      }
      const status = body?.p_decision === "grant"
        ? "granted"
        : body?.p_decision === "decline"
          ? "declined"
          : "revoked";
      return json({
        success: true,
        lead_id: body?.p_lead_id,
        email_consent_status: status,
        recorded_at: "2026-12-18T13:00:00.000Z"
      });
    }

    if (url.pathname === "/auth/v1/logout") {
      logoutCount += 1;
      return new Response(null, { status: 204 });
    }

    return json({ message: "Unexpected mock request" }, 404);
  }

  return {
    fetchMock,
    requests,
    get refreshCount() { return refreshCount; },
    get logoutCount() { return logoutCount; },
    get access2() { return access2; },
    setAdmin(value) { admin = value; },
    setNow(value) { now = value; },
    get now() { return now; }
  };
}

function makeEnv(overrides = {}) {
  const key = new Uint8Array(32);
  const rateLimitKey = new Uint8Array(32);
  crypto.getRandomValues(key);
  crypto.getRandomValues(rateLimitKey);
  let binary = "";
  let rateLimitBinary = "";
  for (const value of key) binary += String.fromCharCode(value);
  for (const value of rateLimitKey) rateLimitBinary += String.fromCharCode(value);
  return {
    SUPABASE_URL: "https://sqifhribgsqfaxgtobsa.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_public_key_123",
    SESSION_ENCRYPTION_KEYRING: JSON.stringify({
      activeKeyId: "test-key-2026-12-a",
      keys: { "test-key-2026-12-a": btoa(binary) }
    }),
    LOGIN_RATE_LIMIT_HMAC_KEY: btoa(rateLimitBinary),
    ...overrides
  };
}

async function sendActor(actor, path, options = {}) {
  return actor(new Request("https://session.internal" + path, options));
}

function loginRequest() {
  return new Request("https://session.internal/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "admin@example.com",
      password: "correct-password"
    })
  });
}

function makeNamespace(env, fetchMock) {
  const actors = new Map();
  return {
    idFromName(name) { return name; },
    get(id) {
      if (!actors.has(id)) {
        const storage = new MemoryStorage();
        const actor = createAdminSessionActor(storage, env, fetchMock);
        actors.set(id, { actor, storage });
      }
      return {
        fetch(request) {
          return actors.get(id).actor(request);
        }
      };
    },
    actors
  };
}

function routerRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.origin !== null) {
    headers.set("Origin", options.origin || ADMIN_ORIGIN);
  }
  if (options.fetchSite) headers.set("Sec-Fetch-Site", options.fetchSite);
  if (options.cookie) headers.set("Cookie", options.cookie);
  if (options.clientIp !== null) {
    headers.set("CF-Connecting-IP", options.clientIp || "203.0.113.10");
  }
  if (options.body !== undefined) headers.set("Content-Type", options.contentType || "application/json");
  return new Request(ADMIN_ORIGIN + path, {
    method: options.method || "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });
}

test("login verifies the Supabase identity and active Swayphics admin predicate", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  const response = await actor(loginRequest());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    authenticated: true,
    user: { id: USER_ID, email: "admin@example.com" },
    expiresAt: mock.now + 8 * 60 * 60 * 1000
  });

  const envelope = await storage.get("admin_session_v1");
  assert.ok(envelope);
  assert.equal(envelope.version, 2);
  assert.equal(envelope.keyId, "test-key-2026-12-a");
  assert.equal(storage.alarmAt, mock.now + 8 * 60 * 60 * 1000);
  assert.equal(JSON.stringify(envelope).includes("refresh-token-1"), false);
  assert.equal(JSON.stringify(envelope).includes("access_token"), false);
});

test("a valid Supabase user without active Swayphics admin access is denied", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase({ admin: false });
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  const response = await actor(loginRequest());
  assert.equal(response.status, 403);
  assert.equal(await storage.get("admin_session_v1"), null);
});

test("an expired access token is refreshed and rotated before protected data access", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  const response = await sendActor(actor, "/api/session", { method: "GET" });

  assert.equal(response.status, 200);
  assert.equal(mock.refreshCount, 1);

  const assessmentResponse = await sendActor(actor, "/api/bof/assessments?status=completed&limit=5");
  assert.equal(assessmentResponse.status, 200);
  const rows = await assessmentResponse.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, ASSESSMENT_ID);

  const assessmentRequest = mock.requests.find((entry) =>
    entry.path.includes("/rest/v1/business_assessments?") &&
    entry.path.includes("status=eq.completed")
  );
  assert.ok(assessmentRequest);
  const latestVerifiedToken = mock.requests
    .filter((entry) => entry.path === "/auth/v1/user")
    .at(-1)?.accessToken;
  assert.equal(assessmentRequest.accessToken, latestVerifiedToken);
  assert.equal(assessmentRequest.accessToken, mock.access2);
});

test("concurrent protected requests serialize refresh-token rotation per session", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  const [first, second] = await Promise.all([
    sendActor(actor, "/api/session"),
    sendActor(actor, "/api/session")
  ]);

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(mock.refreshCount, 1);
});

test("protected endpoints reject missing sessions without contacting Supabase", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  const response = await sendActor(actor, "/api/bof/assessments");
  assert.equal(response.status, 401);
  assert.equal(mock.requests.length, 0);
});

test("invalid conversion actions and references are rejected before the RPC call", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  const response = await sendActor(actor, "/api/bof/convert", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      p_assessment_id: ASSESSMENT_ID,
      p_action: "execute_sql",
      p_confirm_create_new: true
    })
  });

  assert.equal(response.status, 400);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/convert_business_assessment_to_lead"
  ), false);
});

test("role revocation invalidates the BFF session on the next protected request", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  mock.setAdmin(false);

  const response = await sendActor(actor, "/api/session");
  assert.equal(response.status, 403);
  assert.equal(await storage.get("admin_session_v1"), null);
});

test("tampered encrypted session state fails closed and is deleted", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, makeEnv(), mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  const envelope = await storage.get("admin_session_v1");
  envelope.ciphertext = envelope.ciphertext.slice(0, -4) + "AAAA";
  await storage.put("admin_session_v1", envelope);

  const response = await sendActor(actor, "/api/session");
  assert.equal(response.status, 401);
  assert.equal(await storage.get("admin_session_v1"), null);
});

test("the HTTP BFF sets an opaque host-only cookie and never returns Supabase tokens", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const response = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);

  assert.equal(response.status, 200);
  const cookie = response.headers.get("Set-Cookie");
  assert.ok(cookie);
  assert.match(cookie, /^__Host-sway_admin_session=[A-Za-z0-9_-]{43};/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.doesNotMatch(cookie, /Domain=/i);

  const payload = await response.json();
  assert.equal(JSON.stringify(payload).includes("access_token"), false);
  assert.equal(JSON.stringify(payload).includes("refresh_token"), false);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("the HTTP BFF rejects cross-origin state changes before calling Supabase", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const response = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    origin: "https://attacker.example",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);

  assert.equal(response.status, 403);
  assert.equal(mock.requests.length, 0);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("the HTTP BFF rejects cross-site fetch metadata and non-JSON mutations", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const crossSite = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    fetchSite: "cross-site",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(crossSite.status, 403);

  const wrongContentType = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    contentType: "text/plain",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(wrongContentType.status, 415);
  assert.equal(mock.requests.length, 0);
});

test("BFF assessment read and CRM conversion use the HttpOnly session, not browser bearer headers", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const list = await handleAdminBffRequest(routerRequest("/api/bof/assessments?limit=5", {
    cookie
  }), env);
  assert.equal(list.status, 200);
  assert.equal((await list.json())[0].id, ASSESSMENT_ID);

  const convert = await handleAdminBffRequest(routerRequest("/api/bof/convert", {
    method: "POST",
    cookie,
    body: {
      p_assessment_id: ASSESSMENT_ID,
      p_action: "link_existing",
      p_existing_lead_id: LEAD_ID
    }
  }), env);
  assert.equal(convert.status, 200);
  assert.equal((await convert.json()).lead_id, LEAD_ID);

  const rpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/convert_business_assessment_to_lead"
  );
  assert.ok(rpc);
  assert.equal(rpc.body.p_action, "link_existing");
  assert.equal(rpc.accessToken.startsWith("header."), true);
});

test("BFF logout revokes the upstream session, deletes encrypted state and expires the cookie", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const logout = await handleAdminBffRequest(routerRequest("/api/logout", {
    method: "POST",
    cookie,
    body: {}
  }), env);

  assert.equal(logout.status, 204);
  assert.match(logout.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(mock.logoutCount, 1);

  const followup = await handleAdminBffRequest(routerRequest("/api/session", {
    cookie
  }), env);
  assert.equal(followup.status, 401);
});

test("the HTTP BFF expires the browser cookie when active administrator access is revoked", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(login.status, 200);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  mock.setAdmin(false);
  const revoked = await handleAdminBffRequest(routerRequest("/api/session", {
    cookie
  }), env);

  assert.equal(revoked.status, 403);
  assert.equal(revoked.headers.get("X-Admin-Session-Invalid"), "true");
  assert.match(revoked.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.match(revoked.headers.get("Set-Cookie"), /HttpOnly/);
  assert.match(revoked.headers.get("Set-Cookie"), /Secure/);
});

test("the BFF returns 404 for unknown routes and does not expose a generic Supabase proxy", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const response = await handleAdminBffRequest(routerRequest("/api/rest/v1/admin_users"), env);
  assert.equal(response.status, 404);
  assert.equal(mock.requests.length, 0);
});

test("manual payment queue uses a fixed Edge Function action and returns only required invoice fields", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(login.status, 200);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/manual-payments/queue",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.invoices.length, 1);
  assert.equal(data.invoices[0].id, INVOICE_ID);
  assert.equal(data.invoices[0].client.business_name, "Example Foods");
  assert.equal("email" in data.invoices[0].client, false);

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/admin-manual-payment"
  );
  assert.ok(upstream);
  assert.equal(upstream.method, "POST");
  assert.deepEqual(upstream.body, { action: "list" });
  assert.ok([mock.access2].includes(upstream.accessToken));
});

test("manual payment record forwards only validated fields and preserves the idempotency key", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(login.status, 200);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const payload = {
    invoice_id: INVOICE_ID,
    amount: "125.50",
    method: "EFT",
    reference: "BANK-REF-2042",
    notes: "Verified in bank statement.",
    payment_date: "2026-12-18",
    idempotency_key: "ffffffff-ffff-4fff-8fff-ffffffffffff"
  };
  const response = await handleAdminBffRequest(routerRequest("/api/admin/manual-payments", {
    method: "POST",
    cookie,
    body: payload
  }), env);

  assert.equal(response.status, 201);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.duplicate, false);
  assert.equal(data.payment_id, PAYMENT_ID);
  assert.equal(data.receipt_number, "SW-RCPT-2026-000123");
  assert.equal(data.email_status, "pending");

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/admin-manual-payment" &&
    entry.body?.action === "record"
  );
  assert.ok(upstream);
  assert.equal(upstream.method, "POST");
  assert.equal(upstream.accessToken, mock.access2);
  assert.deepEqual(upstream.body, {
    action: "record",
    ...payload
  });
});

test("manual payment BFF rejects extra fields and invalid calendar dates before calling Supabase", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const validPayload = {
    invoice_id: INVOICE_ID,
    amount: "125.50",
    method: "EFT",
    reference: "BANK-REF-2042",
    notes: "",
    payment_date: "2026-02-30",
    idempotency_key: "ffffffff-ffff-4fff-8fff-ffffffffffff"
  };

  const invalidDate = await handleAdminBffRequest(routerRequest("/api/admin/manual-payments", {
    method: "POST",
    cookie,
    body: validPayload
  }), env);
  assert.equal(invalidDate.status, 400);

  const unexpectedField = await handleAdminBffRequest(routerRequest("/api/admin/manual-payments", {
    method: "POST",
    cookie,
    body: { ...validPayload, payment_rpc: "admin_record_manual_payment" }
  }), env);
  assert.equal(unexpectedField.status, 400);
  assert.equal(
    mock.requests.some((entry) => entry.path === "/functions/v1/admin-manual-payment"),
    false
  );
});

test("manual payment BFF preserves a safe upstream conflict response", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    manualPaymentError: {
      status: 409,
      message: "The submitted amount exceeds the invoice balance currently outstanding."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest("/api/admin/manual-payments", {
    method: "POST",
    cookie,
    body: {
      invoice_id: INVOICE_ID,
      amount: "2500.00",
      method: "EFT",
      reference: "BANK-REF-2043",
      notes: "",
      payment_date: "2026-12-18",
      idempotency_key: "ffffffff-ffff-4fff-8fff-ffffffffffff"
    }
  }), env);

  assert.equal(response.status, 409);
  assert.equal((await response.json()).error, "The submitted amount exceeds the invoice balance currently outstanding.");
});

test("bank-transfer queue uses a fixed admin action and strips private proof/client fields", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-transfers/queue",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.pending.length, 1);
  assert.equal(result.pending[0].id, BANK_TRANSFER_ID);
  assert.equal(result.pending[0].invoice.invoice_number, "SWY-2026-0042");
  assert.equal(result.pending[0].client.business_name, "Example Foods");
  assert.equal("email" in result.pending[0].client, false);
  assert.equal("proof_storage_path" in result.pending[0], false);

  const upstream = mock.requests.find((entry) => entry.path === "/functions/v1/bank-transfer");
  assert.ok(upstream);
  assert.deepEqual(upstream.body, { action: "list" });
  assert.ok([mock.access2].includes(upstream.accessToken));
});

test("bank-transfer proof route accepts only the fixed bucket signed URL from Supabase", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-transfers/" + BANK_TRANSFER_ID + "/proof",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.match(data.signed_url, /^https:\/\/sqifhribgsqfaxgtobsa\.supabase\.co\/storage\/v1\/object\/sign\/swayphics-payment-proofs\//);
  assert.equal(data.file_name, "deposit-proof.pdf");
  assert.equal(data.expires_in, 300);

  const upstream = mock.requests.find((entry) => entry.path === "/functions/v1/bank-transfer");
  assert.deepEqual(upstream.body, {
    action: "proof",
    submission_id: BANK_TRANSFER_ID
  });
});

test("bank-transfer proof route rejects signed URLs outside the fixed Supabase bucket origin", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    bankTransferProofUrl: "https://evil.example/storage/v1/object/sign/swayphics-payment-proofs/proof.pdf?token=x"
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-transfers/" + BANK_TRANSFER_ID + "/proof",
    { cookie }
  ), env);

  assert.equal(response.status, 502);
});

test("bank-transfer approval forwards only the fixed action and path submission ID", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-transfers/" + BANK_TRANSFER_ID + "/approve",
    { method: "POST", cookie, body: {} }
  ), env);

  assert.equal(response.status, 201);
  const data = await response.json();
  assert.equal(data.result.submission_id, BANK_TRANSFER_ID);
  assert.equal(data.result.payment_id, PAYMENT_ID);
  assert.equal(data.result.receipt_number, "SW-RCPT-2026-000124");

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/bank-transfer" && entry.body?.action === "approve"
  );
  assert.ok(upstream);
  assert.deepEqual(upstream.body, {
    action: "approve",
    submission_id: BANK_TRANSFER_ID
  });
});

test("bank-transfer rejection requires a non-empty bounded reason and rejects injected identity fields", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/bank-transfers/" + BANK_TRANSFER_ID + "/reject";

  const invalid = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { reason: "   " }
  }), env);
  assert.equal(invalid.status, 400);

  const injected = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { reason: "Duplicate evidence.", reviewer_id: USER_ID }
  }), env);
  assert.equal(injected.status, 400);

  const valid = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { reason: "The deposit reference does not match the bank statement." }
  }), env);
  assert.equal(valid.status, 200);
  assert.deepEqual(await valid.json(), {
    ok: true,
    result: {
      submission_id: BANK_TRANSFER_ID,
      status: "rejected"
    }
  });

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/bank-transfer" && entry.body?.action === "reject"
  );
  assert.ok(upstream);
  assert.deepEqual(upstream.body, {
    action: "reject",
    submission_id: BANK_TRANSFER_ID,
    reason: "The deposit reference does not match the bank statement."
  });
  assert.equal(upstream.body.reviewer_id, undefined);
});

test("bank-transfer private portal details and upload branches are not exposed by the admin BFF", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const portal = await handleAdminBffRequest(routerRequest("/api/admin/bank-transfers/details", {
    method: "POST",
    cookie,
    body: { action: "details", token: "portal-private-token", invoice_id: ASSESSMENT_ID }
  }), env);

  assert.equal(portal.status, 404);
  assert.equal(mock.requests.some((entry) => entry.path === "/functions/v1/bank-transfer"), false);
});

test("payment receipt queue calls the fixed list action and strips internal storage paths", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-receipts/queue",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.receipts.length, 1);
  assert.equal(data.receipts[0].payment_id, RECEIPT_PAYMENT_ID);
  assert.equal(data.receipts[0].client.email, "receipts@example.com");
  assert.equal(data.receipts[0].delivery.status, "failed");
  assert.equal(data.receipts[0].delivery.last_error, "Temporary provider failure.");
  assert.equal("pdf_storage_path" in data.receipts[0].delivery, false);
  assert.equal("provider_message_id" in data.receipts[0].delivery, false);

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/deliver-payment-receipt"
  );
  assert.ok(upstream);
  assert.deepEqual(upstream.body, { action: "list" });
  assert.ok([mock.access2].includes(upstream.accessToken));
});

test("payment receipt send uses the payment ID in the route and a fixed send action", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-receipts/" + RECEIPT_PAYMENT_ID + "/send",
    { method: "POST", cookie, body: {} }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.receipt_number, "SW-RCPT-2026-000125");
  assert.equal(data.recipient, "receipts@example.com");
  assert.equal(data.provider_message_id, "resend-message-000125");
  assert.equal(data.already_sent, false);

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/deliver-payment-receipt"
  );
  assert.ok(upstream);
  assert.deepEqual(upstream.body, {
    action: "send",
    payment_id: RECEIPT_PAYMENT_ID
  });
  assert.equal(upstream.accessToken, mock.access2);
});

test("payment receipt send preserves the already-sent idempotent result", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({ receiptAlreadySent: true });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-receipts/" + RECEIPT_PAYMENT_ID + "/send",
    { method: "POST", cookie, body: {} }
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    already_sent: true,
    receipt_number: "SW-RCPT-2026-000125",
    recipient: null,
    provider_message_id: null
  });
});

test("payment receipt send preserves voided/processing conflicts and rejects injected body fields", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    receiptSendError: {
      status: 409,
      message: "This receipt is already being processed. Try again shortly."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/payment-receipts/" + RECEIPT_PAYMENT_ID + "/send";

  const injected = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { payment_id: ASSESSMENT_ID, action: "test" }
  }), env);
  assert.equal(injected.status, 400);

  const conflict = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {}
  }), env);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).error, "This receipt is already being processed. Try again shortly.");
});

test("payment receipt test-email action is not exposed until the Edge Function supports it", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-receipts/test",
    { method: "POST", cookie, body: {} }
  ), env);

  assert.equal(response.status, 404);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/functions/v1/deliver-payment-receipt"
  ), false);
});

test("Yoco reconciliation overview is fixed to the read-only test environment", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/overview",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.environment, "test");
  assert.equal(data.mode, "read_only_manual_reconciliation");
  assert.equal(data.open_cases[0].id, RECONCILIATION_CASE_ID);
  assert.deepEqual(data.actions_taken, []);

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/reconcile-payment"
  );
  assert.ok(upstream);
  assert.deepEqual(upstream.body, { limit: 100 });
  assert.equal(upstream.accessToken, mock.access2);
});

test("Yoco reconciliation case history forwards bounded offsets and route-bound case ID", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID +
      "/history?evidence_offset=100&action_offset=200",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.environment, "test");
  assert.equal(data.history_page.case_id, RECONCILIATION_CASE_ID);
  assert.equal(data.history_page.evidence_offset, 100);
  assert.equal(data.history_page.action_offset, 200);
  assert.equal(data.evidence[0].reconciliation_id, RECONCILIATION_CASE_ID);

  const upstream = mock.requests.find((entry) =>
    entry.path === "/functions/v1/reconcile-payment"
  );
  assert.ok(upstream);
  assert.deepEqual(upstream.body, {
    limit: 100,
    history_case_id: RECONCILIATION_CASE_ID,
    evidence_offset: 100,
    action_offset: 200
  });
});

test("Yoco reconciliation rejects unknown query parameters and unsafe offsets before upstream calls", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const pathBase = "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/history";

  const unknown = await handleAdminBffRequest(routerRequest(pathBase + "?rpc=admin_set_payment_reconciliation_status_v2", {
    cookie
  }), env);
  assert.equal(unknown.status, 400);

  const tooLarge = await handleAdminBffRequest(routerRequest(pathBase + "?evidence_offset=100001", {
    cookie
  }), env);
  assert.equal(tooLarge.status, 400);

  const duplicate = await handleAdminBffRequest(routerRequest(pathBase + "?action_offset=1&action_offset=2", {
    cookie
  }), env);
  assert.equal(duplicate.status, 400);

  assert.equal(mock.requests.some((entry) => entry.path === "/functions/v1/reconcile-payment"), false);
});

test("Yoco reconciliation fails closed when the Edge Function reports a non-test environment", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({ reconciliationEnvironment: "live" });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/overview",
    { cookie }
  ), env);
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /expected read-only test-environment response/i);
});

test("reconciliation evidence route calls only its fixed RPC and derives actor from the session JWT", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/evidence",
    {
      method: "POST",
      cookie,
      body: {
        evidence_type: "bank_statement",
        note: "  Statement reviewed; no matching incoming payment.  ",
        reference: "  STMT-2026-014  "
      }
    }
  ), env);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    ok: true,
    reconciliation_id: RECONCILIATION_CASE_ID,
    evidence_id: RECONCILIATION_EVIDENCE_ID
  });

  const rpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_add_payment_reconciliation_evidence"
  );
  assert.ok(rpc);
  assert.equal(rpc.method, "POST");
  assert.equal(rpc.accessToken, mock.access2);
  assert.deepEqual(rpc.body, {
    p_reconciliation_id: RECONCILIATION_CASE_ID,
    p_evidence_type: "bank_statement",
    p_note: "Statement reviewed; no matching incoming payment.",
    p_reference: "STMT-2026-014"
  });
});

test("reconciliation evidence route rejects arbitrary fields, invalid categories and oversize notes before calling Supabase", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/evidence";

  const extra = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      evidence_type: "bank_statement",
      note: "Valid note.",
      reference: null,
      created_by: USER_ID
    }
  }), env);
  assert.equal(extra.status, 400);

  const category = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      evidence_type: "arbitrary",
      note: "Valid note.",
      reference: null
    }
  }), env);
  assert.equal(category.status, 400);

  const longNote = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      evidence_type: "bank_statement",
      note: "x".repeat(2001),
      reference: null
    }
  }), env);
  assert.equal(longNote.status, 400);

  const invalidReference = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      evidence_type: "bank_statement",
      note: "Valid note.",
      reference: 42
    }
  }), env);
  assert.equal(invalidReference.status, 400);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/admin_add_payment_reconciliation_evidence"
  ), false);
});

test("reconciliation evidence route preserves the database closed-case rejection", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    reconciliationEvidenceError: {
      status: 400,
      message: "Evidence cannot be added to a closed reconciliation case."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/evidence",
    {
      method: "POST",
      cookie,
      body: {
        evidence_type: "internal_review",
        note: "Late evidence attempt.",
        reference: null
      }
    }
  ), env);

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Evidence cannot be added to a closed reconciliation case.");
});

test("reconciliation status route preserves expected-version concurrency and forwards the exact RPC payload", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const payload = {
    status: "investigating",
    reason: "Begin controlled investigation of the provider response.",
    outcome: null,
    related_payment_id: null,
    related_refund_id: null,
    expected_updated_at: "2026-12-18T10:00:00.000Z"
  };

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/status",
    { method: "POST", cookie, body: payload }
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    reconciliation_id: RECONCILIATION_CASE_ID,
    previous_status: "open",
    status: "investigating",
    outcome: null
  });

  const rpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_set_payment_reconciliation_status_v2"
  );
  assert.ok(rpc);
  assert.equal(rpc.accessToken, mock.access2);
  assert.deepEqual(rpc.body, {
    p_reconciliation_id: RECONCILIATION_CASE_ID,
    p_new_status: "investigating",
    p_reason: "Begin controlled investigation of the provider response.",
    p_outcome: null,
    p_related_payment_id: null,
    p_related_refund_id: null,
    p_expected_updated_at: "2026-12-18T10:00:00.000Z"
  });
});

test("reconciliation status route accepts financial-correction closure only with an existing reference", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/status",
    {
      method: "POST",
      cookie,
      body: {
        status: "resolved",
        reason: "A separate test payment correction was confirmed.",
        outcome: "financial_correction_recorded",
        related_payment_id: RELATED_PAYMENT_ID,
        related_refund_id: null,
        expected_updated_at: "2026-12-18T10:00:00+00:00"
      }
    }
  ), env);

  assert.equal(response.status, 200);
  const rpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_set_payment_reconciliation_status_v2"
  );
  assert.deepEqual(rpc.body, {
    p_reconciliation_id: RECONCILIATION_CASE_ID,
    p_new_status: "resolved",
    p_reason: "A separate test payment correction was confirmed.",
    p_outcome: "financial_correction_recorded",
    p_related_payment_id: RELATED_PAYMENT_ID,
    p_related_refund_id: null,
    p_expected_updated_at: "2026-12-18T10:00:00+00:00"
  });
});

test("reconciliation status route rejects invalid transitions, stale fields and caller-supplied actor data before the RPC", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/status";
  const base = {
    status: "resolved",
    reason: "A decision note.",
    outcome: "no_financial_effect",
    related_payment_id: null,
    related_refund_id: null,
    expected_updated_at: "2026-12-18T10:00:00.000Z"
  };

  const extra = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, actor_user_id: USER_ID }
  }), env);
  assert.equal(extra.status, 400);

  const noExpectedVersion = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, expected_updated_at: "" }
  }), env);
  assert.equal(noExpectedVersion.status, 400);

  const invalidOutcomeRefs = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, outcome: "no_financial_effect", related_payment_id: RELATED_PAYMENT_ID }
  }), env);
  assert.equal(invalidOutcomeRefs.status, 400);

  const noFinancialReference = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, outcome: "financial_correction_recorded" }
  }), env);
  assert.equal(noFinancialReference.status, 400);

  const badStatus = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, status: "archived" }
  }), env);
  assert.equal(badStatus.status, 400);

  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/admin_set_payment_reconciliation_status_v2"
  ), false);
});

test("reconciliation status route maps database expected-version conflicts to HTTP 409", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    reconciliationStatusError: {
      status: 400,
      code: "40001",
      message: "This case changed after it was loaded. Refresh the case and review its latest status and history before trying again."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/payment-reconciliation/cases/" + RECONCILIATION_CASE_ID + "/status",
    {
      method: "POST",
      cookie,
      body: {
        status: "investigating",
        reason: "Begin investigation.",
        outcome: null,
        related_payment_id: null,
        related_refund_id: null,
        expected_updated_at: "2026-12-18T10:00:00.000Z"
      }
    }
  ), env);

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /changed after it was loaded/);
});

test("bank-statement routes deny active non-owner administrators before table reads", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({ owner: false });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(login.status, 200);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-statements/imports",
    { cookie }
  ), env);

  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /restricted to the active Swayphics owner/i);
  assert.equal(response.headers.get("X-Admin-Session-Invalid"), null);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(mock.requests.filter(x => x.path === "/rest/v1/rpc/is_swayphics_owner").length, 1);
  const session = await handleAdminBffRequest(routerRequest("/api/session", { cookie }), env);
  assert.equal(session.status, 200);
  assert.equal(mock.requests.some(x => x.path.startsWith("/rest/v1/bank_statement_imports")), false);
});

test("bank-statement list uses the owner JWT and fixed bounded projection", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-statements/imports",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.imports.length, 1);
  assert.equal(data.imports[0].id, BANK_STATEMENT_IMPORT_ID);
  assert.equal(data.imports[0].account_label, "Business Cheque");
  assert.equal("imported_by" in data.imports[0], false);

  const ownerCheck = mock.requests.find(x => x.path === "/rest/v1/rpc/is_swayphics_owner");
  const query = mock.requests.find(x => x.path.startsWith("/rest/v1/bank_statement_imports"));
  assert.ok(ownerCheck);
  assert.equal(ownerCheck.accessToken, mock.access2);
  assert.ok(query.path.includes("limit=50"));
  assert.ok(query.path.includes("order=imported_at.desc"));
  assert.equal(query.accessToken, mock.access2);
});

test("bank-statement import accepts a batch above 16 KB through its route-specific body limit", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const rows = Array.from({ length: 500 }, (_, index) => ({
    row_number: index + 2,
    transaction_date: "2026-11-03",
    description: "Supplier settlement ".padEnd(500, "X"),
    bank_reference: "BANK-" + String(index).padStart(8, "0"),
    amount: "-125.50",
    line_fingerprint: "a".repeat(64)
  }));
  const payload = {
    account_label: "Business Cheque",
    source_file_name: "statement-nov-2026.csv",
    source_file_sha256: "b".repeat(64),
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    rows
  };
  assert.ok(Buffer.byteLength(JSON.stringify(payload)) > 16 * 1024);

  const response = await handleAdminBffRequest(routerRequest("/api/admin/bank-statements/imports", {
    method: "POST",
    cookie,
    body: payload
  }), env);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    ok: true,
    import_id: BANK_STATEMENT_IMPORT_ID,
    row_count: 500
  });

  const rpc = mock.requests.find(x => x.path === "/rest/v1/rpc/import_bank_statement");
  assert.ok(rpc);
  assert.equal(rpc.accessToken, mock.access2);
  assert.deepEqual(rpc.body, {
    p_account_label: "Business Cheque",
    p_source_file_name: "statement-nov-2026.csv",
    p_source_file_sha256: "b".repeat(64),
    p_period_start: "2026-11-01",
    p_period_end: "2026-11-30",
    p_rows: rows
  });
});

test("bank-statement import rejects invalid rows, duplicate row numbers and extra fields before RPC", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/bank-statements/imports";
  const base = {
    account_label: "Business Cheque",
    source_file_name: "statement-nov-2026.csv",
    source_file_sha256: "b".repeat(64),
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    rows: [{
      row_number: 2,
      transaction_date: "2026-11-03",
      description: "Supplier settlement",
      bank_reference: "BANK-REF",
      amount: "-125.50",
      line_fingerprint: "a".repeat(64)
    }]
  };

  const extra = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, service_role: "not-allowed" }
  }), env);
  assert.equal(extra.status, 400);

  const duplicate = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, rows: [base.rows[0], { ...base.rows[0] }] }
  }), env);
  assert.equal(duplicate.status, 400);

  const invalidAmount = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, rows: [{ ...base.rows[0], amount: "0" }] }
  }), env);
  assert.equal(invalidAmount.status, 400);

  const longReference = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: { ...base, rows: [{ ...base.rows[0], bank_reference: "X".repeat(241) }] }
  }), env);
  assert.equal(longReference.status, 400);

  assert.equal(mock.requests.some(x => x.path === "/rest/v1/rpc/import_bank_statement"), false);
});

test("bank-statement import preserves duplicate-file conflicts without automatic retry", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    bankStatementImportError: {
      status: 400,
      message: "This statement file has already been imported for this account."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest("/api/admin/bank-statements/imports", {
    method: "POST",
    cookie,
    body: {
      account_label: "Business Cheque",
      source_file_name: "statement-nov-2026.csv",
      source_file_sha256: "b".repeat(64),
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      rows: [{
        row_number: 2,
        transaction_date: "2026-11-03",
        description: "Supplier settlement",
        bank_reference: "BANK-REF",
        amount: "-125.50",
        line_fingerprint: "a".repeat(64)
      }]
    }
  }), env);

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "This statement file has already been imported for this account.");
});

test("bank-statement detail pagination and review-pool use fixed owner-scoped queries", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const details = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-statements/imports/" + BANK_STATEMENT_IMPORT_ID + "?offset=100",
    { cookie }
  ), env);
  assert.equal(details.status, 200);
  const detailData = await details.json();
  assert.equal(detailData.import.id, BANK_STATEMENT_IMPORT_ID);
  assert.equal(detailData.offset, 100);
  assert.equal(detailData.lines[0].id, BANK_STATEMENT_LINE_ID);

  const lineQuery = mock.requests.find(x =>
    x.path.startsWith("/rest/v1/bank_statement_lines?") &&
    x.path.includes("import_id=eq.")
  );
  assert.ok(lineQuery.path.includes("limit=101"));
  assert.ok(lineQuery.path.includes("offset=100"));

  const pool = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-statements/imports/" + BANK_STATEMENT_IMPORT_ID + "/review-pool",
    { cookie }
  ), env);
  assert.equal(pool.status, 200);
  const poolData = await pool.json();
  assert.equal(poolData.payments[0].invoice.invoice_number, "SWY-2026-0033");
  assert.equal(poolData.entries[0].payment_method, "EFT");
  assert.deepEqual(poolData.used, [{
    source_type: "payment",
    source_id: BANK_STATEMENT_SOURCE_ID
  }]);
});

test("bank-statement line review forwards only the fixed owner-authorized RPC fields", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/bank-statements/lines/" + BANK_STATEMENT_LINE_ID + "/review",
    {
      method: "POST",
      cookie,
      body: {
        decision: "matched",
        source_type: "budget_entry",
        source_id: BANK_STATEMENT_SOURCE_ID,
        ignore_reason: null
      }
    }
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    line_id: BANK_STATEMENT_LINE_ID,
    decision: "matched",
    source_type: "budget_entry",
    source_id: BANK_STATEMENT_SOURCE_ID
  });

  const rpc = mock.requests.find(x => x.path === "/rest/v1/rpc/review_bank_statement_line");
  assert.ok(rpc);
  assert.equal(rpc.accessToken, mock.access2);
  assert.deepEqual(rpc.body, {
    p_line_id: BANK_STATEMENT_LINE_ID,
    p_decision: "matched",
    p_source_type: "budget_entry",
    p_source_id: BANK_STATEMENT_SOURCE_ID,
    p_ignore_reason: null
  });
});

test("bank-statement line review rejects unsupported decisions and caller actor fields before RPC", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/bank-statements/lines/" + BANK_STATEMENT_LINE_ID + "/review";

  const invalidSource = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      decision: "matched",
      source_type: "refund",
      source_id: BANK_STATEMENT_SOURCE_ID,
      ignore_reason: null
    }
  }), env);
  assert.equal(invalidSource.status, 400);

  const extra = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      decision: "ignored",
      source_type: null,
      source_id: null,
      ignore_reason: "Duplicate statement row.",
      actor_user_id: USER_ID
    }
  }), env);
  assert.equal(extra.status, 400);

  assert.equal(mock.requests.some(x => x.path === "/rest/v1/rpc/review_bank_statement_line"), false);
});

test("ordinary BFF mutations remain capped at 16 KB", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest("/api/admin/manual-payments", {
    method: "POST",
    cookie,
    body: {
      invoice_id: INVOICE_ID,
      amount: "125.50",
      method: "EFT",
      reference: "BANK-REF-2042",
      notes: "x".repeat(17 * 1024),
      payment_date: "2026-12-18",
      idempotency_key: "ffffffff-ffff-4fff-8fff-ffffffffffff"
    }
  }), env);

  assert.equal(response.status, 413);
  assert.equal(mock.requests.some(x => x.path === "/functions/v1/admin-manual-payment"), false);
});

test("invoice partial-payment queue returns only eligible ZAR invoices from a fixed query", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/invoices/partial-payment",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.deepEqual(data.invoices.map((item) => item.id), [INVOICE_ID, CLIENT_ID]);
  assert.equal(data.invoices[0].amount_outstanding, 1800);
  assert.equal(data.invoices[0].currency, "ZAR");
  assert.equal(data.invoices[1].amount_outstanding, 725);

  const upstream = mock.requests.find((entry) => entry.path.startsWith("/rest/v1/invoices?"));
  assert.ok(upstream);
  assert.equal(upstream.method, "GET");
  assert.equal(
    upstream.path,
    "/rest/v1/invoices?select=id,invoice_number,total,amount_outstanding,status,currency,partial_payment_enabled,deposit_amount&order=created_at.desc&limit=200"
  );
  assert.equal(upstream.accessToken, mock.access2);
});

test("invoice partial-payment save binds the invoice ID to the path and fixes Paystack online payment server-side", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/invoices/" + INVOICE_ID + "/partial-payment",
    {
      method: "PUT",
      cookie,
      body: {
        partial_payment_enabled: true,
        deposit_amount: 250
      }
    }
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    invoice_id: INVOICE_ID,
    online_payment_enabled: true,
    online_payment_provider: "paystack",
    partial_payment_enabled: true,
    deposit_amount: 250
  });

  const upstream = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_set_invoice_payment_settings"
  );
  assert.ok(upstream);
  assert.equal(upstream.method, "POST");
  assert.equal(upstream.accessToken, mock.access2);
  assert.deepEqual(upstream.body, {
    p_invoice_id: INVOICE_ID,
    p_online_payment_enabled: true,
    p_partial_payment_enabled: true,
    p_deposit_amount: 250,
    p_provider: "paystack"
  });
});

test("invoice partial-payment save supports no minimum deposit and disabled partial payments", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/invoices/" + INVOICE_ID + "/partial-payment",
    {
      method: "PUT",
      cookie,
      body: {
        partial_payment_enabled: false,
        deposit_amount: null
      }
    }
  ), env);

  assert.equal(response.status, 200);
  assert.equal((await response.json()).partial_payment_enabled, false);
  const upstream = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_set_invoice_payment_settings"
  );
  assert.deepEqual(upstream.body, {
    p_invoice_id: INVOICE_ID,
    p_online_payment_enabled: true,
    p_partial_payment_enabled: false,
    p_deposit_amount: null,
    p_provider: "paystack"
  });
});

test("invoice partial-payment save rejects caller-selected provider, online flag, actor and invalid deposits before RPC", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/invoices/" + INVOICE_ID + "/partial-payment";

  const invalidBodies = [
    { partial_payment_enabled: true, deposit_amount: 10.123 },
    { partial_payment_enabled: true, deposit_amount: 0 },
    { partial_payment_enabled: false, deposit_amount: 25 },
    { partial_payment_enabled: "true", deposit_amount: null },
    { partial_payment_enabled: true, deposit_amount: null, p_provider: "stripe" },
    { partial_payment_enabled: true, deposit_amount: null, p_online_payment_enabled: false },
    { partial_payment_enabled: true, deposit_amount: null, actor_user_id: USER_ID },
    { partial_payment_enabled: true, deposit_amount: null, invoice_id: ASSESSMENT_ID }
  ];

  for (const body of invalidBodies) {
    const response = await handleAdminBffRequest(routerRequest(route, {
      method: "PUT",
      cookie,
      body
    }), env);
    assert.equal(response.status, 400);
  }

  const requestWithQuery = await handleAdminBffRequest(routerRequest(route + "?rpc=admin_set_invoice_payment_settings", {
    method: "PUT",
    cookie,
    body: { partial_payment_enabled: true, deposit_amount: null }
  }), env);
  assert.equal(requestWithQuery.status, 400);

  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/admin_set_invoice_payment_settings"
  ), false);
});

test("invoice partial-payment save preserves the production RPC's ZAR/outstanding validation", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    invoiceSettingsError: {
      status: 400,
      message: "Partial payment terms are currently supported for ZAR invoices only."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/invoices/" + INVOICE_ID + "/partial-payment",
    {
      method: "PUT",
      cookie,
      body: { partial_payment_enabled: true, deposit_amount: 250 }
    }
  ), env);

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Partial payment terms are currently supported for ZAR invoices only.");
});

test("Yoco test cleanup candidates require owner access and return only the fixed candidate projection", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/yoco-test-payments/cleanup-candidates",
    { cookie }
  ), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payments.length, 1);
  assert.deepEqual(data.payments[0], {
    payment_id: YOCOTEST_PAYMENT_ID,
    invoice_id: INVOICE_ID,
    invoice_number: "SWY-2026-TEST-0099",
    client_name: "Synthetic Yoco Test Client",
    amount: 450,
    currency: "ZAR",
    paid_at: "2026-12-18T09:00:00Z",
    receipt_number: "SW-RCPT-TEST-000099"
  });
  const ownerChecks = mock.requests.filter((entry) => entry.path === "/rest/v1/rpc/is_swayphics_owner");
  assert.equal(ownerChecks.length, 1);
  const listRpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_list_yoco_test_payment_cleanup_candidates"
  );
  assert.ok(listRpc);
  assert.deepEqual(listRpc.body, {});
});

test("ordinary administrators are denied owner-only test payment candidates before any data RPC", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({ owner: false });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/yoco-test-payments/cleanup-candidates",
    { cookie }
  ), env);
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /active Swayphics owner/i);
  assert.equal(response.headers.get("X-Admin-Session-Invalid"), null);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/admin_list_yoco_test_payment_cleanup_candidates"
  ), false);
  const session = await handleAdminBffRequest(routerRequest("/api/session", { cookie }), env);
  assert.equal(session.status, 200);
});

test("manual R700 EFT void status is bound to the exact reviewed payment, invoice, receipt and submission", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/manual-test-eft/void-status",
    { cookie }
  ), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment_id, MANUAL_TEST_EFT_PAYMENT_ID);
  assert.equal(data.invoice_id, MANUAL_TEST_EFT_INVOICE_ID);
  assert.equal(data.invoice_number, "SWY-2026-0010");
  assert.equal(data.receipt_number, "SW-RCPT-2026-000001");
  assert.equal(data.bank_transfer_submission_id, MANUAL_TEST_EFT_SUBMISSION_ID);
  assert.equal(data.amount, 700);
  assert.equal("client_email" in data, false);

  assert.equal(mock.requests.filter((entry) => entry.path === "/rest/v1/rpc/is_swayphics_owner").length, 1);
  const statusRpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_get_manual_test_eft_void_status"
  );
  assert.ok(statusRpc);
  assert.deepEqual(statusRpc.body, {});
});

test("manual R700 EFT void accepts no caller payment ID and forwards the exact fixed transaction and confirmation", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const confirmation = "VOID TEST EFT PAYMENT " + MANUAL_TEST_EFT_PAYMENT_ID;
  const reason = "Owner-confirmed entire EFT transaction was a test; no funds were received.";

  const invalid = await handleAdminBffRequest(routerRequest("/api/admin/manual-test-eft/void", {
    method: "POST",
    cookie,
    body: { confirmation: "VOID ANOTHER PAYMENT", reason }
  }), env);
  assert.equal(invalid.status, 400);

  const injected = await handleAdminBffRequest(routerRequest("/api/admin/manual-test-eft/void", {
    method: "POST",
    cookie,
    body: { confirmation, reason, p_payment_id: LEAD_ID }
  }), env);
  assert.equal(injected.status, 400);

  const response = await handleAdminBffRequest(routerRequest("/api/admin/manual-test-eft/void", {
    method: "POST",
    cookie,
    body: { confirmation, reason }
  }), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment_id, MANUAL_TEST_EFT_PAYMENT_ID);
  assert.equal(data.amount_voided, 700);
  assert.equal(data.audit_id, "abababab-abab-4bab-8bab-abababababab");

  const rpc = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_void_manual_test_eft"
  );
  assert.ok(rpc);
  assert.deepEqual(rpc.body, {
    p_payment_id: MANUAL_TEST_EFT_PAYMENT_ID,
    p_confirmation: confirmation,
    p_reason: reason
  });
});

test("Yoco test cleanup binds the candidate ID to the route and rechecks eligibility before deleting", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const confirmation = "DELETE TEST PAYMENT " + YOCOTEST_PAYMENT_ID;
  const reason = "Remove the verified disposable Yoco TEST payment after reconciliation review.";

  const injected = await handleAdminBffRequest(routerRequest(
    "/api/admin/yoco-test-payments/" + YOCOTEST_PAYMENT_ID + "/cleanup",
    {
      method: "POST",
      cookie,
      body: { confirmation, reason, p_payment_id: LEAD_ID }
    }
  ), env);
  assert.equal(injected.status, 400);

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/yoco-test-payments/" + YOCOTEST_PAYMENT_ID + "/cleanup",
    {
      method: "POST",
      cookie,
      body: { confirmation, reason }
    }
  ), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.payment_id, YOCOTEST_PAYMENT_ID);
  assert.equal(data.audit_id, "dededede-dede-4ede-8ede-dededededede");

  const candidates = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_list_yoco_test_payment_cleanup_candidates"
  );
  assert.ok(candidates);
  const cleanup = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/admin_cleanup_yoco_test_payment"
  );
  assert.ok(cleanup);
  assert.deepEqual(cleanup.body, {
    p_payment_id: YOCOTEST_PAYMENT_ID,
    p_confirmation: confirmation,
    p_reason: reason
  });
  assert.ok(mock.requests.findIndex(entry =>
    entry.path === "/rest/v1/rpc/admin_list_yoco_test_payment_cleanup_candidates"
  ) < mock.requests.findIndex(entry =>
    entry.path === "/rest/v1/rpc/admin_cleanup_yoco_test_payment"
  ));
});

test("Yoco test cleanup rejects candidate IDs no longer present in the server-verified list", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({ yocoCleanupCandidatesResult: { ok: true, payments: [] } });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/yoco-test-payments/" + YOCOTEST_PAYMENT_ID + "/cleanup",
    {
      method: "POST",
      cookie,
      body: {
        confirmation: "DELETE TEST PAYMENT " + YOCOTEST_PAYMENT_ID,
        reason: "Remove the verified disposable Yoco TEST payment after reconciliation review."
      }
    }
  ), env);

  assert.equal(response.status, 409);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/admin_cleanup_yoco_test_payment"
  ), false);
});

test("standard lead consent queue uses a fixed projection and strips private consent evidence", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/leads/email-consent",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.count, 2);
  assert.equal(data.leads[0].id, LEAD_ID);
  assert.equal(data.leads[0].email_consent_status, "not_requested");
  assert.equal(data.leads[1].email_consent_status, "requested");
  assert.equal("email_consent_evidence" in data.leads[0], false);
  assert.equal("email_consent_response_name" in data.leads[0], false);

  const upstream = mock.requests.find((entry) => entry.path.startsWith("/rest/v1/leads?"));
  assert.ok(upstream);
  assert.equal(upstream.method, "GET");
  assert.equal(
    upstream.path,
    "/rest/v1/leads?select=id,business_name,contact_name,email,phone,email_consent_required,email_consent_status,email_consent_requested_at,email_consent_granted_at,email_consent_channel&email_consent_required=eq.true&order=business_name.asc&limit=100"
  );
  assert.ok(upstream.accessToken.startsWith("header."));
});

test("standard lead consent grant calls only the fixed RPC and derives the actor from the session token", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const payload = {
    decision: "grant",
    response_name: "Alex Example",
    response_role: "Managing Director",
    evidence: "Yes, I consent to receive email marketing from Swayphics."
  };

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/leads/" + LEAD_ID + "/email-consent",
    { method: "POST", cookie, body: payload }
  ), env);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    lead_id: LEAD_ID,
    email_consent_status: "granted",
    recorded_at: "2026-12-18T13:00:00.000Z"
  });

  const upstream = mock.requests.find((entry) =>
    entry.path === "/rest/v1/rpc/record_swayphics_lead_email_consent"
  );
  assert.ok(upstream);
  assert.equal(upstream.method, "POST");
  assert.equal(upstream.accessToken.startsWith("header."), true);
  assert.deepEqual(upstream.body, {
    p_lead_id: LEAD_ID,
    p_decision: "grant",
    p_response_name: "Alex Example",
    p_response_role: "Managing Director",
    p_evidence: payload.evidence
  });
  assert.equal("p_actor_id" in upstream.body, false);
  assert.equal("actor_id" in upstream.body, false);
});

test("standard lead consent accepts decline and revoke through the same fixed database state machine", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  for (const decision of ["decline", "revoke"]) {
    const response = await handleAdminBffRequest(routerRequest(
      "/api/admin/leads/" + LEAD_ID + "/email-consent",
      {
        method: "POST",
        cookie,
        body: {
          decision,
          response_name: "",
          response_role: "",
          evidence: "The contact confirmed the decision in writing."
        }
      }
    ), env);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).email_consent_status, decision === "decline" ? "declined" : "revoked");
  }

  const writes = mock.requests.filter((entry) =>
    entry.path === "/rest/v1/rpc/record_swayphics_lead_email_consent"
  );
  assert.equal(writes.length, 2);
  assert.deepEqual(writes.map(entry => entry.body.p_decision), ["decline", "revoke"]);
});

test("standard lead consent rejects extra fields, invalid decisions and weak grants before the RPC", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];
  const route = "/api/admin/leads/" + LEAD_ID + "/email-consent";

  const weakGrant = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      decision: "grant",
      response_name: "Alex Example",
      response_role: "Director",
      evidence: "Okay, sounds good."
    }
  }), env);
  assert.equal(weakGrant.status, 400);

  const invalidDecision = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      decision: "send",
      response_name: "",
      response_role: "",
      evidence: "The written response has enough characters."
    }
  }), env);
  assert.equal(invalidDecision.status, 400);

  const injected = await handleAdminBffRequest(routerRequest(route, {
    method: "POST",
    cookie,
    body: {
      decision: "grant",
      response_name: "Alex Example",
      response_role: "Director",
      evidence: "Yes, I consent to receive email marketing.",
      p_actor_id: USER_ID,
      rpc: "record_swayphics_lead_email_consent"
    }
  }), env);
  assert.equal(injected.status, 400);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/rest/v1/rpc/record_swayphics_lead_email_consent"
  ), false);
});

test("standard lead consent preserves database state errors without expiring a valid admin session", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    leadConsentError: {
      status: 400,
      message: "A permission request must be recorded before a response can be captured."
    }
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/leads/" + LEAD_ID + "/email-consent",
    {
      method: "POST",
      cookie,
      body: {
        decision: "grant",
        response_name: "Alex Example",
        response_role: "Managing Director",
        evidence: "Yes, I consent to receive email marketing from Swayphics."
      }
    }
  ), env);

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /permission request must be recorded/i);
  assert.equal(response.headers.get("Set-Cookie"), null);

  const session = await handleAdminBffRequest(routerRequest("/api/session", { cookie }), env);
  assert.equal(session.status, 200);
});

test("the lead consent BFF does not expose a permission-request or marketing send action", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const send = await handleAdminBffRequest(routerRequest(
    "/api/admin/leads/" + LEAD_ID + "/send-permission-request",
    { method: "POST", cookie, body: {} }
  ), env);

  assert.equal(send.status, 404);
  assert.equal(mock.requests.some((entry) =>
    entry.path === "/functions/v1/send-email"
  ), false);
});

test("Tender & Corporate Groups read route returns the fixed campaign and bounded prospect/evidence projections", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/tender-corporate-groups",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.campaign.id, TENDER_CAMPAIGN_ID);
  assert.equal(data.campaign.campaign_key, "tender-corporate-groups-2026");
  assert.equal(data.counts.prospects, 1);
  assert.equal(data.counts.tender_evidence, 1);
  assert.equal(data.prospects[0].id, TENDER_PROSPECT_ID);
  assert.equal(data.prospects[0].business_name, "Example Group Holdings");
  assert.equal(data.prospects[0].email, "info@example-group.test");
  assert.equal(data.prospects[0].qualification_status, "research_required");
  assert.equal(data.prospects[0].do_not_contact, false);
  assert.equal("email_consent_evidence" in data.prospects[0], false);
  assert.equal("research_snapshot" in data.prospects[0], false);
  assert.equal(data.tender_evidence[0].id, TENDER_EVIDENCE_ID);
  assert.equal(data.tender_evidence[0].prospect_id, TENDER_PROSPECT_ID);
  assert.equal(data.tender_evidence[0].evidence_url, "https://example-source.test/award");
  assert.equal("source_snapshot" in data.tender_evidence[0], false);

  const requests = mock.requests.filter((entry) =>
    ["/rest/v1/lead_campaigns", "/rest/v1/lead_campaign_prospects", "/rest/v1/lead_campaign_tender_evidence"]
      .includes(new URL("https://supabase.test" + entry.path).pathname)
  );
  assert.equal(requests.length, 3);
  assert.ok(requests.every((entry) =>
    entry.accessToken === mock.access2 || entry.accessToken.startsWith("header.")
  ));
  const campaignRequest = requests.find(entry => entry.path.startsWith("/rest/v1/lead_campaigns?"));
  const prospectRequest = requests.find(entry => entry.path.startsWith("/rest/v1/lead_campaign_prospects?"));
  const evidenceRequest = requests.find(entry => entry.path.startsWith("/rest/v1/lead_campaign_tender_evidence?"));
  assert.ok(campaignRequest.path.includes("campaign_key=eq.tender-corporate-groups-2026"));
  assert.ok(prospectRequest.path.includes("limit=251"));
  assert.ok(!prospectRequest.path.includes("select=*"));
  assert.ok(evidenceRequest.path.includes("limit=1001"));
  assert.ok(!evidenceRequest.path.includes("source_snapshot"));
});

test("Tender & Corporate Groups read route rejects caller-selected campaign/query parameters", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/tender-corporate-groups?campaign_key=other",
    { cookie }
  ), env);

  assert.equal(response.status, 400);
  assert.equal(mock.requests.some(entry =>
    entry.path.startsWith("/rest/v1/lead_campaigns")
  ), false);
});

test("Tender & Corporate Groups read route refuses evidence rows not linked to the fixed campaign prospect set", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    tenderEvidence: [{
      id: TENDER_EVIDENCE_ID,
      campaign_id: TENDER_CAMPAIGN_ID,
      prospect_id: CLIENT_ID,
      source_prospect_id: "TENDER-999",
      tender_record_id: "AWARD-999",
      company_name: "Unlinked Company",
      tender_reference: "TND-999",
      procuring_institution: "Unknown",
      tender_description: "Unlinked row",
      award_value: null,
      award_date: null,
      procurement_role: "Participant",
      company_award_count: 0,
      evidence_url: null
    }]
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/tender-corporate-groups",
    { cookie }
  ), env);

  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /invalid or unlinked record/i);
});

test("proposal review board uses fixed projections and never returns review-link token hashes", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/proposals/review-board",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.quotes[0].id, COMMERCIAL_QUOTE_ID);
  assert.equal(data.responses[0].decision, "accepted");
  assert.equal(data.responses[0].respondent_email, "alex@example.com");
  assert.equal(data.review_links[0].id, COMMERCIAL_REVIEW_LINK_ID);
  assert.equal("token_hash" in data.review_links[0], false);
  assert.equal("notes" in data.quotes[0], false);

  const upstream = mock.requests.filter((entry) =>
    ["/rest/v1/quotes", "/rest/v1/quote_review_responses", "/rest/v1/quote_review_links"]
      .some(path => entry.path.startsWith(path + "?"))
  );
  assert.equal(upstream.length, 3);
  assert.ok(upstream.every((entry) => entry.method === "GET"));
  assert.ok(upstream.every((entry) => entry.accessToken === mock.access2));
  assert.ok(upstream.every((entry) => !entry.path.includes("token_hash")));
  assert.ok(upstream.every((entry) => entry.path.includes("limit=")));
});

test("proposal review board rejects caller-selected filters before upstream reads", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/proposals/review-board?select=token_hash",
    { cookie }
  ), env);
  assert.equal(response.status, 400);
  assert.equal(mock.requests.some((entry) =>
    ["/rest/v1/quotes", "/rest/v1/quote_review_links"]
      .some(path => entry.path.startsWith(path + "?"))
  ), false);
});

test("sales handoff returns accepted agreements and project linkage with canonical terms URL", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/sales-handoff",
    { cookie }
  ), env);
  assert.equal(response.status, 200);
  const data = await response.json();

  assert.equal(data.quotes[0].id, COMMERCIAL_QUOTE_ID);
  assert.equal(data.agreements[0].id, COMMERCIAL_AGREEMENT_ID);
  assert.deepEqual(data.agreements[0].proposal_snapshot, {
    title: "Website and brand proposal",
    revision: 2
  });
  assert.deepEqual(data.agreements[0].commercial_snapshot, {
    total: 12500,
    currency: "ZAR",
    line_count: 2
  });
  assert.equal(data.agreements[0].terms_url, "https://swayphics.co.za/terms-and-conditions/");
  assert.equal(data.agreements[0].accepted_by_email, "alex@example.com");
  assert.equal(data.projects[0].source_agreement_id, COMMERCIAL_AGREEMENT_ID);
  assert.equal(data.projects[0].description, undefined);
  assert.equal(data.quotes[0].notes, undefined);

  const upstream = mock.requests.filter((entry) =>
    ["/rest/v1/quotes", "/rest/v1/swayphics_project_agreements", "/rest/v1/client_projects"]
      .some(path => entry.path.startsWith(path + "?"))
  );
  assert.equal(upstream.length, 3);
  assert.ok(upstream.every((entry) => entry.method === "GET" && entry.accessToken === mock.access2));
  assert.ok(upstream.every((entry) => entry.path.includes("limit=")));
  assert.ok(upstream.some((entry) => entry.path.includes("source_quote_id=not.is.null")));
});

test("sales handoff rejects query injection and quote/agreement relationship mismatches", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const queryRejected = await handleAdminBffRequest(routerRequest(
    "/api/admin/sales-handoff?client_id=eq." + CLIENT_ID,
    { cookie }
  ), env);
  assert.equal(queryRejected.status, 400);

  const mismatchMock = createMockSupabase({ salesAgreementQuoteMismatch: true });

  env.ADMIN_SESSIONS = makeNamespace(env, mismatchMock.fetchMock);
  const login2 = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie2 = login2.headers.get("Set-Cookie").split(";")[0];
  const mismatch = await handleAdminBffRequest(routerRequest(
    "/api/admin/sales-handoff",
    { cookie: cookie2 }
  ), env);
  assert.equal(mismatch.status, 502);

  const projectMismatchMock = createMockSupabase({ salesProjectClientMismatch: true });
  env.ADMIN_SESSIONS = makeNamespace(env, projectMismatchMock.fetchMock);
  const login3 = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie3 = login3.headers.get("Set-Cookie").split(";")[0];
  const projectMismatch = await handleAdminBffRequest(routerRequest(
    "/api/admin/sales-handoff",
    { cookie: cookie3 }
  ), env);
  assert.equal(projectMismatch.status, 502);
});

test("quote item route scopes the fixed projection to the path quote and strips unselected pricing fields", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/quotes/" + COMMERCIAL_QUOTE_ID + "/items",
    { cookie }
  ), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.quote_id, COMMERCIAL_QUOTE_ID);
  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].service_name_snapshot, "Website Design");
  assert.equal(data.items[0].position, 0);
  assert.equal("unit_price" in data.items[0], false);
  assert.equal("line_total" in data.items[0], false);

  const upstream = mock.requests.find((entry) => entry.path.startsWith("/rest/v1/quote_items?"));
  assert.ok(upstream);
  assert.ok(upstream.path.includes("quote_id=eq." + COMMERCIAL_QUOTE_ID));
  assert.ok(upstream.path.includes("limit=101"));

  const extraQuery = await handleAdminBffRequest(routerRequest(
    "/api/admin/quotes/" + COMMERCIAL_QUOTE_ID + "/items?select=*",
    { cookie }
  ), env);
  assert.equal(extraQuery.status, 400);
});

test("budget receipt list uses owner-only fixed projections and omits private storage paths", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    budgetEntries: [{
      id: BUDGET_ENTRY_ID,
      description: "Software subscription",
      category: "Software",
      amount: 250,
      transaction_date: "2026-12-01",
      status: "posted",
      entry_type: "expense"
    }],
    budgetReceipts: [{
      id: BUDGET_RECEIPT_ID,
      budget_entry_id: BUDGET_ENTRY_ID,
      storage_path: BUDGET_ENTRY_ID + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-invoice.pdf",
      original_filename: "invoice.pdf",
      mime_type: "application/pdf",
      size_bytes: 2048,
      uploaded_at: "2026-12-02T10:00:00Z"
    }]
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/budget/expenses-and-receipts",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.entries.length, 1);
  assert.equal(data.entries[0].id, BUDGET_ENTRY_ID);
  assert.equal(data.receipts.length, 1);
  assert.equal(data.receipts[0].id, BUDGET_RECEIPT_ID);
  assert.equal(data.receipts[0].original_filename, "invoice.pdf");
  assert.equal("storage_path" in data.receipts[0], false);

  const ownerIndex = mock.requests.findIndex(x => x.path === "/rest/v1/rpc/is_swayphics_owner");
  const entriesIndex = mock.requests.findIndex(x => x.path.startsWith("/rest/v1/budget_entries?"));
  const receiptsIndex = mock.requests.findIndex(x => x.path.startsWith("/rest/v1/budget_entry_receipts?"));
  assert.ok(ownerIndex >= 0 && ownerIndex < entriesIndex && ownerIndex < receiptsIndex);

  const entriesRequest = mock.requests[entriesIndex];
  assert.match(entriesRequest.path, /entry_type=eq\.expense/);
  assert.match(entriesRequest.path, /limit=201/);
  assert.match(entriesRequest.path, /select=id,description,category,amount,transaction_date,status,entry_type/);
  const receiptsRequest = mock.requests[receiptsIndex];
  assert.match(receiptsRequest.path, /limit=1001/);
  assert.doesNotMatch(receiptsRequest.path, /storage_path/);
});

test("budget receipt list is denied to a non-owner before protected records are requested", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({ owner: false });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/budget/expenses-and-receipts",
    { cookie }
  ), env);

  assert.equal(response.status, 403);
  assert.equal(
    mock.requests.some(x => x.path.startsWith("/rest/v1/budget_entries?") ||
      x.path.startsWith("/rest/v1/budget_entry_receipts?")),
    false
  );
});

test("budget receipt download resolves a metadata-owned object path and signs only the fixed private bucket", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const storagePath = BUDGET_ENTRY_ID + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-invoice.pdf";
  const mock = createMockSupabase({
    budgetReceipts: [{
      id: BUDGET_RECEIPT_ID,
      budget_entry_id: BUDGET_ENTRY_ID,
      storage_path: storagePath,
      original_filename: "invoice.pdf",
      mime_type: "application/pdf",
      size_bytes: 2048
    }],
    budgetEntries: [{
      id: BUDGET_ENTRY_ID,
      entry_type: "expense",
      status: "void"
    }]
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/budget/receipts/" + BUDGET_RECEIPT_ID + "/download",
    { cookie }
  ), env);

  assert.equal(
    response.status,
    200,
    "Budget receipt download returned an unexpected response: " +
      JSON.stringify({
        response: await response.clone().json().catch(() => null),
        upstreamRequests: mock.requests.map(entry => ({
          path: entry.path,
          method: entry.method,
          status: entry.status
        }))
      })
  );
  const data = await response.json();
  assert.equal(data.original_filename, "invoice.pdf");
  assert.equal(data.mime_type, "application/pdf");
  assert.equal(data.size_bytes, 2048);
  assert.equal(data.expires_in, 120);
  assert.match(data.signed_url, /^https:\/\/sqifhribgsqfaxgtobsa\.supabase\.co\/storage\/v1\/object\/sign\/swayphics-budget-receipts\//);
  assert.equal("storage_path" in data, false);

  const signRequest = mock.requests.find(x =>
    x.path.startsWith("/storage/v1/object/sign/swayphics-budget-receipts/")
  );
  assert.ok(signRequest);
  assert.equal(signRequest.body.expiresIn, 120);
  assert.equal(signRequest.accessToken, mock.access2);
  assert.ok(mock.requests.some(x => x.path.startsWith("/rest/v1/budget_entries?")));
});

test("budget receipt download rejects metadata paths outside the linked expense folder", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase({
    budgetReceipts: [{
      id: BUDGET_RECEIPT_ID,
      budget_entry_id: BUDGET_ENTRY_ID,
      storage_path: "another-expense/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-invoice.pdf",
      original_filename: "invoice.pdf",
      mime_type: "application/pdf",
      size_bytes: 2048
    }],
    budgetEntries: [{
      id: BUDGET_ENTRY_ID,
      entry_type: "expense",
      status: "posted"
    }]
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/budget/receipts/" + BUDGET_RECEIPT_ID + "/download",
    { cookie }
  ), env);

  assert.equal(response.status, 409);
  assert.equal(mock.requests.some(x => x.path.startsWith("/storage/v1/object/sign/")), false);
});

test("budget receipt download rejects signed URLs outside the configured Supabase origin", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const storagePath = BUDGET_ENTRY_ID + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-invoice.pdf";
  const mock = createMockSupabase({
    budgetSignedUrl: "https://evil.example/storage/v1/object/sign/swayphics-budget-receipts/" + storagePath + "?token=forged",
    budgetReceipts: [{
      id: BUDGET_RECEIPT_ID,
      budget_entry_id: BUDGET_ENTRY_ID,
      storage_path: storagePath,
      original_filename: "invoice.pdf",
      mime_type: "application/pdf",
      size_bytes: 2048
    }],
    budgetEntries: [{
      id: BUDGET_ENTRY_ID,
      entry_type: "expense",
      status: "posted"
    }]
  });
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/admin/budget/receipts/" + BUDGET_RECEIPT_ID + "/download",
    { cookie }
  ), env);

  assert.equal(response.status, 502);
});

test("configuration fails closed without the session encryption keyring", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const env = makeEnv();
  delete env.SESSION_ENCRYPTION_KEYRING;
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  const response = await actor(loginRequest());
  assert.equal(response.status, 503);
  assert.equal(await storage.get("admin_session_v1"), null);
  assert.equal(mock.requests.length, 0);
});

test("a malformed keyring fails closed before Supabase authentication", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const validRing = JSON.parse(makeEnv().SESSION_ENCRYPTION_KEYRING);
  const env = makeEnv({
    SESSION_ENCRYPTION_KEYRING: JSON.stringify({
      activeKeyId: validRing.activeKeyId,
      keys: {
        ...validRing.keys,
        "retained-key-invalid-length": btoa("short")
      }
    })
  });
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  const response = await actor(loginRequest());
  assert.equal(response.status, 503);
  assert.equal(mock.requests.length, 0);
});

test("planned key rotation rewraps active sessions before the previous key is retired", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const env = makeEnv();
  const previous = JSON.parse(env.SESSION_ENCRYPTION_KEYRING);
  const next = JSON.parse(makeEnv().SESSION_ENCRYPTION_KEYRING);
  const previousKeyId = previous.activeKeyId;
  const nextKeyId = "test-key-2026-12-b";
  const nextKey = next.keys["test-key-2026-12-a"];
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  assert.equal((await storage.get("admin_session_v1")).keyId, previousKeyId);

  env.SESSION_ENCRYPTION_KEYRING = JSON.stringify({
    activeKeyId: nextKeyId,
    keys: {
      [previousKeyId]: previous.keys[previousKeyId],
      [nextKeyId]: nextKey
    }
  });

  const rotated = await sendActor(actor, "/api/session");
  assert.equal(rotated.status, 200);
  assert.equal((await storage.get("admin_session_v1")).keyId, nextKeyId);
  assert.equal(mock.refreshCount, 1);

  // Once the record is rewrapped, the old key is no longer required to serve
  // that session. The session remains valid with only the active key present.
  env.SESSION_ENCRYPTION_KEYRING = JSON.stringify({
    activeKeyId: nextKeyId,
    keys: { [nextKeyId]: nextKey }
  });
  const afterRetirement = await sendActor(actor, "/api/session");
  assert.equal(afterRetirement.status, 200);
});

test("a failed key rewrap returns a service error and preserves the old ciphertext for retry", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const env = makeEnv();
  const previous = JSON.parse(env.SESSION_ENCRYPTION_KEYRING);
  const next = JSON.parse(makeEnv().SESSION_ENCRYPTION_KEYRING);
  const nextKeyId = "test-key-2026-12-b";
  const nextKey = next.keys["test-key-2026-12-a"];
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  const originalEnvelope = await storage.get("admin_session_v1");
  env.SESSION_ENCRYPTION_KEYRING = JSON.stringify({
    activeKeyId: nextKeyId,
    keys: {
      [previous.activeKeyId]: previous.keys[previous.activeKeyId],
      [nextKeyId]: nextKey
    }
  });

  storage.failNextPut = true;
  const failedRewrap = await sendActor(actor, "/api/session");
  assert.equal(failedRewrap.status, 503);
  assert.deepEqual(await storage.get("admin_session_v1"), originalEnvelope);

  const retried = await sendActor(actor, "/api/session");
  assert.equal(retried.status, 200);
  assert.equal((await storage.get("admin_session_v1")).keyId, nextKeyId);
});

test("retiring a key before its sessions are rewrapped invalidates those sessions", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const env = makeEnv();
  const next = JSON.parse(makeEnv().SESSION_ENCRYPTION_KEYRING);
  const nextKeyId = "test-key-2026-12-b";
  const nextKey = next.keys["test-key-2026-12-a"];
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  env.SESSION_ENCRYPTION_KEYRING = JSON.stringify({
    activeKeyId: nextKeyId,
    keys: { [nextKeyId]: nextKey }
  });

  const response = await sendActor(actor, "/api/session");
  assert.equal(response.status, 401);
  assert.equal(await storage.get("admin_session_v1"), null);
});

test("the key identifier is authenticated as AES-GCM additional data", async () => {
  const storage = new MemoryStorage();
  const mock = createMockSupabase();
  const env = makeEnv();
  const originalRing = JSON.parse(env.SESSION_ENCRYPTION_KEYRING);
  const originalKeyId = originalRing.activeKeyId;
  const originalKey = originalRing.keys[originalKeyId];
  const secondKeyId = "test-key-2026-12-b";
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  const envelope = await storage.get("admin_session_v1");
  // Use the same AES key for both IDs so this specifically tests authenticated
  // additional data, rather than simply selecting a different encryption key.
  env.SESSION_ENCRYPTION_KEYRING = JSON.stringify({
    activeKeyId: originalKeyId,
    keys: {
      [originalKeyId]: originalKey,
      [secondKeyId]: originalKey
    }
  });
  envelope.keyId = secondKeyId;
  await storage.put("admin_session_v1", envelope);

  const response = await sendActor(actor, "/api/session");
  assert.equal(response.status, 401);
  assert.equal(await storage.get("admin_session_v1"), null);
});

test("local BFF requests fail closed when configured for the production Supabase project", async () => {
  const env = makeEnv({
    ADMIN_ORIGIN: "http://localhost:8787",
    BFF_ENVIRONMENT: "test",
    SUPABASE_URL: "https://sqifhribgsqfaxgtobsa.supabase.co"
  });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const request = new Request("http://localhost:8787/api/login", {
    method: "POST",
    headers: {
      Origin: "http://localhost:8787",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      email: "admin@example.com",
      password: "correct-password"
    })
  });
  const response = await handleAdminBffRequest(request, env);

  assert.equal(response.status, 503);
  assert.equal(mock.requests.length, 0);
});

test("BFF returns only the linked enquiry for the requested assessment", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const login = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  const cookie = login.headers.get("Set-Cookie").split(";")[0];

  const response = await handleAdminBffRequest(routerRequest(
    "/api/bof/assessments/" + ASSESSMENT_ID + "/enquiry",
    { cookie }
  ), env);

  assert.equal(response.status, 200);
  const enquiry = await response.json();
  assert.equal(enquiry.assessment_id, ASSESSMENT_ID);
  assert.equal(enquiry.email, "alex@example.com");

  const upstream = mock.requests.find((entry) => entry.path.startsWith("/rest/v1/website_enquiries?"));
  assert.ok(upstream);
  assert.match(upstream.path, /assessment_id=eq\./);
  assert.match(upstream.path, /limit=1/);
});

test("the Durable Object alarm removes an abandoned session record after expiry", async () => {
  const storage = new MemoryStorage();
  const env = makeEnv();
  const mock = createMockSupabase();
  const actor = createAdminSessionActor(storage, env, mock.fetchMock, () => mock.now);

  assert.equal((await actor(loginRequest())).status, 200);
  assert.ok(await storage.get("admin_session_v1"));
  assert.equal(storage.alarmAt, mock.now + 8 * 60 * 60 * 1000);

  await storage.put("admin_login_rate_limit_v1", {
    attempts: 4,
    windowStartedAt: mock.now
  });

  const durableObject = new AdminSessionDO({ storage }, env);
  await durableObject.alarm();

  assert.equal(await storage.get("admin_session_v1"), null);
  assert.equal(await storage.get("admin_login_rate_limit_v1"), null);
  assert.equal(storage.alarmAt, null);
});

test("the HTTP BFF enforces its body limit and cancels the original unknown-length stream", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);
  const oversized = "x".repeat(16 * 1024 + 1);
  let sourceCancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(oversized));
    },
    cancel() {
      sourceCancelled = true;
    }
  });

  const request = new Request(ADMIN_ORIGIN + "/api/login", {
    method: "POST",
    headers: {
      Origin: ADMIN_ORIGIN,
      "CF-Connecting-IP": "203.0.113.77",
      "Content-Type": "application/json"
    },
    body,
    duplex: "half"
  });
  const response = await handleAdminBffRequest(request, env);

  assert.equal(response.status, 413);
  assert.equal(sourceCancelled, true);
  assert.equal(mock.requests.length, 0);
});

test("the HTTP BFF limits failed sign-ins per client IP and returns Retry-After", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await handleAdminBffRequest(routerRequest("/api/login", {
      method: "POST",
      body: { email: "admin@example.com", password: "incorrect-password" }
    }), env);
    assert.equal(response.status, 401);
  }

  const limiterActors = Array.from(env.ADMIN_SESSIONS.actors.values())
    .filter((actor) => actor.storage.values.has("admin_login_rate_limit_v1"));
  assert.equal(limiterActors.length, 1);
  assert.equal(
    JSON.stringify(Array.from(limiterActors[0].storage.values.entries()))
      .includes("203.0.113.10"),
    false
  );

  const requestCountBeforeBlock = mock.requests.length;
  const blocked = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);

  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get("Retry-After")) > 0);
  assert.equal(mock.requests.length, requestCountBeforeBlock);

  const otherIp = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    clientIp: "203.0.113.11",
    body: { email: "admin@example.com", password: "incorrect-password" }
  }), env);
  assert.equal(otherIp.status, 401);
});

test("routine session encryption rotation does not reset per-IP login throttling", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const failed = await handleAdminBffRequest(routerRequest("/api/login", {
      method: "POST",
      body: { email: "admin@example.com", password: "incorrect-password" }
    }), env);
    assert.equal(failed.status, 401);
  }

  const previousRing = JSON.parse(env.SESSION_ENCRYPTION_KEYRING);
  const nextRing = JSON.parse(makeEnv().SESSION_ENCRYPTION_KEYRING);
  env.SESSION_ENCRYPTION_KEYRING = JSON.stringify({
    activeKeyId: "test-key-2026-12-b",
    keys: {
      [previousRing.activeKeyId]: previousRing.keys[previousRing.activeKeyId],
      "test-key-2026-12-b": nextRing.keys["test-key-2026-12-a"]
    }
  });

  const requestsBeforeBlockedLogin = mock.requests.length;
  const blocked = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);

  assert.equal(blocked.status, 429);
  assert.equal(mock.requests.length, requestsBeforeBlockedLogin);
});

test("a successful sign-in resets the client IP failure window", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const failed = await handleAdminBffRequest(routerRequest("/api/login", {
      method: "POST",
      body: { email: "admin@example.com", password: "incorrect-password" }
    }), env);
    assert.equal(failed.status, 401);
  }

  const successful = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);
  assert.equal(successful.status, 200);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const failed = await handleAdminBffRequest(routerRequest("/api/login", {
      method: "POST",
      body: { email: "admin@example.com", password: "incorrect-password" }
    }), env);
    assert.equal(failed.status, 401);
  }

  const ninth = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "incorrect-password" }
  }), env);
  assert.equal(ninth.status, 429);
});

test("the HTTP BFF fails closed when the independent rate-limit HMAC secret is missing", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  delete env.LOGIN_RATE_LIMIT_HMAC_KEY;
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const response = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);

  assert.equal(response.status, 503);
  assert.equal(mock.requests.length, 0);
  assert.equal(env.ADMIN_SESSIONS.actors.size, 0);
});

test("the HTTP BFF fails closed when Cloudflare does not provide a client IP", async () => {
  const env = makeEnv({ ADMIN_ORIGIN });
  const mock = createMockSupabase();
  env.ADMIN_SESSIONS = makeNamespace(env, mock.fetchMock);

  const response = await handleAdminBffRequest(routerRequest("/api/login", {
    method: "POST",
    clientIp: null,
    body: { email: "admin@example.com", password: "correct-password" }
  }), env);

  assert.equal(response.status, 503);
  assert.equal(mock.requests.length, 0);
});
