# Admin Session BFF: Frontend Request Inventory

**Status:** Source-derived inventory and transport contract. This does not enable the BFF, change browser authentication, or claim that every request has been fully allowlisted.  
**Reviewed:** 17 December 2026  
**Branch:** \`feat/innerme-serverless-ai-gateway-poc\`

## 1. Current-state scan

The scan covered all 35 JavaScript files under \`admin-dashboard/\`, the two authentication HTML entry pages, and the existing BFF migration design. It searched for the legacy access/refresh-token storage keys, refresh helpers, bearer-header construction, and Supabase Auth, REST, Function and Storage URL patterns.

Direct legacy token handling is present in:

- \`admin/index.html\`: password grant to Supabase Auth, then writes both access and refresh tokens to \`localStorage\`.
- \`admin-dashboard/index.html\`: reads and refreshes tokens, verifies the Supabase identity, logs out, clears both keys, and contains inline authenticated REST/Storage requests.
- 22 standalone admin modules listed below.

The count is a source scan, not a claim that each module has only the route families listed. Some modules construct paths dynamically or call shared helpers. Full endpoint allowlisting still requires call-site tracing for every request and method.

## 2. Runtime consumer inventory

| Runtime file | Existing auth/request behaviour found | Required BFF transport family |
|---|---|---|
| \`admin-dashboard/admin-workspace.js\` | Reads access token; has its own fallback refresh path as well as the page-level refresh helper. Central \`apiRequest\` wrapper calls Auth, REST and RPC; other paths call Functions and Storage. | Session, REST/RPC, Functions, Storage |
| \`admin-dashboard/admin-settings-expanded.js\` | Reads both token keys, calls the page refresh helper, and has its own authenticated request wrapper for Auth, REST and RPC. Password recovery calls the public Auth recovery endpoint directly. | Session, REST/RPC; assess a narrowly scoped public password-recovery route |
| \`admin-dashboard/innerme-workspace-health.js\` | Reads access and refresh tokens; independently refreshes; calls the InnerMe Edge Function. | Session, Functions |
| \`admin-dashboard/innerme-autonomy.js\` | Reads access token and calls the InnerMe autonomy Function. | Session, Functions |
| \`admin-dashboard/innerme-knowledge-intelligence.js\` | Reads access token; uses REST, RPC and \`swayphics-ai\` Function paths. | Session, REST/RPC, Functions |
| \`admin-dashboard/innerme-predictive-intelligence.js\` | Reads access token and uses prediction REST/RPC paths. | Session, REST/RPC |
| \`admin-dashboard/innerme-provider-usage.js\` | Reads access token and calls the provider health RPC. | Session, RPC |
| \`admin-dashboard/innerme-incidents.js\` | Reads access token; uses multiple incident REST/RPC paths and the interventions Function. | Session, REST/RPC, Functions |
| \`admin-dashboard/innerme-trust-calibration.js\` | Reads access token; uses REST and dynamically named RPC calls. | Session, REST/RPC |
| \`admin-dashboard/innerme-monitoring.js\` | Reads access token and calls the monitoring Function. | Session, Functions |
| \`admin-dashboard/proposal-delivery.js\` | Reads access token; uses REST/RPC plus the email-sending Function. | Session, REST/RPC, Functions |
| \`admin-dashboard/proposal-sales-handoff.js\` | Reads access token and uses REST/RPC for quote and agreement workflows. | Session, REST/RPC |
| \`admin-dashboard/standard-lead-email-consent.js\` | Reads access token and makes authenticated REST requests. | Session, REST |
| \`admin-dashboard/admin-onboarding-assets.js\` | Reads access token; calls onboarding-assets Function and validates signed Storage URLs. | Session, Functions, Storage |
| \`admin-dashboard/admin-budget-receipts.js\` | Reads access token; uses REST and Storage uploads/signing/downloads. | Session, REST, Storage |
| \`admin-dashboard/payment-receipts.js\` | Reads both token keys; independently refreshes; calls Functions and RPC. | Session, Functions, RPC |
| \`admin-dashboard/admin-manual-payments.js\` | Reads both token keys; independently refreshes; calls manual-payment Function. | Session, Functions |
| \`admin-dashboard/bank-transfer-review.js\` | Reads both token keys; independently refreshes; calls bank-transfer Function and signed Storage URL workflows. | Session, Functions, Storage |
| \`admin-dashboard/bank-reconciliation-import.js\` | Reads both token keys; independently refreshes; uses REST and bank import/review RPCs. | Session, REST, RPC |
| \`admin-dashboard/yoco-invoice-settings.js\` | Reads both token keys; independently refreshes; calls Auth identity, REST and RPC. | Session, REST, RPC |
| \`admin-dashboard/yoco-reconciliation.js\` | Reads both token keys; independently refreshes; calls reconciliation Function and RPC. | Session, Functions, RPC |
| \`admin-dashboard/tender-corporate-groups.js\` | Reads access token for REST calls; listens for localStorage removal of the access-token key. | Session, REST; replace storage event with non-secret session event |

Other \`admin-dashboard/\` JavaScript files were included in the scan; they did not contain a direct reference to the known token keys or a matched bearer/refresh construction pattern in this pass. This does not exclude indirect calls through shared globals.

## 3. Auth lifecycle contract

The BFF covers the session lifecycle and a first read-only main-workspace data slice:

| Operation | Browser contract | Current server implementation |
|---|---|---|
| Login | \`POST /v1/session/login\`, credentials in JSON, \`credentials: include\`; browser receives only safe user metadata and CSRF token. | Implemented |
| Bootstrap | \`GET /v1/session\`, \`credentials: include\`; CSRF token is retained in page memory only. | Implemented |
| Refresh | \`POST /v1/session/refresh\` with in-memory CSRF token. | Implemented |
| Logout | \`POST /v1/session/logout\` with in-memory CSRF token; local BFF state and cookie are invalidated. | Implemented |

The browser client must never read, write, receive, log, or construct Supabase access/refresh tokens. It must not store the CSRF token in Web Storage. Cross-tab synchronisation uses event names only; it must not broadcast tokens, cookies, user records or other session material.

## 4. Authenticated data transport contract

### 4.1 First read-only workspace slice

The BFF now supports GET-only reads for the following main workspace resources: `admin_users`, `admin_user_preferences`, `tasks`, `leads`, `follow_ups`, `clients`, `client_projects`, `quotes`, `payments`, `website_enquiries`, `activity_log`, `site_announcements`, `invoices`, `services`, `invoice_settings`, `client_portal_requests`, `lead_proposals`, `client_documents`, `communication_logs`, `budget_entries`, `budget_category_allocations`, `payment_refunds`, `payment_attempts`, `lead_proposal_versions`, `quote_items`, `admin_notifications`, `lead_stage_history`, and `client_portal_tokens`.

The secondary-read slice adds `lead_stage_history` with its fixed six-column source table and `changed_at.asc` ordering, plus `client_portal_tokens` with an explicit metadata-only selection (`id,client_id,active,expires_at,last_used_at,created_at`) that excludes `token_hash`. Onboarding records/assets and mailbox messages are deliberately not added because their current callers request `select=*` and need separate field-level minimisation. The route rejects unknown tables, all non-GET methods, unapproved selections, sort expressions, query parameters, duplicated parameters and row limits beyond each table's fixed cap. The preference lookup is pinned to the current session user; invoice settings are pinned to row id 1. Every request revalidates the active administrator and forwards only the server-held user's JWT. Supabase RLS remains in force. The response is no-store, JSON-only, bounded to 2 MiB and limited to explicit response headers. This is a table-level allowlist; the existing `select=*` contracts are retained for these named resources to avoid changing the current workspace schema contract before a separate column-minimisation pass.



The shared client contract defines three route families. These prefixes are a client-side routing convention only; the server must still verify an exact operation allowlist before making any upstream request.

| Client family | Input path convention | BFF route prefix | Upstream API families |
|---|---|---|---|
| REST/RPC | \`/rest/v1/...\` | \`/v1/rest/v1/...\` | PostgREST resources and exact RPC names |
| Functions | \`/functions/v1/...\` | \`/v1/functions/v1/...\` | Explicitly named Supabase Edge Functions |
| Storage | \`/storage/v1/...\` | \`/v1/storage/v1/...\` | Explicit buckets and object operations only |

### Required request semantics

- Use only the configured HTTPS BFF origin. No arbitrary URL, host, redirect or caller-controlled upstream origin is accepted.
- Set \`credentials: include\`, \`cache: no-store\` and \`redirect: error\`; no bearer token or \`apikey\` header is generated in the browser.
- Attach the in-memory CSRF token automatically to every non-safe method. Reject state-changing calls before network access if session bootstrap has not succeeded.
- Preserve caller cancellation signals and deadlines.
- Support JSON and multipart bodies without overriding the browser-generated multipart boundary.
- Preserve raw \`Response\` bodies and the minimum required content/range headers for uploads, downloads and signed-object workflows. Do not coerce PDF/image/binary responses to JSON.
- Keep each module's current status and error-handling behaviour compatible where it does not expose upstream details or credentials.
- Never fall back to direct Supabase bearer requests or localStorage when a BFF call fails.

### Server-side allowlist requirements

A prefix match is not an authorization boundary. The BFF must independently enforce:

1. exact table/view names and HTTP methods for PostgREST;
2. exact RPC names, POST-only semantics where appropriate, and bounded argument schemas;
3. exact Edge Function names and allowed methods;
4. exact Storage bucket names, object-path ownership rules, allowed operations and upload/download size limits;
5. response-size/time limits and safe forwarding of only required headers;
6. the active administrator/session check on every authenticated data route, in addition to Supabase RLS and each Function's existing authorization;
7. Origin and CSRF checks for every state-changing request.

Do not turn the current dynamic REST/RPC path helpers into a wildcard proxy. Some workflows are financial, consent-related or operationally consequential. Their exact methods, payloads and authorization invariants must be approved before being added to the server allowlist.

## 5. Migration order and compatibility gates

1. **Session shell:** replace login, bootstrap and logout together only after the BFF data transport routes needed by the dashboard's first load are available.
2. **Main workspace:** move the inline dashboard requests and \`admin-workspace.js\` onto the shared client; preserve abort/deadline behaviour and safe user metadata needed for current-admin selection.
3. **InnerMe:** migrate read-only status/monitoring surfaces first, then RPC/function actions with explicit allowlists and synthetic-data tests.
4. **Commercial and communications:** proposal, consent, email and onboarding routes, preserving server-side consent and permission checks.
5. **Finance and storage:** receipts, manual payments, bank transfers, reconciliation and Yoco workflows only with request-specific regression tests.
6. **Retire legacy auth:** remove all token keys, independent refresh flows, bearer construction, direct authenticated requests, and storage-event auth listeners only after a static scan and browser acceptance tests pass.

The shared client factory is loaded by both HTML entry pages but deliberately not instantiated or called. The server now has an isolated read-only workspace route slice, but no dashboard traffic is routed through it. Existing login, dashboard data access and production session behaviour are unchanged. The existing browser token flow remains a known unresolved risk until a complete staged migration and separately authorised cut-over are performed.

## 6. Explicitly unresolved items

- The current 28-resource read-only allowlist covers primary/deferred workspace refresh reads and two secondary reads. `client_onboarding`, `client_onboarding_assets`, `email_messages`, `innerme_feedback`, `innerme_learning_candidates`, `invoice_items` and other module-specific reads remain outside the allowlist pending exact request tracing and field-level review. Mutations, RPCs, Edge Functions and Storage operations still need separately reviewed allowlists.
- The dashboard's large inline script still has direct Supabase calls and token reads.
- Storage signed URLs need a specific decision: proxy the file body through the BFF or return a tightly scoped, short-lived signed URL when that is demonstrably required.
- The public password-recovery endpoint needs a narrow abuse-resistant route or documented decision to leave it outside the authenticated BFF.
- The existing workspace decodes safe profile claims from the access JWT; the session bootstrap contract must supply only the minimum required safe user fields without exposing the JWT.
- Cross-tab session event handling must be wired into all modules that currently listen for token-storage changes.
- Browser tests against a real isolated staging origin are still required to validate host-only cookie and credentialed CORS behaviour.


## 7. Current identity contract and controlled cut-over boundary — 18 December 2026

The current source review confirms these identity dependencies:

- `state.currentUser.id` is used for workspace ownership/assignment comparisons, preference scoping, notification/session state and current-admin matching.
- `state.currentUser.email` is a display fallback. The workspace's only `state.currentUser.user_metadata` accesses are secondary display-name fallbacks; the active administrator row supplies the preferred `full_name` and `email`.
- `state.currentAdmin.role` controls owner-specific UI branches, while `state.currentAdmin.active` is checked for active-admin state. The authenticated `admin_users` record must remain the source of these fields. UI checks do not replace server-side authorization; trace each sensitive operation's RPC, Function, database policy or mutation before migration.
- The page-level `window.swayphicsVerifiedAdminUserId` marker is used by identity/integrity checks. Future BFF bootstrap integration must set it only from the successful server-verified session identity and clear it on logout, expiry, revoked membership and bootstrap failure.

The BFF's minimal `{ id, email? }` projection is sufficient for `currentUser`; do not expose broad Supabase Auth metadata. The current sign-in page still stores access/refresh tokens in `localStorage`; the dashboard still verifies and refreshes them directly; `admin-workspace.js` still creates direct Supabase bearer requests. The client and startup adapter are loaded but inert.

**Cut-over is not ready.** The BFF currently implements session endpoints and 28 named GET-only workspace REST resources. Mutations, RPC, Edge Functions and Storage operations used across the 22 standalone modules and inline dashboard code still need explicit request policies and tests. Complete those operation families, verify the actual staging origin/cookie behaviour, and approve the release before changing sign-in, dashboard bootstrap and data transport together. Do not enable a login-only or bootstrap-only path and do not add a legacy-token fallback.


## 8. Owner-sensitive operation trace — 18 December 2026

The first owner-authorization trace covers administrator management, service catalogue writes, invoice settings, business workflow settings, communication templates and the archived-invoice purge RPC.

The source repository defines owner RLS on `admin_users` writes, `services` writes and `invoice_settings` updates. The archived-invoice RPC checks the active owner inside its private database helper, and its SQL regression test rejects non-owner calls and incorrect invoice-number confirmation. Business workflow settings and communication templates also have owner-only policies in a versioned migration.

Do not rely on the frontend's `currentAdmin.role === "owner"` checks. The BFF must forward the authenticated user's JWT and leave RLS/function authorization intact. The effective policy state must be inspected in the dedicated staging database before these write paths are exposed because some policy definitions are in standalone SQL setup files and the old base schema contains a more permissive `admin_users` policy. The live database state is not confirmed by this source review.

This is a partial trace. Remaining owner-specific UI branches and all sensitive payment/refund, reconciliation, bank import, consent and proposal operations still require source-to-database authorization mapping before their BFF operations are enabled.


## 9. Initial BFF write operation inventory — 18 December 2026

The first write-enabled resources are deliberately limited to:

- `admin_user_preferences`: self-only POST upsert with fixed `on_conflict=user_id`, and self-only DELETE with the session-bound `user_id` filter. The payload is limited to the user ID, greeting name and optional timestamp.
- `activity_log`: append-only POST with an exact four-field payload and `actor_id` pinned to the session user.

The BFF verifies an active admin session and the CSRF token before forwarding writes. It constructs the upstream request itself and forwards only the server-held user JWT plus the publishable key. Database RLS remains authoritative.

All other mutation methods remain denied. In particular, this does not yet support the main workspace's generic create/edit/delete forms, administrator team management, service catalogue changes, invoice settings, invoices, quotes, payments, bank reconciliation, proposals, email/consent, RPC, Edge Function or Storage operations. The main workspace still uses the legacy direct Supabase transport.


## 10. Owner-only BFF write operations — 18 December 2026

The BFF's write allowlist now includes `admin_users` and `services`, both restricted to an active owner verified server-side from the authenticated user's administrator row:

- `admin_users`: POST membership for an existing Auth UUID; PATCH one non-current user's row using a fixed `user_id` filter and strict field allowlist. DELETE remains unavailable.
- `services`: POST one or up to 50 validated service rows; PATCH/DELETE one service using an exact UUID `id` filter.

The server's owner lookup does not replace database RLS. The caller's user JWT is still forwarded so the owner-only SQL policies remain active. Existing standalone SQL policy files must be confirmed as applied in the dedicated staging database before staging a write test.

All other writes remain unavailable, including invoice settings, invoices, quotes, payments, budget entries/allocations, refunds, RPC, Functions and Storage.


## 11. Invoice identity write policy — 18 December 2026

The BFF adds a single owner-only update operation for the existing business settings form: `PATCH /v1/rest/v1/invoice_settings?id=eq.1`. It accepts only the named fields displayed by the form, rejects arbitrary filters and extra columns, validates the VAT and contact fields, and preserves bank account numbers as strings. The owner-role lookup and database RLS both apply. No other invoice-settings rows or mutation methods are available.


## 12. Expanded Settings module read/write coverage — 18 December 2026

The BFF now provides bounded read access to the four additional Settings module resources:
- one `workflow_settings` row with a fixed projection and `id=eq.1`;
- the current user's `admin_notification_preferences` and `admin_dashboard_preferences` rows, both pinned to the session user;
- the bounded `communication_templates` list with an explicit column projection and fixed sort.

The write policies add owner-only workflow-settings updates, self-only notification/dashboard preference upserts, and owner-only upsert for an existing seeded communication template. Workflow settings fields have numeric/array/URL validation. Communication templates have a fixed key/name map, session-pinned actor and bounded subject/body. These additions do not make arbitrary RPC, email, auth, or Function calls available.


## 13. Governance panel request coverage — 18 December 2026

The Settings governance panel's two named read-only RPCs are now explicitly allowlisted with exact argument schemas and bounded array responses. The audit log read is also enabled with a fixed five-column projection, sort and row cap; its existing RLS scope remains in force. No general RPC path, raw cron command or job return-message path is added beyond the already defined SQL function result.


## 14. Settings governance and scorecard query compatibility — 18 December 2026

The BFF read contract now includes the Settings module's exact two `admin_users` projections, the three monthly scorecard projections, and bounded lower-bound date filters (plus `archived=eq.false` for invoices). Unknown projections, filter operators and malformed dates remain rejected.

The governance status RPC is projected to display fields only. Its source SQL's raw cron `last_message` field is dropped at the BFF boundary; the run-history projection retains only the documented safe status and summary fields.


## 15. Explicit sales-automation action coverage — 18 December 2026

The Settings module's manual stale-lead scan now has one exact BFF RPC route. It requires active-admin authentication, CSRF and an empty argument object, and returns only a non-negative integer count. Its database implementation is idempotent and creates due pending follow-up records; it does not send messages. This is the only state-changing RPC currently allowlisted.


The business-settings form's explicit `invoice_settings` projection is now accepted as an additional exact selection, still constrained to `id=eq.1` and one row.


## 16. Main workspace task/follow-up/lead lifecycle writes — 18 December 2026

The BFF now supports only:
- task completion;
- follow-up completion;
- lead bin movement to `dormant`/`lost`;
- lead restore to `new`;
- lead reactivation to `contacted`;
- the narrow lead contact-clock update performed after completing a lead follow-up.

Each request is scoped to one UUID row and one exact payload shape. CSRF and active-admin checks apply; database RLS and existing follow-up/lead triggers continue to apply. Generic task, follow-up or lead create/edit, and the Not Interested RPC remain blocked.


## 17. Confirmed Not Interested transition coverage — 18 December 2026

The Not Interested action is exposed only through an exact POST RPC with a single UUID lead ID, CSRF and active-admin checks, and a date-only result. The SQL function locks the lead, disallows won/lost transitions and schedules the six-month re-engagement reminder without outbound messaging.


## 18. CRM conversion RPC coverage — 18 December 2026

The enquiry-to-lead and lead-to-client conversions are now available as two exact, authenticated RPC operations. Each accepts one UUID, requires active-admin session and CSRF, forwards the user's JWT, and returns one validated UUID. Their SQL implementations retain row locking, matching/reuse and transaction-level conversion semantics.


## 19. Manual lead-contact clock operation — 18 December 2026

Manual contact toggling is now routed through one exact RPC with UUID and boolean arguments. The BFF projects the SQL row response to eight required fields and strips other lead data. The underlying function remains responsible for active-admin validation, row locking, contact-clock recalculation and business-day scheduling.


## 20. Task form write coverage — 18 December 2026

The main workspace task form is now covered for create and edit. Both operations use strict field allowlists, status/priority enums, valid UUID reference fields and date validation; task POST is unfiltered and task PATCH is bound to one UUID. The separate completion route is preserved, and task DELETE remains blocked.


## 21. Follow-up form write coverage — 18 December 2026

Follow-up create/edit is now enabled with exact form columns and constraints: required schedule date, at least one lead/client relation, optional assigned administrator, fixed channel/status enumerations and bounded note text. Completion still uses its separate trigger-driven route. Follow-up DELETE remains blocked.


The follow-up write validator uses the same title-case channel values emitted by the existing form: `WhatsApp`, `Phone`, `Email`, `Meeting`, `Other`.


Follow-up completion is restricted to the dedicated status/timestamp operation. Generic form create can only create pending records; generic edit can retain pending or mark skipped, not completed.
