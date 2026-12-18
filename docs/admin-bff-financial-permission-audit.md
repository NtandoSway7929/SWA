# Admin BFF financial permission audit

**Reviewed:** 18 December 2026  
**Target:** Production Supabase project sqifhribgsqfaxgtobsa (Swayphics Web) and the current PR #505 source branch.  
**Method:** Read-only source inspection and SELECT-only PostgreSQL catalog, function, privilege and policy checks.  
**Change boundary:** No database, function, auth, secret, Cloudflare, DNS or production setting was changed.

## 1. Executive decision

The first BFF implementation slice is manual payment recording. It exposes only two named same-origin routes:

- GET /api/admin/manual-payments/queue — internally calls the fixed admin-manual-payment Edge Function with the action list.
- POST /api/admin/manual-payments — internally calls that same fixed Edge Function with the action record and validated fields.

The BFF uses the current administrator's server-held user access token. The Edge Function verifies the JWT and active-admin predicate again. It then performs the privileged operation with its own service-role client. The BFF must not call admin_record_manual_payment or innerme_private.record_manual_payment directly: both database functions are executable by service_role and postgres, not authenticated.

The BFF prototype now implements these two routes in cloudflare/workers/admin-domain/admin-session-core.mjs; the HTTP router has exact method/path allowlist entries. Node and local Workerd tests cover the routes. They are not deployed to the live admin host.

## 2. Verified manual-payment security and transaction flow

Source: supabase/functions/admin-manual-payment/index.ts  
Gateway configuration: supabase/config.toml sets [functions.admin-manual-payment] verify_jwt = true.

The handler requires a Bearer token, calls Supabase Auth getUser(token), calls is_swayphics_admin() using that user token and requires the result to be exactly true. Only then does it create a service-role client. It exposes fixed list and record actions; any other action is rejected.

The list action is a read-only invoice queue: it selects fixed invoice/client columns, limits the result to 100, filters to issued outstanding invoices (sent, partially paid, overdue), excludes archived invoices and returns only rows with a positive outstanding balance. The BFF response further removes client email and returns only the fields needed by the payment form.

The record action validates the invoice UUID, positive amount and up-to-two-decimal format, EFT/Cash/Other method, required EFT reference, reference length up to 120 characters, notes up to 1,000 characters, YYYY-MM-DD date and UUID idempotency key.

### Database transaction

The public wrapper admin_record_manual_payment(...) is SECURITY DEFINER, has an empty search_path, and its database ACL grants execution to service_role and postgres, not authenticated. It delegates to innerme_private.record_manual_payment(...), which has the same service-role-only ACL.

The private implementation:
- verifies that the supplied administrator ID belongs to an active admin_users row;
- uses the UUID idempotency key in manual_payment_record_requests and locks that request row to serialize retries;
- refuses reuse of a key for a different invoice or administrator;
- locks the invoice row and validates invoice eligibility;
- calculates the remaining balance and rejects overpayment;
- inserts the payment and receipt and links the idempotency request in the same database transaction;
- returns the existing payment/receipt when the same request is replayed.

The Edge Function derives the administrator ID from the authenticated user, not from the browser payload. It then dispatches receipt delivery and returns email_status separately from the payment-record result. A receipt email failure must not cause the BFF to retry the payment as a new transaction; the original idempotency key must be retained until the payment result is known.

### BFF contract behaviour

The BFF validates an exact request-field allowlist and forwards only invoice_id, amount, method, reference, notes, payment_date and idempotency_key, plus the server-selected fixed action.

The BFF does not accept an Edge Function name, RPC name, arbitrary table/path, user ID, provider, receipt ID or client-selected action. On an upstream 401/403 it clears the server-side session and returns a response that causes the HTTP layer to expire the browser cookie. A 400/409 business validation/conflict response is preserved with a bounded message; other upstream failures become a generic service error.

## 3. Verified RLS and direct-table boundary

The production catalog check on 18 December 2026 confirmed RLS is enabled on all of these inspected tables: bank_transfer_submissions, invoices, leads, manual_payment_record_requests, payment_receipt_deliveries, payment_receipts, payment_reconciliation_actions, payment_reconciliation_evidence, payment_refunds, payment_webhook_events and payments.

The same read-only check returned no policies and no authenticated SELECT/INSERT/UPDATE privileges for:
- bank_transfer_submissions;
- manual_payment_record_requests;
- payment_receipt_deliveries;
- payment_receipts;
- payment_reconciliation_actions;
- payment_reconciliation_evidence;
- payment_webhook_events.

Those tables are accessed by service-role-backed Edge Functions or narrowly permission-checked SECURITY DEFINER functions. A BFF route must not attempt to read them directly with the user's authenticated PostgREST token. RLS remains an independent boundary; do not add public grants or weaken policies as a shortcut.

The same catalog check returned active-admin policies for invoices, leads and payments. Authenticated table access remains scoped by their RLS policy predicates.

## 4. Bank-transfer review boundary

Source: supabase/functions/bank-transfer/index.ts  
Gateway configuration: [functions.bank-transfer] verify_jwt = false.

The gateway setting is intentionally false because this single function supports both private client-portal tokens and administrator JWTs. For the admin path, the function verifies the Bearer token with Auth getUser(token), calls is_swayphics_admin() and requires exactly true, derives reviewerId from the verified JWT, and only then uses a service-role client.

Admin actions are list, proof, approve and reject. The separate portal details and multipart proof-submission branches must never be exposed through an admin BFF route, and the BFF must never accept or forward a client portal token.

The approve/reject public RPC wrappers are service-role-only. Their private implementations additionally require the supplied reviewer ID to match an active admin_users row. Approval locks the submission and invoice, accepts only pending_review, checks invoice/client/status/currency and outstanding balance, creates payment and receipt records, and returns an idempotent duplicate result if the same submission was already approved. Rejection accepts only a pending submission and a reason from 1 to 1,000 characters.

The proof action resolves proof_storage_path from the database row and returns a signed URL expiring after 300 seconds. The caller must never provide an arbitrary storage path or URL. These operations must remain behind the fixed Edge Function and its two-layer checks.

### BFF prototype routes

The isolated BFF prototype now exposes four named admin routes for the same actions:

- GET /api/admin/bank-transfers/queue calls the fixed list action and removes client email and proof_storage_path from the response.
- GET /api/admin/bank-transfers/:submission_id/proof calls the fixed proof action. The Edge Function resolves the private object path from the submission record and returns a 300-second signed URL; the BFF verifies HTTPS, the configured Supabase origin and the fixed swayphics-payment-proofs bucket path before returning it.
- POST /api/admin/bank-transfers/:submission_id/approve calls the fixed approve action. The submission ID comes from the route. The Edge Function derives reviewerId from the verified user JWT and dispatches receipt delivery after the database transaction.
- POST /api/admin/bank-transfers/:submission_id/reject accepts only a 1–1,000-character reason and calls the fixed reject action. The reviewer ID is never caller-supplied.

The private portal details action and multipart proof-upload branch are not exposed through the admin BFF. The complete finance BFF prototype route set, including owner-only R4 maintenance, passed run #50299233915: 76/76 Node BFF tests, 14/14 route-contract tests and 13 Workerd runtime tests, within a 69-step green workflow. These prototype finance routes are not deployed; the existing dashboard modules still use localStorage tokens.
 
## 5. Receipt-delivery boundary

Source: supabase/functions/deliver-payment-receipt/index.ts  
Gateway configuration: [functions.deliver-payment-receipt] verify_jwt = false.

The function supports an internal project-secret call and an administrator Bearer-token call. For a user call, it verifies Auth identity and checks for an active admin_users row. The manual-payment and bank-transfer Edge Functions use the internal service-key path when they dispatch receipt delivery. The BFF must never emulate that internal call or hold/use the project service key. The isolated prototype now uses the administrator's user token for named list/send routes only; it does not expose the internal service-key path.

The send action verifies that the payment is paid, the receipt exists and is not voided, and uses claim_payment_receipt_delivery to atomically claim a delivery attempt. That claim function's database ACL is service-role-only. The function stores the PDF in the fixed swayphics-payment-receipts bucket, uses a Resend idempotency key derived from the receipt ID, and records delivery status/attempts. Duplicate sends are guarded by the delivery claim and current sent state. A BFF retry must not bypass that claim or call the provider directly.

### BFF prototype routes

The isolated BFF exposes:

- GET /api/admin/payment-receipts/queue, which calls the fixed list action and strips pdf_storage_path, provider message IDs and other internal-only fields from the response.
- POST /api/admin/payment-receipts/:payment_id/send, which takes the payment UUID from the path and sends only the fixed send action. The BFF preserves the Edge Function's already-sent result and 409 processing/void conflicts. It does not automatically retry an ambiguous delivery outcome.

The BFF does not call claim_payment_receipt_delivery or Resend. The existing Edge Function remains responsible for paid-payment eligibility, void checks, the service-role-only delivery claim, receipt PDF/storage work, provider idempotency and delivery attempt records.

**Existing test-email mismatch:** admin-dashboard/payment-receipts.js currently calls action test for its “Send test email” button, but the current repository Edge Function handler supports list and send only and returns “Unsupported receipt action” for any other action. The BFF therefore does not expose a test-email route. Resolve this UI/function contract mismatch in a separately reviewed change; do not emulate it through the internal service-key path.

## 6. Payment-reconciliation boundary

Source: supabase/functions/reconcile-payment/index.ts  
Gateway configuration: [functions.reconcile-payment] verify_jwt = false.

The function performs its own Bearer-token Auth getUser check and is_swayphics_admin check before using the service-role client. Its current handler is read-only (mode read_only_manual_reconciliation) and returns the Yoco test environment, bounded payment-attempt/case/refund/webhook summaries and paginated case history. It does not execute a refund or financial correction.

### BFF read-only reconciliation routes

The isolated BFF now exposes GET /api/admin/payment-reconciliation/overview and GET /api/admin/payment-reconciliation/cases/:case_id/history. Both call the existing reconcile-payment Edge Function with the verified administrator's server-held user JWT. The overview is fixed at 100 rows; the BFF requires the response mode read_only_manual_reconciliation and environment test. History accepts only a route-bound case UUID and bounded, single-value evidence_offset/action_offset query parameters. The Edge Function itself confirms the case remains in the current Yoco test queue and returns paged evidence and action history.

The BFF now exposes two named write routes in the isolated prototype, described below. The existing dashboard is not migrated and still uses browser-held tokens.

The two inspected write RPCs have separate database-level authorization. Both are PostgreSQL SECURITY DEFINER functions with an empty search_path and ACL grants to authenticated and postgres; neither requires the service-role key. Both still verify auth.uid() and public.is_swayphics_admin() inside the database.

- admin_add_payment_reconciliation_evidence(p_reconciliation_id uuid, p_evidence_type text, p_note text, p_reference text) returns uuid. It accepts only provider_dashboard, bank_statement, client_confirmation, provider_support, internal_review or other; note length 1–2,000; and optional reference length 1–240. It selects the case FOR UPDATE, requires provider=yoco and environment=test, rejects resolved/dismissed cases, advances payment_reconciliation.updated_at, inserts the evidence with created_by=auth.uid(), appends an evidence_added action row with actor_user_id=auth.uid(), and returns the evidence UUID.
- admin_set_payment_reconciliation_status_v2(p_reconciliation_id uuid, p_new_status text, p_reason text, p_outcome text, p_related_payment_id uuid, p_related_refund_id uuid, p_expected_updated_at timestamptz) returns jsonb. It requires a reason of 1–2,000 characters, locks the case, requires the exact expected updated_at (mismatch raises SQLSTATE 40001), and restricts the record to a valid Yoco test case with a financial invoice anchor. It permits only open to investigating or investigating to open/resolved/dismissed. Closing requires one of provider_state_confirmed, duplicate_or_replay, financial_correction_recorded, no_financial_effect or false_positive. The financial-correction outcome requires an existing linked Yoco payment or test refund on the same invoice; references are forbidden for other outcomes. The function updates the case and appends a transition record with actor_user_id=auth.uid().

The BFF calls these exact two RPCs with the signed-in administrator's user JWT. It does not send user/actor IDs, accept a caller-selected RPC name or use the service-role key. SQLSTATE 40001 is mapped to HTTP 409 so the UI must reload and re-review a stale case before making a new decision. The evidence RPC has no idempotency key in its current signature; when the BFF cannot confirm a write result, it instructs the operator to refresh the case history before retrying, rather than automatically resubmitting.

### BFF reconciliation write routes

The isolated prototype also exposes two named same-origin POST routes:

- POST /api/admin/payment-reconciliation/cases/:case_id/evidence calls only public.admin_add_payment_reconciliation_evidence. The BFF accepts the six database-approved categories (provider_dashboard, bank_statement, client_confirmation, provider_support, internal_review, other), trims and bounds the note (1–2,000 characters), trims and bounds the optional reference (1–240 characters), rejects all extra fields, and derives the case ID from the route. It sends the current administrator's user JWT; it does not send actor identity or call a service-role function. A non-UUID response is treated as an upstream contract error.
- POST /api/admin/payment-reconciliation/cases/:case_id/status calls only public.admin_set_payment_reconciliation_status_v2. The BFF accepts only status, reason, outcome, related_payment_id, related_refund_id and expected_updated_at; it validates the enumerations, required close outcome, financial-correction reference rule, UUIDs and timestamp. It returns the database transition result only after verifying that the RPC response identifies the same case/status/outcome.

Both SQL functions are SECURITY DEFINER with empty search_path, granted to authenticated/postgres, and independently require auth.uid() plus is_swayphics_admin(). They use row locks. The status RPC requires the exact expected updated_at, verifies the Yoco test invoice anchor and permitted state transition, checks linked payment/refund ownership when financial_correction_recorded is claimed, and writes an actor-attributed action record. SQLSTATE 40001 is surfaced as HTTP 409 so the caller must reload/review history; the BFF does not retry a stale transition.

The prototype does not weaken RLS or access the service role. These routes are covered by mocked Node and local Workerd tests but are not deployed, and the existing yoco-reconciliation.js UI still uses its previous localStorage bearer-token REST calls.

## 7. Owner-only destructive test-payment operations

The production database definitions for these functions all call is_swayphics_owner() and reject non-owners, even if the user is otherwise an active administrator:

- admin_get_manual_test_eft_void_status();
- admin_list_yoco_test_payment_cleanup_candidates();
- admin_void_manual_test_eft(...);
- admin_cleanup_yoco_test_payment(...).

This requires a separate Owner-only permission tier in the BFF design. They must not inherit the ordinary active-admin R2 permission gate.

The manual test-EFT void is fixed to one reviewed R700 test transaction. It verifies the exact payment, invoice, original receipt, bank-transfer submission, prior approval and no refund/reconciliation/provider-attempt/statement-match evidence. It requires an exact confirmation phrase and a 10–500-character reason, writes an immutable audit snapshot, then marks the test records voided without deleting the original evidence.

Yoco cleanup accepts only validated Yoco test-mode payment evidence with a processed, signature-verified success webhook, no refund/reconciliation/bank-transfer evidence, an exact confirmation string tied to the selected payment ID and a 10–500-character reason. It writes an immutable cleanup audit snapshot before removing the test payment and receipt while retaining the provider attempt/webhook evidence. It is not a general payment-delete operation.

### Owner-only BFF prototype routes

The isolated BFF now exposes four R4 routes:

- GET /api/admin/yoco-test-payments/cleanup-candidates calls only admin_list_yoco_test_payment_cleanup_candidates after a fresh is_swayphics_owner() check. The response is reduced to payment/invoice IDs, invoice number, client label, amount/currency, paid time and receipt number.
- GET /api/admin/manual-test-eft/void-status calls only admin_get_manual_test_eft_void_status after the owner check. The BFF verifies the hard-pinned payment, invoice, receipt and approved submission IDs before returning the status projection.
- POST /api/admin/manual-test-eft/void accepts only confirmation and reason. It takes no payment ID from the browser; the BFF supplies the one reviewed R700 payment ID and exact confirmation phrase, and verifies the exact invoice/receipt/submission/audit/amount response.
- POST /api/admin/yoco-test-payments/:payment_id/cleanup derives the payment ID from the route, validates the exact payment-bound confirmation and reason, rechecks the owner-only eligible candidate RPC immediately before the cleanup RPC, and verifies the payment/attempt/receipt/audit response.

The functions each independently check is_swayphics_owner() in PostgreSQL. The manual EFT RPC is pinned to the exact SWY-2026-0010 / SW-RCPT-2026-000001 / approved submission combination and blocks refunds, reconciliation, provider attempts and statement matches. The Yoco cleanup RPC requires a matched succeeded Yoco TEST attempt plus a signature-verified processed success webhook and excludes refunds, reconciliation and bank-transfer evidence; it writes an immutable cleanup audit snapshot and retains provider attempt/webhook evidence. No service-role key is used by the BFF. These routes are prototype-only, covered by mocked Node/Workerd tests, and not deployed. The existing payment-receipts.js UI still uses browser-held tokens.

## 8. Invoice partial-payment settings caveat

admin_set_invoice_payment_settings(...) is an authenticated SECURITY DEFINER RPC that checks auth.uid() and is_swayphics_admin(), locks the invoice and requires an issued invoice with an outstanding balance. Partial payment is restricted to ZAR invoices; a deposit must be greater than zero and no more than the current outstanding amount.

The current SQL implementation sets online_payment_enabled = true and online_payment_provider = paystack internally, regardless of the corresponding p_online_payment_enabled / p_provider parameters. The isolated BFF prototype now exposes GET /api/admin/invoices/partial-payment and PUT /api/admin/invoices/:invoice_id/partial-payment. The queue uses a fixed invoices select/order/limit and filters to eligible ZAR invoices with a positive effective outstanding balance. The save route derives the invoice ID from the path, accepts only partial_payment_enabled and deposit_amount, validates the amount shape and supplies p_online_payment_enabled=true plus p_provider=paystack itself. It returns only after verifying the RPC response matches the requested invoice and supported settings. The RPC independently requires auth.uid() plus is_swayphics_admin(), locks an issued invoice with an outstanding balance, restricts partial terms to ZAR, and validates any deposit against the current outstanding amount. The existing yoco-invoice-settings.js UI still uses browser localStorage tokens and is not migrated; the BFF routes are prototype-only and not deployed.

## 9. Bank-statement import and review: owner-only invoker operations

**Production permission result:** the bank-statement import and line-review workflows are Owner-only, not ordinary active-admin operations. The production catalog, ACL and RLS queries were read-only.

### Database functions

- public.is_swayphics_owner() is a SECURITY DEFINER predicate with an empty search_path. It returns true only for the authenticated user whose admin_users record is active and has the owner role.
- public.import_bank_statement(p_account_label text, p_source_file_name text, p_source_file_sha256 text, p_period_start date, p_period_end date, p_rows jsonb) is SECURITY INVOKER with an empty search_path and an authenticated execute grant. It independently requires auth.uid() and is_swayphics_owner(); accepts 1–10,000 rows; enforces an ordered statement period and the account/file hash uniqueness constraint; and inserts the import header and all statement lines in one transaction. It checks that the inserted row count matches the submitted JSON row count before returning {ok, import_id, row_count}.
- public.review_bank_statement_line(p_line_id uuid, p_decision text, p_source_type text, p_source_id uuid, p_ignore_reason text) is SECURITY INVOKER with an empty search_path and an authenticated execute grant. It independently requires auth.uid() and is_swayphics_owner(), locks the selected line FOR UPDATE, and accepts only an unmatched line. A matched decision permits only payment or budget_entry sources and uses a transaction-level advisory lock to prevent reusing the same source. An ignored decision requires a reason of 1–1,000 characters and no source reference.

### RLS and table grants

bank_statement_imports and bank_statement_lines both have RLS enabled. Their policies restrict SELECT/INSERT/UPDATE to the active owner. Import inserts must carry imported_by=auth.uid(); statement-line reads are scoped through an import owned by auth.uid(); line inserts must begin unmatched with no matched source, reviewer or ignore reason. The review function performs the state transition through its invoker privileges and owner-scoped RLS. There is no general public or service-role BFF shortcut.

Payments and budget_entries remain independently subject to their own RLS and business rules. The candidate reads used by the review pool are fixed server-selected projections; line matching is not allowed to turn into a generic lookup or arbitrary source selector.

### BFF implementation boundary

The isolated BFF exposes five fixed routes:

- GET /api/admin/bank-statements/imports: a bounded 50-row import list.
- GET /api/admin/bank-statements/imports/:import_id: one import header plus a paged set of at most 100 statement lines; offset is bounded.
- GET /api/admin/bank-statements/imports/:import_id/review-pool: fixed reads of eligible EFT payment candidates, posted ZAR budget entries and already matched source references for the statement period with a seven-day margin.
- POST /api/admin/bank-statements/imports: validates the normalized rows and calls only public.import_bank_statement.
- POST /api/admin/bank-statements/lines/:line_id/review: validates matched/ignored fields and calls only public.review_bank_statement_line.

Every route calls public.is_swayphics_owner() with the session's user JWT before making table/RPC requests. The invoker RPCs and RLS repeat the permission boundary. The BFF never accepts an actor/user ID, bucket, table, select/filter expression or RPC name from the browser.

The import body has a dedicated 12 MiB streaming limit because the RPC accepts up to 10,000 normalized rows; the router applies that exception only to POST /api/admin/bank-statements/imports. The normal 16 KiB limit remains unchanged for every other BFF route. The BFF constrains descriptions to 500 characters, bank references to 240 characters, numeric values to non-zero two-decimal amounts, and row fingerprints/file hashes to lowercase SHA-256 hex. It rejects duplicate row numbers before the RPC. The CSV itself is parsed in the browser and only normalized rows are submitted; the BFF does not receive or store a raw file.

The current admin-dashboard/bank-reconciliation-import.js UI has not been migrated and still calls Supabase using the old browser-held token model. These BFF routes are prototype-only and are not deployed. No production function, table, grant, RLS policy or migration was changed.

## 10. Release restrictions and remaining gaps

- The manual-payment BFF slice is implemented only in the PR #505 prototype and covered by mocked Node and local Workerd tests. It has not been hosted-preview-tested or deployed.
- No existing login/dashboard module has been migrated to the BFF. The current manual-payment UI still uses the prior localStorage bearer-token model.
- Bank-transfer, receipt-delivery, reconciliation writes, owner-only cleanup/void and email-send routes remain proposed, not implemented.
- The owner-only functions require a verified owner permission route/check; do not infer owner privilege from the admin_users.role value in the browser.
- The source/schema audit is a point-in-time review. Re-run it before enabling each route, especially if an Edge Function, RPC, RLS policy or role predicate changes.
- No production schema, function, key, secret, Cloudflare resource, Worker, authentication or deployment setting was changed during this review.
