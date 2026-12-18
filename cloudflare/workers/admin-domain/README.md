# Swayphics Admin subdomain

The Cloudflare Worker serves only the existing private administration surfaces from the
GitHub Pages origin:

- `https://admin.swayphics.co.za/` redirects to `/admin/` (sign-in).
- `/admin-dashboard/` serves the existing dashboard.
- `/admin-dashboard/bank-reconciliation.html` serves the standalone reconciliation tool.
- The Worker allows only the specific root assets required by the admin shell and the
  Sentry tunnel endpoint. Other paths and methods are rejected.

The login and dashboard remain on the same origin so Supabase session tokens held in
`localStorage` continue to be shared between those pages. A first sign-in on this new
subdomain is required because browser storage is origin-scoped.

## Cloudflare

- Zone: `swayphics.co.za`
- DNS: proxied CNAME `admin` -> `swayphics.co.za`
- Worker route: `admin.swayphics.co.za/*`
- Worker script: `swayphics-admin-domain`

Deploy with Wrangler from this directory:

```sh
npx wrangler deploy
```

## Admin session BFF prototype

The coordinated migration inventory is documented in [`docs/admin-session-consumer-inventory.md`](../../../docs/admin-session-consumer-inventory.md). It identifies the login/dashboard shell, 20 existing token-consuming admin modules, the BOF assessment workspace, unrelated localStorage uses, and the endpoint-contract work required before a full BFF migration.


The release branch contains an **isolated prototype**, not an enabled production login flow.

Source:
- `admin-session-router.mjs` — same-origin API routing, Origin/Fetch-Metadata checks, and opaque `HttpOnly` cookie handling.
- `admin-session-do.mjs` — one Durable Object instance per browser session.
- `admin-session-core.mjs` — Supabase Auth, active-admin verification, encrypted session persistence, refresh serialization, and the fixed assessment/CRM/finance/consent/commercial BFF operations.
- `admin-dashboard/admin-session-client.js` — dormant same-origin browser client for `/api/login`, `/api/session`, `/api/logout` and named `/api/admin/*` routes. It uses the HttpOnly cookie and never reads localStorage or sends a browser bearer token. It is not included in either live login or dashboard HTML.
- `scripts/admin-session-bff.test.mjs` — Node tests with mocked Supabase responses and mocked Durable Object storage.
- `scripts/admin-session-client.test.cjs` — browser-client contract tests using a mocked fetch implementation and an isolated VM context.
- `package.json`, `vitest.config.mjs` and `test/admin-session-runtime.test.mjs` — Cloudflare Workers Vitest integration tests using the local Miniflare/workerd runtime, a SQLite-backed Durable Object, and mocked Supabase HTTP responses.

The prototype uses the existing `public.is_swayphics_admin()` function. The current production function returns true only when the authenticated user has an active row in `public.admin_users`. Every protected BFF request checks both the Supabase Auth user endpoint and that function; no client-supplied role is trusted.

### What the prototype covers

- `POST /api/login`
- `GET /api/session`
- `POST /api/logout`
- `GET /api/admin/manual-payments/queue`
- `POST /api/admin/manual-payments`
- `GET /api/admin/bank-transfers/queue`
- `GET /api/admin/bank-transfers/:submission_id/proof`
- `POST /api/admin/bank-transfers/:submission_id/approve`
- `POST /api/admin/bank-transfers/:submission_id/reject`
- `GET /api/admin/leads/email-consent`
- `POST /api/admin/leads/:lead_id/email-consent`
- `GET /api/admin/tender-corporate-groups`
- `GET /api/admin/payment-receipts/queue`
- `POST /api/admin/payment-receipts/:payment_id/send`
- `GET /api/admin/invoices/partial-payment`
- `PUT /api/admin/invoices/:invoice_id/partial-payment`
- `GET /api/admin/yoco-test-payments/cleanup-candidates`
- `GET /api/admin/manual-test-eft/void-status`
- `POST /api/admin/manual-test-eft/void`
- `POST /api/admin/yoco-test-payments/:payment_id/cleanup`
- `GET /api/admin/payment-reconciliation/overview`
- `GET /api/admin/payment-reconciliation/cases/:case_id/history`
- `POST /api/admin/payment-reconciliation/cases/:case_id/evidence`
- `POST /api/admin/payment-reconciliation/cases/:case_id/status`
- `GET /api/admin/bank-statements/imports`
- `GET /api/admin/bank-statements/imports/:import_id`
- `GET /api/admin/bank-statements/imports/:import_id/review-pool`
- `POST /api/admin/bank-statements/imports`
- `POST /api/admin/bank-statements/lines/:line_id/review`
- `GET /api/admin/budget/expenses-and-receipts`
- `GET /api/admin/budget/receipts/:receipt_id/download`
- `GET /api/admin/proposals/review-board`
- `GET /api/admin/sales-handoff`
- `GET /api/admin/quotes/:quote_id/items`
- `GET /api/bof/assessments`
- `GET /api/bof/assessments/:uuid`
- `POST /api/bof/convert`

The Supabase access and refresh tokens are encrypted with AES-256-GCM before they are persisted in the per-session Durable Object. Version 2 envelopes include a key ID, a fresh 96-bit IV and key-ID-bound additional authenticated data. The `SESSION_ENCRYPTION_KEYRING` secret supports a current key plus retained previous keys; sessions are rewrapped under the current key the next time they are accessed. A removed or unknown key ID invalidates the session. The browser receives only a random 256-bit opaque cookie with `Secure`, `HttpOnly`, `SameSite=Lax` and `Path=/`; no cookie `Domain` attribute is set. A per-object request queue serializes the full session request lifecycle, including remote refresh, so requests for one browser session cannot race refresh-token rotation. Session lifetime is an absolute eight hours; the Durable Object alarm is scheduled for that expiry and deletes abandoned session storage if the browser never calls logout. Request bodies are capped at 16 KB while streaming into the session actor, except the exact `POST /api/admin/bank-statements/imports` route, which has a dedicated 12 MiB streaming cap to support up to 10,000 normalized rows. The normal 16 KB cap remains unchanged for all other routes. The Worker also limits each Cloudflare-provided client IP to eight sign-in attempts per 15-minute window. The address is combined with the separate `LOGIN_RATE_LIMIT_HMAC_KEY` through HKDF/HMAC to derive the limiter object's identifier; routine session-encryption key rotation leaves this rate-limit namespace unchanged, and the raw address is not written to storage.

The manual-payment, bank-transfer, payment-receipt, invoice partial-payment, owner-only test-payment maintenance, Yoco reconciliation, bank-statement, Standard Lead consent, Tender read-only, proposal review-board and sales-handoff read routes are isolated BFF vertical slices only. Budget Receipt reads require the server-side owner predicate, use fixed table projections, strip storage paths and issue 120-second signed URLs only after verifying the linked expense and private-bucket path. Upload/delete remain excluded pending idempotent object/metadata recovery. Manual-payment, bank-transfer and receipt routes call their fixed Edge Functions with the server-held administrator user token; each function performs its own JWT/active-admin check and keeps service-role-only operations internally. Bank-transfer proof links are restricted to the fixed private bucket and 300-second lifetime. Receipt delivery uses the existing claim/idempotency flow; the BFF never calls the mail provider or claim RPC. Invoice partial-payment settings use a fixed invoices projection and the authenticated admin_set_invoice_payment_settings RPC; the BFF accepts only the partial-payment toggle/deposit fields and fixes online payment plus Paystack server-side. Reconciliation reads are fixed to the Yoco test environment; evidence/status writes use only their two fixed authenticated RPCs, preserve case locks and actor-attributed history, and return 409 on stale expected versions. Evidence writes have no database idempotency key, so uncertain outcomes require a case-history refresh before retrying. Bank-statement routes use a separate owner-only `is_swayphics_owner()` check on every request and the existing `SECURITY INVOKER` RPCs; RLS remains in force. R4 test-payment maintenance routes also require the server-side owner predicate before any data access. Manual EFT void is pinned to one exact R700 transaction; Yoco cleanup is bound to the path payment ID and rechecks the current candidate list before invoking the owner-only audited RPC. Neither route family is a general-purpose payment deletion API. The import route alone has a 12 MiB streaming limit to support up to 10,000 validated normalized rows; all other BFF requests retain the 16 KB cap. The existing manual-payment, bank-transfer, receipt, `yoco-invoice-settings.js`, `bank-reconciliation-import.js` and test-payment maintenance UI modules have **not** been migrated and still use browser-held Supabase tokens. The public BOF page and other dashboard consumers also remain on that prior model. Manual evidence and privacy-request workflows are not exposed through this prototype. The existing receipt test-email button calls an action unsupported by the current Edge Function source, so no test-email BFF route is exposed.  Standard Lead consent is limited to a fixed queue/read projection and a fixed active-admin/row-lock consent RPC; permission-request and marketing email sends are not exposed through the BFF, and the existing standard-lead-email-consent.js UI remains on localStorage tokens. The production financial permission review is recorded in [`docs/admin-bff-financial-permission-audit.md`](../../../docs/admin-bff-financial-permission-audit.md), and the Standard Lead consent permission review is recorded in [`docs/admin-bff-crm-consent-permission-audit.md`](../../../docs/admin-bff-crm-consent-permission-audit.md). The commercial read routes use fixed projections and the session-held user token: the proposal board excludes `quote_review_links.token_hash`, the accepted-sale handoff verifies quote/agreement/project linkage, and quote items are bound to the quote UUID in the route. These routes are read-only; proposal issuance/revocation, CRM conversion and project creation remain separate, audited RPC operations. See [`docs/admin-bff-commercial-read-permission-audit.md`](../../../docs/admin-bff-commercial-read-permission-audit.md). The existing proposal-delivery.js and proposal-sales-handoff.js modules have not been migrated and still use localStorage bearer tokens. The Tender campaign permissions, DNC state-transition limitation and non-atomic CRM promotion are recorded in [`docs/admin-bff-tender-corporate-groups-permission-audit.md`](../../../docs/admin-bff-tender-corporate-groups-permission-audit.md). Only its fixed GET read route is exposed; the current Tender UI remains on localStorage tokens. Campaign workflow/consent/DNC writes, email and CRM promotion are not BFF routes. The existing admin-budget-receipts.js UI remains on localStorage tokens; the new owner-only list/preview routes are not a UI migration.

### Synthetic test commands

From the repository root:

```sh
node --test scripts/admin-session-bff.test.mjs
node --test scripts/admin-session-client.test.cjs
cd cloudflare/workers/admin-domain
npm install --no-audit --no-fund
npm test
```

The Workers runtime suite overrides the Wrangler production Supabase variables with a synthetic `bof-runtime-test.supabase.co` endpoint, a test-only publishable key and a fixed test-only keyring containing a synthetic 32-byte key. Supabase requests are intercepted by MSW. It checks the real local Workerd/Miniflare Durable Object binding, encrypted SQLite-backed storage, token refresh, active-admin denial, session alarm cleanup and per-IP throttling. Latest PR validation run [#50321856841](https://github.com/NtandoSway7929/SWA/actions/runs/50321856841) completed successfully on prototype commit `90a3b835b56b77250a1f0403bc62fe42f80bb8bd`: all 75 site-validation workflow steps passed. Focused suites passed: admin routing (10/10), mocked Node BFF backend (95/95), dormant browser-client tests (13/13), route-contract/financial-permission tests (22/22), and Workerd/Miniflare Durable Object runtime tests (17/17). Budget Receipt tests cover owner rejection, fixed expense/receipt projections, metadata-owned path validation, private-bucket signed previews and the 120-second URL. The branch has since received documentation-only updates and is currently 3 commits behind main. Hosted Preview has not been performed. Tests use synthetic Supabase responses, not production sessions or a deployed Worker.

The Node suite uses in-memory Durable Object storage. It covers the fixed manual-payment, bank-transfer, receipt, Yoco reconciliation and owner-only bank-statement routes, including the route-specific 12 MiB import allowance, 10,000-row validation, owner denial, fixed import/review RPC payloads, pagination, owner-only budget receipt list/preview, storage-path binding, private-bucket signing and proof that ordinary BFF mutations remain capped at 16 KB. The separate Workers Vitest suite uses the real local Workerd/Miniflare runtime and SQLite-backed Durable Object binding, while intercepting Supabase HTTP and Edge Function calls. Neither suite signs in to production, accesses assessment records, creates Cloudflare resources or deploys a Worker.

### Local runtime safety

Do not run a local Wrangler development server against the production Supabase project. The BFF router rejects localhost requests unless `BFF_ENVIRONMENT=test` is set and the configured project is non-production. The Workers Vitest configuration supplies a synthetic test hostname, a test-only publishable key, a test-only session keyring and a separate test-only rate-limit HMAC key, and MSW intercepts the outbound Auth/PostgREST requests. It does not require a real Supabase project. A hosted Worker Preview still needs a separate non-production environment and owner approval.

The tracked Wrangler configuration declares the SQLite Durable Object binding and migration for the eventual Worker version. It does not create the namespace until a deployment/migration is performed. No Worker deployment, secret provisioning, route update or resource creation was performed as part of this prototype.

### Remaining security and release blockers

- Verify the eight-attempt/15-minute limiter against the actual Cloudflare `CF-Connecting-IP` header in a hosted Preview. The local runtime suite only proves the Worker behavior with a synthetic header.
- Provision and protect `SESSION_ENCRYPTION_KEYRING` only after owner approval; complete the sealed backup, restore drill, rotation records, retired-key deletion and incident-revocation procedure. No production keyring is currently provisioned.
- The local Cloudflare Workers Vitest suite exercises the actual Durable Object class, SQLite storage, alarms and BFF routes with a synthetic Supabase hostname and is now passing in GitHub Actions. It does not replace hosted preview verification of the deployed Cloudflare edge and `CF-Connecting-IP` provenance.
- Migrate the login page and every dashboard token consumer to the BFF. Do not enable this partial prototype while the old browser token system remains active.
- Add BFF endpoints for the existing manual-evidence and privacy-request workflows only after their backend and owner/privacy approvals exist.
- Complete the dashboard regression suite, hosted admin/non-admin tests, and security review.
- Obtain explicit owner approval before creating Cloudflare resources, provisioning production secrets or deploying a Worker version.

**Do not run `wrangler deploy` for this branch.** The existing deployed Worker and route remain unchanged.
