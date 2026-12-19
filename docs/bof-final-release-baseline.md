# BOF Final Release Baseline

Status: execution baseline; not a production-release approval.
Date established: 18 December 2026.

## Product placement — fixed decision

Business Opportunity Finder (BOF) is a product of the main Swayphics website. It is not part of Swayphics Insights.

- Public route: `/business-opportunity-finder/`
- Homepage must provide a clear BOF entry point and navigation access.
- The BOF page must use the main Swayphics website identity and navigation.
- Do not add BOF to the Insights navigation, Insights content architecture, or Insights product positioning.

## Release objective

Release the existing BOF product with the smallest safe set of changes. Do not restart completed phases, redesign the assessment, or expand scope with automated scanning.

## Verified baseline

- PR #447 is draft, open and unmerged: https://github.com/NtandoSway7929/SWA/pull/447
- PR #447 contains 109 changed files, approximately 22,788 additions and 446 deletions.
- Its branch `poc/bof-phase4-mainline-reconciliation` is substantially diverged from `main` (GitHub compare reported 205 commits ahead and 469 behind). Do not merge this branch wholesale.
- PR #447 contains the standalone public BOF page at `business-opportunity-finder/index.html`, with associated CSS and JavaScript. These files are on the PR branch, not currently on `main`.
- The PR branch's `index.html` does not yet provide a BOF homepage entry point. Homepage integration is therefore an explicit release task.
- The original Phase 3 assessment and lead-conversion migrations and `submit-business-assessment` function were recorded as present in production in the read-only inventory documented by PR #447 on 14 December 2026. Re-check the live inventory immediately before release; do not infer current state from this historical snapshot.
- Phase 4 evidence/manual-review, retention and privacy migrations and `inspect-business-assessment` were recorded as absent from production in that same inventory. They are candidate changes only and must not be deployed before the release gates are met.
- Candidate database QA and local synthetic browser QA have passed as described in PR #447. They are not a substitute for hosted, signed-in staging verification.
- The CRM conversion implementation exists on the candidate branch, including duplicate-match review, existing-lead linking, new-lead creation and relationship-integrity controls. Hosted integration verification remains outstanding.
- The manual review path is provider-free. External inspection automation remains disabled. Do not enable TinyFish or another external inspection provider without the previously required signed restricted-processing agreement.
- The existing Phase 4 staging project was recorded as inactive and the organisation's Free plan as already using its two active project slots. Do not pause another project, upgrade a plan, create a paid resource or incur costs without explicit approval.
- The admin-session review identifies browser-readable Supabase tokens in localStorage and independent refresh paths. Resolve the release implications through an approved security plan and staging tests; do not silently waive this finding.

## Current release-branch progress (18 December 2026)

The clean release branch is PR #505: https://github.com/NtandoSway7929/SWA/pull/505

- The public BOF page, styles and scripts are on the clean branch; the homepage desktop/mobile navigation and Explore footer link to BOF.
- The public page now targets the active production Supabase project `sqifhribgsqfaxgtobsa`, not the inactive staging project `rmulofpvoxsezydqvfoq`. Its production submission function and base assessment table are present. The base assessment table currently contains zero records.
- The current production database contains only the base BOF assessment and rate-limit tables. Manual-evidence and privacy-request tables are not deployed. The production `inspect-business-assessment` function is not present.
- The core admin assessment workspace and its dashboard entry link have been added to PR #505. The workspace is intentionally limited to assessment viewing and CRM conversion; privacy-request administration and manual evidence review are explicitly withheld until their database workflows and approvals exist.
- The admin workspace still uses the existing browser-local Supabase token model. The security concern remains open and must be covered by the approved security plan; the BOF integration must not be treated as a security sign-off.
- A shared BFF migration architecture, initial token-consumer inventory, named route catalogue and read-only financial, Standard Lead consent and Tender permission audits are documented in `docs/admin-session-bff-architecture.md`, `docs/admin-session-consumer-inventory.md`, `docs/admin-session-bff-route-contracts.md`, `docs/admin-bff-financial-permission-audit.md`, `docs/admin-bff-crm-consent-permission-audit.md` and `docs/admin-bff-tender-corporate-groups-permission-audit.md`. PR #505 now contains a tested, non-deployed BFF prototype with same-origin API routes, an opaque HttpOnly cookie, encrypted per-session Durable Object storage, versioned AES-GCM envelopes, a multi-key encryption keyring with lazy rewrapping and named routes for manual payment, bank transfer, receipt delivery, invoice partial-payment, Yoco reconciliation read/write, owner-only R4 test-payment maintenance, owner-only bank-statement import/review, Standard Lead consent queue/response recording, read-only Tender & Corporate Groups campaign/prospect/evidence retrieval and BOF operations. The live Worker has not been deployed with these routes/bindings, no keyring secret or Cloudflare resource has been provisioned, and the existing production login/dashboard still use the old localStorage token model.
- GitHub Actions run [#50312141459](https://github.com/NtandoSway7929/SWA/actions/runs/50312141459) completed successfully on prototype head `88b89a9b882941222bd64a8ce2575e838d93276c`: all **73 site-validation workflow steps** passed, including admin routing (10/10), mocked Node BFF authentication/session tests (90/90), route-contract tests (21/21), and local Workerd/Miniflare Durable Object runtime tests (16/16). Commercial read coverage verifies fixed quote/review/agreement/project projections and linkage, quote-item path scoping and private review-link hash exclusion. The run also covers BOF integration, homepage contrast, inline JavaScript and CSP inventory across 53 production HTML pages (119 inline style attributes). The branch is 0 commits behind main. This is CI/source/runtime evidence, not hosted Cloudflare verification; hosted preview remains outstanding.

## Classification of PR #447 content

### KEEP — subject to transplanting onto current main and re-running checks

- Public assessment implementation:
  - `business-opportunity-finder/index.html`
  - `business-opportunity-finder/business-opportunity-finder.css`
  - `business-opportunity-finder/business-opportunity-finder.js`
- BOF admin workspace:
  - `admin-dashboard/business-assessments.html`
  - `admin-dashboard/business-assessments.css`
  - `admin-dashboard/business-assessments.js`
  - `admin-dashboard/business-assessments-nav.js`
- Required BOF submission, rules, evidence and manual-review functions/migrations, including the later integrity, consent, retention and privacy hardening migrations.
- Required BOF database tests, browser tests, security tests and CI workflows.
- BOF-specific privacy disclosures and reviewer operating procedure, after owner/privacy review.
- Only the minimal shared-admin integration required to expose BOF in the existing admin workspace. Preserve newer mainline admin workflows and consent logic; do not transplant whole shared dashboard files blindly.

### FIX — release work still required

1. Rebase/reconstruct the BOF release as a small integration branch from current `main`; do not merge the 205-commit/109-file PR branch wholesale.
2. Add a prominent BOF entry point to the main Swayphics homepage and the appropriate main-site navigation. Keep BOF out of Insights.
3. Bring across the standalone public BOF page and verify its canonical route, assets, responsive layout, accessibility and main-site navigation.
4. Integrate the BOF admin workspace into current-main admin navigation without regressing existing dashboard functionality.
5. Reconcile Supabase migration history and function configuration against the live production project immediately before any deployment.
6. Establish isolated hosted staging without interrupting another active project or incurring unapproved costs.
7. Obtain owner/privacy approval for the actual manual-review notice, separate consent purposes, reviewer procedure, retention schedule, withdrawal/correction process and data-subject request handling.
8. Verify the real hosted `cf-connecting-ip` ingress and fail-closed rate-limiting behaviour in non-production.
9. Complete hosted signed-in tests with synthetic records and dedicated admin/non-admin identities.
10. Complete the approved admin-session security remediation or documented release decision, including refresh, CSRF/origin, authorization and RLS verification.
11. Verify CRM conversion end-to-end in staging: duplicate review, link existing lead, create new lead, repeat conversion, relationship integrity and assessment history.
12. Complete final diff review, CI, production migration/function deployment plan, smoke tests and rollback plan.

### EXCLUDE FROM THE FIRST RELEASE

- Phase 7 website scanner expansion.
- The open-source provider/private gateway proof of concept and its host-hardening infrastructure.
- Automated crawling, external search, social-platform inspection or other automated evidence collection.
- TinyFish or any external inspection provider until a signed restricted-processing agreement is in place and separately approved.
- Any unrelated dashboard refactor or broad security cleanup that is not a necessary release dependency. Track wider work separately; do not hide material security risks.

## Original phase status

| Original phase | Baseline status |
|---|---|
| Phase 1 — design specification | Complete; retain. |
| Phase 2 — public frontend | Built on candidate branch; transplant, homepage-integrate and verify on hosted staging. |
| Phase 3 — core backend | Original submission and lead-conversion backend recorded in production; re-verify live state before release. |
| Phase 4 — evidence inspection | Manual-review implementation exists on candidate branch; owner/privacy and hosted-staging gates outstanding. |
| Phase 5 — CRM integration | Implementation exists on candidate branch; hosted end-to-end verification outstanding. |
| Phase 6 — verification and rollout | Incomplete; required for launch. |
| Phase 7 — scanner expansion | Deferred; not a launch dependency. |

## Definition of done

BOF is complete only when all of the following are true:

- [ ] BOF is accessible from the main Swayphics homepage and main-site navigation, not Insights.
- [ ] The public assessment works on mobile and desktop.
- [ ] The report and recommendations render safely and accurately.
- [ ] Assessment submission, rate limiting and idempotency work in the verified hosted environment.
- [ ] The manual evidence-review flow is approved, consent-separated, auditable and operational.
- [ ] Privacy requests, withdrawal, correction and retention handling have approved procedures.
- [ ] The admin workspace is integrated with current mainline admin and access is restricted correctly.
- [ ] CRM duplicate review, lead linking/creation and repeat protection pass hosted tests.
- [ ] Required migrations and functions are deployed in the correct order with verified inventory and rollback plan.
- [ ] Security, privacy, staging and production release gates are signed off.
- [ ] Production smoke tests and monitoring pass.

## Change-control rules

- This document is a release baseline, not permission to deploy or merge.
- Do not change production schema, functions, authentication, DNS, billing, Supabase project status or active projects without explicit approval.
- Do not enable automated inspection or transmit real business data to external providers without the signed restricted-processing agreement.
- Do not reopen completed phases unless a reproducible defect or failed acceptance test demonstrates a need.
- Any proposed new feature must be classified as post-launch unless it blocks one of the definition-of-done criteria.


The BFF prototype now supports versioned session-encryption key IDs and planned key rotation in code. Previous keys remain decrypt-only during a transition; sessions are rewrapped under the active key on access. The tests cover keyring validation, previous-key decryption, rewrapping, premature retirement and AES-GCM key-ID authentication. Production key custody, sealed backup/restore, secret provisioning, emergency provider-session revocation and operational deletion remain release gates. No production keyring has been generated or deployed.


### Manual payment BFF prototype slice

PR #505 now includes fixed GET /api/admin/manual-payments/queue and POST /api/admin/manual-payments routes in the isolated BFF prototype. Both forward the session-held user JWT to the existing admin-manual-payment Edge Function; the BFF does not call the service-role-only database RPC. The record route validates the exact field set and retains the database idempotency key. Its UI has not yet migrated, and neither route is enabled in the deployed Worker. See docs/admin-bff-financial-permission-audit.md for the read-only production permission/RLS findings and the unimplemented financial route gates.


### Bank-transfer review BFF prototype slice

The isolated BFF prototype now includes GET /api/admin/bank-transfers/queue, GET /api/admin/bank-transfers/:submission_id/proof, POST /api/admin/bank-transfers/:submission_id/approve and POST /api/admin/bank-transfers/:submission_id/reject. All operations call only the fixed bank-transfer Edge Function actions with the server-held user JWT. The BFF strips client email/storage paths, validates the fixed proof bucket and signed URL origin/expiry, binds approval/rejection to the path submission ID and restricts rejection to a reason field. The private client-portal details/upload flows remain excluded. The existing dashboard UI has not been migrated and the BFF routes are not deployed.


### Payment receipt BFF prototype slice

The isolated prototype now includes GET /api/admin/payment-receipts/queue and POST /api/admin/payment-receipts/:payment_id/send. Both call the fixed deliver-payment-receipt Edge Function using the server-held user JWT. The queue removes internal PDF storage paths; send is bound to the path payment ID and leaves payment eligibility, void checks, service-role-only delivery claims, PDF generation, provider idempotency and delivery audit to the Edge Function. The BFF preserves already-sent and in-progress conflict responses and does not automatically retry.

The existing receipt UI also calls action test for its test-email button, but the current Edge Function source handles only list and send. No BFF test-email route is exposed until that existing UI/function mismatch is resolved in a separately reviewed change. The existing receipt UI remains on the localStorage token model; the new BFF routes are not deployed.


### Read-only Yoco reconciliation BFF prototype slice

The isolated BFF now includes GET /api/admin/payment-reconciliation/overview and GET /api/admin/payment-reconciliation/cases/:case_id/history. Both call the existing reconcile-payment Edge Function with the session-held user JWT. The overview uses a fixed limit of 100 and verifies the response declares environment=test and mode=read_only_manual_reconciliation. Case history binds the case UUID to the path and accepts only bounded evidence_offset/action_offset values. Unknown, repeated or oversized query parameters are rejected.

Evidence recording and case-status mutations are implemented as separate named BFF routes below. They use permission-checked database RPCs with audit, state-transition and optimistic-concurrency controls.


### Yoco reconciliation write BFF prototype slice

The isolated BFF now includes POST /api/admin/payment-reconciliation/cases/:case_id/evidence and POST /api/admin/payment-reconciliation/cases/:case_id/status. Both use fixed Supabase RPC paths and the administrator's server-held user JWT. Evidence is constrained to the database's six evidence categories and note/reference bounds. Status changes require a valid expected_updated_at value, a permitted status/outcome shape and same-case financial references when the financial-correction outcome is selected. The database functions independently verify auth.uid()/is_swayphics_admin(), lock the case, enforce Yoco test scope and state transitions, and write actor-attributed action history. Optimistic concurrency SQLSTATE 40001 maps to HTTP 409.

The existing yoco-reconciliation.js UI has not yet been migrated to these BFF routes and continues to use the previous localStorage token model. The BFF endpoints remain non-deployed prototype operations.


### Owner-only bank-statement BFF prototype slice

The isolated BFF includes five fixed bank-statement routes: GET /api/admin/bank-statements/imports, GET /api/admin/bank-statements/imports/:import_id, GET /api/admin/bank-statements/imports/:import_id/review-pool, POST /api/admin/bank-statements/imports and POST /api/admin/bank-statements/lines/:line_id/review. Every route checks is_swayphics_owner() with the session-held user JWT before table access; the existing SECURITY INVOKER RPCs and owner-scoped RLS are still authoritative.

The import route validates normalized CSV rows (1–10,000), unique row numbers, dates, descriptions, non-zero two-decimal amounts, SHA-256 file/line fingerprints and bounded references before calling the atomic import RPC. Its request body has a 12 MiB streaming cap only on that exact POST path; all other BFF requests remain limited to 16 KiB. Import errors such as duplicate account/file hashes are preserved and not automatically retried.

Line review supports only payment/budget_entry matching or a reasoned ignore, and calls only review_bank_statement_line. The existing bank-reconciliation-import.js dashboard UI has not been migrated and still uses browser-held Supabase tokens; these routes are prototype-only and not deployed.

### Invoice partial-payment BFF prototype slice

The isolated prototype now includes GET /api/admin/invoices/partial-payment and PUT /api/admin/invoices/:invoice_id/partial-payment. The list route uses a fixed invoices projection and filters to issued ZAR invoices with a positive effective outstanding balance. The save route derives the invoice UUID from the path and accepts only partial_payment_enabled and deposit_amount; it calls admin_set_invoice_payment_settings with online payment enabled and Paystack fixed server-side. The existing SQL RPC remains authoritative for active-admin verification, row locking, invoice eligibility, ZAR restriction and deposit-versus-outstanding validation.

The current yoco-invoice-settings.js module has not been migrated and still uses browser-held Supabase tokens. The new routes are prototype-only and not deployed.

### Owner-only test-payment maintenance BFF prototype slice

The isolated prototype now includes:
- GET /api/admin/yoco-test-payments/cleanup-candidates
- GET /api/admin/manual-test-eft/void-status
- POST /api/admin/manual-test-eft/void
- POST /api/admin/yoco-test-payments/:payment_id/cleanup

Every route checks the live is_swayphics_owner() predicate before accessing payment records. The manual EFT void is fixed to the single R700 test transaction and its exact invoice, receipt and approved bank-transfer submission; callers cannot supply a payment ID. The Yoco cleanup route binds the payment ID to its path, uses an exact payment-bound confirmation, and rechecks the owner-only candidate list before calling the audited cleanup RPC. The PostgreSQL functions independently enforce owner access, hard-coded test evidence, exclusion of financial/reconciliation evidence and immutable audit snapshots.

The routes are not deployed, and the existing payment-receipts.js maintenance UI still uses the old localStorage token architecture.


### Standard Lead consent BFF prototype slice

The isolated BFF now includes GET /api/admin/leads/email-consent and POST /api/admin/leads/:lead_id/email-consent. The queue uses a fixed consent-required lead projection, ordering and 100-record limit; private evidence and responder details are not returned. The write route accepts only grant, decline or revoke plus responder/evidence fields, then calls the fixed record_swayphics_lead_email_consent RPC using the server-held user JWT. The database RPC independently requires an active admin, locks the lead, enforces the consent state machine and records the authenticated actor in lead_email_consent_events.

The BFF does not send permission-request or marketing email. The existing send-email Edge Function retains those separate external side effects and server-side consent controls; no arbitrary send-email proxy or browser-supplied recipient/body is exposed. The current standard-lead-email-consent.js UI remains on localStorage tokens and is not yet migrated. See docs/admin-bff-crm-consent-permission-audit.md for the read-only production ACL/RLS and SQL findings.


### Tender & Corporate Groups read-only BFF prototype slice

The isolated BFF now includes GET /api/admin/tender-corporate-groups. The route fixes campaign_key to tender-corporate-groups-2026, performs three explicit user-JWT reads (campaign, prospects and linked tender evidence), validates campaign/evidence association and workflow enum/flag consistency, and caps the response at 250 prospects, 1,000 evidence rows and 2 MiB. The prospect projection excludes email-consent evidence and raw research_snapshot; the tender-evidence projection excludes source_snapshot. It returns HTTP 422 when the fixed limits are exceeded rather than silently truncating data.

The existing Tender & Corporate Groups UI still uses localStorage tokens and has not been migrated. No campaign workflow, consent, DNC, permission-request email, marketing email or CRM-promotion write route is exposed. Production review found active-admin RLS but no campaign triggers/RPCs for one-way DNC or consent state transitions; the existing CRM promotion is a non-atomic search/insert/link sequence. See docs/admin-bff-tender-corporate-groups-permission-audit.md for the source and read-only production database findings.

### Proposal review and accepted-sale read BFF prototype slice

The isolated BFF now includes three read-only routes:
- GET /api/admin/proposals/review-board
- GET /api/admin/sales-handoff
- GET /api/admin/quotes/:quote_id/items

All three use the current administrator's server-held Supabase user JWT and fixed PostgREST projections. The proposal board returns quote status, the latest review response and the latest review-link state, but never selects or returns quote_review_links.token_hash. Sales handoff returns accepted agreement proposal/commercial snapshots and terms acknowledgement alongside quote/project linkage, validates those relationships, and normalizes the Terms URL to the canonical Swayphics page. Quote line items are scoped to the path quote UUID and return only the five fields needed by the current UI.

The production audit confirms active-admin RLS on all six read tables: quotes, quote_review_responses, quote_review_links, quote_items, swayphics_project_agreements and client_projects. Authenticated direct writes to review responses/links/items/agreements are not granted. The current database row counts for these six tables were zero when audited on 18 December 2026. See docs/admin-bff-commercial-read-permission-audit.md for table grants, policies, constraints and the separate guarded commercial write RPCs.

Proposal issuance/revocation, accepted-quote client conversion and project creation are intentionally not part of this read-only slice. Their existing SECURITY DEFINER RPCs enforce active-admin access, row locks, current proposal/terms acceptance and related-record preconditions; they need separate BFF routes and workflow tests. The existing proposal-delivery.js and proposal-sales-handoff.js modules have not been migrated and still use localStorage tokens. These prototype routes are not deployed.


## Shared admin BFF browser client adapter

Added `admin-dashboard/admin-session-client.js` as a dormant same-origin client wrapper for the BFF:
- `signIn(email, password)` → `POST /api/login`
- `getSession()` → `GET /api/session`
- `signOut()` → `POST /api/logout` (handles the BFF's 204 No Content response)
- `request(path, options)` for named same-origin `/api/admin/*` routes

The wrapper uses the HttpOnly session cookie through `credentials: "same-origin"`, no-store JSON requests, and does not expose an Authorization header, Supabase token access, localStorage or an arbitrary external URL. It restricts methods to GET/POST/PUT and validates request-body shape before fetching. Added 13 Node tests in `scripts/admin-session-client.test.cjs` and wired them into `validate-site.yml`.

**The adapter is not loaded by `admin/index.html` or `admin-dashboard/index.html`.** The current login and dashboard remain unchanged on the browser-token architecture. This is a migration building block only; it does not enable mixed BFF/localStorage authentication. The shared-shell migration must still move the login, bootstrap, logout and all 20 token consumers together.


### Owner-only Budget Receipt read-only BFF prototype slice

The isolated BFF now includes GET /api/admin/budget/expenses-and-receipts and GET /api/admin/budget/receipts/:receipt_id/download. Both require the server-side is_swayphics_owner() predicate and use the administrator's session user JWT so RLS and Storage policies remain in force. The list uses fixed projections and bounded sentinel queries, returns only expense rows and linked receipt metadata, and never returns storage_path. The preview route accepts only a receipt UUID, resolves its object path from metadata, verifies the linked expense and exact expense-folder prefix, signs only in the fixed private bucket for 120 seconds, and validates the returned signed URL's Supabase origin and object path.

Upload and delete are deliberately excluded because the existing browser workflow has two-resource partial-failure modes: Storage upload can succeed while metadata insertion fails, and object deletion can succeed while metadata deletion fails. A future write route needs a server-generated path, binary 10 MiB/MIME enforcement, idempotent retry and explicit orphan/dangling metadata recovery. The existing budget receipt UI remains on localStorage tokens and is not migrated.


## BOF pull-request hygiene (18 December 2026)

- Current BOF release work: PR #505 (draft; not merged or deployed).
- Superseded homepage/integration/preview drafts closed: #302, #345, #447 and #448. Their branches are retained for reference.
- Deferred Phase 4 and Phase 5 drafts closed: #379 and #380. Their branches are retained for future rebase/review when those phases are prioritised.
- PR #496 remains the separate AAL2/MFA dependency; PR #458 remains a separate admin-session/BFF workstream.
