# Swayphics admin session consumer inventory

**Status:** Code-level inventory for the shared admin BFF migration.  
**Reviewed:** 18 December 2026  
**Scope:** Current mainline admin login/dashboard and the BOF assessment workspace included in PR #505.  
**Boundary:** No existing login, dashboard module, Supabase function, database policy, production session or Cloudflare resource was changed while preparing this inventory.

## Executive finding

The session is a shared dashboard contract, not an isolated BOF feature. The login page writes a Supabase access-token and refresh-token pair to same-origin `localStorage`. The main dashboard shell reads that pair, refreshes it, verifies the signed-in user, publishes global readiness/refresh helpers, and uses the same bearer token for dashboard operations. A set of **20 existing admin JavaScript modules** also reads the access-token key directly. The standalone BOF assessment workspace adds one more credential-consuming module on this release branch.

The current BFF prototype does not replace that contract yet. It has its own opaque HttpOnly session cookie and a limited BOF endpoint set, while the existing dashboard modules continue to call Supabase directly with browser-held bearer credentials. Enabling the prototype for BOF alone would create two overlapping session models and would not remediate the existing localStorage exposure.

## 1. Authentication entry points and shared shell

| Surface | Current responsibility | Migration requirement |
|---|---|---|
| `admin/index.html` | Password login through Supabase Auth `/auth/v1/token?grant_type=password`; stores `swayphics_admin_access_token` and `swayphics_admin_refresh_token`; creates a tab-local welcome marker. | Replace password-token call with same-origin `POST /api/login`. Do not write either Supabase token to localStorage or sessionStorage. Keep only non-secret UI state in the tab. |
| `admin-dashboard/index.html` | Loads access and refresh tokens, maintains an in-memory refresh promise, calls the Supabase refresh endpoint, verifies `/auth/v1/user`, verifies active admin membership, exposes `swayphicsAdminSessionReady`, `swayphicsRefreshAdminSession` and verified-user globals, refreshes on an interval/visibility change, and clears tokens on logout. It also performs direct dashboard data calls such as portfolio reads. | Replace with a single cookie-backed `GET /api/session` bootstrap, same-origin `POST /api/logout`, and typed server routes for dashboard operations. Keep one readiness promise and one logout pathway, but they must never read or return Supabase tokens. |
| `admin-dashboard/admin-settings-expanded.js` | Reads the same access/refresh keys, waits for dashboard identity verification, calls the dashboard's global refresh helper, and provides a shared generic REST/RPC request wrapper for Settings. | Refactor onto the same authenticated request client as all other modules; remove its token readers and dependency on a browser-side refresh helper. Preserve user/role-dependent settings behaviour through server-verified identity. |
| `admin-dashboard/business-assessments.js` | Standalone BOF assessment workspace on PR #505. It reads both shared token keys, implements its own refresh flow, calls Auth user, manual-evidence/privacy endpoints, assessment/enquiry data and CRM conversion RPCs. | Migrate with the rest of the dashboard. The current BFF only covers assessment list/detail/enquiry and conversion; evidence, withdrawal, retention and privacy-request endpoints remain separate release blockers and cannot be silently dropped. |

## 2. Existing admin modules that implement their own refresh logic

These modules independently read the refresh-token key, call Supabase Auth's refresh-token endpoint, persist rotated access/refresh tokens, and retry their protected request after a 401:

1. `admin-dashboard/innerme-workspace-health.js`
2. `admin-dashboard/admin-manual-payments.js`
3. `admin-dashboard/bank-transfer-review.js`
4. `admin-dashboard/yoco-invoice-settings.js`
5. `admin-dashboard/payment-receipts.js`
6. `admin-dashboard/yoco-reconciliation.js`
7. `admin-dashboard/bank-reconciliation-import.js`

This duplicates refresh logic across modules. Under the BFF model, refresh-token rotation must occur only in the per-session server-side actor. These modules should call the shared same-origin client and must not independently refresh credentials.

## 3. Existing admin modules that read the bearer token directly

The following modules read `swayphics_admin_access_token` and build their own Authorization headers. Several wait for `swayphicsAdminSessionReady`, but that readiness promise does not prevent JavaScript from reading the bearer token.

| Module | Observed protected operation family |
|---|---|
| `admin-dashboard/innerme-autonomy.js` | InnerMe autonomy Edge Function operations. |
| `admin-dashboard/innerme-provider-usage.js` | `get_innerme_provider_health_summary` RPC. |
| `admin-dashboard/proposal-delivery.js` | Quotes, quote review responses/links, proposal and delivery REST/RPC operations, plus email Edge Function delivery. |
| `admin-dashboard/innerme-incidents.js` | Operational incident RPC and InnerMe intervention Edge Function. |
| `admin-dashboard/proposal-sales-handoff.js` | Quotes, project agreements, client projects and sales handoff REST/RPC operations. |
| `admin-dashboard/admin-onboarding-assets.js` | Client onboarding asset Edge Function. |
| `admin-dashboard/admin-budget-receipts.js` | Budget entries and receipt REST operations. |
| `admin-dashboard/tender-corporate-groups.js` | Lead campaign, prospect and corporate-group REST operations. |
| `admin-dashboard/innerme-trust-calibration.js` | InnerMe trust/governance RPC operations. |
| `admin-dashboard/standard-lead-email-consent.js` | Lead email consent and event REST operations. |
| `admin-dashboard/innerme-predictive-intelligence.js` | Predictive business intelligence RPC. |
| `admin-dashboard/innerme-knowledge-intelligence.js` | Knowledge analysis RPC and knowledge embedding Edge Function. |

These are authenticated data paths, not cosmetic token lookups. Migrating the session without migrating their requests would either break these workspaces or leave the browser-token exposure in place.

## 4. Non-auth localStorage uses excluded from the token migration

The broad search also found local browser storage in:

- `admin-dashboard/admin-notes.js`: private notes are stored locally and scoped by the verified user identifier. This is application data, not a Supabase bearer token.
- `admin-dashboard/admin-welcome.js`: reads a dashboard animation preference. This is presentation preference data, not an auth credential.
- `admin-dashboard/sentry-monitoring.js`: includes redaction patterns for credential-like strings in telemetry. It is not itself a login or token-refresh consumer.

These uses should not be removed merely because they use localStorage. Their data ownership, privacy and persistence semantics are different from the access/refresh token pair.

## 5. Current BFF coverage gap

The prototype currently supports:

- `POST /api/login`
- `GET /api/session`
- `POST /api/logout`
- `GET /api/bof/assessments`
- `GET /api/bof/assessments/:uuid`
- `GET /api/bof/assessments/:uuid/enquiry`
- `POST /api/bof/convert`

It does **not** yet provide the generic operations used by the existing modules. Those include many different PostgREST tables and RPCs, Supabase Edge Functions, storage/asset operations and workflow-specific request bodies. A generic unrestricted `/rest/v1/*` or `/functions/v1/*` proxy would be an unacceptable shortcut: it would turn the BFF into a broad authenticated capability tunnel and obscure which admin actions are intentionally exposed.

Before migrating the shared login, each workflow needs a reviewed server-side route contract. Routes should be named by business action, validate method/body/query parameters, enforce the intended active-admin and role requirements, use the caller's Supabase user bearer token so existing RLS remains effective, and return only the data needed by that workflow. Edge Function calls should be individually allowlisted, not dynamically proxied from arbitrary browser-supplied paths.

## 6. Coordinated migration sequence

1. **Freeze the contract.** Finalise the cookie/session response shape, CSRF/origin controls, timeout/error semantics, logout, session expiry and refresh concurrency rules.
2. **Map backend operations.** For every module in sections 2 and 3, inventory the exact REST tables, RPC names, Edge Function names, HTTP methods, query fields, request payloads, storage operations and required role checks. Identify existing RLS and any function-level authorisation.
3. **Build named BFF routes.** Add only the reviewed business operations. No arbitrary path proxy and no service-role elevation. Keep Supabase Auth's user-scoped access token on the server and let RLS continue to authorise table access.
4. **Migrate the shared dashboard shell and login together.** Switch the login, bootstrap, readiness promise, logout and all direct data operations as a coordinated release. The browser must not receive access or refresh tokens at any point.
5. **Migrate all token consumers.** Remove direct key reads, refresh calls and Authorization bearer construction from every module listed above, including the BOF page. Preserve unrelated local preferences and user-local data.
6. **Verify role boundaries and regressions.** Test owner/admin/non-admin behaviour, revoked admin access, session expiry, refresh races, logout across tabs, all module actions, RLS, Edge Function claims, mobile/desktop and failure recovery using synthetic data in hosted staging.
7. **Release with rollback.** Produce a complete changed-file inventory and rollback plan. Do not enable a partial state where some modules use the BFF and others continue to depend on browser-stored Supabase tokens.

## 7. Validation and change-control status

This inventory is based on source-code searches and targeted inspection of the current release branch. It is not a live browser traffic trace and does not certify every runtime code path. Search results also included test fixtures and redaction code, which were excluded from the credential-consumer count.

No existing token consumer was modified in this inventory step. The BFF prototype remains isolated, the current admin login and dashboard still use the existing localStorage session, and PR #505 remains a draft. No production Supabase, Cloudflare, DNS, secret, deployment or billing setting was changed.

## 5A. Backend operation families found in the source

The module scan found several distinct backend families. The following examples are concrete paths or operations present in source; the list is not a complete list of every RPC payload or dynamic table parameter.

| Workflow area | Observed backend surface | BFF design implication |
|---|---|---|
| Dashboard identity and profile | Auth `/auth/v1/user`; `admin_users`; dashboard `portfolio_projects`. | Server session bootstrap must verify the user and active admin record; portfolio CRUD needs explicit scoped routes. |
| Settings and automation | `admin_users`, `get_swayphics_automation_status`, `get_swayphics_automation_run_history`, `process_swayphics_stale_leads`, and `swayphics-bookings` Edge Function actions. | Keep role-sensitive settings and privileged automation operations behind separate named routes with server-side permission checks. |
| Manual payment and bank transfer | `admin-manual-payment` and `bank-transfer` Edge Functions. | Preserve server-side validation and idempotency; do not let the browser choose arbitrary function names. |
| Invoices, receipts and payment reconciliation | `admin_set_invoice_payment_settings`, receipt delivery through `deliver-payment-receipt`, reconciliation through `reconcile-payment`, plus evidence/status RPCs and invoice/receipt data tables. | Separate read, mutation, evidence and outbound-delivery routes. Require explicit authorization and audit behaviour for financial state changes. |
| Bank statement imports | `bank_statement_imports`, `bank_statement_lines`, `payments`, `budget_entries`, and `import_bank_statement` / `review_bank_statement_line` RPCs. | Validate upload/import inputs and line-review transitions at the BFF. Preserve append-only/audit guarantees in the existing backend. |
| Sales, quotes and delivery | `quotes`, `quote_items`, `quote_review_responses`, `quote_review_links`, `swayphics_project_agreements`, `client_projects`, dynamic quote-related RPCs, and `send-email`. | Treat email sending and commercial transitions as explicit business actions, not generic REST forwarding. Preserve approval and consent rules. |
| Lead and consent management | `leads` and related consent fields/events; the standard lead-consent and tender/corporate modules build dynamic PostgREST table/query paths. | Define a table/action allowlist with strict column and filter controls, or replace groups of direct table access with domain-specific RPCs. Do not accept a browser-provided arbitrary table path. |
| Client onboarding assets | `admin-client-onboarding-assets` Edge Function. | Keep asset authorization, client scoping and storage operations within a dedicated route. Do not return service-role credentials or unrestricted storage paths. |
| InnerMe operations and governance | `innerme-autonomy`, `innerme-interventions`, `swayphics-ai` Edge Functions; incident, trust, predictive-intelligence and knowledge RPCs; multiple `innerme_*` tables. | This is a large operational surface. Split by capability and risk, preserve approval gates and ensure actions that execute interventions or change trust/knowledge status are separately authorized and audited. |

The modules often construct request paths dynamically (for example, `/rest/v1/rpc/` plus a name, or `/rest/v1/` plus a table/query string). A BFF implementation must not copy that dynamic path concatenation into a general proxy. Each exposed operation needs a fixed server-side route or a fixed, reviewed allowlist of table/RPC/function names and allowed HTTP methods. Any dynamic filters, columns, query values, storage paths or payload fields must be validated against an operation-specific schema.

## 5B. Refresh and authorization semantics to preserve

- The main dashboard refreshes near-expiry sessions, serializes concurrent refresh calls in the browser, verifies the Auth user, then checks the active admin record. The BFF must provide equivalent server-side refresh serialization and identity checks.
- Seven existing modules currently implement their own refresh-token requests and retry after a 401. Those duplicate refresh paths must be removed, not retained alongside the BFF.
- The Settings module delegates refresh to the main dashboard global helper and waits for the global session-ready promise. This dependency must become a shared cookie-backed session/client contract.
- Several modules only read the access-token key and do not implement refresh locally. They currently rely on the dashboard having refreshed the token already. Under the BFF every protected request must be authenticated server-side; a successful earlier `/api/session` call is not a substitute for checking each operation.
- The active-admin predicate is the current production server-side check. Where the UI presently reads `admin_users.role` or other profile fields for presentation, the replacement may expose only the specific verified presentation data needed. A returned role/profile value must never become the authority for an action; the server-side route must enforce its own role/permission rule.
- Cookie authentication introduces CSRF considerations. Keep exact Origin/Fetch Metadata checks for mutations and add appropriate protections to any future cross-origin integration.

