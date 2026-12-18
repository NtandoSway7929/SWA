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
- `admin-session-core.mjs` — Supabase Auth, active-admin verification, encrypted session persistence, refresh serialization, BOF assessment read endpoints, CRM conversion and logout.
- `scripts/admin-session-bff.test.mjs` — Node tests with mocked Supabase responses and mocked Durable Object storage.
- `package.json`, `vitest.config.mjs` and `test/admin-session-runtime.test.mjs` — Cloudflare Workers Vitest integration tests using the local Miniflare/workerd runtime, a SQLite-backed Durable Object, and mocked Supabase HTTP responses.

The prototype uses the existing `public.is_swayphics_admin()` function. The current production function returns true only when the authenticated user has an active row in `public.admin_users`. Every protected BFF request checks both the Supabase Auth user endpoint and that function; no client-supplied role is trusted.

### What the prototype covers

- `POST /api/login`
- `GET /api/session`
- `POST /api/logout`
- `GET /api/bof/assessments`
- `GET /api/bof/assessments/:uuid`
- `POST /api/bof/convert`

The Supabase access and refresh tokens are encrypted with AES-256-GCM before they are persisted in the per-session Durable Object. Version 2 envelopes include a key ID, a fresh 96-bit IV and key-ID-bound additional authenticated data. The `SESSION_ENCRYPTION_KEYRING` secret supports a current key plus retained previous keys; sessions are rewrapped under the current key the next time they are accessed. A removed or unknown key ID invalidates the session. The browser receives only a random 256-bit opaque cookie with `Secure`, `HttpOnly`, `SameSite=Lax` and `Path=/`; no cookie `Domain` attribute is set. A per-object request queue serializes the full session request lifecycle, including remote refresh, so requests for one browser session cannot race refresh-token rotation. Session lifetime is an absolute eight hours; the Durable Object alarm is scheduled for that expiry and deletes abandoned session storage if the browser never calls logout. Request bodies are capped at 16 KB while streaming into the session actor. The Worker also limits each Cloudflare-provided client IP to eight sign-in attempts per 15-minute window. The address is combined with the separate `LOGIN_RATE_LIMIT_HMAC_KEY` through HKDF/HMAC to derive the limiter object's identifier; routine session-encryption key rotation leaves this rate-limit namespace unchanged, and the raw address is not written to storage.

The public BOF page and existing admin dashboard have **not** been migrated to these endpoints. Existing login and localStorage consumers remain unchanged. The additional manual-evidence and privacy-request workflows are not exposed through this prototype.

### Synthetic test commands

From the repository root:

```sh
node --test scripts/admin-session-bff.test.mjs
cd cloudflare/workers/admin-domain
npm install --no-audit --no-fund
npm test
```

The Workers runtime suite overrides the Wrangler production Supabase variables with a synthetic `bof-runtime-test.supabase.co` endpoint, a test-only publishable key and a fixed test-only keyring containing a synthetic 32-byte key. Supabase requests are intercepted by MSW. It checks the real local Workerd/Miniflare Durable Object binding, encrypted SQLite-backed storage, token refresh, active-admin denial, session alarm cleanup and per-IP throttling. The pre-merge-head site validation run [#50270407125](https://github.com/NtandoSway7929/SWA/actions/runs/50270407125) completed successfully: 29/29 mocked Node BFF tests and 3/3 local Workers runtime tests passed as part of 64 successful workflow steps. The current merged PR head is being revalidated in run [#50270566837](https://github.com/NtandoSway7929/SWA/actions/runs/50270566837); that run is still queued. It does not use a real Supabase project, Cloudflare account, production session, real business record or deployed Worker.

The Node suite uses in-memory Durable Object storage. The separate Workers Vitest suite uses the real local Workerd/Miniflare runtime and SQLite-backed Durable Object binding, while intercepting Supabase HTTP calls. Neither suite signs in to production, accesses assessment records, creates Cloudflare resources or deploys a Worker.

### Local runtime safety

Do not run a local Wrangler development server against the production Supabase project. The BFF router rejects localhost requests unless `BFF_ENVIRONMENT=test` is set and the configured project is non-production. The Workers Vitest configuration supplies a synthetic test hostname, a test-only publishable key, a test-only session keyring and a separate test-only rate-limit HMAC key, and MSW intercepts the outbound Auth/PostgREST requests. It does not require a real Supabase project. A hosted Worker Preview still needs a separate non-production environment and owner approval.

The tracked Wrangler configuration declares the SQLite Durable Object binding and migration for the eventual Worker version. It does not create the namespace until a deployment/migration is performed. No Worker deployment, secret provisioning, route update or resource creation was performed as part of this prototype.

### Remaining security and release blockers

- Verify the eight-attempt/15-minute limiter against the actual Cloudflare `CF-Connecting-IP` header in a hosted Preview. The local runtime suite only proves the Worker behavior with a synthetic header.
- Provision and protect `SESSION_ENCRYPTION_KEYRING` only after owner approval; complete the sealed backup, restore drill, rotation records, retired-key deletion and incident-revocation procedure. No production keyring is currently provisioned.
- The local Cloudflare Workers Vitest suite has been added to exercise the actual Durable Object class, SQLite storage, alarms and BFF routes with a synthetic Supabase hostname. It must pass in GitHub Actions before the runtime gate is considered complete; it does not replace hosted preview verification of the deployed Cloudflare edge and `CF-Connecting-IP` provenance.
- Migrate the login page and every dashboard token consumer to the BFF. Do not enable this partial prototype while the old browser token system remains active.
- Add BFF endpoints for the existing manual-evidence and privacy-request workflows only after their backend and owner/privacy approvals exist.
- Complete the dashboard regression suite, hosted admin/non-admin tests, and security review.
- Obtain explicit owner approval before creating Cloudflare resources, provisioning production secrets or deploying a Worker version.

**Do not run `wrangler deploy` for this branch.** The existing deployed Worker and route remain unchanged.
