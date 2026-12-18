# Swayphics Admin BFF Prototype

**Status:** isolated proof of concept; not approved for deployment or production authentication.

This prototype evaluates a server-managed Supabase session for the Swayphics static admin frontend. It is deliberately kept outside the live login/dashboard flow and is not wired to GitHub Pages, the production domain, or a deployed Worker.

## Scope implemented

- Password login is exchanged server-to-server with the configured Supabase Auth endpoint. The password grant creates only a short-lived pending MFA state; it never creates an active administrator session.
- The BFF verifies the signed-in user through `/auth/v1/user` and reads enrolled factors from Supabase's documented `/rest/v1/auth/factors` endpoint. It deliberately defers the `public.is_swayphics_admin()` predicate until after TOTP verification and AAL2 issuance. This is required so the production predicate and its dependent RLS policies can require AAL2 without blocking an AAL1 user from enrolling; only an AAL2 session that also passes the database admin predicate becomes active. It does not make authorization decisions from user-editable JWT metadata or a browser-supplied role.
- When no verified TOTP factor exists, the BFF starts TOTP enrollment and returns the QR code and manual setup key only to the same-origin pilot over TLS. When a verified factor exists, it asks for a current code. A separate ten-minute `__Host-swayphics_admin_mfa` cookie is `Secure; HttpOnly; SameSite=Strict; Path=/`; it identifies only pending state, not an active admin session.
- The BFF creates a fresh Supabase challenge for each submitted code, verifies it server-to-server, and confirms the returned token's `aal` claim is exactly `aal2` after validating the token with Supabase and re-checking the admin predicate. It fails closed on missing factors, failed challenges, disabled verification or non-AAL2 responses. Five incorrect codes lock and revoke the pending flow.
- Supabase access and refresh tokens are stored only in a per-session SQLite-backed Durable Object. The browser receives only a random 256-bit opaque session identifier in the normal host-only `__Host-swayphics_admin_session` cookie after successful AAL2 verification.
- The active session cookie is `Secure; HttpOnly; SameSite=Lax; Path=/` and has an eight-hour absolute lifetime in this prototype. The eight-hour value is an experimental default, not an approved Swayphics session policy.
- Session introspection re-checks both the Supabase user and the database admin predicate.
- Logout deletes the local BFF session and expires the cookie; upstream Supabase logout is attempted on a best-effort basis.
- Five fixed BOF read endpoints are included: assessment list, assessment detail, linked enquiry, combined evidence/withdrawal/retention history, and privacy-request/audit-event history. Three privacy mutations are also allowlisted: record a request, verify identity/authority, and change request status. Three evidence operations are allowlisted: append evidence (including correction lineage), record a verified consent withdrawal, and set or release a retention hold. Lead conversion is allowlisted through a single fixed preview/link/create route backed by the existing transaction-safe conversion RPC. The BFF passes the user's JWT and publishable key only to fixed PostgREST paths and fixed select lists. Assessment IDs are validated as UUIDs; the BFF does not accept a client-supplied URL, table name, RPC name, method, select list or query string.
- No cross-origin CORS policy is enabled. Login and logout require an exact configured `Origin` and reject a contradictory Fetch Metadata site value.
- Small JSON login payloads are streamed through a bounded reader. Responses are marked `no-store`.
- Password-login attempts are limited to **10 attempts per trusted client IP in a rolling 10-minute window** before Supabase Auth is called. The Worker reads only Cloudflare's `CF-Connecting-IP` edge header; it does not trust `X-Forwarded-For` or browser-supplied IP headers.
- The per-IP counter is enforced by a SQLite-backed Durable Object transaction, so concurrent requests for the same IP cannot exceed the allowance. The Durable Object name contains an HMAC-SHA-256 digest of the IP, keyed by the Worker secret `ADMIN_LOGIN_RATE_LIMIT_SECRET`; raw IP addresses are not written to Durable Object storage. Old timestamps are removed on access and by the window-expiry alarm.
- Rate-limited login requests return HTTP `429` with `Retry-After`. Missing Cloudflare IP metadata or a missing/short HMAC secret fails closed with HTTP `503`. The local Node and Workers-runtime tests use synthetic IPs and synthetic HMAC secrets only.

## Refresh-token concurrency model

A SQLite-backed Durable Object is used as the per-session coordination boundary. Each session has a unique object ID derived from the opaque session identifier. Its storage is private to that object and supports transactional, strongly consistent state.

When an access token approaches expiry, the object transactionally persists a refresh-attempt marker before calling Supabase. Concurrent requests for the same session receive a retryable `409` while the refresh is active. Only the request holding the current attempt ID can commit the rotated token pair.

If the refresh request fails ambiguously, the prototype discards the old pair and requires a new interactive login. It does **not** blindly retry the old refresh token. If an in-progress marker survives a restart for more than 30 seconds, the session is also marked for reauthentication. This is intentionally fail-closed: it may interrupt a session after a network failure, but it avoids having two callers race the same rotating credential.

Supabase documents refresh tokens as generally single-use, with a default reuse interval and a parent-token exception for certain network-retry cases. This prototype chooses reauthentication rather than implementing a retry/recovery protocol around those exceptions.

## Exact BOF routes in this prototype

`GET /api/admin/bof/assessments`

It forwards only the assessment-list query already used by `admin-dashboard/business-assessments.js`:

`GET /rest/v1/business_assessments?select=id,assessment_version,status,business_name,industry,business_profile,responses,findings,report,contact_requested,contact_requested_at,lead_id,submitted_at,created_at,updated_at&order=submitted_at.desc&limit=200`

The additional allowlisted reads are `GET /api/admin/bof/assessments/:id`, `GET /api/admin/bof/assessments/:id/linked-enquiry`, `GET /api/admin/bof/assessments/:id/evidence`, and `GET /api/admin/bof/assessments/:id/privacy-requests`. Privacy mutations are `POST /api/admin/bof/assessments/:id/privacy-requests`, `POST /api/admin/bof/privacy-requests/:id/verify`, and `PATCH /api/admin/bof/privacy-requests/:id`. Evidence mutations are `POST /api/admin/bof/assessments/:id/evidence`, `POST /api/admin/bof/assessments/:id/evidence-withdrawals`, and `POST /api/admin/bof/assessments/:id/evidence-retention-hold` (body action `set` or `release`). Conversion is `POST /api/admin/bof/assessments/:id/convert`, with `action` restricted to `preview`, `link_existing` or `create_new`; create requires explicit confirmation and the exact reviewed match-ID set. The evidence response groups the fixed evidence, consent-withdrawal and retention-event ledgers. The privacy response returns at most 50 requests and 200 audit events for the assessment, and filters events to the returned request IDs. Each route requires a valid cookie, verifies the current user and checks `is_swayphics_admin()` before issuing reads with the user's access token. Existing Supabase RLS remains in force.

## Local checks

No package installation is required for the Node tests:

```bash
cd prototypes/admin-bff
npm run check
npm test
npm install --no-package-lock --no-audit --no-fund
npm run test:runtime
```

The GitHub Actions workflow runs these checks on the isolated prototype branch and on its pull request.

## Verification boundary

The Node suite uses a deterministic in-memory Durable Object storage adapter and mocked Supabase HTTP responses. The runtime suite runs the Worker and its SQLite-backed Durable Object in Cloudflare's local Workers runtime. It uses a test-only local `SUPABASE_UPSTREAM` service binding to return synthetic Supabase responses, so the real Durable Object exercises refresh-token rotation and concurrent-request serialization without contacting any Supabase project, requiring Cloudflare credentials, or using remote bindings. Actual hosted routing, secrets, deployed alarms, cookie behaviour through the live frontend origin, and a protected signed-in staging walkthrough remain separate release gates.

## Deliberate non-goals and release blockers

This is not yet a replacement for the existing login or dashboard API layer.

- No production or staging Supabase project is configured or contacted. The Node tests use synthetic credentials, mocked Auth factor discovery, enrollment, challenges and verification, plus an in-memory storage adapter; the Workers-runtime tests use synthetic credentials and a local service binding with a real local SQLite-backed Durable Object.
- No Worker route, custom domain, DNS record, Worker deployment, Durable Object namespace deployment, secret, or production environment variable has been created or changed. `workers_dev` is disabled and no route is defined in the Wrangler config.
- BOF list, detail, linked-enquiry and evidence/withdrawal/retention history reads are allowlisted. Browser integration and end-to-end cutover tests and the dashboard's financial, client, InnerMe, proposal and workspace modules still require route-by-route contracts and implementation.
- The per-IP login limiter is a coarse abuse-control layer, not an account lockout policy. It can affect legitimate administrators sharing a public NAT address and does not stop an attacker rotating IPs or distributing attempts. The prototype deliberately avoids account-based lockout to reduce attacker-triggered account denial of service. Before hosted use, the operator must configure a strong secret with `wrangler secret put ADMIN_LOGIN_RATE_LIMIT_SECRET`, validate Supabase Auth's own rate limits and MFA verification protections, and monitor repeated 429 responses. The secret is not stored in `wrangler.jsonc`, source control, or the test configuration used in production.
- The prototype enforces an AAL2 login gate, but production Auth enrollment/verification settings and the owner account's first TOTP enrollment have not been confirmed against a live Supabase project. Recovery-factor enrolment, factor reset/removal, idle timeout, absolute session lifetime, password recovery, session revocation behaviour, support procedures, incident response, logging retention, data residency and cost have not been approved.
- The eight-hour session lifetime is provisional. No owner/privacy approval is implied.
- The cookie protects the bearer tokens from direct JavaScript reads. It does not stop active same-origin XSS from issuing requests through the user's browser. CSP, dependency pinning/SRI and the wider dashboard source-to-sink review remain separate controls.
- A hosted, signed-in staging walkthrough is still required before any authentication migration. It must cover admin/non-admin accounts, refresh overlap across tabs, logout, revoked sessions, CSRF/origin rejection, all migrated dashboard modules, mobile layout and operational recovery.

Do not deploy this Worker or connect it to the live admin pages until a separate change-control approval records the account, route, domain, session-store, security, cost and rollback decisions.

## References

- [Supabase user sessions and refresh-token reuse behaviour](https://supabase.com/docs/guides/auth/sessions)
- [Supabase server-side authentication guidance](https://supabase.com/docs/guides/auth/server-side)
- [Cloudflare Durable Object storage](https://developers.cloudflare.com/durable-objects/best-practices/access-durable-objects-storage/)
- [Cloudflare Durable Object concurrency rules](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)
- [Cloudflare Durable Object class migrations](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)


## Browser integration topology

See [BROWSER-INTEGRATION-TOPOLOGY.md](./BROWSER-INTEGRATION-TOPOLOGY.md) for the proposed same-origin Worker Route, cookie boundary, isolated BOF login/page migration sequence, and hosted-staging gates. This is a design document only; it does not configure or deploy a Worker.

## Dashboard migration coverage

See [MIGRATION-COVERAGE.md](./MIGRATION-COVERAGE.md) for the static inventory of existing admin token consumers, the proposed route contract, and the staged BOF-first migration sequence. This is a bounded source review, not a complete audit of all dashboard files.

## Isolated browser pilot

`pilot.html` and `pilot.js` provide a deliberately separate BOF browser pilot. It supports controlled BOF workflows through the fixed BFF endpoints, while remaining isolated from the live dashboard. The page:

- Signs in through `POST /api/admin/session/login`, completes the TOTP enrollment or challenge through `GET /api/admin/session/mfa`, `POST /api/admin/session/mfa/verify` and `POST /api/admin/session/mfa/cancel`, then checks `GET /api/admin/session`.
- Loads the assessment list and selected assessment through the fixed BFF read routes.
- Loads the linked website enquiry, evidence history, consent-withdrawal ledger, retention-hold events, privacy requests and privacy audit events for the selected assessment.
- Validates the expected response envelopes before rendering related records. All record values are inserted as text.
- Exposes privacy-request recording, identity-verification and status-change controls through the fixed BFF mutation routes. The interface enforces minimum reason lengths and only offers status transitions consistent with the current verification/status state; database RPCs remain authoritative.
- Exposes manual evidence capture only when the assessment contains the current manual-review consent version and no verified withdrawal exists. Evidence notes, observation flags, identity-match basis and correction lineage are validated before submission.
- Exposes verified consent withdrawal, which permanently disables further manual evidence capture for that assessment, and retention-hold set/release controls with mandatory reasons. The database RPCs enforce the final constraints and append audit events.
- Exposes lead conversion preview, linking to a reviewed existing match, or creating a separate lead. New-lead creation requires a confirmation checkbox, a confirmation prompt and the exact match-ID set returned by the latest preview; the database conversion RPC remains authoritative.
- Signs out through `POST /api/admin/session/logout`.
- Uses same-origin fetch credentials, disables caching, and never reads or writes localStorage/sessionStorage or sends Supabase bearer tokens from the browser.
- Renders assessment data through DOM text nodes; it does not interpret record values as HTML.
- Fails closed when the BFF is unavailable. There is no legacy Supabase fallback.

The pilot is not read-only: it includes the controlled mutation workflows listed above, with consent checks, explicit confirmation and mandatory reasons where required. It is not linked from the live admin navigation and has not been deployed. It is not linked from the live admin navigation and has not been deployed. The page requires a same-origin host with the approved BFF route; the local synthetic Workers tests do not establish real browser cookie or hosted routing behaviour.

The pilot boundary is checked by `tests/pilot.test.mjs`, which guards against browser token storage, direct Supabase access and unsafe HTML insertion.
