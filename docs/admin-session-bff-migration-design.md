# Swayphics Admin Session BFF Migration Design

**Status:** Architecture and migration inventory only. Not an implementation, privacy approval, security certification, or deployment instruction.  
**Prepared:** 17 December 2026  
**Related risk:** R2 in docs/innerme-data-classification-and-risk-register.md  
**Branch:** feat/innerme-serverless-ai-gateway-poc

## 1. Decision summary

Replace browser-held Supabase access and refresh tokens with a same-site Backend-for-Frontend (BFF) session.

The proposed topology is:

- The existing static admin UI remains hosted with the Swayphics site.
- A dedicated, separately deployed Cloudflare Worker provides the admin session and API boundary. Proposed hostname: admin-api.swayphics.co.za, subject to confirming ownership and Cloudflare zone/DNS control.
- Supabase Auth remains the identity provider. The BFF performs the password exchange and refresh on the server side.
- A per-session SQLite-backed Durable Object is the preferred session state/serialization mechanism, subject to verifying account availability, limits and cost before implementation.
- The browser receives only an opaque HttpOnly cookie and a short-lived CSRF token held in page memory. Supabase access and refresh tokens never leave the BFF.

This is a separate Worker from innerme-ai-gateway. The AI gateway is not an authentication server and must not be repurposed as one. The BFF has no AI binding, no provider credentials and no AI inference responsibility.

Do not use sessionStorage as the substitute: it remains readable by same-origin JavaScript. Do not use a broad service-role proxy. The BFF must preserve the authenticated user's Supabase JWT so existing RLS and Edge Function authorization continue to apply.

## 2. Verified current-state constraints

The current source review establishes the following:

1. admin/index.html posts administrator email/password directly to Supabase Auth and writes both returned tokens to localStorage.
2. admin-dashboard/index.html reads both localStorage keys, refreshes the Supabase session, stores rotated tokens, verifies the user through Supabase Auth, and revokes/removes the session during logout.
3. The dashboard page contains a large inline Supabase client/auth/request implementation. It is not enough to update the standalone modules and leave this inline client untouched.
4. Multiple separately loaded dashboard modules independently read the same keys. Several implement their own refresh flows. This creates parallel refresh-token consumers.
5. Those modules use authenticated PostgREST, RPC, Edge Function and Storage endpoints. Some are sensitive operational paths such as receipts, bank reconciliation, manual payments, invoice settings, proposal delivery and email consent.
6. The static site origin is swayphics.co.za. The repository's current InnerMe Worker config is a staging AI Worker on workers.dev; it does not establish that swayphics.co.za is an active Cloudflare zone or that a custom API hostname is available.
7. The existing session-security review explicitly concludes that localStorage-to-sessionStorage is not an XSS mitigation and that a BFF/HttpOnly architecture is a separate migration.

No production Supabase account settings, Cloudflare zone settings, DNS records, billing plan, or live browser response headers were inspected for this design. The proposed hostname, session-store availability and runtime cost are not confirmed.

## 3. Target architecture

### 3.1 Browser and cookie boundary

The browser calls the BFF using fetch with credentials included. The BFF sets a host-only cookie named:

    __Host-swayphics_admin_session

Required attributes:

- Secure
- HttpOnly
- SameSite=Lax
- Path=/
- No Domain attribute
- Explicit Max-Age/Expires bounded by the server-side session policy

The __Host- prefix requires Secure, Path=/ and no Domain attribute. Keeping the cookie host-only on the API hostname prevents JavaScript on swayphics.co.za from reading it. The browser still sends it to the API hostname when credentials are included, provided the frontend and API are HTTPS subdomains of the same site.

Proposed browser calls use:

- credentials: include
- an exact allowlisted Origin
- a CSRF token returned by the BFF session bootstrap and retained in memory only
- X-CSRF-Token on every state-changing request

Do not store the CSRF token in localStorage or sessionStorage. It is not an authentication credential, but keeping it in memory reduces unnecessary persistence.

### 3.2 Dedicated BFF Worker

Create a new Worker, provisionally named swayphics-admin-session-bff. It is a normal authenticated API Worker and must be kept separate from:

- innerme-ai-gateway-staging
- the production Swayphics AI Edge Function
- payment providers and webhook Workers

The BFF is the only browser-facing route allowed to hold and attach Supabase access tokens. It must:

- authenticate the session cookie;
- retrieve the corresponding server-side session;
- refresh an expired/near-expiry Supabase access token when required;
- attach the user's current Supabase JWT to the specific upstream Supabase request;
- enforce an explicit route/method allowlist;
- strip browser-supplied Authorization, apikey overrides, hop-by-hop headers and untrusted forwarding headers;
- return only the upstream application response, never the access token, refresh token or stored session object;
- avoid logging request bodies, passwords, cookies, authorization headers, refresh tokens, or response bodies that may contain personal/business data.

The BFF must not use the Supabase service-role key to impersonate the administrator. Continue using the user's own access token so Supabase RLS and existing active-admin checks remain the authorization boundary. Do not make the BFF an unrestricted proxy to arbitrary URLs, arbitrary Supabase paths or arbitrary RPC names.

### 3.3 Session state and refresh serialization

Preferred store: one SQLite-backed Durable Object per browser session.

- Generate a cryptographically random opaque session handle with at least 256 bits of entropy.
- Derive the Durable Object lookup name from a one-way hash of that handle.
- Store the Supabase access token, refresh token, expiry, verified user ID, creation/last-activity timestamps, absolute expiry and CSRF-token hash only inside the server-side object.
- Encrypt the token bundle at application level with AES-GCM using a separately managed Worker secret. Never place the encryption key in source, frontend assets, wrangler.toml plaintext or the repository.
- Keep a session-specific serialized refresh operation. Concurrent browser requests must not race the same refresh token.
- Persist the newly rotated token pair atomically after a successful Supabase refresh. On invalid/revoked credentials, invalidate the local session and clear the cookie.
- Do not log the session handle or token values. Store only the minimum required state and apply expiry/cleanup.

This choice is deliberate: Supabase refresh tokens are rotated and normally can be used only once, with a configured short reuse interval to tolerate concurrency. An independent refresh implementation in each browser module is therefore unsafe as a long-term architecture. SQLite-backed Durable Objects provide per-object transactional, strongly consistent storage; their account limits and cost still need verification.

Do not use Workers KV as the authoritative refresh-token store or concurrency lock. Its distributed consistency model is not an appropriate substitute for a serialized, atomic refresh transition.

Fallback only if Durable Objects are unavailable or unacceptable after cost review: a dedicated server-side session store with transactional row locking and encrypted token fields. A Supabase table accessed with service-role credentials would increase the impact of a BFF compromise and is not the preferred first option.

### 3.4 Session and API routes

Use named, versioned routes. The following is the target contract, not a claim that these endpoints exist yet.

| Route | Method | Purpose |
|---|---|---|
| /v1/session/login | POST | Receive credentials, exchange with Supabase Auth server-side, verify identity, create server-side session and set cookie. Never return tokens. |
| /v1/session | GET | Return minimal authenticated user/session metadata and a CSRF token. No Supabase credentials. |
| /v1/session/refresh | POST | Refresh the server-side Supabase session when needed; return only session metadata. |
| /v1/session/logout | POST | Revoke the Supabase session where possible, delete server-side state and clear cookie in all cases. |
| /v1/rest/... | Allowlisted methods only | Proxy only explicitly approved PostgREST tables, views and RPCs, forwarding the user's JWT. |
| /v1/functions/... | Allowlisted functions only | Proxy only the known Edge Functions and methods required by the dashboard. |
| /v1/storage/... | Allowlisted operations only | Proxy scoped uploads/downloads or issue short-lived, object-scoped signed URLs where the current workflow requires them. |

Do not expose an unrestricted catch-all proxy. Each route entry must declare HTTP methods, path parameter validation, maximum request/response sizes, whether it changes state, whether CSRF is mandatory, and expected content type. Reject unknown routes and methods before reaching Supabase.

The initial allowlist must be derived from the source inventory and observed application calls, not a hand-written broad wildcard. Preserve exact PostgREST/RPC request semantics and file upload/download behaviour before removing the old direct client.

### 3.5 Login, identity and authorization

The login endpoint accepts credentials only over HTTPS and posts them to Supabase Auth from the Worker. It then validates the returned identity with Supabase Auth before creating a session.

The browser receives a generic login failure. It must not receive upstream token responses or detailed credential-validation internals.

The BFF authenticates who the user is; Supabase RLS and existing Edge Function/admin authorization checks remain responsible for what the user may do. Do not infer administrator privilege solely from a successful password exchange or a valid JWT. Preserve the current protected-function checks and ensure direct browser requests to Supabase are no longer part of the supported dashboard path after cut-over.

### 3.6 CSRF, CORS and origin controls

- Allow only the exact production admin origin, and separately configured staging/test origins.
- Return Access-Control-Allow-Credentials: true only with an exact allowed Access-Control-Allow-Origin value. Never use wildcard CORS with credentials.
- Add Vary: Origin.
- Require a valid Origin and synchronizer CSRF token on every state-changing method, including login and logout.
- Validate Sec-Fetch-Site where supplied; reject cross-site state-changing requests.
- Handle preflight requests narrowly. Do not allow unneeded methods or headers.
- Apply per-IP and per-account login rate limits, bounded body sizes, request deadlines and safe generic error responses.
- Set Cache-Control: no-store on session and authenticated responses.
- Avoid redirects from authenticated proxy routes so cookies and authorization cannot be forwarded to an unexpected origin.

Because the proposed API is a same-site sibling subdomain, a host-only API cookie can be sent on credentialed fetch requests without broadening its Domain attribute. This must be verified in real browsers against the chosen final hostname and HTTPS configuration before cut-over.

### 3.7 Session lifetime and logout

Proposed initial policy for review: 8-hour absolute BFF session lifetime and 30-minute idle timeout. These are proposed application limits, not current Supabase configuration. Confirm business requirements and Supabase Auth session settings before implementation.

On logout:

1. attempt Supabase logout/revocation using the server-held user's token;
2. delete the BFF session regardless of upstream logout success;
3. clear the cookie using the same name, Path and attributes;
4. remove in-memory CSRF/session state in the browser;
5. broadcast a non-secret logout event to other open tabs.

A transient network failure must not leave the local BFF cookie valid. If upstream revocation cannot be confirmed, record a bounded non-sensitive audit status and retain the local invalidation.

## 4. Source-derived migration inventory

The exact token-key search on the reviewed branch found the following runtime surfaces and test/review references. Re-run the search during implementation because additional consumers may be introduced or use indirect shared helpers.

### 4.1 Authentication entry points and central dashboard

| File | Current responsibility | Required migration |
|---|---|---|
| admin/index.html | Direct password grant; writes access and refresh tokens to localStorage. | Replace with POST /v1/session/login. Keep credentials only for the request; never handle returned Supabase tokens. |
| admin-dashboard/index.html | Reads, refreshes, persists and clears tokens; verifies Supabase user; logs out; inline requests use the token. | Replace token lifecycle with session bootstrap/logout and a central BFF request adapter. Migrate inline REST, RPC, Storage and Edge Function calls. Remove Supabase client token injection. |
| admin-dashboard/admin-settings-expanded.js | Reads shared tokens; has session refresh and sign-out behaviour. | Use the central BFF adapter and session/logout events. Remove independent refresh logic. |

### 4.2 InnerMe modules

| File | Current token use | Required migration |
|---|---|---|
| admin-dashboard/innerme-workspace-health.js | Reads both keys, independently refreshes tokens and calls InnerMe health/function endpoints. | Route calls through central BFF client; delete duplicate refresh logic. |
| admin-dashboard/innerme-autonomy.js | Reads access token and calls its Edge Function. | BFF functions allowlist. |
| admin-dashboard/innerme-knowledge-intelligence.js | Reads access token for InnerMe knowledge/action endpoints. | BFF functions/RPC allowlist. |
| admin-dashboard/innerme-predictive-intelligence.js | Reads access token for prediction/forecast requests. | BFF functions/RPC allowlist. |
| admin-dashboard/innerme-provider-usage.js | Reads access token and calls provider-usage RPC. | BFF RPC allowlist. |
| admin-dashboard/innerme-incidents.js | Reads access token for multiple InnerMe RPC/function calls. | BFF RPC/functions allowlist; retain narrow method/path permissions. |
| admin-dashboard/innerme-trust-calibration.js | Reads access token for trust/benchmark operations. | BFF RPC/functions allowlist; retain synthetic-data and mutation safeguards. |

### 4.3 Commercial, finance and delivery modules

| File | Current token use | Required migration |
|---|---|---|
| admin-dashboard/proposal-delivery.js | Reads access token and calls Supabase endpoints. | BFF REST/functions allowlist. |
| admin-dashboard/proposal-sales-handoff.js | Reads access token and calls Supabase endpoints. | BFF REST/RPC allowlist. |
| admin-dashboard/standard-lead-email-consent.js | Reads access token and calls PostgREST. | BFF REST/RPC allowlist; preserve consent policy checks. |
| admin-dashboard/admin-onboarding-assets.js | Reads access token for onboarding asset access. | BFF function/storage allowlist. |
| admin-dashboard/admin-budget-receipts.js | Reads access token; uses REST/Storage and signed-object flows. | BFF REST/storage allowlist; preserve object scoping and short signed-URL lifetimes. |
| admin-dashboard/payment-receipts.js | Reads access and refresh keys; independently refreshes and invokes receipt/RPC paths. | BFF function/RPC allowlist; remove independent refresh logic. |
| admin-dashboard/admin-manual-payments.js | Reads access and refresh keys; independently refreshes before function calls. | BFF function allowlist; retain payment-operation authorization and audit checks. |
| admin-dashboard/bank-transfer-review.js | Reads access/refresh keys; calls bank-transfer function and storage signed-object paths. | BFF function/storage allowlist; preserve file ownership/path validation. |
| admin-dashboard/bank-reconciliation-import.js | Reads access and refresh keys; uses PostgREST across imports, statement lines, payments and budget data. | BFF REST/RPC allowlist; preserve bank-import and reconciliation invariants. |
| admin-dashboard/yoco-invoice-settings.js | Reads access/refresh keys; independently refreshes and calls invoice settings endpoints. | BFF REST/RPC allowlist; preserve payment-provider isolation. |
| admin-dashboard/yoco-reconciliation.js | Reads access/refresh keys and refreshes before requests. | BFF REST/RPC allowlist; preserve Yoco reconciliation guards. |
| admin-dashboard/tender-corporate-groups.js | Reads access token for database operations and listens for token removal. | BFF REST/RPC allowlist; replace storage-event auth handling with session events. |

### 4.4 Test and review references

These files are not all production credential consumers; they contain fixtures, browser test setup, or documentation references that must be updated alongside the migration:

- scripts/admin-welcome-auth.test.cjs
- scripts/innerme-chat-browser-smoke.cjs
- scripts/testimonial-admin-dashboard-browser-smoke.mjs
- scripts/admin-table-controls-dashboard-smoke.cjs
- scripts/bank-statement-csv-preview.test.cjs
- docs/admin-session-security-review.md
- docs/innerme-data-classification-and-risk-register.md

### 4.5 Important discovery limitation

The token-key search identifies direct references to the known storage key names. It does not prove that every authenticated request has been found: the main dashboard has a large inline client, and modules may call shared globals or create URLs dynamically. Before cut-over, supplement this list with static searches for:

- Authorization: Bearer and apikey headers
- Supabase Auth token/refresh/logout endpoints
- /rest/v1, /functions/v1 and /storage/v1
- createClient/auth.getSession/auth.refreshSession
- localStorage wrappers, window globals and shared request helpers
- direct fetch, XMLHttpRequest and signed storage URL creation

Classify each request by table/RPC/function/storage bucket, HTTP method, expected caller, request shape and side effect. A module is not migrated until every authenticated network call has been traced to the central client or explicitly excluded with evidence.

## 5. Phased implementation sequence

### Step A — contract and dependency lock

- Freeze the route inventory and record the required methods/paths for each dashboard workflow.
- Confirm the Cloudflare zone, custom-domain capability, supported Durable Object storage, plan limits and expected spend.
- Confirm final frontend and staging origins.
- Define session lifetime, idle timeout, revocation and audit policy.
- Do not create production secrets or DNS records during this design step.

### Step B — isolated BFF foundation

- Add a separate Worker project and SQLite-backed per-session Durable Object.
- Implement login, session bootstrap, serialized refresh and logout.
- Implement cookie, CSRF, CORS, origin, rate-limit, body-size, deadline and no-store controls.
- Add unit tests with mocked Supabase Auth; tests must never use production credentials or issue live production requests.
- Keep the Worker un-deployed until a separate staging deployment is approved.

### Step C — central frontend transport

- Add one shared request client loaded before authenticated dashboard modules.
- Expose typed helpers for REST, RPC, Edge Function and Storage operations; do not expose the session cookie or token store to modules.
- Centralise 401 handling, refresh coordination, abort/deadline handling and cross-tab session events.
- Keep the CSRF token in memory and add it automatically to state-changing requests.
- Remove every module's independent refresh implementation.

### Step D — staged module migration

Migrate in dependency order: login/dashboard shell first; central workspace requests second; then InnerMe; then proposal/email; then payments/bank/Yoco; then receipts/assets/storage; then remaining utilities and test harnesses.

After each group, run the relevant unit/browser tests and verify the exact outbound route list. Do not enable a hybrid mode that silently falls back to localStorage when the BFF fails.

### Step E — legacy-token retirement and cut-over

- Force a fresh administrator sign-in through the BFF.
- Clear both legacy localStorage keys on all admin entry pages.
- Revoke legacy Supabase sessions through an approved server-side admin procedure or confirmed sign-out process. Removing keys from one browser alone does not revoke refresh tokens already issued.
- Confirm no browser bundle, response payload, URL, telemetry event, Sentry event or console log contains a Supabase access/refresh token.
- Disable direct browser-side Supabase Auth refresh and logout paths.
- Remove the legacy code only after every consumer and test has migrated.

### Step F — staging acceptance and release decision

- Use a dedicated staging hostname and isolated Supabase test project.
- Use a disposable test-admin account, synthetic data and non-production secrets.
- Test all workflows and session transitions in Chromium, Firefox and WebKit where available.
- Run static token-leak scans and verify exact cookie attributes on real HTTP responses.
- Confirm the deployed BFF version, bindings, routes and storage configuration by read-back.
- Do not use customer records or live AI inference as part of session testing.
- Production remains blocked until explicit approval, release review, rollback rehearsal and separate deployment authorization.

## 6. Required acceptance tests

The migration is not complete until all of the following pass:

1. Login never returns access_token or refresh_token in JSON, HTML, headers or browser storage.
2. The cookie has Secure, HttpOnly, SameSite=Lax, Path=/, no Domain, and the intended expiry.
3. document.cookie and localStorage/sessionStorage cannot reveal the authentication cookie or Supabase tokens.
4. No direct browser request to Supabase Auth token/refresh endpoints remains.
5. No direct authenticated browser REST/RPC/Function/Storage request bypasses the BFF after cut-over.
6. Requests without a valid cookie return 401; expired, revoked, malformed and unknown sessions fail closed.
7. Invalid Origin, cross-site requests, missing/incorrect CSRF tokens and wildcard credentialed CORS are rejected.
8. Unknown routes, methods, tables, RPCs, functions, buckets and object paths are rejected before upstream execution.
9. Concurrent requests near expiry cause one serialized refresh and do not reuse a rotated refresh token unsafely.
10. A failed refresh never overwrites a valid stored token pair with partial or malformed state.
11. Logout invalidates the BFF session and clears the cookie even when Supabase logout is unavailable.
12. Multiple tabs respond to login, logout, expiry and revocation without exposing tokens or entering redirect loops.
13. RLS and existing active-admin checks still reject unauthorized users for each protected operation.
14. Payment, refund, bank reconciliation, email consent, proposal and upload/download invariants remain unchanged.
15. Auth tokens, credentials, cookies and CSRF values are absent from logs, traces, analytics, Sentry payloads and error responses.
16. The dashboard remains usable during a temporary Supabase Auth outage without discarding a still-valid server-side session incorrectly.
17. All migrated workflow tests and the full relevant repository CI suite pass on the exact branch head.
18. A source scan confirms no remaining legacy token keys, direct bearer construction or independent refresh helpers in production dashboard code.

## 7. Rollback and incident handling

Do not roll back to browser-readable localStorage tokens as an emergency compatibility mode after cut-over.

If the BFF has a serious defect:

- stop new login/session creation or temporarily make the admin dashboard read-only;
- preserve server-side revocation and session invalidation;
- repair or redeploy the BFF to the approved staging target first;
- retain an auditable list of invalidated sessions, without retaining token values;
- require fresh authentication after recovery.

If a token is suspected to have been exposed before migration, treat it as a credential exposure: revoke affected Supabase sessions using the approved account procedure and inspect relevant security logs. Clearing localStorage is not revocation.

CSP, removal of unsafe inline scripts, dependency pinning/SRI, DOM XSS review and strict output encoding remain complementary controls. The BFF prevents straightforward extraction of long-lived Supabase refresh tokens, but an XSS payload can still make authenticated requests while the administrator is signed in. Do not claim that BFF adoption eliminates XSS risk.

## 8. Open decisions and hard gates

| Item | Current state | Required before implementation/cut-over |
|---|---|---|
| Cloudflare zone for swayphics.co.za | Not verified in this source review. | Confirm active zone, DNS authority, custom-domain availability and ownership. |
| Proposed hostname admin-api.swayphics.co.za | Proposed only; no DNS/Worker configuration change. | Confirm no conflicting CNAME and approve exact origin. |
| Durable Objects SQLite support and account cost | Not verified for this account. | Read Cloudflare account plan/limits and estimate normal and abuse-case cost. |
| Session lifetime/idle policy | Proposed 8h absolute / 30m idle; not adopted. | Approve policy against operational needs and Supabase Auth configuration. |
| CSRF token/error/audit design | Specified at design level only. | Threat-model and test against all state-changing routes. |
| Full endpoint inventory | Token-key references reviewed; indirect paths remain possible. | Finish source-wide network/API inventory before implementation. |
| Sentry, logs and telemetry | Existing instrumentation present; no BFF event inspection. | Prove all credentials/cookies are redacted before telemetry. |
| Legacy session revocation | Not performed. | Approve and test revocation process. |
| Staging parity and browser matrix | Not completed. | Isolated deployment plus read-back and end-to-end tests. |

## 9. References

- Cloudflare Workers Custom Domains: https://developers.cloudflare.com/workers/configuration/routing/custom-domains/
- Cloudflare SQLite-backed Durable Object Storage: https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Cloudflare Durable Object rules and concurrency guidance: https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Supabase Auth sessions and refresh-token rotation: https://supabase.com/docs/guides/auth/sessions

The Supabase documentation describes refresh tokens as single-use by default, with a short configured reuse interval for concurrency/offline tolerance. The Cloudflare Durable Objects documentation describes private, strongly consistent, transactional storage. These properties support the proposed per-session serialized refresh design; they do not prove that the required features or budget are enabled on this account.

## 10. Current disposition

**Architecture decision proposed: proceed with a dedicated same-site BFF and server-side per-session state.**

**Implementation status: not started.** No Worker, Durable Object, database table, secret, DNS entry, cookie policy, frontend auth code or Supabase configuration was changed as part of this design.

**Release status: HOLD.** The current localStorage token flow remains in the code. Do not describe the R2 finding as fixed. Do not use production credentials or customer data for BFF development or validation. PR #442 remains open, draft and unmerged.


## 11. Foundation implementation — 17 December 2026

The first isolated code foundation is now present under admin-session-bff/, separate from innerme-ai-gateway/.

### Implemented in source

- A dedicated Worker entry point and a SQLite-backed Durable Object class.
- Per-session random handles with one-way SHA-256-derived Durable Object names.
- AES-256-GCM encryption of the complete session record before it is written to Durable Object storage. Supabase access/refresh tokens and CSRF hashes are never stored as plaintext in the Durable Object storage value.
- Serialized per-session refresh transitions; the rotated access/refresh pair is saved as one encrypted value.
- Password login followed by server-side /auth/v1/user identity verification.
- Host-only __Host- cookie attributes, exact-origin credentialed CORS, strict preflight allowlists and CSRF validation.
- Login, session bootstrap, refresh and logout endpoints. Unknown routes do not proxy to Supabase.
- Mock-based Node regression tests and an isolated CI workflow.

### Explicit gaps

- This is not yet connected to the static admin frontend.
- No general authenticated REST/RPC/Edge Function/Storage route has been implemented. Do not add a wildcard proxy.
- Account-keyed Cloudflare Worker Rate Limiting binding is now included (five attempts per 60-second window per email key, per Cloudflare location). This is approximate regional throttling, not a strict global lockout. The binding namespace ID must be confirmed unique for the account; the HMAC secret must be configured separately in staging.
- Cloudflare domain, Durable Object plan/limits and account cost remain unverified.
- The proposed 8-hour absolute / 30-minute idle policy remains subject to owner approval.
- Browser end-to-end testing, full token-consumer migration, telemetry review and route allowlist implementation remain open.

### Validation and deployment boundary

The new CI job validates only local mocked authentication/session logic and JavaScript syntax. It does not contact Supabase, Cloudflare, a provider or the production dashboard. workers_dev is explicitly disabled in the Worker configuration; no route or custom domain is configured.

**Disposition:** foundation implemented; staging deployment remains blocked. The existing localStorage-based admin login and dashboard are unchanged. Risk R2 remains open and is not fixed by this foundation alone.


## 12. Active-admin authorization check — 17 December 2026

The BFF now checks more than successful Supabase authentication. The source schema defines public.admin_users with user_id and active; public.is_swayphics_admin() is a SECURITY DEFINER helper that returns true only when auth.uid() has an active row. The established admin_users SELECT policy invokes that helper.

The BFF therefore verifies the authenticated user against:

- GET /rest/v1/admin_users?select=user_id,active&user_id=eq.<verified-user-id>&active=eq.true&limit=1
- The request uses the same user's Supabase access JWT and the Supabase publishable key.
- No service-role credential is used for administrator verification.
- Login rejects authenticated but non-admin/inactive users before creating a BFF session.
- Session bootstrap and explicit refresh re-check active-admin membership. If membership is revoked, the BFF deletes its session and clears the cookie.
- A Supabase/RLS lookup outage returns 503 and preserves the local session; it does not convert an infrastructure error into a false revocation.

Tests cover active login, inactive-login rejection, revocation during a session, and fail-closed behaviour when the admin lookup is unavailable.

The check relies on the source-defined active-admin table and RLS contract; it has not been exercised against the live production database. A future data-proxy route must still forward the user's JWT and preserve RLS/Edge Function authorization independently.

This does not add data proxy routes, rate limiting or browser integration and does not change production.


## 13. Account-keyed login throttling — 17 December 2026

The BFF now requires a Cloudflare Worker Rate Limiting binding before it will send a password grant to Supabase.

- The normalized email is transformed with HMAC-SHA-256 using the separate Worker secret LOGIN_RATE_LIMIT_HMAC_KEY. The email address itself is not used as the rate-limit key or logged by this logic.
- The LOGIN_ACCOUNT_LIMITER binding is configured for five attempts per 60-second window per key and is applied before any Supabase password request.
- A denied request returns HTTP 429 and Retry-After: 60. A missing binding, invalid HMAC secret or binding error fails closed with HTTP 503.
- Tests verify throttling occurs before Supabase is called, the rate key does not contain the raw email, and missing/failed limiter configuration does not bypass the gate.

### Limitation

Cloudflare's Worker Rate Limiting binding is explicitly approximate and counters are maintained independently per Cloudflare location. Requests can exceed the configured count while counters update, and a distributed attacker may reach multiple locations. This is a first-layer account-keyed throttle, not a strict global password-attempt lockout. Supabase Auth's own throttling remains an additional upstream control. The configured namespace ID must be confirmed unique within the account before any approved staging deployment.

No Cloudflare binding was deployed or created in the account, no secret was set, and no DNS or production state was changed.


## 14. Minimal public session identity contract — 17 December 2026

The implemented BFF login and session-bootstrap responses expose a minimal public identity projection:

```json
{
  "user": {
    "id": "verified-supabase-user-id",
    "email": "verified-user@example.test"
  }
}
```

- `id` is taken from the server-verified Supabase Auth user and must match the ID returned by the password grant or held in the encrypted server-side session.
- `email` is optional. It is included only when the verified Auth response contains a non-empty string of at most 254 characters with no control characters.
- `user_metadata`, `app_metadata`, role claims and arbitrary Auth response fields are not returned to the browser. Active-admin authorization remains a separate server-side check against `public.admin_users` using the user's JWT and existing RLS.
- Session bootstrap re-reads `/auth/v1/user` server-side. An unavailable identity service returns 503 without discarding a still-valid local session. An unauthenticated, malformed or mismatched identity invalidates the local session and clears the cookie.
- The browser client accepts only the bounded `id`/optional-`email` projection and discards all other response properties. The dashboard's current-user consumers use the ID for ownership/assignment and the email only as a fallback display label; the active administrator row remains the source of the preferred display name.
- This contract does not activate the BFF client, switch the live dashboard transport, or authorize deployment. The existing migration and staging gates remain in force.


## 15. Controlled dashboard authentication cut-over design — 18 December 2026

**Disposition: design only. The sign-in and dashboard continue to use the existing Supabase browser-token flow.** The shared BFF client and startup identity adapter are loaded as inert scripts; neither is instantiated. This section defines the required migration boundary and is not deployment or cut-over approval.

### 15.1 Confirmed browser authentication path

The current sign-in page, `admin/index.html`, performs a Supabase password grant directly from the browser. It stores both `swayphics_admin_access_token` and `swayphics_admin_refresh_token` in `localStorage`, writes a one-time welcome marker, then redirects to `/admin-dashboard/`.

The dashboard's inline authentication code reads the browser access token, runs its independent refresh helper, calls `/auth/v1/user` directly, sets `window.swayphicsVerifiedAdminUserId`, and performs direct Supabase logout before clearing the two token keys. Its startup promise is `window.swayphicsAdminSessionReady`.

The main `admin-dashboard/admin-workspace.js` request wrapper calls `ensureFreshAdminAccessToken()`, builds browser Authorization headers and calls Supabase directly. Its `loadState()` first decodes the access-token subject/email and then loads `admin_users` to establish `state.currentAdmin`. These paths form one dependent authentication and data-access system; changing only the login form or only the dashboard identity check would leave the application in an inconsistent state.

### 15.2 Minimum identity required by the UI

The BFF public identity projection `{ id, email? }` is sufficient for `state.currentUser`:

- `id` is used as the authenticated user's key for task assignment, ownership checks, preference lookup, notification state and current-admin matching.
- `email` is a fallback display label when the administrator record has no usable name.
- The preferred greeting and profile label are read from the `admin_users` row (`full_name`, then `email`). The dashboard's only `state.currentUser.user_metadata` reads are fallback display-name reads; do not expose full Supabase user metadata just to preserve this fallback.
- Owner-only interface branches inspect `state.currentAdmin.role`; active-state checks inspect `state.currentAdmin.active`. Continue to load the current user's administrator row through the authenticated, RLS-protected `admin_users` read. Client-side role checks are UI controls, not a server authorization boundary. Trace each owner-sensitive mutation/Function/RPC to confirm it independently enforces the required role or database policy before migrating it.
- `window.swayphicsVerifiedAdminUserId` is consumed by dashboard identity/integrity checks. During the eventual cut-over, set it only from the successful BFF bootstrap result and clear it on logout, session invalidation or bootstrap failure.

### 15.3 Required cut-over sequence

The sign-in, dashboard bootstrap and data-request transport must change as one release slice, only after the prerequisites below pass:

1. **Stage boundary:** configure and verify the exact HTTPS BFF origin and the final frontend/API host relationship. Use a dedicated test Supabase project and disposable active-admin account, with synthetic records only. Confirm Worker/Durable Object/Rate Limiting availability, limits and expected cost. Complete the applicable privacy/security review for this BFF processing path.
2. **Complete main-workspace transport:** replace the inline direct-Supabase reads and `admin-workspace.js` transport with the shared client only after every startup read, mutation, RPC and Function used by the workspace has an exact server operation policy and regression test. The present server has 28 named GET-only REST policies; it has no business-data mutation, RPC, Edge Function or Storage proxy routes. Do not use client-side route-family prefixes as server authorization.
3. **Migrate dependent modules:** move all 22 inventory-listed standalone modules and inline page code by operation family. Preserve cancellation/deadline semantics, multipart boundaries, binary/raw Response handling, signed-file flows, realtime requirements, consent checks, payment invariants and server-side authorization. Replace localStorage token-removal listeners with non-secret session events. Add exact tests for owner-only, payment/refund, proposal, consent, email and upload/download actions before enabling each route.
4. **Atomic session shell change:** sign-in uses BFF `login`; dashboard startup awaits BFF `bootstrap`; verified `id`/optional `email` populates `state.currentUser`; the authenticated `admin_users` row remains the source of `full_name`, `role` and `active`; logout uses BFF `logout`. Remove direct browser Auth password/refresh/user/logout requests and token Web Storage reads/writes in this same release. Never add a legacy-token fallback when the BFF is unavailable.
5. **Prove and retire:** run source scans for both legacy token keys, bearer construction and direct authenticated Supabase URLs; execute full Chromium tests on the actual isolated staging origins; verify cookie, CORS, session expiry, refresh, logout, revoked-admin, unavailable-provider and cross-tab behaviour. Obtain explicit production change approval separately, then retire the legacy path only after staging acceptance.

### 15.4 Hard stop conditions

- Do not instantiate the adapter or switch the sign-in/dashboard flow while BFF server routes do not cover the required dashboard operations.
- Do not ship a partial login-only or bootstrap-only migration. It would either strand the dashboard without the browser token expected by existing modules or leave authenticated requests bypassing the BFF.
- Do not use dual authentication or automatic fallback between a BFF cookie and browser-stored Supabase tokens.
- Do not configure a guessed BFF origin, custom domain or cookie domain. The `__Host-` cookie is host-only by design; verify the final origin/subdomain arrangement in a real browser.
- Do not treat a hidden/disabled UI button or the `admin_users.role` value in browser state as authorization. Preserve and verify the database/RLS/Function/RPC checks for every sensitive operation.
- No live deployment, DNS, secret, production database, production Supabase Auth or production traffic changes are authorised by this design.

### 15.5 Current transition state

The BFF client and startup adapter are loaded before the inline dashboard authentication bootstrap, but no creation call appears in either HTML page. The sign-in page still posts to Supabase Auth and stores the token pair; the dashboard still uses the direct Supabase verifier and legacy request wrapper. The adapter's purpose at this stage is to fix and test the identity contract, not to switch runtime behaviour.


### 15.6 Source-traced owner authorization findings — 18 December 2026

A targeted source review traced selected owner-only workspace operations to their database policy or RPC definitions:

| Dashboard operation | Existing source-side control | Migration treatment |
|---|---|---|
| Create/edit/deactivate administrator | `admin_users` SELECT uses `is_swayphics_admin()`; INSERT/UPDATE/DELETE policies in `swayphics-admin-workspace-security-fix.sql` require `is_swayphics_owner()`. | Preserve the user's JWT and RLS. Confirm the owner-only policies are present in the actual staging database before enabling `PATCH/POST admin_users`. |
| Create/update/delete service catalogue | `swayphics-invoicing.sql` defines owner-only INSERT/UPDATE/DELETE on `services`; the security-fix SQL reasserts the owner-only DELETE policy. | Keep server route exact and preserve RLS. Confirm all three policies are present in staging. |
| Update invoice settings | `swayphics-invoicing.sql` defines active-admin SELECT and owner-only UPDATE on `invoice_settings`. | Read may remain available to active admins; every write must preserve the user JWT and database owner check. |
| Permanently purge archived invoice test data | Migration `20261126163829_admin_archived_invoice_permanent_delete.sql` exposes a SECURITY INVOKER public RPC wrapper over a SECURITY DEFINER private helper. The helper requires `auth.uid()` and `is_swayphics_owner()`, requires an archived invoice and exact invoice-number confirmation, and retains financial-ledger trigger protections. | Add only as an exact POST RPC route after separate server allowlisting and preserve the caller's JWT. Its SQL tests explicitly reject a non-owner and a wrong confirmation value. |
| Business workflow settings and shared communication templates | Migration `20261024193000_admin_settings_workspace.sql` specifies owner-only UPDATE/management policies. | Trace the specific REST/RPC callers and preserve owner checks when adding operation policies. |

The owner predicate is based on the authenticated user having an active `admin_users` row with `role = 'owner'`. The existing active-admin helper is not equivalent to the owner predicate. Do not infer owner access from a generic active-admin session.

**Important applied-state caveat:** some policy definitions above are in standalone SQL setup files (including `swayphics-admin-workspace-security-fix.sql` and `swayphics-invoicing.sql`), not versioned migrations. The base `swayphics-admin-workspace.sql` contains an older `admin_users` policy allowing any active admin to manage rows. The newer security-fix file drops that policy and replaces it with owner-only INSERT/UPDATE/DELETE, but this source review cannot prove that the file was applied to the target database. Before staging any owner-sensitive write route, use read-only catalog/policy introspection on the dedicated staging database to verify the effective policies and helper function definitions. Do not run or replay these setup SQL files against production as part of this BFF work.

This is a selected-path audit, not a complete audit of all 14 owner-gated UI branches, RPCs, Functions, financial controls or current database policies. Continue tracing the remaining branches before enabling their methods.


## 16. First bounded authenticated write slice — 18 December 2026

Two narrowly scoped write families are implemented as an incremental transport milestone:

| Operation | Exact route and method | BFF validation | Database boundary |
|---|---|---|---|
| Save greeting preference | `POST /v1/rest/v1/admin_user_preferences?on_conflict=user_id` | Only `user_id`, `greeting_name` (1–60 trimmed characters) and optional parseable `updated_at`; user ID must equal session identity; fixed conflict target and response preference. | Existing RLS policies limit SELECT/INSERT/UPDATE/DELETE to `auth.uid() = user_id`. |
| Clear greeting preference | `DELETE /v1/rest/v1/admin_user_preferences?user_id=eq.<session-user-id>` | Exact one-filter query, session-bound user ID, no body. | Existing self-only DELETE policy remains in force. |
| Append activity event | `POST /v1/rest/v1/activity_log` | Exact `actor_id`, `action`, `entity_type`, `entity_id` schema; actor must equal session identity; bounded string/UUID validation. | Existing active-admin RLS check is preserved by forwarding the user JWT. |

Every write route first validates the BFF session and active-admin membership, then validates the CSRF token. The server builds the fixed PostgREST URL and headers; it does not proxy caller headers or arbitrary resource paths. Bodies are capped at 64 KiB. The upstream response uses the existing 2 MiB bounded JSON reader. CORS permits only the required GET/POST/PATCH/DELETE method set and the existing two request headers.

This is not a general-purpose mutation proxy. POST/PATCH/DELETE on leads, clients, tasks, invoices, payments, service catalogue, administrator records and all other tables remains rejected. RPC, Edge Functions and Storage remain unimplemented. Existing dashboard request call sites have not been switched to the BFF.


## 17. Owner-only team and service-catalogue write policies — 18 December 2026

Two owner-gated table families have now been added as exact write routes after the source-level policy review:

| Operation | Methods | Request constraints | Authorization |
|---|---|---|---|
| `admin_users` | POST, PATCH | POST creates only one existing Auth-user membership row with `user_id`, `full_name`, `role`, `active` and optional email. PATCH is scoped to exactly one non-current `user_id`; only `full_name`, `email`, `role`, `active` are forwarded. | Active session + server-side role lookup confirms `role=owner`; database owner RLS remains in force. |
| `services` | POST, PATCH, DELETE | POST accepts one service or a bounded array of up to 50; PATCH/DELETE require an exact UUID `id` filter. Only service catalogue fields are allowed, with bounded strings, finite non-negative prices and enumerated pricing/recurrence values. | Active session + server-side role lookup confirms `role=owner`; database owner RLS remains in force. |

Team-member PATCH is not allowed to change the current owner's own row, preventing self-deactivation or self-demotion through the BFF. Arbitrary query parameters, unknown payload properties, methods and resources remain denied. Caller-supplied auth/forwarding headers are ignored; the BFF constructs the upstream request and passes only the server-held user JWT and configured publishable key.

The server-side role lookup is deliberately separate from the ordinary active-admin check. This is important because a role value rendered in the browser or a generic active-admin session is not evidence of owner authority. The underlying RLS checks continue to be required and effective policy state must still be verified in the dedicated staging database.


## 18. Owner-only invoice identity update — 18 December 2026

The business-and-invoices settings form in `admin-settings-expanded.js` performs a PATCH to exactly `invoice_settings?id=eq.1`. The BFF now provides this single-row operation with a server-verified active-owner check and the existing owner-only database RLS policy preserved.

The request schema is limited to the form's business name, slogan, business email, phone, website, address, bank name, account holder, account number, account type, branch code, SWIFT/BIC, payment instructions, VAT registration flag, VAT number and optional update timestamp. The BFF fixes the row filter to `id=eq.1`; caller-supplied `id` and all unknown fields or extra query parameters are rejected. Bank account numbers remain strings so leading zeroes are preserved. Multi-line address and payment-instruction text is allowed with control-character filtering. Website/email values are syntax-checked, VAT status must be boolean, and a VAT number is required when VAT registration is enabled.

The upstream request uses the user's session JWT, not service-role credentials. The route does not provide reads beyond the existing named GET read policy, does not support arbitrary invoice-settings writes, and has not been wired into the browser settings module.


## 19. Expanded Settings module policies — 18 December 2026

The BFF now supports fixed reads for the single `workflow_settings` row, the session user's notification preferences, the session user's dashboard preferences, and the bounded shared communication-template catalogue. The settings read selections are explicit; preferences require `user_id=eq.<session-user-id>`, and workflow settings require `id=eq.1`.

The write allowlist now also includes:

| Operation | Scope | Enforcement |
|---|---|---|
| `PATCH workflow_settings?id=eq.1` | Performance targets, commercial defaults, project delivery duration/task template and review URL only | Server-side active-owner verification, exact field and value constraints, existing owner RLS |
| `POST admin_notification_preferences?on_conflict=user_id` | Six notification booleans for the signed-in admin | Session-bound user ID, exact boolean schema, existing self-only RLS |
| `POST admin_dashboard_preferences?on_conflict=user_id` | Dashboard landing, density, date/currency display and motion preferences for the signed-in admin | Session-bound user ID, fixed enums/booleans, existing self-only RLS |
| `POST communication_templates?on_conflict=template_key` | Subject/body update for a known seeded template | Server-side active-owner verification, fixed template key/name set, session-pinned `updated_by`, existing owner RLS |

Project task templates are capped at 25 rows; each task has only a bounded title, due offset 0–365 and one of the supported priorities. Review links must be valid HTTP(S). Preference upserts cannot target another administrator. Template upserts cannot create arbitrary new template names/keys or forge the `updated_by` field.

The expanded Settings module still uses direct Supabase transport. This BFF support is not a browser cut-over; no module is instantiated against the new client yet. Settings RPC/governance functions, Auth recovery/logout, notification push and other request families remain separate migration work.


## 20. Governance status RPCs and settings audit read — 18 December 2026

The Settings governance panel uses two read-only PostgREST RPCs. The BFF now routes only these exact names:

- `POST /v1/rest/v1/rpc/get_swayphics_automation_status` with an empty JSON object;
- `POST /v1/rest/v1/rpc/get_swayphics_automation_run_history` with exactly `p_limit`, integer 1–20.

Both require an active BFF administrator session and valid CSRF token. The user's JWT is forwarded, so each function's own `is_swayphics_admin()` guard remains effective. Responses must be bounded JSON arrays; unknown RPC names, additional arguments and other methods are denied.

The BFF also adds read-only access to `admin_settings_audit_log` with the exact `id,actor_id,setting_area,changed_fields,created_at` projection, descending `created_at` order and maximum 30 rows. The migration's RLS predicate continues to show a non-owner only their own audit entries and the owner the full settings audit. Previous and new setting values are not in the table.


## 21. Settings read-shape completion and governance RPC response projection — 18 December 2026

The Settings module's governance admin lookup requests two safe projections: one bounded team summary (`user_id,full_name,email,role,active`) and one current-user identity projection (`user_id,email,full_name,role,active`). Both are now allowlisted, and an optional `user_id` filter is pinned to the BFF session user.

The monthly scorecard requests narrow read projections:
- leads: `id,status,created_at,updated_at` with a lower-bound ISO timestamp;
- quotes: `id,status,created_at,amount` with a lower-bound ISO timestamp;
- invoices: `id,status,issue_date,total,archived` with a lower-bound date and exactly `archived=eq.false`.

These query shapes are now accepted as explicit alternatives to the existing workspace projections. Their filters are validated by shape and value, and limits are capped at 1,000 rows under the same 2 MiB response cap. No arbitrary filter operators or columns are enabled.

**Governance data minimisation:** the SQL status function currently returns a `last_message` column sourced from cron's `return_message`. The browser does not need that raw execution text, so the BFF now projects only the five display fields used by the UI and drops `last_message` unconditionally. Run-history results are also projected to the exact seven documented summary fields. Tests inject a synthetic sensitive marker into `last_message` and confirm it is absent from the BFF response.


## 22. Explicit stale-lead follow-up scan RPC — 18 December 2026

The Settings sales-automation control uses one mutating RPC after the administrator confirms the action. The BFF now allows only `POST /v1/rest/v1/rpc/process_swayphics_stale_leads` with exactly `{}`.

The route applies the same active-admin session and CSRF protections as all writes, forwards the session user's JWT, and accepts only a non-negative safe integer response. The database wrapper independently checks `auth.uid()` and `is_swayphics_admin()`, then calls the private idempotent implementation. The implementation:
- processes only leads in eligible contacted/active statuses with a recorded contact date;
- skips leads that already have a pending follow-up;
- creates the first or second pending follow-up only when its due business date has arrived;
- takes row locks with `SKIP LOCKED` and uses conflict-safe insertion;
- updates `leads.next_follow_up` when it inserted a new row;
- does not send email, WhatsApp or other outbound messages.

This remains an explicit admin-triggered action, not part of login, bootstrap, or unattended browser startup. No generic RPC path is added.


The invoice identity settings read now accepts the precise projection used by the current Settings module (business identity, contact, address, banking and VAT fields) in addition to the primary workspace's named `select=*` contract. The read remains fixed to `id=eq.1` and one row.


## 23. Main workspace task and lead lifecycle PATCH policies — 18 December 2026

The first ordinary main-workspace write slice now covers the existing completion and pipeline lifecycle controls:

| Table | Allowed action | Request shape |
|---|---|---|
| `tasks` | Complete one task | `PATCH ?id=eq.<uuid>`, exactly `status=completed` and a valid `completed_at` |
| `follow_ups` | Complete one follow-up | Same exact ID/status/timestamp shape |
| `leads` | Move to dormant/lost, restore to new, reactivate to contacted, or update the contact clock after follow-up completion | Fixed ID filter and one of four exact body variants |

The follow-up completion operation preserves the existing database trigger, which updates the linked lead and schedules the next business-day follow-up according to the automation sequence. Terminal lead transitions also preserve the existing trigger that skips pending follow-ups. No browser-supplied owner ID or arbitrary lead status is accepted. The BFF forwards the signed-in user's JWT, leaving active-admin RLS and triggers authoritative.

This is not a generic CRUD route for tasks, follow-ups or leads. Create/edit, arbitrary status changes and the separate Not Interested RPC remain out of scope until their own request and SQL policy traces are complete.


## 24. Explicit Not Interested lead transition RPC — 18 December 2026

The main workspace's confirmed Not Interested action now has one exact BFF route: `POST /v1/rest/v1/rpc/mark_swayphics_lead_not_interested`, requiring exactly one UUID argument `p_lead_id`.

The BFF requires a valid active-admin session and CSRF token, forwards the user's JWT, and accepts only a valid ISO `YYYY-MM-DD` scalar result. The SQL function independently verifies active-admin access, locks the lead row, rejects won/lost leads, updates the lead's status and six-month follow-up date, skips superseded pending reminders, and creates or reuses the long-term re-engagement reminder. The function does not send customer messages. The browser's confirmation dialog remains the explicit trigger; it is not called during page load.


## 25. Atomic enquiry and lead conversion RPCs — 18 December 2026

The CRM conversion actions are now exposed through two exact RPC contracts:

| RPC | Input | Result | SQL-side effect |
|---|---|---|---|
| `convert_swayphics_enquiry_to_lead` | `p_enquiry_id` UUID | UUID lead ID | Locks the enquiry, returns an existing conversion if present, reuses a matching lead or creates one, then stores the enquiry's converted lead link. |
| `convert_swayphics_lead_to_client` | `p_lead_id` UUID | UUID client ID | Locks the lead, returns its existing conversion if present, reuses a matching client or creates one, then marks the lead won and records the client link. |

Both SQL functions independently check active-admin authorization. Their definitions are in `supabase/swayphics-business-flow.sql` and the hardened search path is pinned by `20261128170000_harden_admin_lead_rpc_search_paths.sql`. The BFF requires the HttpOnly session and CSRF, forwards the user's JWT and accepts only the exact UUID input and UUID scalar result. No arbitrary RPC is enabled.


## 26. Manual lead-contact clock RPC — 18 December 2026

The main workspace's manual Contacted toggle uses an exact two-argument RPC. The BFF now permits only `p_lead_id` (UUID) and `p_contacted` (boolean), with active-admin session and CSRF enforcement.

The database function locks the lead and independently checks active-admin membership. When enabled, it records the authenticated actor and timestamp, updates `last_contacted_at`, moves `new` to `contacted` and sets the next follow-up date after two South African business days. When disabled, it clears the manual marker and recomputes the contact clock from remaining outbound communication history.

Although the SQL function returns the full lead record, the BFF returns only eight display/update fields: `id`, manual-contact flag, manual-contact timestamp/actor, last-contact timestamp, next-follow-up date, status and update timestamp. Business name, email, phone, notes and all other lead fields are excluded. The browser can merge this minimal projection into its already-loaded lead object.


## 27. Main workspace task create/edit routes — 18 December 2026

The task form's schema is now supported through two bounded operations:
- `POST /v1/rest/v1/tasks` with the exact task form columns and required title, priority and status;
- `PATCH /v1/rest/v1/tasks?id=eq.<uuid>` with a non-empty subset of those same fields.

The BFF checks title and description lengths/control characters, priority/status enumerations, exact UUID relationships and strict calendar dates. An empty due date is normalized to SQL NULL. The caller's JWT is forwarded, so active-admin RLS and foreign-key constraints remain authoritative. Task completion remains a separate exact status/timestamp route, and DELETE is still unavailable.


## 28. Main workspace follow-up create/edit routes — 18 December 2026

Follow-up creation and editing are now available through exact request shapes:
- `POST /v1/rest/v1/follow_ups` with no query parameters;
- `PATCH /v1/rest/v1/follow_ups?id=eq.<uuid>` for one row.

The body is restricted to `lead_id`, `client_id`, `assigned_to`, `scheduled_for`, `channel`, `status` and `note`. At least one lead/client relationship is required, the schedule is a valid calendar date, channel is one of WhatsApp/Phone/Email/Meeting/Other, status is pending/completed/skipped, and related IDs are UUID or null. The authenticated caller JWT remains in the upstream request, preserving active-admin RLS, foreign keys and existing follow-up triggers.

The separate completion endpoint continues to set `status=completed` and `completed_at`, allowing the database trigger to update the linked lead's contact clock and business-day follow-up sequence. The generic follow-up edit route does not add DELETE.


### Follow-up channel casing correction — 18 December 2026

The current follow-up editor submits the title-case values `WhatsApp`, `Phone`, `Email`, `Meeting` and `Other`. The BFF allowlist and fixtures were aligned to those exact submitted values after source inspection. The server does not lowercase or otherwise transform the stored channel.


### Follow-up completion route separation

To preserve the database completion trigger, the generic follow-up create/edit schema cannot create or edit a row into `completed`. POST permits only `pending`; PATCH permits `pending` or `skipped`. The only completion route is the dedicated exact PATCH containing both `status=completed` and a valid `completed_at` timestamp. This prevents the general form from bypassing the completion-clock contract.


## 29. Lead create/edit source and authorization review — 18 December 2026

**Review status:** The browser request contract, database authorization definitions, lead lifecycle triggers and existing BFF routes have been traced. General lead create/edit routes are intentionally not enabled by this review. The current UI request combines editable business information with lifecycle fields whose effects are controlled by separate database workflows.

### 29.1 Existing browser request contract

The lead form is defined in `admin-dashboard/admin-workspace.js` under `configs.leads` and submitted by `createOrEdit("leads", id)`.

The form currently sends:

- Required `business_name`; optional `contact_name`, `email`, `phone`, `service_interest` and `source`.
- `status`, `estimated_value`, `assigned_to` and `next_follow_up`.
- The assessment fields `business_assessment`, `research_findings`, `swayphics_solution`, `recommended_services` and `research_sources`.
- `notes`.

The source selector is restricted in the UI to Email, WhatsApp, Phone, Facebook, Instagram, TikTok, Website, Referral and Other. The status selector currently includes New, Contacted, Follow-up, Interested, Proposal sent, Negotiating, Won, Lost and Dormant.

Creation uses `POST /rest/v1/leads`; editing uses `PATCH /rest/v1/leads?id=eq.<uuid>`. Both request `return=representation`. The frontend also adds `assessment_updated_at` and `assessment_updated_by` on every lead save, using browser-generated values. The server must not trust either value, and the current behaviour marks assessment metadata as updated even when the user only changed contact or commercial fields.

The editor's blank number value is sent as JSON null. Blank assignee values are sent as null. Other optional text inputs can be submitted as empty strings. Server validation must account for these actual form semantics rather than assuming all optional values arrive as omitted properties.

### 29.2 Authorization boundary

The checked-in workspace security SQL grants the authenticated role lead table privileges and defines the lead write policy through `public.is_swayphics_admin()`. That helper checks for an active `admin_users` row matching `auth.uid()`. The lead policy is active-admin access, not owner-only access.

Accordingly, any future lead write route must:
- Require a valid BFF session, active-admin verification and CSRF validation.
- Forward the authenticated user's session JWT so Supabase RLS and database constraints remain authoritative.
- Avoid service-role access and avoid introducing an owner-only rule that differs from the existing lead policy.
- Construct the upstream path, method, query and `Prefer` header on the server; reject all unapproved fields and filters.

This source review establishes the policy defined in the repository. It does not verify the effective policy state of the live Supabase database.

### 29.3 Database lifecycle invariants

The lead write surface cannot be treated as ordinary CRUD:

- `record_lead_stage_change()` runs after lead insertion or status updates and records the previous/new status with `auth.uid()` as `changed_by`. The browser must not supply stage-history actor fields.
- The lead contact-clock triggers set `last_contacted_at` when a lead enters a contacted/progressed stage and calculate `next_follow_up` using South African business days. A later trigger recalculates the date when its required status/contact-clock conditions change.
- The two-stage follow-up migration includes triggers that complete the automatic first-contact reminder when a lead leaves New, skip pending follow-ups for terminal states, and apply the follow-up sequence when a follow-up is completed. Direct status or date writes can therefore alter related records.
- Manual contact is already handled by the exact `set_swayphics_lead_manual_contact` RPC. Do not permit generic edits to `contacted_manually`, `contacted_manually_at`, `contacted_manually_by` or `last_contacted_at`.
- Lead-to-client conversion is handled by `convert_swayphics_lead_to_client`, which checks active-admin access, locks the lead and performs the linked client conversion before marking the lead Won. A generic edit must not set Won or `converted_client_id`.
- Not Interested is handled by the dedicated `mark_swayphics_lead_not_interested` RPC, which updates the lead and its six-month re-engagement follow-up atomically. It must not be represented as an ordinary status patch.
- `next_follow_up` is also derived and updated by the follow-up workflow. The generic lead form's direct date field can diverge from the corresponding `follow_ups` row. New scheduling must use the existing follow-up create/edit operations, not an unrestricted lead date update.

### 29.4 Reconciled live status contract and migration drift

A read-only catalog query against the active production project, 18 December 2026, returned the effective `public.leads` status constraint:

`new`, `contacted`, `interested`, `proposal sent`, `negotiating`, `follow-up`, `not interested`, `won`, `lost`, `dormant`.

Therefore the current production database **does accept `dormant`**. The earlier concern that the live database might reject the UI's Dormant transition is resolved. No production data or schema was changed by the inspection.

The repository still has a migration-history gap:
- `supabase/swayphics-admin-workspace.sql` creates the initial lead status check without `follow-up`, `not interested` or `dormant`; later SQL is expected to extend it.
- `supabase/swayphics-business-flow.sql` extends the status set to include `follow-up`, but not `not interested` or `dormant`.
- `supabase/migrations/20261009120000_swayphics_lead_not_interested.sql` adds `not interested`, but does not add `dormant`.
- The checked-in `supabase/tests/yoco-production-schema-baseline.sql` is explicitly a 12 November 2026 historical fixture and does not include either current later status. It should not be rewritten as though it were a current schema snapshot.
- The production migration history queried on 18 December 2026 contains the Not Interested migration but no migration specifically recording the later addition of `dormant`.

The production database is ahead of the tracked migration history for this status value. The project named Swayphics Phase 4 Staging is inactive, so staging could not be used to verify the schema path. This review did not attempt to restore or modify that project.

**Decision:** preserve `dormant` as a supported business status. Before generic lead create/edit work, add a forward migration that makes the status constraint reproducible from the tracked migration history, and align the canonical bootstrap SQL. Keep the historical Yoco baseline dated and unchanged. The migration must retain the complete production allowlist above, not replace it with a subset.

### 29.5 Approved design boundary for future lead routes

Subject to a frontend contract update and staging-schema confirmation:

**Create** should be a no-query `POST /v1/rest/v1/leads`. Require a non-empty bounded business name. Permit only the form's ordinary contact, source, estimated-value, assignee, notes and assessment fields, with strict type, length, email, decimal, enum and UUID validation. Status must be fixed to New (or omitted so the database default applies); the caller must not set IDs, conversion links, stage history, contact clocks, follow-up dates, timestamps or assessment attribution.

**Edit** should be a single-row `PATCH /v1/rest/v1/leads?id=eq.<uuid>` with a non-empty subset of the same ordinary contact/commercial/assessment fields. Do not include status, `next_follow_up`, conversion links, manual-contact fields, contact-clock fields, created/updated timestamps or stage-history columns in this generic schema. The frontend must stop sending lifecycle fields with the general form. If assessment fields change, the BFF must derive `assessment_updated_at` and pin `assessment_updated_by` to the verified session user; the frontend should distinguish assessment changes from ordinary contact edits.

Lifecycle operations remain separate: use the existing exact bin/restore transitions, contact RPC, Not Interested RPC, conversion RPCs and follow-up routes. Generic lead DELETE remains unavailable. The current dashboard delete action issues a table DELETE, while the schema defines lead-linked follow-ups with `ON DELETE CASCADE`; enabling that operation would risk removing follow-up history and must receive a separate retention/authorization review.

### 29.6 Completion gate

Before implementing these create/edit routes:
1. Confirm the intended lead status set against the dedicated staging database and reconcile the Dormant UI/BFF/schema mismatch.
2. Separate ordinary lead fields from lifecycle fields in the frontend form; remove direct `next_follow_up` editing and prevent generic status changes from bypassing the dedicated operations.
3. Stop sending client-controlled assessment actor/time values. Submit assessment fields only when they are actually being edited.
4. Add POST/PATCH allowlists and regression tests for exact filters, payload types, field bounds, invalid status/lifecycle fields, spoofed actor/timestamps, missing CSRF, inactive admins and upstream RLS failures.

The current BFF still permits only its narrow lead PATCH transition shapes; it does not permit lead POST or the generic lead editor payload. No lead create/edit route, frontend cut-over, database change or production deployment was initiated by this review. The PR branch update did trigger the repository's configured checks; GitHub recorded a successful Vercel status for the `swayphics-homepage-preview` project. No Vercel deployment was invoked directly, and the target alias/environment was not inspected.


## 30. PR branch integration gate — 18 December 2026

The feature branch is substantially diverged from current `main`, so integration requires deliberate review. A GitHub compare taken at feature-branch head `60534a430881cb02c77c7c2c0cccbcfd2a26dfc8` against main head `ec27aacd193f6c66c6c80762dbdcd9bac474b21e` reported 462 commits ahead and 477 behind the merge base. This is a freshness and semantic-review concern; it does not itself prove a merge conflict.

At the latest PR inspection on 18 December 2026, GitHub reported PR #442 as `mergeable: true`. That API value indicates GitHub did not report a merge conflict at that moment; it does not mean required checks have passed or that the older dashboard changes have been semantically reconciled with all newer main-branch work.

Do not force-push or blindly merge. Before integration, inspect the complete changed-file set against current main, give special attention to modified existing dashboard and Supabase files, and confirm all exact-head checks pass. Keep the PR open and draft until that review is complete. A fresh branch from current main is an option only if the review identifies irreconcilable conflicts or risky stale-file replacement; it is not assumed to be required solely because the branch is behind.

A Supabase CLI binary was not available in the working environment and the attempt to invoke it through `npx` timed out. No migration filename was fabricated and no new migration file was committed. Use `supabase migration new` in a repository checkout with the supported CLI before creating the status-normalisation migration, then validate it against an isolated database. The live production schema remains unchanged.
