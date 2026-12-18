# Shared admin BFF route contracts

**Status:** Source-audited contract proposal for PR #505. Not implemented as live routes.  
**Reviewed:** 18 December 2026  
**Scope:** Existing admin login/dashboard token consumers, including the BOF workspace on this branch.  
**Security boundary:** No production Supabase, Cloudflare, DNS, secret, authentication or database change is authorised by this document.

## 1. Contract objective

The BFF must replace the browser's shared Supabase bearer-token contract without removing existing dashboard capabilities. Each route is a named business operation. The Worker selects the upstream table, RPC or Edge Function itself; the browser supplies only validated business identifiers and fields.

This is deliberately not a generic PostgREST or Edge Function proxy. The existing client helpers in Settings, Tender & Corporate Groups, standard lead consent, proposals, payment receipts and InnerMe trust workflows sometimes accept a table name, RPC name or path as a variable. Those generic helpers must be dismantled during migration. The BFF must never accept a client-supplied upstream path, table, RPC name, Edge Function name, bucket name or arbitrary function action.

The proposed names below are stable design contracts for implementation. They do not exist as deployed endpoints today. The current prototype routes remain unchanged:

- POST /api/login
- GET /api/session
- POST /api/logout
- GET /api/bof/assessments
- GET /api/bof/assessments/:assessment_id
- GET /api/bof/assessments/:assessment_id/enquiry
- POST /api/bof/convert

## 2. Common request and authorization contract

### 2.1 Session verification

Every protected route must:

1. Resolve the opaque __Host-sway_admin_session cookie to the server-side Durable Object session.
2. Verify the Supabase Auth user and the current server-side public.is_swayphics_admin() predicate.
3. Reject expired, missing, tampered or revoked sessions before performing the operation.
4. Use only that session's Supabase user access token for its upstream request. Supabase RLS remains an independent authorization boundary.
5. Return only the fields required by the consuming workspace. Never return access tokens, refresh tokens, publishable configuration as an authorization substitute, session identifiers or raw upstream credentials.

No service-role key or Supabase secret key is to be introduced into the BFF.

### 2.2 Route-level authorization tiers

The active-administrator predicate is the common admission check, not a universal permission grant for every business action. The production database audit now confirms that the four manual-test-EFT/Yoco-test-payment status, candidate, void and cleanup functions require the authoritative is_swayphics_owner() predicate. Do not infer role names or privilege from UI role data. The full financial permission findings are recorded in docs/admin-bff-financial-permission-audit.md.

| Tier | Operation class | Minimum contract before implementation |
|---|---|---|
| R0 | Read-only workspace data | Active admin session, fixed select/filters/columns, user JWT and RLS. Add row ownership/tenant scoping wherever the data model requires it. |
| R1 | Routine record update | R0 plus strict field allowlist, typed validation, fixed resource scope, and concurrency handling for state transitions. |
| R2 | Financial, commercial, consent or external communication | R1 plus a server-enforced operation-specific permission check, authoritative preconditions, auditable actor/action/result, and idempotency or duplicate-send protection. Do not rely on a disabled UI button or browser confirmation. |
| R3 | InnerMe intervention, controlled action or governance transition | R2 plus the existing server-side policy/evaluation/approval sequence. Safety evaluation, human approval and execution remain distinct actions. The BFF must not skip, combine or impersonate any gate. |
| R4 | Owner-only controlled financial operations (bank-statement import/matching and destructive test-payment actions) | Every operation calls the authoritative is_swayphics_owner() predicate server-side, then uses fixed SECURITY INVOKER RPCs/RLS or fixed owner-only functions. Statement imports are atomic, bounded and duplicate-hash protected; line review is locked and source-uniqueness checked. Destructive test-payment actions additionally require exact test-only scope, confirmation, validated reason and immutable audit snapshot. Active-admin access alone is insufficient. |

If an authoritative permission rule cannot be established from the existing database function, RLS policy or Edge Function, that route is **blocked**, not silently treated as ordinary active-admin access. A browser-supplied role, capability, approval flag or trust stage is never authoritative.

### 2.3 HTTP and data handling

- Reads use GET. State changes use POST, PUT or PATCH only where the action semantics are explicit. DELETE is reserved for a named deletion operation with verified lifecycle behaviour.
- Every mutation retains the router's exact Origin and Fetch Metadata checks, JSON content-type requirement where applicable, bounded request body, no-store response and generic safe error handling.
- UUIDs, dates, amounts, currencies, enums, page sizes, sort keys and filters are validated server-side. Query fields and response columns are fixed per route.
- No caller-supplied PostgREST filter expression, select string, order expression, conflict column or arbitrary body is forwarded.
- Mutations that can be retried must define an idempotency key or a safe duplicate-detection strategy. State transitions should pass an expected updated_at/version where the existing operation supports it.
- Sensitive actions must produce an authoritative audit record. A client timestamp or client-authored audit row is not a substitute for server-side actor attribution.
- Storage routes must bind a fixed private bucket, resource owner and storage-path prefix. Never sign or delete an arbitrary path supplied by the browser.
- Binary upload routes need a separately reviewed streaming limit, content-type allowlist and storage quota. They must not inherit the ordinary 16 KB JSON body limit or bypass it without a defined cap.
- Edge Function routes call one fixed function and one fixed server-selected action. The BFF verifies that the existing function independently validates the user's JWT and required permissions.

### 2.4 Identity and permission metadata

The current Settings UI reads admin_users fields including user_id, email, full_name, role and active. The BFF may expose the minimum verified display metadata through GET /api/admin/identity. The role field is presentation data until a server-side capability rule is explicitly defined and tested. It must not be used as a client-controlled authorization assertion.

The existing is_swayphics_admin() predicate remains the first server-side gate. Operation-specific policies, especially for payment mutation, refunds/voids, consent, outbound marketing, project conversion and InnerMe execution, must be verified against production function/RLS definitions before the corresponding route is enabled.

## 3. Identity, Settings and administration

| Proposed route | Consumer / fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/identity | Dashboard shell and Settings identity. Read the signed-in Auth user plus only the matching admin_users profile fields required by the UI. | R0. The session actor already verifies active admin. Never trust a browser role. |
| GET /api/admin/settings/governance | Settings reads admin_settings_audit_log and admin_users for governance display. | R0. Fixed columns, bounded result count, no arbitrary table selection. |
| GET /api/admin/settings/workflow | Settings reads workflow_settings. | R0. Fixed singleton record. |
| PATCH /api/admin/settings/workflow | Settings updates workflow_settings, including the review_link setting. | R1 or R2 depending on the field; field-by-field permissions must be reviewed. |
| GET /api/admin/settings/invoice | Settings reads invoice_settings. | R0. Fixed singleton record. |
| PATCH /api/admin/settings/invoice | Settings updates invoice_settings. | R2 where payment provider or invoice behaviour changes; server-side validation and audit required. |
| GET /api/admin/settings/notification-preferences | Settings reads admin_notification_preferences for the authenticated admin. | R0. Scope by session user ID; never accept another user_id. |
| PUT /api/admin/settings/notification-preferences | Settings upserts admin_notification_preferences. | R1. Fixed preference schema; server supplies user_id. |
| GET /api/admin/settings/dashboard-preferences | Settings reads admin_dashboard_preferences for the authenticated admin. | R0. Scope by session user ID. |
| PUT /api/admin/settings/dashboard-preferences | Settings upserts admin_dashboard_preferences. | R1. Server supplies user_id and restricts fields to supported preferences. |
| GET /api/admin/settings/communication-templates | Settings lists communication_templates. | R0. Fixed result fields and bounded pagination. |
| PUT /api/admin/settings/communication-templates/:template_key | Settings upserts a known communication template. | R2. Allowlisted template keys and fields, revision/audit behaviour, and no unrestricted HTML/script payload. |
| GET /api/admin/settings/scorecard | Settings scorecard reads leads, quotes and invoices. | R0. Fixed date range semantics, columns and bounded records or a reviewed aggregate RPC. |
| GET /api/admin/automation/status | Calls get_swayphics_automation_status. | R0. Fixed RPC. |
| GET /api/admin/automation/runs | Calls get_swayphics_automation_run_history with a server-capped limit. | R0. Fixed RPC; limit is validated and capped. |
| POST /api/admin/automation/stale-leads/run | Calls process_swayphics_stale_leads. This can create pending follow-up records. | R2. Explicit confirmation, operation permission, audit and idempotency/retry semantics. It must not send email or WhatsApp as a side effect. |
| POST /api/admin/bookings/calendar-connection-check | Calls swayphics-bookings with the fixed action check-calendar-connection. This is a read-only connection diagnostic. | R0. Do not expose Google OAuth secrets or accept an arbitrary booking-function action. |
| POST /api/admin/security/password-reset | Calls Supabase Auth /auth/v1/recover for the currently verified admin email. | R2. No arbitrary email target; rate limit, anti-enumeration response and no password/token output. |
| POST /api/logout | Existing shared logout route. Revoke upstream session where possible, clear Durable Object state and expire cookie. | Required session control. Preserve one shared logout pathway. |

## 4. Financial operations and payment controls

Financial routes are R2 unless they are strictly read-only. The front-end's current confirmation prompts are UX only; the server must independently validate all amounts, resource relationships, workflow states and authorization.

### 4.1 Manual payments and bank transfers

| Proposed route | Fixed upstream mapping | Tier and contract |
|---|---|---|
| GET /api/admin/manual-payments/queue | admin-manual-payment Edge Function, fixed action list. | R0. The BFF prototype route is implemented and tested. The response is reduced to the invoice/payment-form fields and removes client email. |
| POST /api/admin/manual-payments | admin-manual-payment Edge Function, fixed action record. Source payload includes invoice_id, amount, method, reference, notes, payment_date and idempotency_key. | R2. The BFF prototype route is implemented and tested. It accepts only those seven fields, validates them, and preserves the caller's idempotency key. The Edge Function re-verifies JWT and is_swayphics_admin(); only that function calls the service-role-only payment RPC. The database transaction locks the request key and invoice, checks balance/eligibility, and creates payment plus receipt atomically. |
| GET /api/admin/bank-transfers/queue | bank-transfer Edge Function, fixed action list. | R0. Implemented/tested in the non-deployed BFF prototype. Returns only pending review rows, required invoice details and client business/contact name; strips client email and proof storage path. |
| GET /api/admin/bank-transfers/:submission_id/proof | bank-transfer Edge Function, fixed action proof. The Edge Function resolves proof_storage_path from the submission row and signs it in the fixed private bucket for 300 seconds. | R2 for proof disclosure. Implemented/tested in the prototype. The BFF accepts only a Supabase-origin HTTPS URL under the fixed proof bucket path and never accepts a caller-supplied storage path or URL. |
| POST /api/admin/bank-transfers/:submission_id/approve | bank-transfer Edge Function, fixed action approve with the submission ID from the route. | R2. Implemented/tested in the prototype. The Edge Function rechecks active admin; the service-role-only RPC locks the submission/invoice, checks current invoice balance/state and returns an idempotent duplicate result; receipt dispatch remains inside the Edge Function. No reviewer ID is accepted from the browser. |
| POST /api/admin/bank-transfers/:submission_id/reject | bank-transfer Edge Function, fixed action reject with the submission ID from the route and reason in the body. | R2. Implemented/tested in the prototype. The BFF accepts only a 1–1,000-character reason; the Edge Function/SQL rechecks reviewer and pending state. |



### Verified finance permission evidence

The first production backend permission audit is recorded in [docs/admin-bff-financial-permission-audit.md](admin-bff-financial-permission-audit.md). It confirms the function-level JWT/admin checks, service-role-only RPC boundaries, row-lock/idempotency behaviour, payment and receipt transaction semantics, RLS/table privilege constraints, test-only reconciliation transitions and owner-only destructive test-payment operations. No production setting was changed. Bank-transfer, receipt-delivery, reconciliation and owner-only BFF routes remain proposed.

### 4.2 Invoice settings, receipts and test-payment cleanup

| Proposed route | Fixed upstream mapping | Tier and contract |
|---|---|---|
| GET /api/admin/invoices/partial-payment | Fixed invoices select/ordering/limit with the columns used by Yoco invoice settings. | R0. Implemented/tested in the isolated BFF prototype. The BFF returns only issued ZAR invoices with a positive effective outstanding balance, filters out draft/cancelled/paid/zero-balance and non-ZAR rows, and bounds the source query to 200 rows. |
| PUT /api/admin/invoices/:invoice_id/partial-payment | admin_set_invoice_payment_settings with route-bound p_invoice_id, server-fixed p_online_payment_enabled=true and p_provider=paystack, plus the two supported fields p_partial_payment_enabled and p_deposit_amount. | R2. Implemented/tested. Browser body accepts only partial_payment_enabled and deposit_amount. The RPC is SECURITY DEFINER with empty search_path, grants authenticated/postgres, independently checks auth.uid()/is_swayphics_admin(), locks an eligible invoice, restricts partial payment to ZAR, and validates the positive deposit against the current outstanding balance. The function always enables online payment and fixes Paystack internally; neither choice is browser-controlled. |
| GET /api/admin/payment-receipts/queue | deliver-payment-receipt Edge Function, fixed action list. | R0. Implemented/tested in the isolated prototype. Returns receipt/payment/client delivery state but strips internal PDF storage paths and provider-only fields not required by the UI. |
| POST /api/admin/payment-receipts/:payment_id/send | deliver-payment-receipt Edge Function, fixed action send with payment_id from the route. | R2. Implemented/tested. The Edge Function checks paid status, receipt existence and void state, claims delivery through the service-role-only idempotency RPC, uses the receipt-specific Resend idempotency key and writes delivery attempts. The BFF preserves already-sent and processing-conflict responses; it never retries automatically or calls Resend/claim RPC directly. |
| Existing test-email button (no BFF route) | The current UI sends action test, but the source Edge Function supports only list and send and rejects unsupported actions. | Not exposed. Resolve the UI/Edge Function contract mismatch and define the fixed test recipient/content and server-side controls before implementing a test route. |
| GET /api/admin/yoco-test-payments/cleanup-candidates | admin_list_yoco_test_payment_cleanup_candidates. | R4 owner-only read. Implemented/tested in the isolated prototype. The BFF checks is_swayphics_owner() before the RPC and returns only a minimal projection of the verified Yoco test candidates. The database function independently checks owner access and filters to paid Yoco TEST payments with a matching succeeded attempt, signature-verified processed success webhook, receipt, no refund/reconciliation/bank-transfer evidence. |
| GET /api/admin/manual-test-eft/void-status | admin_get_manual_test_eft_void_status. | R4 owner-only read. Implemented/tested. The BFF checks owner access and accepts the result only if it matches the one fixed R700 payment, invoice, receipt and approved submission. |
| POST /api/admin/manual-test-eft/void | admin_void_manual_test_eft. | R4. Implemented/tested. The BFF accepts only confirmation/reason, supplies the fixed payment ID and exact confirmation server-side, and verifies the fixed invoice/receipt/submission and R700 result. The RPC independently checks owner access, hard-codes all linked records, requires 10–500-character reason and exact phrase, blocks refund/reconciliation/provider-attempt/statement-match evidence, and writes an immutable audit snapshot before the void state transition. |
| POST /api/admin/yoco-test-payments/:payment_id/cleanup | admin_cleanup_yoco_test_payment. | R4 destructive operation. Implemented/tested. The BFF derives the payment ID from the path, requires the exact payment-bound confirmation and 10–500-character reason, re-checks the owner-only eligible candidate list immediately before cleanup, then calls the fixed RPC. The RPC independently revalidates Yoco TEST attempt/webhook evidence, exact amount/currency/invoice/client relationships and absence of refund/reconciliation/bank-transfer evidence; it writes an immutable audit snapshot and retains provider attempt/webhook evidence. Never generalise this into a payment-delete route. |

### 4.3 Payment reconciliation

| Proposed route | Fixed upstream mapping | Tier and contract |
|---|---|---|
| GET /api/admin/payment-reconciliation/overview | reconcile-payment Edge Function with the fixed { limit: 100 } body. | R0. Implemented/tested in the isolated BFF prototype. The BFF verifies environment=test and mode=read_only_manual_reconciliation and returns only the bounded read model. |
| GET /api/admin/payment-reconciliation/cases/:case_id/history | reconcile-payment with route-bound history_case_id and bounded evidence_offset/action_offset query values. | R0. Implemented/tested. Offsets are whole numbers from 0 to 100000; unknown/duplicate query keys are rejected. The Edge Function confirms the case is in the current Yoco test queue. |
| POST /api/admin/payment-reconciliation/cases/:case_id/evidence | admin_add_payment_reconciliation_evidence with p_reconciliation_id, p_evidence_type, p_note and p_reference. | R2. Implemented/tested in the isolated prototype. The BFF accepts only six evidence categories, a 1–2,000-character note and an optional 1–240-character reference. It forwards the administrator user JWT; the SECURITY DEFINER RPC rechecks auth.uid()/is_swayphics_admin(), locks the case row, requires an open Yoco test case, advances updated_at, appends the evidence and creates an actor-attributed action-history row. The database function does not accept an idempotency key; on an uncertain write result the operator must refresh history before retrying. |
| POST /api/admin/payment-reconciliation/cases/:case_id/status | admin_set_payment_reconciliation_status_v2 with new status, reason, outcome, optional related payment/refund IDs and expected updated_at. | R2. Implemented/tested. The BFF validates the status/outcome/body allowlist and requires expected_updated_at. The RPC rechecks active admin, locks the case, validates the Yoco test financial anchor and transition graph, checks related payment/refund ownership, and records the actor/action. SQLSTATE 40001 is returned as HTTP 409. |

### 4.4 Bank statement import and review

| Proposed route | Fixed upstream mapping | Tier and contract |
|---|---|---|
| GET /api/admin/bank-statements/imports | Fixed select of bank_statement_imports, ordered by imported_at and limited to 50. | R4 owner-only. Implemented/tested in the isolated prototype. The BFF checks is_swayphics_owner() for every request before any table read; authenticated RLS independently scopes the rows to the owner. |
| GET /api/admin/bank-statements/imports/:import_id | Fixed import-header select plus paged bank_statement_lines scoped to the route import UUID. | R4 owner-only. Implemented/tested. Page size is 100 (the query fetches 101 rows to determine has_more); offsets are bounded to 0–10000. |
| GET /api/admin/bank-statements/imports/:import_id/review-pool | Fixed reads of paid, non-provider EFT ZAR payments, posted ZAR budget_entries, and already matched statement-line references for the import's period plus/minus seven days. | R4 owner-only. Implemented/tested. Date ranges, fields and limits are server-selected; browser cannot supply query/filter expressions. |
| POST /api/admin/bank-statements/imports | import_bank_statement with account_label, source_file_name, source_file_sha256, period_start, period_end and validated p_rows. | R4 owner-only. Implemented/tested. The SQL SECURITY INVOKER RPC independently checks is_swayphics_owner(), and RLS/grants remain in force. BFF enforces 1–10000 rows, unique row numbers, valid dates, non-zero numeric(12,2) amounts, 500-character descriptions, SHA-256 fingerprints, and a 240-character bank-reference limit. Only this exact POST route has a 12 MiB streaming body cap; every other BFF request retains the normal 16 KiB cap. The RPC inserts the import and lines atomically and rejects duplicate account/file hashes. |
| POST /api/admin/bank-statements/lines/:line_id/review | review_bank_statement_line with a fixed decision and source/ignore fields. | R4 owner-only. Implemented/tested. The SQL SECURITY INVOKER RPC rechecks the owner predicate, locks an unmatched line, permits only payment/budget_entry matches or a reasoned ignore, and prevents a source being matched more than once. |

### 4.5 Budget receipts and private storage

The budget-receipt owner boundary and Storage integrity findings are recorded in [docs/admin-bff-budget-receipts-permission-audit.md](admin-bff-budget-receipts-permission-audit.md). Upload and delete remain unimplemented until the binary transport and partial-failure semantics have their own tests.

| Proposed route | Fixed upstream mapping | Tier and contract |
|---|---|---|
| GET /api/admin/budget/expenses-and-receipts | Read budget_entries and budget_entry_receipts using fixed columns and bounded 201/1001 sentinel queries. | Implemented/tested in the isolated prototype. Requires both the server-side is_swayphics_owner() check and user-JWT RLS; returns only the latest 200 expenses and linked receipt metadata, with no storage_path field. |
| GET /api/admin/budget/receipts/:receipt_id/download | Resolve the object path from the fixed receipt metadata row and linked expense, verify the expense-folder prefix, then sign only in the fixed private bucket for 120 seconds. | Implemented/tested in the isolated prototype. Owner-only. The route accepts only the receipt UUID; no browser path or URL is accepted, and the returned URL is checked against the configured Supabase origin/bucket. |
| POST /api/admin/budget/receipts/upload | Upload to the fixed receipt bucket and create budget_entry_receipts metadata. | Proposed only. R4 owner-only. BFF must generate the object path, bind it to a posted expense, enforce a 10 MiB streaming/MIME cap and implement durable/idempotent cleanup for the object-plus-metadata two-step write. |
| DELETE /api/admin/budget/receipts/:receipt_id | Resolve the path from budget_entry_receipts, delete only that fixed-bucket object, then remove metadata with verified ordering/compensation. | Proposed only. R4 owner-only destructive operation. Treat object-missing as an idempotent retry case, retain a recoverable metadata state on partial failure, and preserve audit evidence. |

## 5. Proposals, commercial handoff and onboarding assets

| Proposed route | Consumer / fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/proposals/review-board | Fixed reads of quotes, quote_review_responses and quote_review_links. | R0. Implemented/tested in the isolated prototype. Quote limit 100; responses/links 200; no caller filters; excludes quote_review_links.token_hash and returns the latest response/link state per quote. |
| POST /api/admin/proposals/:quote_id/issue-review-link | admin_issue_swayphics_quote_review with p_quote_id. | R2. Proposed only. Verify current approved proposal version, quote eligibility, lead/client linkage, consent and review-link replacement semantics; preserve the RPC's row lock and audit. |
| POST /api/admin/proposal-review-links/:review_link_id/revoke | admin_revoke_swayphics_quote_review with p_review_link_id and fixed validated reason. | R2. Proposed only. Preserve the row lock, refusal after a recorded response, audit and quote-state transition. |
| POST /api/admin/proposals/:quote_id/send-for-review | Orchestrates review-link issuance and send-email with the fixed proposal-review email template. If sending fails or is ambiguous, follow the current revoke/reconciliation procedure. | R2 external communication. Proposed only. Do not accept an arbitrary recipient, template or function path. Resolve recipient from the quote/client record and preserve the existing proposal workflow. |
| GET /api/admin/sales-handoff | Fixed reads of quotes, swayphics_project_agreements and client_projects. | R0. Implemented/tested in the isolated prototype. Quote/agreements/projects limited to 100 each, relationship-checked, 2 MiB cap. Includes accepted agreement snapshots because the current admin UI displays them; normalizes Terms URL to canonical Swayphics Terms page. |
| GET /api/admin/quotes/:quote_id/items | quote_items scoped to the specified quote. | R0. Implemented/tested. Route-bound quote UUID, fixed five-column projection, position ordering, 100-row cap and 512 KiB response ceiling. |
| POST /api/admin/quotes/:quote_id/convert-to-client | admin_convert_accepted_quote_to_client with p_quote_id. | R2. Verify accepted quote status and prevent duplicate client creation. |
| POST /api/admin/quotes/:quote_id/create-project | admin_create_project_from_accepted_quote with p_quote_id, validated project name/service/description/due date and supported assignee semantics. | R2. Validate quote acceptance, project scope, due date and assignee. |
| GET /api/admin/client-onboarding/assets | admin-client-onboarding-assets Edge Function with a fixed maximum list size and optional validated client_id. | R2 disclosure. Confirm caller is permitted to access that client. |
| GET /api/admin/client-onboarding/assets/:asset_id/download | Resolve asset identity through the fixed onboarding-assets function, then issue/return only an approved short-lived signed URL. | R2 disclosure. Validate storage origin, bucket, object path and client ownership; never pass an arbitrary signed URL through. |


The production RLS/ACL, schema and write-RPC review is recorded in `docs/admin-bff-commercial-read-permission-audit.md`. Proposal and sales-handoff read routes are isolated prototype endpoints; the existing UI modules are not migrated. The four commercial write RPCs remain separate R2 actions.

## 6. CRM, tender prospects and email consent

### 6.1 Tender & Corporate Groups

The current module reads three fixed collections: lead_campaigns, lead_campaign_prospects and lead_campaign_tender_evidence. It also reads and writes leads when promoting a qualified prospect. The isolated BFF currently supports the fixed read-only route only; it must not retain the module's generic /rest/v1/ + path helper. The production permissions/constraint review is recorded in docs/admin-bff-tender-corporate-groups-permission-audit.md.

| Proposed route | Fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/tender-corporate-groups | Read the fixed tender-corporate-groups-2026 campaign, an explicit bounded prospect projection and linked tender evidence. | R0. Implemented/tested in the isolated BFF prototype. Rejects all caller query parameters, caps at 250 prospects/1,000 evidence rows and 2 MiB, validates campaign/evidence linkage and excludes raw snapshot, consent-evidence and DNC-reason columns. |
| PATCH /api/admin/tender-prospects/:prospect_id/workflow | Update qualification_status and stage on lead_campaign_prospects. | R2. Proposed only, not exposed. Current production schema has active-admin RLS but no trigger/RPC enforcing one-way DNC or consent-gated marketing-stage transitions. The BFF must not mirror the UI-only rules as if they were an authoritative DB state machine. |
| POST /api/admin/tender-prospects/:prospect_id/consent-request-record | Record email_consent_status=requested, timestamp, channel, evidence and consent-requested stage after a verified permission-request email was actually sent. | R2. Proposed only, not exposed. Current UI writes these values directly after a client-side send callback; no campaign-specific server claim/delivery/audit operation exists. |
| POST /api/admin/tender-prospects/:prospect_id/consent-grant-record | Record affirmative grant evidence, response channel/name/designation and granted timestamp. | R2. Proposed only, not exposed. Campaign prospect consent has no RPC, row-lock state machine or responder-identity audit table comparable to the Standard Lead flow. |
| POST /api/admin/tender-prospects/:prospect_id/do-not-contact | Set do_not_contact, reason, revoked consent state and terminal do_not_contact stage. | R2. Proposed only, not exposed. The current CHECK constraint requires stage=do_not_contact while the flag is true but does not make the flag one-way; no trigger/RPC prevents an authenticated admin from clearing both. |
| POST /api/admin/tender-prospects/:prospect_id/promote-to-crm | Search leads by normalized email/business match; create a new uncontacted lead only when no match exists; link lead_id back to the prospect. | R2. Proposed only, not exposed. Current UI performs a read-check, a lead INSERT and a separate prospect UPDATE; there is no atomic dedupe/create/link RPC or idempotency key. Do not risk duplicate leads or partial linkage. |

### 6.2 Standard lead email consent and outbound email

The standard lead consent module reads leads where email_consent_required=true and records grant/decline/revoke through record_swayphics_lead_email_consent.

| Proposed route | Fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/leads/email-consent | Read the bounded set of consent-required leads with the fixed contact/consent fields, order and 100-row limit. | R0. Implemented/tested in the isolated BFF prototype. Only the fields required by the current UI are returned; stored consent evidence/responder details are not exposed. |
| POST /api/admin/leads/:lead_id/email-consent | record_swayphics_lead_email_consent with route-bound p_lead_id, p_decision, p_response_name, p_response_role and p_evidence. Decisions are limited to grant, decline and revoke. | R2. Implemented/tested. The BFF accepts only four business fields, checks evidence and responder bounds, and forwards the session user JWT. The SECURITY DEFINER RPC independently checks auth.uid()/is_swayphics_admin(), locks the lead, enforces requested/granted state transitions and appends actor-attributed event history. No actor ID or idempotency key is accepted; ambiguous results require a queue/history refresh before retry. |
| POST /api/admin/leads/:lead_id/send-permission-request | send-email with the fixed one-time permission-request template. | R2. Proposed only; not exposed by the BFF. Any future send handler must retain the Edge Function's atomic sending claim, exact required consent wording, saved-contact resolution and delivery reconciliation. |
| POST /api/admin/leads/:lead_id/send-marketing-email | send-email with a fixed approved marketing/proposal template selection. | R2. Proposed only; not exposed by the BFF. A future send operation must server-verify recorded consent at send time and must not become a generic recipient/subject/body proxy. |
| POST /api/admin/tender-prospects/:prospect_id/send-permission-request | Campaign-specific fixed mail operation to the prospect's verified business email. | Not implemented. The current send-email consent-action path requires a Standard Lead record and does not verify the campaign prospect's consent/DNC state or claim delivery; do not expose it as a campaign send route. |
| POST /api/admin/proposals/:quote_id/send-for-review | Defined in section 5; proposal delivery uses the same fixed send-email integration but its own business action and template. | R2. Proposal email is not a general-purpose mail proxy. |

The current browser composer checks some consent state before opening and updates local UI after sending. The BFF implements consent recording only; the existing Standard Lead UI and email composer are not migrated. Production permission details and the fixed route boundaries are recorded in docs/admin-bff-crm-consent-permission-audit.md. The BFF must not accept arbitrary recipient, sender, subject/body HTML, campaign identity or Edge Function path. User-authored content, where the workflow genuinely supports it, must be limited to a defined schema and escaped/sanitized by the downstream mail service. There is no do_not_contact column on Standard Leads in the verified production schema; the campaign prospect DNC flag is a separate workflow.

## 7. InnerMe operations and governance

InnerMe operations have a wider and more consequential action surface than ordinary dashboard reads. Read routes may use R0. Evidence capture and review use R2. Any intervention or controlled action uses R3 and must preserve all existing safety gates.

### 7.1 Health, autonomy, provider usage and predictive intelligence

| Proposed route | Fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/innerme/workspace-health | swayphics-ai with the fixed action innerme_workspace_read_health. | R0. Fixed read-only action. |
| GET /api/admin/innerme/autonomy/status | innerme-autonomy Edge Function with the fixed action status. | R0. Status only; this route does not authorize or execute autonomous actions. |
| GET /api/admin/innerme/provider-usage | get_innerme_provider_health_summary RPC. | R0. |
| POST /api/admin/innerme/predictive-intelligence/refresh | refresh_innerme_predictive_business_intelligence RPC. | R2. Treat as a bounded analysis job; add request de-duplication and audit. |
| GET /api/admin/innerme/predictive-intelligence/forecasts | Read innerme_predictive_forecasts with fixed fields and limits. | R0. |

### 7.2 Operational incidents and interventions

The incident workspace reads innerme_operational_incidents, innerme_incident_intelligence, innerme_incident_root_analysis, innerme_incident_hypothesis_tests, innerme_incident_counterfactuals, innerme_incident_intervention_selection, innerme_incident_intervention_executions, innerme_intervention_outcomes, innerme_incident_intervention_options, innerme_incident_dependencies, innerme_operational_incident_events, innerme_agent_coordination_runs, innerme_agent_coordination_assignments, innerme_agent_coordination_handoffs and innerme_agents.

| Proposed route | Fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/innerme/incidents | Fixed, paged reads of the incident workspace collections above. | R0. Every child query is scoped to the requested incident/run; no unrestricted table/column selection. |
| POST /api/admin/innerme/incidents/generate | generate_innerme_operational_incidents RPC. | R2. Bounded generation job; validate allowed parameters and de-duplicate. |
| POST /api/admin/innerme/incidents/run-intelligence | run_innerme_incident_intelligence RPC. | R2. Analysis/refresh only; it must not itself execute an intervention. |
| POST /api/admin/innerme/incidents/:incident_id/refresh-intelligence | refresh_innerme_incident_intelligence RPC. | R2. Fixed incident scope. |
| POST /api/admin/innerme/incidents/:incident_id/review | review_innerme_operational_incident with p_incident_id and a fixed status enum. | R2. Validate transition graph and audit. |
| POST /api/admin/innerme/incidents/:incident_id/refresh-analysis | Fixed refresh RPCs for root analysis, hypothesis tests, counterfactuals and intervention selection. | R2. Use separate server-selected operations; never accept an arbitrary RPC name. |
| POST /api/admin/innerme/interventions/:execution_id/prepare | prepare_innerme_intervention_execution with a selected option/selection ID. | R3. Validate incident/selection relationship and existing policy conditions. |
| POST /api/admin/innerme/interventions/:execution_id/review | review_innerme_intervention_execution with a fixed decision enum. | R3. Human review only; approval does not itself execute the intervention. |
| POST /api/admin/innerme/interventions/:execution_id/execute | innerme-interventions Edge Function with a server-fixed execute action and execution ID. | R3. Require prior server-recorded approval, successful policy/safety gates, explicit confirmation, idempotency and outcome tracking. |
| POST /api/admin/innerme/interventions/:execution_id/verify | innerme-interventions Edge Function with a server-fixed verify action. | R3. Verification only; do not mutate execution approval. |
| POST /api/admin/innerme/incidents/:incident_id/propose-learning | propose_innerme_intervention_learning_candidate RPC. | R2. Creates a candidate only; does not apply it. |

Other incident refresh operations in the current UI are fixed RPCs: refresh_innerme_agent_coordination, refresh_innerme_incident_intervention_selection, refresh_innerme_incident_counterfactuals, refresh_innerme_incident_hypothesis_tests and refresh_innerme_incident_root_analysis. Expose these only through fixed named operations under the incident workspace route family.

### 7.3 Trust calibration

| Proposed route | Fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/innerme/trust-calibration | Read innerme_agents, innerme_agent_trust_evidence and innerme_trust_calibration_reviews using fixed columns and limits. | R0. |
| POST /api/admin/innerme/trust-evidence | record_innerme_agent_trust_evidence. | R2. Validate source, evidence type and target agent; actor metadata is server-derived. |
| POST /api/admin/innerme/trust-evidence/:evidence_id/review | review_innerme_agent_trust_evidence with fixed review decision and evidence ID. | R2. Review is auditable and cannot directly grant execution permission. |
| POST /api/admin/innerme/trust-calibration/refresh | refresh_innerme_agent_trust_calibration. | R2. Calculation only. |
| POST /api/admin/innerme/trust-calibration/:review_id/review | review_innerme_trust_calibration; approval may trigger run_innerme_incident_intelligence as a separate fixed server-side step. | R3. The source UI explicitly states that trust-stage approval changes the recorded stage only, not registered permissions or execution authority. Preserve that separation. |

### 7.4 Knowledge, decisions, execution plans and learning

The InnerMe knowledge workspace is a multi-capability module. Its data reads include innerme_knowledge, innerme_knowledge_sources, innerme_knowledge_gaps, innerme_knowledge_acquisition_tasks, innerme_decision_candidates, innerme_decisions, innerme_execution_plans, innerme_execution_steps, innerme_execution_step_events, innerme_action_proposals, innerme_action_policy_reviews, innerme_strategic_reviews, innerme_strategic_recommendations, innerme_outcomes, innerme_outcome_observations, innerme_experiments, innerme_experiment_observations, innerme_learning_candidates, innerme_evaluation_runs, innerme_evaluation_cases, innerme_evaluation_results, innerme_judge_calibration_runs and innerme_judge_calibration_results.

The named action routes are:

| Proposed route | Fixed upstream operation | Tier and contract |
|---|---|---|
| GET /api/admin/innerme/knowledge-workspace | Fixed reads of knowledge, sources, gaps, acquisition tasks and verification status. | R0. |
| POST /api/admin/innerme/knowledge/analyze | analyze_innerme_knowledge RPC. | R2. Analysis only. |
| POST /api/admin/innerme/knowledge/verify | verify_innerme_knowledge RPC. | R2. Require evidence/source and verification method. |
| POST /api/admin/innerme/knowledge/embed | swayphics-ai fixed action embed_knowledge. | R2. Validate a bounded list of knowledge IDs; no arbitrary action. |
| POST /api/admin/innerme/knowledge/search | swayphics-ai fixed action search_knowledge. | R0/R2 read depending on provider cost and side effects; bound query length and result count. |
| POST /api/admin/innerme/knowledge/gaps/generate | swayphics-ai fixed action generate_knowledge_gap_candidates. | R2. Analysis only; generated candidates remain unpublished. |
| POST /api/admin/innerme/knowledge/drafts/generate | swayphics-ai fixed action generate_knowledge_draft with validated acquisition_task_id and source_excerpt. | R2. Draft only; no publication. |
| POST /api/admin/innerme/knowledge/sources/:source_id/verify | verify_innerme_acquisition_source RPC. | R2. Validate source/task relationship and evidence. |
| POST /api/admin/innerme/knowledge/drafts/:knowledge_id/publish | publish_innerme_knowledge_draft RPC with knowledge and acquisition-task IDs. | R3. Require verified source, valid draft status and server-side publication eligibility. |
| POST /api/admin/innerme/knowledge/gaps/:gap_id/review | review_innerme_knowledge_gap with a fixed decision enum. | R2. |
| POST /api/admin/innerme/decisions/intelligence | swayphics-ai fixed action decision_intelligence. | R2. Generate candidates only. |
| POST /api/admin/innerme/decision-candidates/:candidate_id/review | review_innerme_decision_candidate with a fixed decision. | R2/R3 according to the decision transition; the route must not approve an execution plan. |
| POST /api/admin/innerme/execution-plans/generate | swayphics-ai fixed action generate_execution_plan with a decision ID. | R2. Produces a draft plan only. |
| POST /api/admin/innerme/execution-plans/:plan_id/review | review_innerme_execution_plan with a fixed decision. | R3. Approval is separate from action execution. |
| POST /api/admin/innerme/execution-plans/:plan_id/prepare-actions | swayphics-ai fixed action propose_execution_actions with a plan ID. | R3. Creates proposals; does not approve or execute them. |
| POST /api/admin/innerme/execution-steps/:step_id/transition | transition_innerme_execution_step with fixed transition enum, note, checkpoint and completion evidence fields. | R3. Server validates dependencies and current plan state. |
| POST /api/admin/innerme/action-proposals/:proposal_id/evaluate | evaluate_innerme_action_policy with proposal ID. | R3. Safety evaluation only. |
| POST /api/admin/innerme/action-proposals/:proposal_id/review | review_innerme_action_proposal with proposal ID and fixed approve/reject decision. | R3. Human approval is recorded separately. |
| POST /api/admin/innerme/action-proposals/:proposal_id/execute | swayphics-ai fixed action execute_innerme_action with proposal ID. | R3. Require a current policy result of ready, recorded approval, explicit confirmation and one-time/idempotent execution. Never accept a raw execution payload from the browser. |
| POST /api/admin/innerme/strategic-intelligence/generate | swayphics-ai fixed action generate_strategic_intelligence. | R2. Creates a review, not a decision or execution. |
| POST /api/admin/innerme/strategic-reviews/:review_id/review | review_innerme_strategic_review. | R2. |
| POST /api/admin/innerme/strategic-recommendations/:recommendation_id/review | review_innerme_strategic_recommendation. | R2. |
| POST /api/admin/innerme/strategic-recommendations/:recommendation_id/promote | promote_innerme_strategic_recommendation. | R3. Validate review state and promotion preconditions. |
| POST /api/admin/innerme/learning-candidates/generate | swayphics-ai fixed action generate_closed_loop_learning_candidate. | R2. Candidate generation only. |
| POST /api/admin/innerme/learning-candidates/:candidate_id/review | mark_innerme_learning_candidate_reviewed. | R2. Fixed decision enum and audit. |
| POST /api/admin/innerme/learning-candidates/:candidate_id/apply | apply_innerme_learning_candidate. | R3. Validate verification and regression prerequisites; application is not equivalent to review. |
| GET /api/admin/innerme/outcomes-and-experiments | Fixed reads of outcomes, observations, experiments and experiment observations. | R0. |
| POST /api/admin/innerme/outcomes/prepare-review | prepare_innerme_outcome_review with plan ID. | R2. |
| POST /api/admin/innerme/outcomes/:outcome_id/measure | measure_innerme_outcome. | R2. Measurement only. |
| POST /api/admin/innerme/outcomes/:outcome_id/review | review_innerme_outcome with fixed status, attribution and summary. | R3. Preserve evidence and verification requirements. |
| POST /api/admin/innerme/experiments/:experiment_id/review | review_innerme_experiment. | R2/R3 according to the transition; validate status/result/learning fields and preserve the review trail. |
| POST /api/admin/innerme/evaluations/benchmark | swayphics-ai fixed action run_innerme_benchmark. | R2. Bounded benchmark execution and cost controls. |
| POST /api/admin/innerme/evaluations/judge-calibration | swayphics-ai fixed action run_innerme_judge_calibration. | R2. Bounded calibration job and audit. |

The source UI deliberately separates plan approval, action policy evaluation, action approval and action execution. Those must remain four separate server-validated transitions. The BFF must not accept arbitrary action_type, proposal payload, provider action or generated instruction and forward it to an Edge Function.

## 8. BOF-specific limits

The current production schema has been verified for business_assessments, its rate-limit table and website_enquiries.assessment_id. The existing BFF endpoints for assessment list/detail, linked enquiry and CRM conversion remain the only BOF operations in the prototype.

The branch's assessment UI also contains draft manual-evidence, evidence-withdrawal, retention-hold and privacy-request workflows. Those tables/functions are not deployed in the verified production schema and require separate owner/privacy approval. No route is approved for:

- manual evidence create/update/withdrawal,
- evidence retention holds/releases/events,
- privacy request intake/identity verification/status changes,
- data-subject access, correction, deletion or restriction handling.

Do not expose those client calls through the BFF until the production schema, RLS, retention/legal basis, notices, owner approval and a tested audit workflow are in place.

## 9. Implementation order and acceptance criteria

The source audit identifies operation families; it does not certify the backend permissions of every referenced production RPC or Edge Function. Implement in small vertical slices and complete the permission review before enabling each slice.

1. **Contract infrastructure:** common request/response schemas, named endpoint registry, identity metadata route and safe error handling. No generic PostgREST/RPC/Edge Function proxy.
2. **Financial vertical:** manual payments, bank transfers, invoices, receipts, reconciliation and statement imports. Confirm the exact underlying function/RPC authorization, test/live separation, audit semantics, idempotency and transition rules.
3. **CRM and communications:** tender prospects, lead email consent, outbound permission requests, marketing emails and proposal delivery. Verify consent and DNC state on the server at send time.
4. **Commercial and client workspaces:** quote review, accepted-quote conversion, project creation and onboarding asset access.
5. **Settings:** preferences, templates, governance reads, automation and booking diagnostics. Separate read-only checks from actions that create records.
6. **InnerMe read-only and governance:** read models first, then evidence/review/recalculation actions, then controlled action flows only after policy RPC/function authorization has been verified.
7. **Shared-shell migration:** only after all token consumers have a complete supported route or an approved non-credential alternative. Login, dashboard bootstrap, logout, all modules and BOF must switch together; no mixed localStorage/BFF session.
8. **Hosted staging and release:** synthetic data, active admin/non-admin/revoked-admin tests, per-operation authorization tests, RLS, duplicate/retry tests, upload boundaries, browser regressions, audit review, rollback and monitoring. Hosted Cloudflare Preview requires separate explicit approval.

Each implemented endpoint must have:
- an exact route/method/body/query schema and fixed upstream mapping;
- a read/write classification and authoritative permission source;
- user-JWT/RLS behaviour verified in staging;
- allow/deny tests for unauthenticated, non-admin, revoked-admin and insufficient-capability cases;
- schema/enum/ownership/size validation tests;
- audit, idempotency and concurrency tests appropriate to the action;
- a regression test for the consuming dashboard workflow.

**Completion condition:** every token-consuming module in the consumer inventory has a named, reviewed and tested BFF contract; no browser module sends a Supabase bearer token; no arbitrary upstream proxy exists; and all workflows remain functionally available. Until that condition is met, the BFF prototype stays disabled in production.


## 10. Source-consumer coverage map

This contract covers the 20 existing admin token-consuming modules identified by the source inventory. The BOF assessment workspace is an additional PR #505 consumer and is included separately.

| Existing consumer | Contract section |
|---|---|
| admin-dashboard/innerme-workspace-health.js | 7.1 |
| admin-dashboard/admin-manual-payments.js | 4.1 |
| admin-dashboard/bank-transfer-review.js | 4.1 |
| admin-dashboard/yoco-invoice-settings.js | 4.2 |
| admin-dashboard/payment-receipts.js | 4.2 |
| admin-dashboard/yoco-reconciliation.js | 4.3 |
| admin-dashboard/bank-reconciliation-import.js | 4.4 |
| admin-dashboard/innerme-autonomy.js | 7.1 |
| admin-dashboard/innerme-provider-usage.js | 7.1 |
| admin-dashboard/proposal-delivery.js | 5 and 6.2 |
| admin-dashboard/innerme-incidents.js | 7.2 |
| admin-dashboard/proposal-sales-handoff.js | 5 |
| admin-dashboard/admin-onboarding-assets.js | 5 |
| admin-dashboard/admin-budget-receipts.js | 4.5 |
| admin-dashboard/tender-corporate-groups.js | 6.1 |
| admin-dashboard/innerme-trust-calibration.js | 7.3 |
| admin-dashboard/standard-lead-email-consent.js | 6.2 |
| admin-dashboard/innerme-predictive-intelligence.js | 7.1 |
| admin-dashboard/innerme-knowledge-intelligence.js | 7.4 |
| admin-dashboard/admin-settings-expanded.js | 3 |

Additional shared-shell surfaces: admin/index.html and admin-dashboard/index.html. Additional release-branch consumer: admin-dashboard/business-assessments.js, covered by section 8 and the existing /api/bof/* contracts.

This is a source-level coverage assertion, not proof that every runtime request has been discovered. Dynamic modules, future scripts and newly added actions must be re-inventoried before the shared login migration.
