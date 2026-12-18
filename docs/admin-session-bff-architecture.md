# Swayphics Admin Session Architecture Decision

**Status:** Proposed architecture for implementation and review. Not approved for deployment.
**Date:** 18 December 2026
**Scope:** Shared Swayphics admin authentication, including BOF assessment administration.

## Decision

Do not implement a separate BOF-only authentication system. The current admin login and multiple dashboard modules share the same Supabase access-token and refresh-token keys. A BOF-only cookie session would create two competing session lifecycles and would not remove the existing dashboard's browser-readable bearer tokens.

The target is one same-origin backend-for-frontend (BFF) session boundary on `admin.swayphics.co.za`, implemented through the existing Cloudflare Worker route, subject to Cloudflare capability, cost and security verification.

## Current state verified from repository source

- `admin/index.html` sends credentials directly to Supabase Auth and writes access and refresh tokens to `localStorage`.
- Dashboard modules read the same keys, and some modules implement their own refresh requests.
- `admin-dashboard/business-assessments.js` currently implements its own refresh path and reads the same browser token keys.
- `cloudflare/workers/admin-domain/worker.mjs` currently proxies allowlisted static GET/HEAD requests and the Sentry tunnel. It explicitly removes cookies and Authorization headers before proxying to GitHub Pages. It does not provide authentication or a server-side session store.
- The admin subdomain is same-origin for the login and dashboard, but origin-scoped browser storage does not protect tokens from same-origin JavaScript.

## Target request and session model

1. Browser submits credentials over HTTPS to a same-origin Worker BFF login endpoint. The Worker exchanges them with Supabase Auth using the project's publishable key.
2. The Worker verifies the authenticated identity and the Swayphics administrator authorization predicate against the authoritative server-side source. It must not rely on user-editable metadata or a browser-supplied role.
3. The Worker creates a high-entropy opaque session identifier. Supabase access and refresh tokens are retained server-side in a protected session store; the browser receives only a cookie containing the opaque identifier.
4. Cookie attributes: `HttpOnly`, `Secure`, `SameSite=Strict` where compatible with the verified login flow, narrow `Path`, no broad `Domain`, and bounded expiry. Cookie lifetime must not exceed the server-side session lifetime.
5. Authenticated dashboard data requests go through same-origin BFF endpoints. The Worker resolves the opaque session, validates the session and admin authorization, and calls Supabase using the server-held user access token. The browser never receives Supabase access or refresh tokens.
6. Refresh is serialized per session. The session store must use an atomic compare-and-swap or equivalent concurrency control so two concurrent requests cannot race a one-time refresh token rotation. On successful rotation, the new token pair is persisted before returning a response.
7. Logout revokes the Supabase session where possible, invalidates the server-side session, and expires the cookie. Password changes, account disablement and authorization changes must have a defined revocation path.
8. State-changing requests require strict Origin validation and CSRF protection (anti-CSRF token or equivalent double-submit strategy). CORS must not permit arbitrary origins. Responses containing session or private admin data must be `Cache-Control: no-store`.
9. All server-side errors and logs must redact credentials, cookies, authorization headers, session identifiers and request bodies containing secrets.

## Storage and platform constraints

Do not assume a Worker isolate's memory is durable or shared between requests. Do not use eventually consistent storage as the sole coordination mechanism for rotating single-use refresh tokens.

Before selecting D1, Durable Objects, KV or another store:
- Verify current Cloudflare product availability and free-tier limits for this account.
- Verify encryption-at-rest and application-level encryption/key-management requirements.
- Verify transactional or per-session serialization semantics.
- Confirm expiry, cleanup, backup, recovery and deletion behaviour.
- Estimate request volume and costs. No paid plan, add-on, new resource or billing change without explicit approval.

Do not store raw Supabase refresh tokens in plaintext in KV, logs, analytics or browser storage. If the chosen platform cannot provide a safe and affordable session store, stop and present the constraint rather than weakening the design.

## Migration sequence

### A. Inventory and compatibility
- Enumerate every admin module that reads or writes the shared token keys or calls Supabase Auth refresh directly.
- Classify each module by protected data/action and map it to a BFF endpoint.
- Preserve existing dashboard functions, CRM workflows, payment controls, reconciliation and sign-out behaviour.
- Identify modules that can use direct browser-to-Supabase calls only if they do not require privileged admin data; do not leave bearer tokens in the browser as a compatibility shortcut.

### B. Build and verify the BFF in isolation
- Implement login, session check, refresh, logout and narrowly scoped data endpoints.
- Keep the existing static page proxy allowlist separate from BFF API routes.
- Add strict method/path allowlists, Origin/CSRF checks, cookie flags, rate limits and safe error responses.
- Verify admin authorization server-side on every protected operation; RLS remains an independent control.
- Add tests for unauthenticated access, non-admin users, forged cookies, expired/revoked sessions, CSRF, cross-origin requests, concurrent refresh, replay, logout, account disablement and session-store failure.
- Test with synthetic accounts and records only.

### C. Migrate the shared login and dashboard
- Replace direct browser credential exchange with BFF login.
- Replace browser token reads and independent refresh implementations with same-origin BFF requests.
- Remove browser token persistence and stale-token fallback paths only after every dependent module has migrated.
- Ensure multiple tabs share the opaque cookie session without exposing tokens to JavaScript.
- Verify logout invalidates all server-side session state and that all tabs return to sign-in.

### D. BOF-specific verification
- Verify BOF assessment listing, detail view and CRM conversion through BFF endpoints.
- Verify no BOF browser bundle or network response exposes access/refresh tokens.
- Verify admin/non-admin access, duplicate conversion protection and assessment-history integrity.
- Keep manual evidence review and privacy-request workflows disabled until their backend, operating procedure and owner/privacy approvals are complete.

### E. Rollout
- Complete security review and signed owner approval.
- Verify Cloudflare routing, secrets, session store, logging and rollback in an isolated staging environment.
- Roll out only after hosted synthetic tests pass.
- Do not merge or deploy this architecture as part of PR #505 until the release owner explicitly approves the implementation and any required platform resources.

## Explicit non-goals

- No BOF-only parallel login/session system.
- No service-role key or Supabase secret key in browser code.
- No trust in client-supplied admin role claims.
- No direct database bypass of RLS.
- No session tokens in URLs, browser storage, analytics or logs.
- No assumption that HttpOnly cookies alone prevent CSRF or XSS-driven authenticated actions.
- No Cloudflare deployment, DNS change, production Supabase change or paid resource creation in this decision.

## Acceptance criteria

- [ ] All admin modules and token consumers are inventoried.
- [ ] One shared BFF session lifecycle replaces browser-readable Supabase tokens.
- [ ] Session storage and refresh serialization are proven safe under concurrent requests.
- [ ] Cookie, CSRF, Origin, authorization, RLS and cache controls pass automated tests.
- [ ] Admin and non-admin hosted synthetic tests pass.
- [ ] BOF data operations use the shared BFF and expose no Supabase bearer tokens.
- [ ] Existing admin functionality is regression-tested.
- [ ] Security review, owner approval, staging approval and rollback plan are recorded.

## Initial token-consumer inventory

A repository search on 18 December 2026 confirms these production admin source files consume the shared token keys or implement direct refresh logic. This is an initial inventory, not proof that every consumer has been found; repeat a repository-wide search before implementation and include dynamically loaded modules.

- Login and dashboard shell:
  - `admin/index.html`
  - `admin-dashboard/index.html`
  - `admin-dashboard/admin-settings-expanded.js`
- BOF:
  - `admin-dashboard/business-assessments.js`
- Finance and reconciliation:
  - `admin-dashboard/payment-receipts.js`
  - `admin-dashboard/admin-manual-payments.js`
  - `admin-dashboard/bank-transfer-review.js`
  - `admin-dashboard/yoco-invoice-settings.js`
  - `admin-dashboard/yoco-reconciliation.js`
  - `admin-dashboard/bank-reconciliation-import.js`
  - `admin-dashboard/admin-budget-receipts.js`
- CRM, onboarding and proposals:
  - `admin-dashboard/proposal-delivery.js`
  - `admin-dashboard/proposal-sales-handoff.js`
  - `admin-dashboard/admin-onboarding-assets.js`
  - `admin-dashboard/standard-lead-email-consent.js`
  - `admin-dashboard/tender-corporate-groups.js`
- InnerMe/admin intelligence:
  - `admin-dashboard/innerme-workspace-health.js`
  - `admin-dashboard/innerme-autonomy.js`
  - `admin-dashboard/innerme-provider-usage.js`
  - `admin-dashboard/innerme-incidents.js`
  - `admin-dashboard/innerme-trust-calibration.js`
  - `admin-dashboard/innerme-predictive-intelligence.js`
  - `admin-dashboard/innerme-knowledge-intelligence.js`

The same search also surfaced browser smoke tests that intentionally seed synthetic token values. Those test fixtures must be migrated to a supported test-auth mechanism, but they are not production token consumers.

## Cloudflare environment feasibility check (read-only, 18 December 2026)

The authenticated Cloudflare account was inspected without changing resources.

- The existing `swayphics-admin-domain` Worker is deployed on the `admin.swayphics.co.za/*` route.
- Its deployed architecture currently has no D1 database binding and no Durable Object namespace binding.
- The account-level D1 database list returned zero databases.
- The account-level Durable Object namespace list returned zero namespaces.
- The current Worker has logging and tracing disabled. Enablement and retention implications must be reviewed before any sensitive session data is handled.
- No D1 database, Durable Object namespace, secret, binding, Worker version or route was created or changed.

### Storage direction

The first candidate to evaluate is a SQLite-backed Durable Object dedicated to the admin session boundary, because the session refresh lifecycle needs per-session coordination and strongly consistent state. Cloudflare documents SQLite-backed Durable Objects as available on Workers Free with plan limits; their storage and row usage must still be monitored, and operations beyond Free limits can fail. D1 is also available on Free and Paid plans, but the account currently has no D1 database. Neither product should be provisioned until the actual account plan, current limits, data-retention controls, backup/recovery, secret encryption and operational costs are verified and the owner approves resource creation.

Do not use KV as the sole source of truth for refresh-token rotation because its eventual-consistency model is not an appropriate substitute for the required per-session coordination.

Reference: Cloudflare Durable Objects pricing and limits:
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/platform/limits/
- https://developers.cloudflare.com/workers/platform/storage-options/

## Shared admin session consumer inventory

The full source-level consumer map is maintained in [`admin-session-consumer-inventory.md`](admin-session-consumer-inventory.md). It covers the login form, dashboard shell, global refresh/identity contract, 20 existing admin token-consuming modules, the BOF assessment workspace, and non-authentication localStorage uses that must be preserved. Do not migrate the BOF page alone or enable mixed localStorage/BFF authentication.

## Local BFF prototype implementation status (18 December 2026)


A first non-production prototype has now been added on PR #505 under `cloudflare/workers/admin-domain/`:

- `admin-session-router.mjs`: same-origin endpoint allowlist, exact Origin validation for mutations, Fetch Metadata check, bounded JSON bodies, opaque `__Host-` cookie and no-store responses.
- `admin-session-do.mjs`: per-session Durable Object entry point.
- `admin-session-core.mjs`: password sign-in, remote Supabase identity verification, `public.is_swayphics_admin()` check, encrypted AES-GCM session persistence, serialized refresh, logout, fixed manual-payment queue/record, bank-transfer queue/proof/approve/reject and payment-receipt queue/send routes via their independently JWT/admin-verifying Edge Functions, invoice partial-payment queue/save routes via the fixed authenticated admin_set_invoice_payment_settings RPC, owner-only fixed R700 manual EFT status/void and candidate-rechecked Yoco test-payment cleanup routes via audited SECURITY DEFINER RPCs, read-only Yoco test reconciliation overview/case-history routes via the existing read-only Edge Function, plus named evidence/status routes via the existing authenticated SECURITY DEFINER RPCs, Standard Lead consent queue/response-recording routes via the active-admin SECURITY DEFINER consent RPC, fixed read-only Tender campaign retrieval and proposal review-board/sales-handoff/quote-item projections, owner-only bank-statement import/detail/review-pool/line-review routes via the existing SECURITY INVOKER RPCs, owner-only budget expense/receipt list and signed-preview reads with server-validated object-path binding, assessment list/detail, linked enquiry and CRM conversion endpoints.
- `worker.mjs`: routes only the explicitly allowed `/api/*` endpoints to the BFF and preserves the existing static-page/Sentry proxy behaviour.
- `admin-dashboard/admin-session-client.js`: dormant same-origin browser API adapter for BFF login/session/logout and named admin routes. It uses `credentials: "same-origin"`, no-store JSON requests and an HttpOnly-cookie session; it rejects external origins, unsupported methods and custom transport options. It contains no localStorage/token handling.
- `scripts/admin-session-client.test.cjs`: 13 isolated tests for authentication request shapes, same-origin enforcement, path/method/body constraints, error handling, abort/network failures and absence of browser bearer-token storage.
- `wrangler.toml`: declares a SQLite-backed Durable Object binding and class migration for a future deployment.
- `scripts/admin-session-bff.test.mjs`: mocked Node test suite for auth, encryption-at-rest envelope, refresh rotation, concurrent requests, role revocation, invalid conversion, request origin/CSRF controls, cookie properties, assessment/contact-request retrieval, conversion and logout.
- `cloudflare/workers/admin-domain/test/admin-session-runtime.test.mjs`, `vitest.config.mjs` and the pinned test package: Cloudflare Workers Vitest integration suite exercising the actual local Workerd/Miniflare SQLite Durable Object binding with synthetic Supabase HTTP handlers.

The prototype still has **no deployed BFF**. The existing login page and every dashboard module still use the previous browser-localStorage token architecture. The prototype's API routes are therefore not enabled in the live dashboard.

### Validation status

GitHub Actions run [#50317804832](https://github.com/NtandoSway7929/SWA/actions/runs/50317804832) completed successfully on the browser-client code head `6a290f72c7064bd7dc2013ccf0578953bbddf4ff`. All **74/74 site-validation workflow steps** passed. Focused suites passed: admin routing **10/10**, mocked BFF authentication/session tests **90/90**, dormant browser-client tests **13/13**, route-contract and financial-permission tests **21/21**, and local Cloudflare Workers Workerd/Miniflare SQLite Durable Object runtime tests **16/16**. Commercial read coverage verifies quote/review/accepted-agreement/project/client links, fixed quote-item scoping and review-link token-hash exclusion. The run also covered Tender and Standard Lead controls, BOF integration, homepage selected-work contrast, inline JavaScript and CSP inventory (53 pages, 119 style attributes).

The adapter is not loaded by either login or dashboard HTML and does not change the current authentication flow. The current login and dashboard still use the prior localStorage token model; no BFF is deployed. The branch has since received documentation-only updates and is currently 3 commits behind main.

This is CI evidence only. Hosted Worker Preview verification has not been performed: the deployed admin Worker has previews disabled, and the prototype has not been deployed with its Durable Object binding. The BFF remains disabled in production. No production secret has been provisioned.


### Current endpoint coverage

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
- `GET /api/bof/assessments/:uuid/enquiry`
- `POST /api/bof/convert`

Manual evidence, evidence withdrawal, retention management and privacy-request endpoints are intentionally not included. They are not backed by the verified production schema and have separate owner/privacy approval requirements. The bank-statement BFF routes have a dedicated R4 owner predicate; only the import POST receives a 12 MiB stream cap and every other route keeps the 16 KiB default. The existing bank-reconciliation-import.js UI still uses localStorage tokens and is not yet migrated. The manual-payment, bank-transfer, receipt, invoice partial-payment and owner-only test-payment maintenance prototype routes are not yet wired into the current admin UI; these modules still use localStorage bearer tokens. The current receipt test-email button sends an action unsupported by the Edge Function source and is intentionally not included in BFF routes. The proposal review-board, sales-handoff and quote-item reads are implemented in the isolated prototype with fixed projections, row limits, relationship validation and review-link token-hash exclusion. The existing proposal-delivery.js and proposal-sales-handoff.js UI modules remain on localStorage tokens; proposal issue/revoke, accepted-quote conversion and project creation remain separate write RPCs. See `docs/admin-bff-commercial-read-permission-audit.md`. Reconciliation evidence/status routes are now implemented in the isolated prototype; the current yoco-reconciliation.js UI still uses the localStorage token path and has not been migrated. The evidence RPC has no idempotency parameter, so ambiguous outcomes require a history refresh before another submission. The read-only financial authorization findings are documented in `docs/admin-bff-financial-permission-audit.md`. The Tender campaign review is documented in `docs/admin-bff-tender-corporate-groups-permission-audit.md`; only the fixed GET route is implemented. Campaign workflow/DNC/consent writes, campaign email and CRM promotion remain excluded because the production schema has no state-transition triggers/RPCs or atomic promotion operation. Standard Lead consent queue/response recording is now implemented in the isolated prototype; the existing standard-lead-email-consent.js UI remains on localStorage tokens. Permission-request and marketing email sends remain separate proposed operations and are not exposed through the BFF. See `docs/admin-bff-crm-consent-permission-audit.md` for the production consent ACL/RLS review. Budget Receipt upload/delete routes remain unimplemented because the current two-resource workflow needs safe idempotent partial-failure recovery; see `docs/admin-bff-budget-receipts-permission-audit.md`. The current admin-budget-receipts.js UI remains on localStorage tokens.

### Known remaining controls

- The prototype enforces eight sign-in attempts per 15-minute window per Cloudflare-provided client IP using a rate-limit record in the Durable Object namespace. The IP is used only as HMAC input under a purpose-specific HKDF-derived key; the raw IP is not persisted. Local Node and Workerd tests cover the rate limit with synthetic headers. Hosted verification must still confirm the real `CF-Connecting-IP` header behavior.
- A security review found that the HTTP size limiter read a cloned request stream. Because cloning tees the stream, the unread original branch could continue buffering while the clone was checked. The router now consumes the original request body directly and cancels it as soon as the 16 KB cap is exceeded. The regression test asserts that the original stream's `cancel()` handler runs; it passed in the current CI run.
- When the active-admin predicate is revoked, the session actor deletes the encrypted record and returns `403`; the HTTP router now also expires the `__Host-sway_admin_session` cookie on that response. The new HTTP-level regression test verifies the `Max-Age=0`, `HttpOnly` and `Secure` cookie attributes.
- The prototype now uses a versioned AES-GCM envelope and a multi-key `SESSION_ENCRYPTION_KEYRING` with key-ID-bound additional authenticated data. Previous-key decryption, lazy rewrapping and early-retirement invalidation are covered by Node tests. No real keyring has been generated, provisioned or deployed; custody, backup/restore drills and production deletion procedures remain open.
- The prototype's current session expiry is absolute and fixed at eight hours.
- Supabase refresh-token rotation has an unavoidable ambiguous-network-outcome case: if the provider rotates a token but the response is lost before the BFF persists the new pair, the user may need to sign in again. The implementation fails closed rather than returning a token to the browser.
- The BFF now has a local Workerd/Miniflare runtime suite in CI, but has not been exercised on a hosted Cloudflare Preview or deployed Worker.
- The static admin login and all token-consuming modules have not been migrated. No release claim should imply the localStorage exposure has been remediated.
- No Cloudflare resources, routes, secrets or Worker versions have been deployed or created.

## Session encryption key lifecycle (prototype)

The single-key prototype setting has been replaced by one versioned secret binding named `SESSION_ENCRYPTION_KEYRING`. Its value is a JSON object with an active key identifier and a map of key identifiers to Base64-encoded keys:

```json
{
  "activeKeyId": "key-2026-12-a",
  "keys": {
    "key-2026-12-a": "<base64-encoded 32-byte random key>",
    "key-2026-11-b": "<previous base64-encoded 32-byte key>"
  }
}
```

This is a schema example only. It contains no real key material. The parser rejects a missing or malformed ring, a missing active key, invalid key identifiers, non-canonical Base64, any key that is not exactly 32 bytes, or more than eight retained keys. The keyring must be provisioned as a Cloudflare Worker **Secret**, not as a plaintext `[vars]` entry in `wrangler.toml`, a repository file, or a CI log. The repository contains no production keyring. The login throttle uses a separate 32-byte `LOGIN_RATE_LIMIT_HMAC_KEY` Worker Secret as its HKDF root; it is not derived from or reused as a session-encryption key. Routine session key rotation therefore does not reset per-IP throttle counters.

Each stored session envelope is version 2 and contains `keyId`, a fresh 96-bit random AES-GCM IV, and ciphertext. The key ID and envelope version are bound into AES-GCM additional authenticated data (`swayphics-admin-session:v2:<keyId>`), so changing the key ID cannot redirect decryption to another retained key. The old prototype envelope format (version 1) is not migrated. Since the BFF has never been deployed, no live production sessions should exist in that format; any local prototype records using it must be invalidated and users must sign in again.

### Planned rotation procedure

1. Generate a new independent 256-bit key using a cryptographically secure random-number generator and assign it a new non-secret key ID. Never derive an encryption key from a password, publishable key, IP address or another application secret.
2. Prepare a new `SESSION_ENCRYPTION_KEYRING` value containing the new active key and every still-retained previous key. Apply the entire keyring as one secret value so the active identifier and corresponding key are not maintained as separate secret settings.
3. On the Worker version using that ring, new and re-saved sessions are encrypted with the active key. When a request encounters a session encrypted under a retained previous key, the session actor decrypts it and re-encrypts it under the active key before continuing.
4. Retain each previous key for at least 24 hours after rotation. The BFF session lifetime is an absolute eight hours; the additional retention window provides time for active sessions to be rewrapped and for Durable Object expiry alarms to clear abandoned records. Do not remove an old key early merely because recently active sessions have migrated.
5. After the retention window, remove the retired key from the keyring. Sessions still encrypted under a removed key fail closed, their server-side record is deleted on access, and the HTTP layer expires the browser cookie. The alarm remains responsible for clearing abandoned records after their absolute expiry.
6. Record the rotation date, key ID, approver and retirement date in a non-secret change record. Never record key bytes or secret values there.

For an emergency compromise, remove the compromised key from the active keyring immediately and make a new key active. This intentionally invalidates sessions encrypted under that key. Rotate affected Supabase sessions separately through the approved Supabase incident procedure if token exfiltration is suspected; the current per-session Durable Object layout does not provide a global enumeration mechanism for revoking every provider session automatically.

### Recovery and deletion

Maintain sealed recovery copies of the currently approved `SESSION_ENCRYPTION_KEYRING` and `LOGIN_RATE_LIMIT_HMAC_KEY` in an owner-controlled encrypted secret vault, separate from GitHub and the Cloudflare Worker deployment configuration. Restrict access, record access, and test restoration in an isolated environment before the first production deployment and after any change to the backup procedure. A restored keyring must never be copied into chat, source control, ordinary documents, screenshots or build logs.

If the current keyring is lost and cannot be recovered, generate a new keyring and require all administrators to authenticate again. Do not attempt to reconstruct a key from ciphertext, reuse an unrelated secret, or weaken encryption to recover a session. If key material is retired or compromised, remove it from the Worker secret and all approved backups according to the incident/retention decision; deleting the key from the active ring does not itself prove that old encrypted records have been physically erased.

The current tests verify keyring parsing, previous-key decryption, automatic rewrapping, the effect of retiring a key too early, authenticated key IDs and the Workerd AES-GCM envelope shape. They do not prove production key custody, backup recovery, secret-access controls, Worker deployment behaviour or physical storage erasure. Those remain mandatory release gates. No production key has been created or provisioned in this step.
