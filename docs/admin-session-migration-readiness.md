# Shared admin BFF migration readiness matrix

**Reviewed:** 18 December 2026  
**Scope:** The 20 current admin token-consuming JavaScript modules, the BOF assessment workspace, and the shared login/dashboard shell.  
**Source of truth:** Current BFF dispatch and router allowlist, source module workflows, route-contract catalogue and read-only permission audits.

## 1. Executive state

The BFF backend has a substantial set of named routes, and the shared browser client adapter is implemented and tested. **The coordinated migration of existing consumers has not started.** None of the existing admin modules, the login page or the dashboard shell loads the new adapter. They continue to use the old localStorage access/refresh token contract.

The readiness columns below deliberately separate three different things:

- **Backend route coverage:** whether the BFF has a named route for the module's current protected operation.
- **Workflow completeness:** whether that route set covers the full workflow, or only a safe subset.
- **UI migration:** whether the actual browser module uses the BFF. Every existing consumer below is currently **Not migrated**.

A route being implemented and passing synthetic tests does not mean the corresponding module has been migrated or verified against a hosted Worker Preview.

## 2. Readiness matrix

| Existing consumer | Backend route coverage | Workflow readiness | Remaining functional gap / restriction | UI migration |
|---|---|---|---|---|
| admin-dashboard/admin-manual-payments.js | Implemented: manual-payment queue and record. | Backend slice complete for the current list/record workflow. | Payment recording remains inside the JWT/admin-verifying Edge Function and idempotent service-role-only transaction. Receipt test-email is a separate unsupported action and is not part of this module's BFF route. | Not migrated |
| admin-dashboard/bank-transfer-review.js | Implemented: queue, proof, approve and reject. | Backend slice complete for the current administrator review workflow. | Private portal details and multipart proof-upload branches are intentionally excluded. Proof links are checked against the fixed Supabase origin and private bucket. | Not migrated |
| admin-dashboard/yoco-invoice-settings.js | Implemented: eligible invoice queue and partial-payment settings update. | Partial workflow coverage. | Only the partial-payment settings contract is covered. Any other invoice/settings UI operation must be separately inventoried. Provider selection is server-fixed to Paystack by the existing RPC. | Not migrated |
| admin-dashboard/payment-receipts.js | Implemented: receipt queue/send plus owner-only manual-EFT void and Yoco test-payment cleanup routes. | Partial workflow coverage. | Existing “Send test email” button submits action test, but the current Edge Function supports only list and send. No test-email BFF route exists. Owner-only maintenance routes require is_swayphics_owner(). | Not migrated |
| admin-dashboard/yoco-reconciliation.js | Implemented: overview, paginated case history, evidence recording and status transitions. | Backend slice complete for the currently inspected reconciliation workflow. | Mutations preserve active-admin RPC checks, Yoco test-case scope, audit history and expected-version/409 concurrency handling. No refund execution route is exposed. | Not migrated |
| admin-dashboard/bank-reconciliation-import.js | Implemented: owner-only import list/detail, review pool, import and line review. | Backend slice complete for the currently inspected import/review workflow. | Every operation is R4 owner-only. CSV parsing/fingerprinting remains client-side input preparation; BFF validates normalized rows and the 12 MiB import body limit. Hosted owner-session verification is outstanding. | Not migrated |
| admin-dashboard/innerme-workspace-health.js | No matching BFF route. | Not ready. | Calls swayphics-ai for a health operation. This requires a fixed read-only action, response projection and provider/cost boundary. | Not migrated |
| admin-dashboard/innerme-autonomy.js | No matching BFF route. | Not ready. | Calls the innerme-autonomy Edge Function. Status reads and any autonomy-control action must be separated; no generic action proxy is permitted. | Not migrated |
| admin-dashboard/innerme-provider-usage.js | No matching BFF route. | Not ready. | Uses get_innerme_provider_health_summary RPC. Needs a fixed bounded read contract and verified permission/RLS source. | Not migrated |
| admin-dashboard/proposal-delivery.js | Implemented: proposal review board, send-for-review and review-link revocation. | Partial workflow coverage. | The current proposal send/revoke path is covered, but any additional quote, delivery-history or email-composition operation must be checked against the route contract. No general send-email proxy is exposed. | Not migrated |
| admin-dashboard/innerme-incidents.js | No matching BFF route. | Not ready. | Large multi-table incident, coordination, analysis and intervention surface. Human review, policy evaluation, approval and execution must remain separate R3 operations. | Not migrated |
| admin-dashboard/proposal-sales-handoff.js | Implemented: sales-handoff read and quote-item read. | Partial workflow coverage. | Accepted-quote client conversion and project creation are not exposed. Their guarded RPCs need fixed write routes and duplicate/concurrency tests. | Not migrated |
| admin-dashboard/admin-onboarding-assets.js | No matching BFF route. | Not ready. | Requires a fixed asset function route, client scoping and validated short-lived signed storage access. Arbitrary path/URL forwarding is prohibited. | Not migrated |
| admin-dashboard/admin-budget-receipts.js | No matching BFF route. | Not ready. | Direct budget-entry/receipt table and Storage operations include upload, download, preview and delete paths. Requires a read-only production RLS/Storage audit and a server-owned object-path contract before routes are designed. | Not migrated |
| admin-dashboard/tender-corporate-groups.js | Implemented: fixed-campaign read route only. | Partial workflow coverage. | Qualification/stage changes, consent/DNC changes, permission-request email and CRM promotion remain blocked: production has no authoritative campaign state-transition RPC/trigger, DNC is not irreversible, and CRM promotion is non-atomic. | Not migrated |
| admin-dashboard/innerme-trust-calibration.js | No matching BFF route. | Not ready. | Requires a source audit of trust evidence/review RPC permissions and strict separation between recorded trust stage and actual execution authority. | Not migrated |
| admin-dashboard/standard-lead-email-consent.js | Implemented: consent queue and grant/decline/revoke recording. | Partial workflow coverage. | Permission-request and marketing sends remain separate external communication operations. They are not exposed through the consent-record route or a generic email proxy. | Not migrated |
| admin-dashboard/innerme-predictive-intelligence.js | No matching BFF route. | Not ready. | Uses a predictive refresh RPC and forecast read. Needs bounded job semantics, provider/cost controls and a fixed response schema. | Not migrated |
| admin-dashboard/innerme-knowledge-intelligence.js | No matching BFF route. | Not ready. | Complex knowledge, execution plans, action proposals, evaluations and learning workflows. Requires a separate risk-tiered route plan; preserve verification, safety evaluation, approval and execution as distinct steps. | Not migrated |
| admin-dashboard/admin-settings-expanded.js | Implemented only for invoice partial-payment settings; no general Settings/automation route set. | Partial workflow coverage. | Identity/profile, workflow/invoice templates, notifications, dashboard preferences, governance, scorecard, automation, password recovery, calendar diagnostic and InnerMe health actions require separate fixed contracts. The module's generic getRows/upsert/updateRow/rpc helpers cannot be copied into the BFF. | Not migrated |
| admin-dashboard/business-assessments.js (BOF release-branch consumer) | Implemented: assessment list/detail, linked enquiry and CRM conversion. | Partial workflow coverage. | Manual-evidence create/update/withdrawal, retention holds and privacy-request intake/verification/status/access/correction/deletion are not covered or approved for production. | Not migrated |

### Shared shell and browser adapter

| Surface | Backend/client readiness | Current state |
|---|---|---|
| admin/index.html | BFF login endpoint and dormant client signIn() exist. | Still calls Supabase Auth directly and writes access/refresh tokens to localStorage. Not migrated. |
| admin-dashboard/index.html | BFF session/logout endpoints and dormant client getSession()/signOut() exist. | Still reads/refreshes localStorage tokens, verifies identity in the browser and makes direct Supabase requests. Not migrated. |
| admin-dashboard/admin-session-client.js | Implemented and validated as a dormant same-origin adapter. | Not loaded by either HTML page and not called by existing modules. This is a migration building block, not a live authentication mode. |

## 3. Coverage totals

The source-level inventory covers 20 existing token-consuming admin modules plus the BOF assessment workspace.

| Measure | Current result |
|---|---:|
| Consumers with any matching named BFF route | 12 of 21 |
| Consumers with partial backend route coverage | 8 of 21 |
| Consumers with no matching route | 9 of 21 |
| Existing consumer UIs migrated to the adapter | 0 of 21 |
| Shared login/dashboard shell migrated | No |
| Hosted Worker Preview completed | No |

“Any matching route” includes modules whose coverage is only partial; it does not mean the full workflow is ready. The readiness matrix is intentionally more conservative than a route-count measure.

## 4. Migration gates

1. **Finish route coverage before switching the shared login.** Do not use the adapter as a partial overlay while modules still construct Supabase bearer headers.
2. **Audit high-risk missing workflows first.** Storage-heavy budget receipts and onboarding assets require object ownership/path validation, upload size/content controls, private bucket confirmation and safe delete/compensation semantics.
3. **Keep high-risk InnerMe work separate.** Incident/intervention, knowledge/execution and trust workflows need verified operation permissions and distinct evaluation/review/approval/execution steps.
4. **Resolve known contract gaps.** The receipt UI's unsupported test-email action and the unimplemented Tender write-state machine must be addressed as separate reviewed changes, not disguised as generic BFF calls.
5. **Preserve existing capability.** Every module must pass a workflow regression after migration; any feature excluded from the first BFF version needs an explicit owner-approved decision, not silent removal.
6. **Migrate as one coordinated shell change.** Update login, dashboard bootstrap, readiness, logout, all 20 modules and BOF together. Keep unrelated local preferences/notes intact.
7. **Hosted verification and rollout remain separate gates.** Synthetic CI does not replace a non-production hosted Preview, admin/non-admin/owner/revoked-session tests, audit review, rollback rehearsal and production-secret approval.

## 5. Next module selected for permission audit

**admin-dashboard/admin-budget-receipts.js** is the next candidate for a read-only permission audit. It is wholly uncovered by the BFF, and it performs private Storage operations as well as budget-entry and receipt-record reads/writes. Before designing any route, inspect the live table grants/RLS, bucket visibility/policies and metadata-to-object ownership relationship. Do not implement arbitrary object-path access or expose signed URLs until those checks establish a safe server-owned path model.

The other entirely uncovered modules are grouped by risk and breadth: onboarding assets; InnerMe workspace health/autonomy/provider usage; incidents/interventions; trust calibration; predictive intelligence; and knowledge/execution intelligence. They should be audited individually rather than handled through a catch-all proxy.

## 6. Validation and change control

The shared browser client passed its 13-test suite in workflow run #50317804832. That same run passed all 74 site-validation steps, including BFF Node (90/90), route-contract (21/21), Workerd runtime (16/16) and admin routing (10/10). This run was on the browser-client code head; later commits were documentation-only.

The current login page, dashboard shell and 21 credential-consuming workflows remain unmodified by the adapter. No production schema, Edge Function, RLS policy, bucket, Auth setting, Cloudflare secret, Worker deployment, route or billing setting was changed as part of this readiness assessment.
