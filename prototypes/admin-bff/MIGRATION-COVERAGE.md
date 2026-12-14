# Admin BFF migration coverage map

## Scope and method

This is a static migration inventory against `poc/bof-phase4-mainline-reconciliation` (the base of PR #458), not a runtime proof that every dashboard feature has been exercised.

The repository tree contains 61 files under `admin-dashboard/` plus `admin/index.html`. The review sampled both authentication entry points, the shared session guard, BOF assessment UI and the feature modules found by repository searches for the admin access-token key, refresh-token key, Supabase refresh endpoint, and bearer authorization headers.

The inventory is intentionally explicit about what was inspected. It is not a claim that every one of the 61 files has been exhaustively traced.

## Existing authentication entry points

| Surface | Current responsibility | BFF migration target |
|---|---|---|
| `admin/index.html` | Password grant directly to Supabase; writes access and refresh tokens to localStorage | Replace with same-origin BFF login; never receive Supabase tokens |
| `admin-dashboard/index.html` | Main dashboard session bootstrap, refresh, user verification, direct PostgREST reads/writes | Use BFF session bootstrap and narrowly allowlisted dashboard routes |
| `admin-dashboard/admin-session-guard.js` | Reads localStorage and reacts to cross-tab storage changes | Replace token-storage coordination with cookie-session status and safe cross-tab revalidation; no token values in browser storage |
| `admin-dashboard/business-assessments.js` | Has its own refresh path; reads BOF enquiries and assessment data; invokes conversion and evidence-retention RPCs | Move all BOF reads/mutations behind explicit BFF routes, retaining database RLS/admin checks and operation-specific validation |

## Feature-module migration inventory

The following files were confirmed to read the admin token directly or to implement their own refresh-token flow in the inspected base revision.

| Module | Observed backend surface | Migration treatment |
|---|---|---|
| `admin-budget-receipts.js` | Budget entries, receipt metadata, Storage-backed receipt operations | Budget/receipt read and mutation routes; validate ownership and object paths |
| `admin-manual-payments.js` | `admin-manual-payment` Edge Function; independent refresh | Dedicated manual-payment action route; preserve function-side authorization |
| `admin-onboarding-assets.js` | `admin-client-onboarding-assets` Edge Function and asset retrieval | Dedicated onboarding-assets route; constrain client scope and signed/download URLs |
| `bank-reconciliation-import.js` | Bank imports/lines, payments, budget entries; review/import RPCs; independent refresh | Separate import, line-review and reconciliation routes with strict payload validation and auditability |
| `bank-transfer-review.js` | `bank-transfer` Edge Function; independent refresh | Dedicated bank-transfer action route; retain payment authorization and idempotency |
| `innerme-autonomy.js` | `innerme-autonomy` Edge Function | InnerMe autonomy route family; enforce explicit admin capability |
| `innerme-incidents.js` | Incident generation, refresh, analysis and intervention functions/RPCs/tables | Separate read, analysis and intervention routes; preserve approval boundaries |
| `innerme-knowledge-intelligence.js` | Knowledge RPCs/tables and `swayphics-ai` Edge Function | Separate knowledge CRUD/verification and AI invocation routes; apply input, output and cost limits |
| `innerme-predictive-intelligence.js` | Predictive-intelligence RPC and forecast reads | Read/refresh route family; ensure refresh is an authorized state-changing operation |
| `innerme-provider-usage.js` | Provider-health summary RPC | Read-only provider-usage route |
| `innerme-trust-calibration.js` | InnerMe agents, trust evidence/reviews and RPCs | Separate read/review/decision routes; enforce role and workflow state server-side |
| `innerme-workspace-health.js` | AI Edge Function and workspace health requests; two independent refresh paths | Consolidate through BFF session manager; separate health and AI routes |
| `payment-receipts.js` | Receipt-delivery Edge Function and RPCs; independent refresh | Dedicated receipt-delivery and lookup routes |
| `proposal-delivery.js` | Quotes, review responses/links, send-email function and RPCs | Separate quote/review/email actions; enforce recipient and quote-state validation |
| `proposal-sales-handoff.js` | Quotes, agreements, client projects and quote-item reads | Read and handoff routes with server-side ownership/state checks |
| `standard-lead-email-consent.js` | Direct PostgREST access for lead email/consent workflow | Dedicated consent/lead route; preserve consent state machine and audit trail |
| `tender-corporate-groups.js` | Direct PostgREST access to tender/corporate-group data | Dedicated read/write routes with tenant and role validation |
| `yoco-invoice-settings.js` | Admin-user and invoice reads; invoice-settings RPC; independent refresh | Invoice-settings routes with explicit finance capability checks |
| `yoco-reconciliation.js` | Payment reconciliation Edge Function and payment-evidence/status RPCs; independent refresh | Separate reconciliation execution and review routes; preserve idempotency and financial audit trail |

## Shared BFF route contract

The prototype currently demonstrates only the BOF assessment-list read. Do not widen it into a generic `/rest/v1/*` or `/functions/v1/*` proxy.

Each new route should declare:

1. HTTP method and fixed path.
2. Required administrator capability (not merely an authenticated session).
3. Input schema, size limits and allowed identifiers.
4. Exact upstream table/RPC/Edge Function and permitted fields.
5. Whether the operation is read-only or mutating.
6. Idempotency, concurrency and audit requirements for mutations.
7. Expected response schema and error mapping.
8. Automated tests for unauthenticated, non-admin, malformed, unauthorized-object and successful cases.

The BFF should derive the Supabase bearer token only on the server. The browser must not submit a user ID, role, JWT, refresh token, arbitrary upstream URL, table name, RPC name or Edge Function name as authority.

## Recommended migration sequence

### Wave 0 — session foundation
- Replace login and session bootstrap with BFF endpoints.
- Replace localStorage-based session guard behaviour with cookie-session status and cross-tab revalidation.
- Implement logout, expiry, CSRF/origin controls, rate limiting, MFA decision and session revocation policy.
- Add a browser integration harness proving no Supabase access/refresh token is exposed to page JavaScript or browser storage.

### Wave 1 — BOF
- Expand beyond assessment-list read to assessment detail, evidence history/corrections/withdrawals, consent, privacy requests, retention holds and lead conversion.
- Preserve the existing database authorization and audit invariants.
- Run existing BOF Playwright coverage through the BFF, including mobile and non-admin denial.

### Wave 2 — core business operations
- Leads/consent, client onboarding, proposals/quotes, agreements, projects and website enquiries.
- Keep email delivery and other side effects as explicit routes, not generic function forwarding.

### Wave 3 — finance
- Budget, receipts, manual payments, bank imports/reconciliation, transfers, invoice settings and Yoco reconciliation.
- Require stricter operation-specific authorization, idempotency, audit events and independent review before enabling mutations.

### Wave 4 — InnerMe
- Split read-only monitoring/health from AI execution, interventions, trust calibration and knowledge verification.
- Apply explicit capability boundaries, rate/cost limits and approval gates to consequential operations.

### Wave 5 — remaining dashboard surfaces
- Review the remaining dashboard files and any inline scripts for direct Supabase access, storage access, service-role assumptions or unlisted API calls.
- Add route coverage only after the actual feature contract is documented and tested.

## Release and migration safeguards

- Keep PR #447 and production authentication untouched.
- Do not migrate all modules in one change.
- Keep the existing login/session path available until a tested cutover and rollback procedure exists.
- Do not delete legacy token consumers until browser tests prove the corresponding BFF route and UI path work.
- During cutover, revoke/expire old browser sessions according to an approved session policy; never copy existing localStorage tokens into a new cookie.
- Require owner approval for MFA/session lifetime, administrator roles, finance permissions, InnerMe action permissions, and privacy/audit retention.
- Hosted staging remains a separate gate. Local Workers tests do not establish real cookie routing, custom-domain behaviour, hosted ingress, or production readiness.

## Current conclusion

The prototype establishes a viable session-management foundation, but the production dashboard is not yet BFF-compatible. The migration is a multi-wave application refactor. The first integration target should be the complete BOF workflow, not the entire dashboard and not a blanket proxy.

The inventory above records 19 independently token-consuming feature modules plus the main dashboard, login, shared guard and BOF assessment page. The remaining dashboard files still require review before claiming complete coverage.
