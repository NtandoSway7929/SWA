import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { env, exports as workerExports } from "cloudflare:workers";
import {
  runDurableObjectAlarm,
  runInDurableObject
} from "cloudflare:test";
import { http, HttpResponse } from "msw";
import { setupNetwork } from "@msw/cloudflare";

import { AdminSessionDO } from "../admin-session-do.mjs";

const network = setupNetwork();
const ADMIN_ORIGIN = "https://admin.swayphics.co.za";
const SUPABASE_URL = "https://bof-runtime-test.supabase.co";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BANK_STATEMENT_IMPORT_ID = "77777777-7777-4777-8777-777777777777";
const BANK_STATEMENT_LINE_ID = "88888888-8888-4888-8888-888888888888";
const BANK_STATEMENT_SOURCE_ID = "99999999-9999-4999-8999-999999999999";

function base64UrlJson(value) {
  return btoa(JSON.stringify(value))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function jwt(expiryMs) {
  return "header." + base64UrlJson({
    sub: USER_ID,
    exp: Math.floor(expiryMs / 1000)
  }) + ".signature";
}

function json(data, status = 200) {
  return HttpResponse.json(data, { status });
}

function registerSupabaseMocks({ admin = true, owner = true } = {}) {
  const accessToken1 = jwt(Date.now() + 30_000);
  const accessToken2 = jwt(Date.now() + 60 * 60 * 1000);
  let refreshCount = 0;
  let passwordAttempts = 0;
  const manualPaymentRequests = [];
  const bankTransferRequests = [];
  const receiptRequests = [];
  const reconciliationRequests = [];
  const reconciliationWriteRequests = [];
  const bankStatementRequests = [];
  const invoiceSettingsRequests = [];
  const ownerPaymentRequests = [];
  const leadConsentRequests = [];
  const tenderCampaignRequests = [];
  const commercialRequests = [];
  const budgetReceiptRequests = [];

  network.use(
    http.post(SUPABASE_URL + "/auth/v1/token", async ({ request }) => {
      const url = new URL(request.url);
      const body = await request.json();

      if (url.searchParams.get("grant_type") === "password") {
        passwordAttempts += 1;
        if (
          body.email !== "admin@example.com" ||
          body.password !== "correct-password"
        ) {
          return json({ msg: "Invalid login." }, 400);
        }

        return json({
          access_token: accessToken1,
          refresh_token: "runtime-refresh-token-1",
          token_type: "bearer",
          expires_in: 3600,
          user: { id: USER_ID, email: "admin@example.com" }
        });
      }

      if (url.searchParams.get("grant_type") === "refresh_token") {
        if (
          body.refresh_token !== "runtime-refresh-token-1" &&
          body.refresh_token !== "runtime-refresh-token-2"
        ) {
          return json({ msg: "Invalid refresh token." }, 400);
        }

        refreshCount += 1;
        return json({
          access_token: accessToken2,
          refresh_token: "runtime-refresh-token-2",
          token_type: "bearer",
          expires_in: 3600,
          user: { id: USER_ID, email: "admin@example.com" }
        });
      }

      return json({ msg: "Unsupported grant type." }, 400);
    }),

    http.get(SUPABASE_URL + "/auth/v1/user", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ msg: "Invalid access token." }, 401);
      }
      return json({ id: USER_ID, email: "admin@example.com" });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/is_swayphics_admin", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      return json(admin);
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/is_swayphics_owner", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      return json(owner);
    }),

    http.post(SUPABASE_URL + "/functions/v1/admin-manual-payment", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ error: "Invalid session." }, 401);
      }
      const body = await request.json();
      manualPaymentRequests.push({ token, body });
      if (body.action === "list") {
        return json({
          ok: true,
          invoices: [{
            id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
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
      if (body.action === "record") {
        return json({
          ok: true,
          duplicate: false,
          payment_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          receipt_number: "SW-RCPT-2026-000123",
          amount: 125.5,
          currency: "ZAR",
          email_status: "pending"
        }, 201);
      }
      return json({ ok: false, error: "Unsupported action." }, 400);
    }),

    http.post(SUPABASE_URL + "/functions/v1/bank-transfer", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ ok: false, error: "Invalid session." }, 401);
      }
      const body = await request.json();
      bankTransferRequests.push({ token, body });
      if (body.action === "list") {
        return json({
          ok: true,
          count: 1,
          pending: [{
            id: "11111111-1111-4111-8111-111111111111",
            invoice_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            client_id: "22222222-2222-4222-8222-222222222222",
            amount: 125.5,
            bank_reference: "BANK-REF-RUNTIME",
            proof_file_name: "runtime-proof.pdf",
            proof_mime_type: "application/pdf",
            proof_size_bytes: 8192,
            proof_storage_path: "private/path/must-not-leak.pdf",
            status: "pending_review",
            submitted_at: "2026-12-18T08:00:00Z",
            invoice: {
              id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
              invoice_number: "SWY-2026-0042",
              status: "sent",
              total: 2500,
              amount_outstanding: 2000
            },
            client: {
              id: "22222222-2222-4222-8222-222222222222",
              business_name: "Runtime Example Foods",
              contact_name: "Runtime Contact",
              email: "private@example.com"
            }
          }]
        });
      }
      if (body.action === "proof") {
        return json({
          ok: true,
          signed_url: SUPABASE_URL + "/storage/v1/object/sign/swayphics-payment-proofs/runtime-proof.pdf?token=synthetic",
          file_name: "runtime-proof.pdf",
          expires_in: 300
        });
      }
      if (body.action === "approve") {
        return json({
          ok: true,
          result: {
            ok: true,
            duplicate: false,
            submission_id: "11111111-1111-4111-8111-111111111111",
            payment_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
            receipt_number: "SW-RCPT-RUNTIME-0001",
            amount: 125.5
          }
        });
      }
      if (body.action === "reject") {
        return json({
          ok: true,
          result: {
            ok: true,
            submission_id: "11111111-1111-4111-8111-111111111111",
            status: "rejected"
          }
        });
      }
      return json({ ok: false, error: "Unsupported action." }, 400);
    }),

    http.post(SUPABASE_URL + "/functions/v1/deliver-payment-receipt", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ ok: false, error: "Invalid session." }, 401);
      }
      const body = await request.json();
      receiptRequests.push({ token, body });
      if (body.action === "list") {
        return json({
          ok: true,
          receipts: [{
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            payment_id: "33333333-3333-4333-8333-333333333333",
            receipt_number: "SW-RCPT-RUNTIME-0002",
            issued_at: "2026-12-18T08:00:00Z",
            voided_at: null,
            voided_by: null,
            void_reason: null,
            payment_status: "paid",
            amount: 150,
            currency: "ZAR",
            method: "EFT",
            client: {
              id: "22222222-2222-4222-8222-222222222222",
              business_name: "Runtime Receipt Client",
              contact_name: "Receipt Contact",
              email: "receipt@example.com"
            },
            delivery: {
              status: "failed",
              recipient_email: "receipt@example.com",
              provider_message_id: null,
              pdf_storage_path: "private/path/runtime.pdf",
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
      if (body.action === "send") {
        return json({
          ok: true,
          receipt_number: "SW-RCPT-RUNTIME-0002",
          recipient: "receipt@example.com",
          provider_message_id: "runtime-resend-message"
        });
      }
      return json({ ok: false, error: "Unsupported receipt action." }, 400);
    }),

    http.post(SUPABASE_URL + "/functions/v1/reconcile-payment", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ ok: false, error: "Invalid administrator session." }, 401);
      }
      const body = await request.json();
      reconciliationRequests.push({ token, body });
      const historyCaseId = typeof body.history_case_id === "string"
        ? body.history_case_id
        : null;
      return json({
        ok: true,
        mode: "read_only_manual_reconciliation",
        environment: "test",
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
          id: "44444444-4444-4444-8444-444444444444",
          status: "open",
          provider: "yoco",
          environment: "test"
        }],
        evidence: historyCaseId ? [{
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          reconciliation_id: historyCaseId,
          evidence_type: "provider_reference",
          reference: "runtime-ref",
          note: "Synthetic runtime evidence."
        }] : [],
        case_actions: historyCaseId ? [{
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          reconciliation_id: historyCaseId,
          action: "created",
          previous_status: null,
          new_status: "open"
        }] : [],
        refunds: [],
        attempts_needing_attention: [],
        webhook_events_needing_attention: [],
        history_page: {
          case_id: historyCaseId,
          page_size: 100,
          evidence_offset: Number(body.evidence_offset) || 0,
          action_offset: Number(body.action_offset) || 0,
          evidence_has_more: false,
          actions_have_more: false
        },
        actions_taken: []
      });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_add_payment_reconciliation_evidence", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token" }, 401);
      }
      const body = await request.json();
      reconciliationWriteRequests.push({ route: "evidence", token, body });
      return json("55555555-5555-4555-8555-555555555555");
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_set_payment_reconciliation_status_v2", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token" }, 401);
      }
      const body = await request.json();
      reconciliationWriteRequests.push({ route: "status", token, body });
      return json({
        reconciliation_id: body.p_reconciliation_id,
        previous_status: body.p_new_status === "investigating" ? "open" : "investigating",
        status: body.p_new_status,
        outcome: body.p_outcome ?? null
      });
    }),

    http.get(SUPABASE_URL + "/rest/v1/bank_statement_imports", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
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
    }),

    http.get(SUPABASE_URL + "/rest/v1/bank_statement_lines", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      const url = new URL(request.url);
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
    }),

    http.get(SUPABASE_URL + "/rest/v1/payments", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      return json([{
        id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        amount: 125.5,
        paid_at: "2026-11-03T10:00:00Z",
        reference: "PAY-REF-003",
        method: "EFT",
        invoice: { invoice_number: "SWY-2026-0033" }
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/budget_entries", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      return json([{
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
    }),

    http.get(SUPABASE_URL + "/rest/v1/budget_entry_receipts", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      const receipts = [{
        id: "bcbcbcbc-bcbc-4bcb-8bcb-bcbcbcbcbcbc",
        budget_entry_id: BANK_STATEMENT_SOURCE_ID,
        storage_path: BANK_STATEMENT_SOURCE_ID +
          "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-runtime-invoice.pdf",
        original_filename: "runtime-invoice.pdf",
        mime_type: "application/pdf",
        size_bytes: 2048,
        uploaded_at: "2026-11-04T10:00:00Z"
      }];
      const requestedLimit = new URL(request.url).searchParams.get("limit");
      budgetReceiptRequests.push({
        route: requestedLimit === "1001" ? "list" : "metadata",
        token
      });
      return json(receipts);
    }),

    http.post(
      SUPABASE_URL + "/storage/v1/object/sign/swayphics-budget-receipts/" +
        BANK_STATEMENT_SOURCE_ID + "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-runtime-invoice.pdf",
      async ({ request }) => {
        const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
        if (token !== accessToken1 && token !== accessToken2) {
          return json({ message: "Invalid access token." }, 401);
        }
        const body = await request.json();
        budgetReceiptRequests.push({ route: "sign", token, body });
        return json({
          signedURL: "/object/sign/swayphics-budget-receipts/" +
            BANK_STATEMENT_SOURCE_ID +
            "/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa-runtime-invoice.pdf?token=synthetic"
        });
      }
    ),

    http.post(SUPABASE_URL + "/rest/v1/rpc/import_bank_statement", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      const body = await request.json();
      bankStatementRequests.push({ route: "import", token, body });
      return json({
        ok: true,
        import_id: BANK_STATEMENT_IMPORT_ID,
        row_count: Array.isArray(body.p_rows) ? body.p_rows.length : 0
      });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/review_bank_statement_line", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid access token." }, 401);
      }
      const body = await request.json();
      bankStatementRequests.push({ route: "review", token, body });
      return json({
        ok: true,
        line_id: body.p_line_id,
        decision: body.p_decision,
        source_type: body.p_source_type ?? null,
        source_id: body.p_source_id ?? null
      });
    }),

    http.get(SUPABASE_URL + "/rest/v1/invoices", ({ request }) => {
      const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      return json([
        {
          id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          invoice_number: "SWY-RUNTIME-0042",
          total: 2500,
          amount_outstanding: 1800,
          status: "partially paid",
          currency: "ZAR",
          partial_payment_enabled: false,
          deposit_amount: null
        },
        {
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          invoice_number: "SWY-RUNTIME-DRAFT",
          total: 800,
          amount_outstanding: 800,
          status: "draft",
          currency: "ZAR",
          partial_payment_enabled: false,
          deposit_amount: null
        },
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          invoice_number: "SWY-RUNTIME-USD",
          total: 100,
          amount_outstanding: 100,
          status: "sent",
          currency: "USD",
          partial_payment_enabled: false,
          deposit_amount: null
        }
      ]);
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_set_invoice_payment_settings", async ({ request }) => {
      const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const body = await request.json();
      invoiceSettingsRequests.push({ token, body });
      return json({
        invoice_id: body.p_invoice_id,
        online_payment_enabled: true,
        online_payment_provider: "paystack",
        partial_payment_enabled: body.p_partial_payment_enabled,
        deposit_amount: body.p_deposit_amount
      });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_list_yoco_test_payment_cleanup_candidates", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const body = await request.json();
      ownerPaymentRequests.push({ route: "yoco_candidates", token, body });
      return json({
        ok: true,
        payments: [{
          payment_id: "12121212-1212-4121-8121-121212121212",
          invoice_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          invoice_number: "SWY-RUNTIME-TEST-0099",
          client_name: "Runtime Yoco Test Client",
          amount: 450,
          currency: "ZAR",
          paid_at: "2026-12-18T09:00:00Z",
          receipt_number: "SW-RCPT-RUNTIME-TEST-0099"
        }]
      });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_get_manual_test_eft_void_status", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const body = await request.json();
      ownerPaymentRequests.push({ route: "manual_eft_status", token, body });
      return json({
        ok: true,
        payment_id: "4e8761b0-feec-429a-a690-7085b59aedcd",
        payment_status: "paid",
        payment_provider: null,
        amount: 700,
        currency: "ZAR",
        method: "EFT",
        reference: "SWY",
        invoice_id: "19c2cc60-89d9-4a7e-b609-a33ca33b2dbb",
        invoice_number: "SWY-2026-0010",
        invoice_status: "paid",
        invoice_amount_paid: 700,
        invoice_amount_outstanding: 0,
        invoice_archived: true,
        receipt_number: "SW-RCPT-2026-000001",
        receipt_voided_at: null,
        receipt_void_reason: null,
        bank_transfer_submission_id: "1eca46ef-3c9e-4e04-a72e-907431ad7bc6",
        bank_transfer_status: "approved",
        bank_transfer_voided_at: null,
        bank_transfer_void_reason: null,
        audit_id: null,
        audit_created_at: null
      });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_void_manual_test_eft", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const body = await request.json();
      ownerPaymentRequests.push({ route: "manual_eft_void", token, body });
      return json({
        ok: true,
        payment_id: "4e8761b0-feec-429a-a690-7085b59aedcd",
        invoice_id: "19c2cc60-89d9-4a7e-b609-a33ca33b2dbb",
        invoice_number: "SWY-2026-0010",
        receipt_number: "SW-RCPT-2026-000001",
        bank_transfer_submission_id: "1eca46ef-3c9e-4e04-a72e-907431ad7bc6",
        audit_id: "abababab-abab-4bab-8bab-abababababab",
        amount_voided: 700,
        message: "The reviewed R700 test EFT was marked voided test."
      });
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/admin_cleanup_yoco_test_payment", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const body = await request.json();
      ownerPaymentRequests.push({ route: "yoco_cleanup", token, body });
      return json({
        ok: true,
        payment_id: body.p_payment_id,
        payment_attempt_id: "cdcdcdcd-cdcd-4ccd-8ccd-cdcdcdcdcdcd",
        receipt_number: "SW-RCPT-RUNTIME-TEST-0099",
        audit_id: "dededede-dede-4ede-8ede-dededededede",
        message: "The verified Yoco test payment was removed and its audit snapshot retained."
      });
    }),

    http.get(SUPABASE_URL + "/rest/v1/leads", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      return json([
        {
          id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          business_name: "Runtime Example Foods",
          contact_name: "Runtime Contact",
          email: "runtime@example.com",
          phone: "+27111111111",
          email_consent_required: true,
          email_consent_status: "not_requested",
          email_consent_requested_at: null,
          email_consent_granted_at: null,
          email_consent_channel: null,
          email_consent_evidence: "private evidence must not be returned"
        },
        {
          id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          business_name: "Runtime Second Foods",
          contact_name: null,
          email: "second-runtime@example.com",
          phone: null,
          email_consent_required: true,
          email_consent_status: "requested",
          email_consent_requested_at: "2026-12-18T12:00:00Z",
          email_consent_granted_at: null,
          email_consent_channel: "Email"
        }
      ]);
    }),

    http.post(SUPABASE_URL + "/rest/v1/rpc/record_swayphics_lead_email_consent", async ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const body = await request.json();
      leadConsentRequests.push({ token, body });
      const status = body.p_decision === "grant"
        ? "granted"
        : body.p_decision === "decline"
          ? "declined"
          : "revoked";
      return json({
        success: true,
        lead_id: body.p_lead_id,
        email_consent_status: status,
        recorded_at: "2026-12-18T13:00:00.000Z"
      });
    }),

    http.get(SUPABASE_URL + "/rest/v1/lead_campaigns", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const url = new URL(request.url);
      tenderCampaignRequests.push({ path: url.pathname + url.search, token });
      return json([{
        id: "a1111111-a111-4111-8111-111111111111",
        campaign_key: "tender-corporate-groups-2026",
        name: "Tender & Corporate Groups",
        description: "Synthetic runtime campaign.",
        status: "active",
        updated_at: "2026-12-18T12:00:00Z"
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/lead_campaign_prospects", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const url = new URL(request.url);
      tenderCampaignRequests.push({ path: url.pathname + url.search, token });
      return json([{
        id: "b2222222-b222-4222-8222-222222222222",
        campaign_id: "a1111111-a111-4111-8111-111111111111",
        lead_id: null,
        source_prospect_id: "TENDER-RUNTIME-001",
        business_name: "Runtime Example Group",
        registered_company_name: "Runtime Example Group (Pty) Ltd",
        business_category: "Holding company",
        industry: "Corporate services",
        province: "Gauteng",
        city: "Pretoria",
        website_url: "https://runtime-example.test",
        website_status: "Potential issues",
        website_issues: "Runtime synthetic finding.",
        affected_urls: "/contact",
        email: "runtime@example.test",
        additional_email: null,
        phone: "+27111111111",
        whatsapp: null,
        physical_address: "Pretoria, Gauteng",
        tender_participation_evidence: "Synthetic participation.",
        tender_award_history: "No verified award.",
        tender_reference: "TND-RUNTIME-001",
        procuring_entity: "Runtime Municipality",
        tender_award_value: "Not disclosed",
        verified_award_count: 0,
        tender_dependence_evidence: "Unknown.",
        digital_opportunity: "Review digital presence.",
        recommended_services: "Website design",
        original_priority: "Medium",
        original_score: 64,
        outreach_angle: "Research first.",
        source_urls: "https://runtime-source.test/prospect",
        contact_verification_status: "Unverified",
        audit_status: "Not reviewed",
        audit_notes: "Synthetic note.",
        audit_evidence_urls: "https://runtime-source.test/audit",
        audit_outreach_disposition: "Hold",
        qualification_status: "research_required",
        stage: "research_required",
        email_consent_status: "not_requested",
        do_not_contact: false,
        contact_person: "Runtime Contact",
        contact_source: "Company website",
        website_audit_problem: "Outdated details.",
        website_audit_evidence: "Synthetic evidence.",
        website_recommended_improvement: "Update details.",
        website_commercial_opportunity: "Potential opportunity.",
        website_audit_priority: "Medium",
        website_audit_score: 62,
        commercial_intelligence_assessment: "More research required.",
        score_breakdown: "Historical score.",
        recommended_outreach_approach: "Research first.",
        updated_at: "2026-12-18T12:00:00Z",
        email_consent_evidence: "must not be returned",
        research_snapshot: { internal: "must not be returned" }
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/lead_campaign_tender_evidence", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid token." }, 401);
      }
      const url = new URL(request.url);
      tenderCampaignRequests.push({ path: url.pathname + url.search, token });
      return json([{
        id: "c3333333-cccc-4ccc-8ccc-cccccccccccc",
        campaign_id: "a1111111-a111-4111-8111-111111111111",
        prospect_id: "b2222222-b222-4222-8222-222222222222",
        source_prospect_id: "TENDER-RUNTIME-001",
        tender_record_id: "AWARD-RUNTIME-001",
        company_name: "Runtime Example Group",
        tender_reference: "TND-RUNTIME-001",
        procuring_institution: "Runtime Municipality",
        tender_description: "Supply of office equipment.",
        award_value: "R120,000",
        award_date: "2026-08-14",
        procurement_role: "Awardee",
        company_award_count: 1,
        evidence_url: "https://runtime-source.test/award",
        source_snapshot: { internal: "must not be returned" }
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/quotes", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid session." }, 401);
      }
      const url = new URL(request.url);
      const select = url.searchParams.get("select") || "";
      commercialRequests.push({ path: url.pathname + url.search, token });
      if (select.includes("quote_number") && !select.includes("title")) {
        return json([{
          id: "d1111111-1111-4111-8111-111111111111",
          status: "sent",
          quote_number: "SWY-RUNTIME-0042",
          proposal_id: "d2222222-2222-4222-8222-222222222222",
          proposal_version_id: "d3333333-3333-4333-8333-333333333333",
          valid_until: "2026-12-31"
        }]);
      }
      if (select.includes("title") && select.includes("amount")) {
        return json([{
          id: "d1111111-1111-4111-8111-111111111111",
          title: "Runtime accepted proposal",
          amount: 12500,
          status: "accepted",
          quote_number: "SWY-RUNTIME-0042",
          lead_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          client_id: "22222222-2222-4222-8222-222222222222",
          invoice_id: null,
          proposal_id: "d2222222-2222-4222-8222-222222222222"
        }]);
      }
      return json({ message: "Unsupported quote projection." }, 400);
    }),

    http.get(SUPABASE_URL + "/rest/v1/quote_review_responses", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid session." }, 401);
      }
      const url = new URL(request.url);
      commercialRequests.push({ path: url.pathname + url.search, token });
      return json([{
        quote_id: "d1111111-1111-4111-8111-111111111111",
        decision: "accepted",
        respondent_name: "Runtime Contact",
        respondent_email: "runtime@example.com",
        message: "Accepted.",
        submitted_at: "2026-12-18T09:00:00Z"
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/quote_review_links", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid session." }, 401);
      }
      const url = new URL(request.url);
      commercialRequests.push({ path: url.pathname + url.search, token });
      return json([{
        id: "d4444444-4444-4444-8444-444444444444",
        quote_id: "d1111111-1111-4111-8111-111111111111",
        expires_at: "2026-12-31T23:59:59Z",
        revoked_at: null,
        responded_at: "2026-12-18T09:00:00Z",
        token_hash: "private-runtime-token-hash"
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/swayphics_project_agreements", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid session." }, 401);
      }
      const url = new URL(request.url);
      commercialRequests.push({ path: url.pathname + url.search, token });
      return json([{
        id: "d5555555-5555-4555-8555-555555555555",
        agreement_number: "SWY-RUNTIME-AGR-0042",
        quote_id: "d1111111-1111-4111-8111-111111111111",
        proposal_id: "d2222222-2222-4222-8222-222222222222",
        proposal_version_id: "d3333333-3333-4333-8333-333333333333",
        lead_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        client_id: "22222222-2222-4222-8222-222222222222",
        agreement_title: "Runtime accepted agreement",
        proposal_snapshot: { title: "Runtime proposal", version: 2 },
        commercial_snapshot: { amount: 12500, currency: "ZAR" },
        terms_url: "https://swayphics.co.za/terms-and-conditions/",
        terms_document_sha: "b".repeat(64),
        terms_acceptance_statement: "I accept the Terms and Conditions.",
        accepted_by_name: "Runtime Contact",
        accepted_by_email: "runtime@example.com",
        accepted_at: "2026-12-18T09:00:00Z"
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/client_projects", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid session." }, 401);
      }
      const url = new URL(request.url);
      commercialRequests.push({ path: url.pathname + url.search, token });
      return json([{
        id: "d6666666-6666-4666-8666-666666666666",
        client_id: "22222222-2222-4222-8222-222222222222",
        name: "Runtime website project",
        status: "planning",
        due_date: "2027-01-31",
        value: 12500,
        payment_status: "not invoiced",
        source_quote_id: "d1111111-1111-4111-8111-111111111111",
        source_agreement_id: "d5555555-5555-4555-8555-555555555555"
      }]);
    }),

    http.get(SUPABASE_URL + "/rest/v1/quote_items", ({ request }) => {
      const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (token !== accessToken1 && token !== accessToken2) {
        return json({ message: "Invalid session." }, 401);
      }
      const url = new URL(request.url);
      commercialRequests.push({ path: url.pathname + url.search, token });
      if (url.searchParams.get("quote_id") !== "eq.d1111111-1111-4111-8111-111111111111") {
        return json({ message: "Incorrect quote scope." }, 400);
      }
      return json([{
        service_name_snapshot: "Website Design",
        description: "Runtime responsive website scope.",
        quantity: 1,
        billing_interval: "once-off",
        position: 0,
        unit_price: 12500
      }]);
    }),

    http.post(SUPABASE_URL + "/auth/v1/logout", () => new HttpResponse(null, { status: 204 }))
  );

  return {
    accessToken1,
    accessToken2,
    get refreshCount() { return refreshCount; },
    get passwordAttempts() { return passwordAttempts; },
    manualPaymentRequests,
    bankTransferRequests,
    receiptRequests,
    reconciliationRequests,
    reconciliationWriteRequests,
    bankStatementRequests,
    invoiceSettingsRequests,
    ownerPaymentRequests,
    leadConsentRequests,
    tenderCampaignRequests,
    commercialRequests,
    budgetReceiptRequests
  };
}

function request(path, {
  method = "GET",
  cookie,
  body,
  ip = "203.0.113.41"
} = {}) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  if (method !== "GET") {
    headers.set("Origin", ADMIN_ORIGIN);
    headers.set("Content-Type", "application/json");
  }
  if (ip) headers.set("CF-Connecting-IP", ip);

  return new Request(ADMIN_ORIGIN + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function login(ip) {
  return workerExports.default.fetch(request("/api/login", {
    method: "POST",
    ip,
    body: {
      email: "admin@example.com",
      password: "correct-password"
    }
  }));
}

async function sessionDurableObject(cookie) {
  const value = cookie.split(";")[0].slice("__Host-sway_admin_session=".length);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("admin-session:" + value)
  );
  const idName = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  const id = env.ADMIN_SESSIONS.idFromName(idName);
  return env.ADMIN_SESSIONS.get(id);
}

beforeAll(() => {
  network.enable();
});

afterEach(() => {
  network.resetHandlers();
});

afterAll(() => {
  network.disable();
});

describe("Swayphics admin session BFF in the Cloudflare Workers runtime", () => {
  it("uses the isolated test Supabase binding, encrypts session data in SQLite DO storage, rotates tokens, and expires abandoned sessions", async () => {
    expect(env.SUPABASE_URL).toBe(SUPABASE_URL);
    expect(env.SUPABASE_URL).not.toContain("sqifhribgsqfaxgtobsa");
    const supabase = registerSupabaseMocks();

    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);

    const setCookie = loginResponse.headers.get("Set-Cookie");
    expect(setCookie).toMatch(/^__Host-sway_admin_session=[A-Za-z0-9_-]{43};/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).not.toMatch(/Domain=/i);

    const cookie = setCookie.split(";")[0];
    const sessionResponse = await workerExports.default.fetch(
      request("/api/session", { cookie })
    );
    expect(sessionResponse.status).toBe(200);
    const session = await sessionResponse.json();
    expect(session.authenticated).toBe(true);
    expect(session.user).toEqual({
      id: USER_ID,
      email: "admin@example.com"
    });
    expect(supabase.refreshCount).toBe(1);

    const stub = await sessionDurableObject(cookie);
    await runInDurableObject(stub, async (instance, state) => {
      expect(instance).toBeInstanceOf(AdminSessionDO);

      const encrypted = await state.storage.get("admin_session_v1");
      expect(encrypted).toMatchObject({
        version: 2,
        keyId: "runtime-test-v1"
      });
      expect(typeof encrypted.iv).toBe("string");
      expect(typeof encrypted.ciphertext).toBe("string");
      expect(JSON.stringify(encrypted)).not.toContain(supabase.accessToken1);
      expect(JSON.stringify(encrypted)).not.toContain(supabase.accessToken2);
      expect(JSON.stringify(encrypted)).not.toContain("runtime-refresh-token-1");
      expect(JSON.stringify(encrypted)).not.toContain("runtime-refresh-token-2");
      expect(await state.storage.getAlarm()).toBe(session.expiresAt);
    });

    expect(await runDurableObjectAlarm(stub)).toBe(true);

    await runInDurableObject(stub, async (_instance, state) => {
      expect(await state.storage.get("admin_session_v1")).toBeUndefined();
      expect(await state.storage.getAlarm()).toBeNull();
    });

    const expiredResponse = await workerExports.default.fetch(
      request("/api/session", { cookie })
    );
    expect(expiredResponse.status).toBe(401);
  });

  it("routes manual payment queue and recording through the named BFF routes with the server-held user token", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];

    const queueResponse = await workerExports.default.fetch(
      request("/api/admin/manual-payments/queue", { cookie })
    );
    expect(queueResponse.status).toBe(200);
    const queue = await queueResponse.json();
    expect(queue.invoices).toHaveLength(1);
    expect(queue.invoices[0].id).toBe("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
    expect(queue.invoices[0].client.business_name).toBe("Example Foods");
    expect(queue.invoices[0].client.email).toBeUndefined();

    const payload = {
      invoice_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      amount: "125.50",
      method: "EFT",
      reference: "BANK-REF-2042",
      notes: "Verified in bank statement.",
      payment_date: "2026-12-18",
      idempotency_key: "ffffffff-ffff-4fff-8fff-ffffffffffff"
    };
    const recordResponse = await workerExports.default.fetch(
      request("/api/admin/manual-payments", {
        method: "POST",
        cookie,
        body: payload
      })
    );
    expect(recordResponse.status).toBe(201);
    const recorded = await recordResponse.json();
    expect(recorded.payment_id).toBe("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
    expect(recorded.receipt_number).toBe("SW-RCPT-2026-000123");
    expect(recorded.email_status).toBe("pending");

    expect(supabase.manualPaymentRequests).toHaveLength(2);
    expect(supabase.manualPaymentRequests[0].body).toEqual({ action: "list" });
    expect(supabase.manualPaymentRequests[1].body).toEqual({
      action: "record",
      ...payload
    });
    expect([
      supabase.accessToken1,
      supabase.accessToken2
    ]).toContain(supabase.manualPaymentRequests[1].token);
  });

  it("routes bank-transfer queue, proof, approval and rejection through fixed admin-only BFF actions", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const submissionId = "11111111-1111-4111-8111-111111111111";

    const queue = await workerExports.default.fetch(
      request("/api/admin/bank-transfers/queue", { cookie })
    );
    expect(queue.status).toBe(200);
    const queueData = await queue.json();
    expect(queueData.pending).toHaveLength(1);
    expect(queueData.pending[0].id).toBe(submissionId);
    expect(queueData.pending[0].client.business_name).toBe("Runtime Example Foods");
    expect(queueData.pending[0].client.email).toBeUndefined();
    expect(queueData.pending[0].proof_storage_path).toBeUndefined();

    const proof = await workerExports.default.fetch(
      request("/api/admin/bank-transfers/" + submissionId + "/proof", { cookie })
    );
    expect(proof.status).toBe(200);
    const proofData = await proof.json();
    expect(proofData.signed_url).toContain("/storage/v1/object/sign/swayphics-payment-proofs/");
    expect(proofData.expires_in).toBe(300);

    const approved = await workerExports.default.fetch(
      request("/api/admin/bank-transfers/" + submissionId + "/approve", {
        method: "POST",
        cookie,
        body: {}
      })
    );
    expect(approved.status).toBe(201);
    const approvedData = await approved.json();
    expect(approvedData.result.payment_id).toBe("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");

    const rejected = await workerExports.default.fetch(
      request("/api/admin/bank-transfers/" + submissionId + "/reject", {
        method: "POST",
        cookie,
        body: { reason: "The proof does not match the bank statement." }
      })
    );
    expect(rejected.status).toBe(200);
    expect((await rejected.json()).result.status).toBe("rejected");

    expect(supabase.bankTransferRequests.map((item) => item.body)).toEqual([
      { action: "list" },
      { action: "proof", submission_id: submissionId },
      { action: "approve", submission_id: submissionId },
      {
        action: "reject",
        submission_id: submissionId,
        reason: "The proof does not match the bank statement."
      }
    ]);
    expect(supabase.bankTransferRequests.every((item) =>
      [supabase.accessToken1, supabase.accessToken2].includes(item.token)
    )).toBe(true);

    const portalRoute = await workerExports.default.fetch(
      request("/api/admin/bank-transfers/details", {
        method: "POST",
        cookie,
        body: { action: "details", token: "portal-token" }
      })
    );
    expect(portalRoute.status).toBe(404);
  });

  it("routes receipt queue and payment-specific send through the fixed user-authorized Edge Function actions", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const paymentId = "33333333-3333-4333-8333-333333333333";

    const queue = await workerExports.default.fetch(
      request("/api/admin/payment-receipts/queue", { cookie })
    );
    expect(queue.status).toBe(200);
    const queueData = await queue.json();
    expect(queueData.receipts).toHaveLength(1);
    expect(queueData.receipts[0].payment_id).toBe(paymentId);
    expect(queueData.receipts[0].client.email).toBe("receipt@example.com");
    expect(queueData.receipts[0].delivery.status).toBe("failed");
    expect(queueData.receipts[0].delivery.pdf_storage_path).toBeUndefined();

    const send = await workerExports.default.fetch(
      request("/api/admin/payment-receipts/" + paymentId + "/send", {
        method: "POST",
        cookie,
        body: {}
      })
    );
    expect(send.status).toBe(200);
    const sendData = await send.json();
    expect(sendData.receipt_number).toBe("SW-RCPT-RUNTIME-0002");
    expect(sendData.recipient).toBe("receipt@example.com");

    expect(supabase.receiptRequests.map((entry) => entry.body)).toEqual([
      { action: "list" },
      { action: "send", payment_id: paymentId }
    ]);
    expect(supabase.receiptRequests.every((entry) =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);

    const testAction = await workerExports.default.fetch(
      request("/api/admin/payment-receipts/test", {
        method: "POST",
        cookie,
        body: {}
      })
    );
    expect(testAction.status).toBe(404);
  });

  it("routes read-only Yoco reconciliation overview and paginated case history through the fixed user-token Edge Function", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const caseId = "44444444-4444-4444-8444-444444444444";

    const overview = await workerExports.default.fetch(
      request("/api/admin/payment-reconciliation/overview", { cookie })
    );
    expect(overview.status).toBe(200);
    const summary = await overview.json();
    expect(summary.environment).toBe("test");
    expect(summary.mode).toBe("read_only_manual_reconciliation");
    expect(summary.open_cases[0].id).toBe(caseId);
    expect(summary.actions_taken).toEqual([]);

    const history = await workerExports.default.fetch(
      request("/api/admin/payment-reconciliation/cases/" + caseId +
        "/history?evidence_offset=100&action_offset=200", { cookie })
    );
    expect(history.status).toBe(200);
    const historyData = await history.json();
    expect(historyData.environment).toBe("test");
    expect(historyData.history_page.case_id).toBe(caseId);
    expect(historyData.history_page.evidence_offset).toBe(100);
    expect(historyData.history_page.action_offset).toBe(200);
    expect(historyData.evidence[0].reconciliation_id).toBe(caseId);

    expect(supabase.reconciliationRequests.map((entry) => entry.body)).toEqual([
      { limit: 100 },
      {
        limit: 100,
        history_case_id: caseId,
        evidence_offset: 100,
        action_offset: 200
      }
    ]);
    expect(supabase.reconciliationRequests.every((entry) =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);
  });

  it("routes reconciliation evidence and status writes through fixed user-authorized RPCs", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const caseId = "44444444-4444-4444-8444-444444444444";
    const evidenceId = "55555555-5555-4555-8555-555555555555";

    const evidence = await workerExports.default.fetch(
      request("/api/admin/payment-reconciliation/cases/" + caseId + "/evidence", {
        method: "POST",
        cookie,
        body: {
          evidence_type: "provider_support",
          note: "Provider support confirmed the sandbox transaction was not captured.",
          reference: "YOCO-CASE-001"
        }
      })
    );
    expect(evidence.status).toBe(201);
    expect((await evidence.json()).evidence_id).toBe(evidenceId);

    const action = await workerExports.default.fetch(
      request("/api/admin/payment-reconciliation/cases/" + caseId + "/status", {
        method: "POST",
        cookie,
        body: {
          status: "investigating",
          reason: "Investigate the remaining provider discrepancy.",
          outcome: null,
          related_payment_id: null,
          related_refund_id: null,
          expected_updated_at: "2026-12-18T10:00:00.000Z"
        }
      })
    );
    expect(action.status).toBe(200);
    const actionData = await action.json();
    expect(actionData.previous_status).toBe("open");
    expect(actionData.status).toBe("investigating");

    expect(supabase.reconciliationWriteRequests.map((entry) => ({
      route: entry.route,
      body: entry.body
    }))).toEqual([
      {
        route: "evidence",
        body: {
          p_reconciliation_id: caseId,
          p_evidence_type: "provider_support",
          p_note: "Provider support confirmed the sandbox transaction was not captured.",
          p_reference: "YOCO-CASE-001"
        }
      },
      {
        route: "status",
        body: {
          p_reconciliation_id: caseId,
          p_new_status: "investigating",
          p_reason: "Investigate the remaining provider discrepancy.",
          p_outcome: null,
          p_related_payment_id: null,
          p_related_refund_id: null,
          p_expected_updated_at: "2026-12-18T10:00:00.000Z"
        }
      }
    ]);
    expect(supabase.reconciliationWriteRequests.every((entry) =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);
  });

  it("routes owner-only bank statement imports and line reviews through fixed RPCs with the larger import-only cap", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];

    const rows = Array.from({ length: 100 }, (_, index) => ({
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
    expect(new TextEncoder().encode(JSON.stringify(payload)).byteLength).toBeGreaterThan(16 * 1024);

    const imported = await workerExports.default.fetch(
      request("/api/admin/bank-statements/imports", {
        method: "POST",
        cookie,
        body: payload
      })
    );
    expect(imported.status).toBe(201);
    expect(await imported.json()).toEqual({
      ok: true,
      import_id: BANK_STATEMENT_IMPORT_ID,
      row_count: 100
    });

    const list = await workerExports.default.fetch(
      request("/api/admin/bank-statements/imports", { cookie })
    );
    expect(list.status).toBe(200);
    expect((await list.json()).imports[0].id).toBe(BANK_STATEMENT_IMPORT_ID);

    const detail = await workerExports.default.fetch(
      request("/api/admin/bank-statements/imports/" + BANK_STATEMENT_IMPORT_ID + "?offset=100", { cookie })
    );
    expect(detail.status).toBe(200);
    expect((await detail.json()).offset).toBe(100);

    const reviewPool = await workerExports.default.fetch(
      request("/api/admin/bank-statements/imports/" + BANK_STATEMENT_IMPORT_ID + "/review-pool", { cookie })
    );
    expect(reviewPool.status).toBe(200);
    expect((await reviewPool.json()).payments[0].invoice.invoice_number).toBe("SWY-2026-0033");

    const lineId = BANK_STATEMENT_LINE_ID;
    const reviewed = await workerExports.default.fetch(
      request("/api/admin/bank-statements/lines/" + lineId + "/review", {
        method: "POST",
        cookie,
        body: {
          decision: "matched",
          source_type: "budget_entry",
          source_id: BANK_STATEMENT_SOURCE_ID,
          ignore_reason: null
        }
      })
    );
    expect(reviewed.status).toBe(200);
    expect((await reviewed.json()).line_id).toBe(lineId);

    expect(supabase.bankStatementRequests.map(item => ({
      route: item.route,
      body: item.body
    }))).toEqual([
      {
        route: "import",
        body: {
          p_account_label: "Business Cheque",
          p_source_file_name: "statement-nov-2026.csv",
          p_source_file_sha256: "b".repeat(64),
          p_period_start: "2026-11-01",
          p_period_end: "2026-11-30",
          p_rows: rows
        }
      },
      {
        route: "review",
        body: {
          p_line_id: lineId,
          p_decision: "matched",
          p_source_type: "budget_entry",
          p_source_id: BANK_STATEMENT_SOURCE_ID,
          p_ignore_reason: null
        }
      }
    ]);
    expect(supabase.bankStatementRequests.every(item =>
      [supabase.accessToken1, supabase.accessToken2].includes(item.token)
    )).toBe(true);
  });

  it("denies bank statement operations for active admins who are not the Swayphics owner", async () => {
    registerSupabaseMocks({ owner: false });
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];

    const response = await workerExports.default.fetch(
      request("/api/admin/bank-statements/imports", { cookie })
    );

    expect(response.status).toBe(403);
    expect((await response.json()).error).toContain("active Swayphics owner");
  });

  it("routes invoice partial-payment queue and save through the fixed authenticated invoice RPC", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const invoiceId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

    const queue = await workerExports.default.fetch(
      request("/api/admin/invoices/partial-payment", { cookie })
    );
    expect(queue.status).toBe(200);
    const queueData = await queue.json();
    expect(queueData.invoices).toHaveLength(1);
    expect(queueData.invoices[0].id).toBe(invoiceId);
    expect(queueData.invoices[0].amount_outstanding).toBe(1800);

    const save = await workerExports.default.fetch(
      request("/api/admin/invoices/" + invoiceId + "/partial-payment", {
        method: "PUT",
        cookie,
        body: {
          partial_payment_enabled: true,
          deposit_amount: 250
        }
      })
    );
    expect(save.status).toBe(200);
    const saved = await save.json();
    expect(saved.online_payment_enabled).toBe(true);
    expect(saved.online_payment_provider).toBe("paystack");
    expect(saved.partial_payment_enabled).toBe(true);
    expect(saved.deposit_amount).toBe(250);

    expect(supabase.invoiceSettingsRequests).toHaveLength(1);
    expect(supabase.invoiceSettingsRequests[0].body).toEqual({
      p_invoice_id: invoiceId,
      p_online_payment_enabled: true,
      p_partial_payment_enabled: true,
      p_deposit_amount: 250,
      p_provider: "paystack"
    });
    expect([
      supabase.accessToken1,
      supabase.accessToken2
    ]).toContain(supabase.invoiceSettingsRequests[0].token);
  });

  it("routes owner-only Yoco cleanup and fixed manual test-EFT status/void through owner-checked RPCs", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];

    const candidates = await workerExports.default.fetch(
      request("/api/admin/yoco-test-payments/cleanup-candidates", { cookie })
    );
    expect(candidates.status).toBe(200);
    const candidateData = await candidates.json();
    expect(candidateData.payments).toHaveLength(1);
    expect(candidateData.payments[0].payment_id).toBe("12121212-1212-4121-8121-121212121212");

    const manualStatus = await workerExports.default.fetch(
      request("/api/admin/manual-test-eft/void-status", { cookie })
    );
    expect(manualStatus.status).toBe(200);
    const manualData = await manualStatus.json();
    expect(manualData.amount).toBe(700);
    expect(manualData.payment_id).toBe("4e8761b0-feec-429a-a690-7085b59aedcd");

    const manualConfirmation = "VOID TEST EFT PAYMENT 4e8761b0-feec-429a-a690-7085b59aedcd";
    const voidResult = await workerExports.default.fetch(
      request("/api/admin/manual-test-eft/void", {
        method: "POST",
        cookie,
        body: {
          confirmation: manualConfirmation,
          reason: "Owner-confirmed entire EFT transaction was a test; no funds were received."
        }
      })
    );
    expect(voidResult.status).toBe(200);
    const voidData = await voidResult.json();
    expect(voidData.payment_id).toBe("4e8761b0-feec-429a-a690-7085b59aedcd");
    expect(voidData.amount_voided).toBe(700);
    expect(voidData.audit_id).toBe("abababab-abab-4bab-8bab-abababababab");

    const yocoPaymentId = "12121212-1212-4121-8121-121212121212";
    const yocoConfirmation = "DELETE TEST PAYMENT " + yocoPaymentId;
    const cleanupResult = await workerExports.default.fetch(
      request("/api/admin/yoco-test-payments/" + yocoPaymentId + "/cleanup", {
        method: "POST",
        cookie,
        body: {
          confirmation: yocoConfirmation,
          reason: "Remove the verified disposable Yoco TEST payment after review."
        }
      })
    );
    expect(cleanupResult.status).toBe(200);
    const cleanupData = await cleanupResult.json();
    expect(cleanupData.payment_id).toBe(yocoPaymentId);
    expect(cleanupData.audit_id).toBe("dededede-dede-4ede-8ede-dededededede");

    expect(supabase.ownerPaymentRequests.map(entry => entry.route)).toEqual([
      "yoco_candidates",
      "manual_eft_status",
      "manual_eft_void",
      "yoco_candidates",
      "yoco_cleanup"
    ]);
    expect(supabase.ownerPaymentRequests.every(entry =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);
    expect(supabase.ownerPaymentRequests[2].body).toEqual({
      p_payment_id: "4e8761b0-feec-429a-a690-7085b59aedcd",
      p_confirmation: manualConfirmation,
      p_reason: "Owner-confirmed entire EFT transaction was a test; no funds were received."
    });
    expect(supabase.ownerPaymentRequests[4].body).toEqual({
      p_payment_id: yocoPaymentId,
      p_confirmation: yocoConfirmation,
      p_reason: "Remove the verified disposable Yoco TEST payment after review."
    });
  });

  it("denies ordinary administrators from owner-only test payment maintenance before payment RPC access", async () => {
    const supabase = registerSupabaseMocks({ owner: false });
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];

    const routes = [
      ["/api/admin/yoco-test-payments/cleanup-candidates", {}],
      ["/api/admin/manual-test-eft/void-status", {}],
      ["/api/admin/manual-test-eft/void", {
        method: "POST",
        body: {
          confirmation: "VOID TEST EFT PAYMENT 4e8761b0-feec-429a-a690-7085b59aedcd",
          reason: "Owner-confirmed test EFT."
        }
      }],
      ["/api/admin/yoco-test-payments/12121212-1212-4121-8121-121212121212/cleanup", {
        method: "POST",
        body: {
          confirmation: "DELETE TEST PAYMENT 12121212-1212-4121-8121-121212121212",
          reason: "Remove verified disposable test payment."
        }
      }]
    ];

    for (const [pathname, options] of routes) {
      const response = await workerExports.default.fetch(
        request(pathname, { ...options, cookie })
      );
      expect(response.status).toBe(403);
      expect(response.headers.get("X-Admin-Session-Invalid")).toBeNull();
      expect(response.headers.get("Set-Cookie")).toBeNull();
    }

    const sessionAfterOwnerDenial = await workerExports.default.fetch(
      request("/api/session", { cookie })
    );
    expect(sessionAfterOwnerDenial.status).toBe(200);
    expect(supabase.ownerPaymentRequests).toHaveLength(0);
  });

  it("routes standard lead consent queue and response recording through fixed BFF operations", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const leadId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

    const queue = await workerExports.default.fetch(
      request("/api/admin/leads/email-consent", { cookie })
    );
    expect(queue.status).toBe(200);
    const queueData = await queue.json();
    expect(queueData.count).toBe(2);
    expect(queueData.leads[0].id).toBe(leadId);
    expect(queueData.leads[0].email_consent_status).toBe("not_requested");
    expect(queueData.leads[1].email_consent_status).toBe("requested");
    expect(queueData.leads[0].email_consent_evidence).toBeUndefined();

    const payload = {
      decision: "grant",
      response_name: "Runtime Contact",
      response_role: "Managing Director",
      evidence: "Yes, I consent to receive email marketing from Swayphics."
    };
    const record = await workerExports.default.fetch(
      request("/api/admin/leads/" + leadId + "/email-consent", {
        method: "POST",
        cookie,
        body: payload
      })
    );
    expect(record.status).toBe(200);
    expect(await record.json()).toMatchObject({
      ok: true,
      lead_id: leadId,
      email_consent_status: "granted"
    });

    expect(supabase.leadConsentRequests).toHaveLength(1);
    expect(supabase.leadConsentRequests[0].body).toEqual({
      p_lead_id: leadId,
      p_decision: "grant",
      p_response_name: "Runtime Contact",
      p_response_role: "Managing Director",
      p_evidence: payload.evidence
    });
    expect([
      supabase.accessToken1,
      supabase.accessToken2
    ]).toContain(supabase.leadConsentRequests[0].token);

    const send = await workerExports.default.fetch(
      request("/api/admin/leads/" + leadId + "/send-permission-request", {
        method: "POST",
        cookie,
        body: {}
      })
    );
    expect(send.status).toBe(404);
  });

  it("routes the Tender & Corporate Groups workspace through fixed campaign/prospect/evidence reads", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];

    const response = await workerExports.default.fetch(
      request("/api/admin/tender-corporate-groups", { cookie })
    );

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.campaign.campaign_key).toBe("tender-corporate-groups-2026");
    expect(data.prospects).toHaveLength(1);
    expect(data.prospects[0].business_name).toBe("Runtime Example Group");
    expect(data.prospects[0].qualification_status).toBe("research_required");
    expect(data.prospects[0].email_consent_evidence).toBeUndefined();
    expect(data.prospects[0].research_snapshot).toBeUndefined();
    expect(data.tender_evidence).toHaveLength(1);
    expect(data.tender_evidence[0].prospect_id).toBe(data.prospects[0].id);
    expect(data.tender_evidence[0].source_snapshot).toBeUndefined();

    expect(supabase.tenderCampaignRequests).toHaveLength(3);
    expect(supabase.tenderCampaignRequests.every((entry) =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);
    expect(supabase.tenderCampaignRequests[0].path).toContain("campaign_key=eq.tender-corporate-groups-2026");
    expect(supabase.tenderCampaignRequests[1].path).toContain("limit=251");
    expect(supabase.tenderCampaignRequests[1].path).not.toContain("select=*");
    expect(supabase.tenderCampaignRequests[2].path).toContain("limit=1001");
    expect(supabase.tenderCampaignRequests[2].path).not.toContain("source_snapshot");

    const queryAttempt = await workerExports.default.fetch(
      request("/api/admin/tender-corporate-groups?campaign_key=other", { cookie })
    );
    expect(queryAttempt.status).toBe(400);
    expect(supabase.tenderCampaignRequests).toHaveLength(3);
  });

  it("routes proposal review board, sales handoff and quote items through fixed RLS-scoped reads", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const quoteId = "d1111111-1111-4111-8111-111111111111";

    const boardResponse = await workerExports.default.fetch(
      request("/api/admin/proposals/review-board", { cookie })
    );
    expect(boardResponse.status).toBe(200);
    const board = await boardResponse.json();
    expect(board.quotes[0].id).toBe(quoteId);
    expect(board.responses[0].decision).toBe("accepted");
    expect(board.review_links[0].id).toBe("d4444444-4444-4444-8444-444444444444");
    expect(board.review_links[0].token_hash).toBeUndefined();

    const handoffResponse = await workerExports.default.fetch(
      request("/api/admin/sales-handoff", { cookie })
    );
    expect(handoffResponse.status).toBe(200);
    const handoff = await handoffResponse.json();
    expect(handoff.agreements[0].id).toBe("d5555555-5555-4555-8555-555555555555");
    expect(handoff.projects[0].source_quote_id).toBe(quoteId);
    expect(handoff.agreements[0].proposal_snapshot.title).toBe("Runtime proposal");

    const itemsResponse = await workerExports.default.fetch(
      request("/api/admin/quotes/" + quoteId + "/items", { cookie })
    );
    expect(itemsResponse.status).toBe(200);
    const items = await itemsResponse.json();
    expect(items.items[0].service_name_snapshot).toBe("Website Design");
    expect(items.items[0].unit_price).toBeUndefined();

    expect(supabase.commercialRequests).toHaveLength(7);
    expect(supabase.commercialRequests.every((entry) =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);
    expect(supabase.commercialRequests.every((entry) => entry.path.includes("limit="))).toBe(true);
    expect(supabase.commercialRequests.some((entry) =>
      entry.path.includes("/quote_items?") &&
      entry.path.includes("quote_id=eq." + quoteId)
    )).toBe(true);
    expect(supabase.commercialRequests.every((entry) => !entry.path.includes("token_hash"))).toBe(true);
  });

  it("routes budget receipt listing and preview through owner-only fixed reads and the private bucket", async () => {
    const supabase = registerSupabaseMocks();
    const loginResponse = await login();
    expect(loginResponse.status).toBe(200);
    const cookie = loginResponse.headers.get("Set-Cookie").split(";")[0];
    const expenseId = BANK_STATEMENT_SOURCE_ID;
    const receiptId = "bcbcbcbc-bcbc-4bcb-8bcb-bcbcbcbcbcbc";

    const list = await workerExports.default.fetch(
      request("/api/admin/budget/expenses-and-receipts", { cookie })
    );
    expect(list.status).toBe(200);
    const listData = await list.json();
    expect(listData.entries).toHaveLength(1);
    expect(listData.entries[0].id).toBe(expenseId);
    expect(listData.receipts).toHaveLength(1);
    expect(listData.receipts[0].id).toBe(receiptId);
    expect(listData.receipts[0].storage_path).toBeUndefined();

    const preview = await workerExports.default.fetch(
      request("/api/admin/budget/receipts/" + receiptId + "/download", { cookie })
    );
    expect(preview.status).toBe(200);
    const previewData = await preview.json();
    expect(previewData.original_filename).toBe("runtime-invoice.pdf");
    expect(previewData.mime_type).toBe("application/pdf");
    expect(previewData.expires_in).toBe(120);
    expect(previewData.signed_url).toContain("/storage/v1/object/sign/swayphics-budget-receipts/");
    expect(previewData.storage_path).toBeUndefined();

    expect(supabase.budgetReceiptRequests.map((entry) => entry.route)).toEqual(["list", "metadata", "sign"]);
    expect(supabase.budgetReceiptRequests.every((entry) =>
      [supabase.accessToken1, supabase.accessToken2].includes(entry.token)
    )).toBe(true);
    expect(supabase.budgetReceiptRequests[1].body).toEqual({ expiresIn: 120 });
  });

  it("denies an authenticated Supabase user who is not an active Swayphics administrator", async () => {
    registerSupabaseMocks({ admin: false });

    const response = await login();
    expect(response.status).toBe(403);
    expect(response.headers.get("Set-Cookie")).toBeNull();
    expect(await response.json()).toMatchObject({
      error: "This account does not have active Swayphics administrator access."
    });
  });

  it("enforces the per-IP sign-in limit using an independent durable rate-limit object", async () => {
    const supabase = registerSupabaseMocks();

    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await workerExports.default.fetch(request("/api/login", {
        method: "POST",
        ip: "203.0.113.52",
        body: {
          email: "admin@example.com",
          password: "incorrect-password"
        }
      }));
      expect(response.status).toBe(401);
    }

    const blocked = await workerExports.default.fetch(request("/api/login", {
      method: "POST",
      ip: "203.0.113.52",
      body: {
        email: "admin@example.com",
        password: "correct-password"
      }
    }));

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(supabase.passwordAttempts).toBe(8);

    const independentIp = await workerExports.default.fetch(request("/api/login", {
      method: "POST",
      ip: "203.0.113.53",
      body: {
        email: "admin@example.com",
        password: "incorrect-password"
      }
    }));
    expect(independentIp.status).toBe(401);
    expect(supabase.passwordAttempts).toBe(9);
  });
});
