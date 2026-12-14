# Swayphics Admin Session Security Review

**Status:** Candidate-branch review and code-level mitigation. Not a penetration test or production security assessment.  
**Reviewed:** 14 December 2026  
**Candidate branch:** `poc/bof-phase4-mainline-reconciliation`

## Scope

This review traces the static admin login/dashboard session flow, refresh-token rotation, cross-tab handling and shared token consumers in the current BOF candidate branch. It does not access production Supabase records, inspect live HTTP response headers, review Cloudflare account configuration, or test the dashboard in a signed-in browser.

Relevant entry points:
- `admin/index.html` — password sign-in and token persistence.
- `admin-dashboard/index.html` — token read, refresh, identity verification and primary logout.
- `admin-dashboard/admin-settings-expanded.js` — settings-page refresh and sign-out.
- `admin-dashboard/business-assessments.html` / `business-assessments.js` — standalone authenticated assessment viewer.
- Other same-page modules consume the shared token keys for payments, bank transfers, payment reconciliation, proposals and workspace utilities.

## Existing session flow

1. The login page sends the username/password to Supabase Auth's password-token endpoint.
2. On success, it writes `swayphics_admin_access_token` and `swayphics_admin_refresh_token` to same-origin `localStorage`.
3. The dashboard reads those keys, keeps the access and refresh tokens in JavaScript variables, refreshes near-expiry sessions through the Supabase refresh-token endpoint, and persists the rotated tokens back to `localStorage`.
4. The dashboard verifies the user through `/auth/v1/user`. The BOF assessment page additionally verifies the Swayphics admin predicate before reading assessment records.
5. The primary dashboard logout and the Settings sign-out flow call Supabase logout, remove both token keys and return to the login page.

## Finding: browser-readable bearer tokens

The current design persists both the access token and refresh token in `localStorage`. This provides shared access across the dashboard's many JavaScript modules and pages, but all JavaScript running on the same origin can read those values. A successful same-origin cross-site scripting (XSS) injection or compromised same-origin script could therefore extract the bearer credentials and act within the authenticated session until the tokens are invalidated or expire.

The current deployment is a static GitHub Pages site. This candidate review did not identify a server-issued `HttpOnly` session cookie or a backend-for-frontend (BFF) session layer. Moving the tokens to `sessionStorage` would not protect against XSS and could break the existing cross-tab and multi-module flows. No such storage migration was made.

The dashboard HTML also contains substantial inline JavaScript and loads the Supabase JavaScript client from a CDN using a floating major-version URL (`@2`). A strict Content Security Policy (CSP) and pinned/SRI-verified third-party JavaScript dependencies were not implemented in this increment. The candidate HTML source does not contain a CSP meta policy; actual deployed response headers were not inspected.

## Mitigation implemented: cross-tab session synchronisation

An independent `admin-dashboard/admin-session-guard.js` module is now loaded before authenticated code on both:
- `admin-dashboard/index.html`
- `admin-dashboard/business-assessments.html`

At page load, it snapshots the current access/refresh token pair. It listens for same-origin `storage` events affecting either token or a full `localStorage.clear()`:

- If the stored pair changes and both tokens remain available, it reloads the current page so all modules read the latest pair and re-run their existing identity/admin checks.
- If either token is missing, it clears the tab-local welcome markers and redirects to `../admin/`.
- It ignores unrelated preference changes, events from another storage area and token events where the actual stored pair has not changed.
- Multiple queued events from one pair update are collapsed so the tab handles the change once.

This closes the specific gap where a second open admin tab could keep using an old access token held in memory after a different tab signed out, refreshed the token pair or established a new session. It does not make the stored bearer tokens inaccessible to same-origin JavaScript.

## Regression validation

The candidate bridge CI test `scripts/admin-session-guard.test.cjs` verifies:
- both admin entry points load the guard before their authenticated scripts;
- unrelated storage changes do not cause sign-out;
- token rotation in another tab triggers a single reload;
- sign-out/removal of the token pair redirects to sign-in;
- a non-localStorage event is ignored;
- clearing localStorage redirects to sign-in;
- a new login in another tab causes the existing page to reload and verify the new session.

[GitHub Actions run #46733559485](https://github.com/NtandoSway7929/SWA/actions/runs/46733559485) passed the cross-tab guard test and the existing BOF provider, privacy, admin viewer, CRM and Edge Function checks on 1 December 2026.

## Residual risk and recommended longer-term architecture

The cross-tab mitigation is not a substitute for protecting tokens from XSS. A complete reduction in browser-readable token exposure requires an architectural change, for example:

1. A server-side BFF or authenticated edge layer that keeps Supabase refresh tokens server-side and issues a short-lived `HttpOnly; Secure; SameSite` session cookie.
2. CSRF protections appropriate to cookie-authenticated state-changing requests.
3. A reviewed CSP using nonces or hashes for approved scripts, progressively removing inline script execution rather than enabling a permissive `unsafe-inline` policy.
4. Pinning third-party JavaScript dependencies to specific versions, verifying integrity with SRI where supported, or self-hosting reviewed assets.
5. A full dashboard XSS data-flow audit of DOM insertion sinks such as `innerHTML` and `insertAdjacentHTML`, especially where values originate from Supabase records, user-entered text or external responses.

These changes are not implemented here. They require a planned authentication architecture, compatibility testing across all dashboard modules, explicit owner approval, a separate staging environment and review of any hosting/backend cost or operational implications.

## Change-control boundary

All changes described in this review remain on the isolated candidate branch. No production migration, deployment, merge, secret change or production Supabase operation was performed. Do not describe the cross-tab guard as a complete fix for localStorage token exposure or as a production security certification.


## Update: verified token lifecycle and consumer map (14 December 2026)

The review was repeated against candidate commit `51ec2b1e7421352fddc2465ab0a43b00bf1b3393`. No credentials were read from the browser, no live login was performed, and no production Auth configuration or session was changed.

### End-to-end flow

1. **Login:** `admin/index.html` posts the email/password pair to Supabase Auth `/auth/v1/token?grant_type=password`. It stores the returned `access_token` and `refresh_token` in the two `swayphics_admin_*` localStorage keys. The login page does not establish a server-side session cookie.
2. **Primary dashboard session manager:** `admin-dashboard/index.html` reads both values at startup into JavaScript variables. It decodes the JWT expiry locally, considers the access token near expiry when fewer than five minutes remain, and refreshes through `/auth/v1/token?grant_type=refresh_token`. Successful rotation writes the new pair back to localStorage. It exposes `window.swayphicsRefreshAdminSession` for shared modules, verifies identity through `/auth/v1/user`, retries verification once after a 401/refresh, and removes the local pair on a non-transient invalid-session result.
3. **Refresh scheduling:** the primary dashboard checks every two minutes and again when the tab becomes visible. Its `adminSessionRefreshPromise` serialises refresh calls within that dashboard page only.
4. **Shared dashboard workspace:** `admin-dashboard/admin-workspace.js` reads the access token from localStorage when building authenticated requests. It uses the dashboard's global session manager in relevant workspace flows, but still depends on the browser-readable token being available.
5. **Cross-tab handling:** `admin-session-guard.js` observes storage events from other same-origin tabs. When the token pair changes it reloads the tab to re-read and verify the current session; when either token is removed it redirects to sign-in. This is session synchronisation, not token isolation or a refresh lock.
6. **Standalone BOF pages:** `business-assessments.js` keeps its own in-page access/refresh variables and its own single-flight refresh promise. `business-assessments-nav.js` also has a separate refresh-token path when the CRM enquiry lookup receives a 401.
7. **Logout:** the primary dashboard calls Supabase `/auth/v1/logout`, then removes both localStorage keys and redirects. The expanded Settings sign-out calls logout through its shared request helper, removes the same keys and redirects. The cross-tab storage listener then causes other open admin tabs to return to sign-in.

### Fragmentation confirmed

The candidate has multiple direct consumers of the same browser-readable token pair across the main dashboard, workspace and feature modules. The reviewed consumers include InnerMe health/autonomy/incident/knowledge/trust modules, proposal delivery and sales handoff, payment receipts, manual payments, bank transfer review and reconciliation, Yoco invoice/reconciliation, onboarding assets, budget receipts, tender corporate groups, standard lead email consent, settings, the BOF assessment viewer and its navigation bridge.

At least nine separately implemented refresh code paths were identified across the dashboard shell and standalone feature modules. They are not all routed through one shared lock:
- The dashboard shell has its own single-flight refresh promise.
- The BOF assessment viewer and BOF navigation bridge refresh independently.
- Payment receipts, manual payments, bank transfer review, Yoco invoice settings, Yoco reconciliation and bank-statement import each contain their own refresh logic.
- InnerMe workspace health contains both a near-expiry refresh and a second refresh attempt after a 401.
- Other modules read the token and send it as a Bearer credential without owning refresh, or rely on the dashboard's global refresh function.

Consequently, the existing refresh promise is not a project-wide or cross-tab lock. Two tabs or independent modules can attempt to rotate the same refresh token concurrently. This matters because Supabase refresh tokens are generally single-use. Supabase documents a default reuse interval of 10 seconds and reuse-detection behaviour that can terminate a session when reuse is not covered by the documented exceptions. See [Supabase User Sessions](https://supabase.com/docs/guides/auth/sessions). The current cross-tab reload guard responds after a token pair changes; it does not serialise concurrent refresh requests before they are sent.

The dashboard also loads `@supabase/supabase-js@2` from jsDelivr, but the reviewed dashboard shell did not show a `createClient` or `supabase.auth` client being used for this session lifecycle. The operative login, refresh, REST and Edge Function requests are primarily handwritten `fetch` calls. The floating major-version include is therefore not a ready-made central session manager in the current architecture.

### Security assessment

**Primary risk remains high:** access and refresh tokens are accessible to any JavaScript executing on the Swayphics origin. A future stored or DOM-based XSS issue, compromised dependency or other same-origin script compromise could read and exfiltrate the refresh token, allowing an attacker to continue the Supabase session within Auth's refresh/reuse controls.

The cross-tab guard improves state consistency but does not reduce that exposure. Moving the pair to `sessionStorage`, IndexedDB, an obfuscated value, or a JavaScript memory singleton would not make it inaccessible to same-origin JavaScript. It may reduce persistence or change tab/reload behaviour, but it is not an XSS security boundary.

A second reliability concern is refresh-token rotation across separate page/module implementations. Consolidating refresh behind one shared in-memory promise would reduce duplicate refresh attempts within one page, but it would still not protect the tokens from XSS and would not coordinate independent tabs unless the session broker were moved to a server-side boundary.

### Recommended target architecture

**Recommendation: retain the static GitHub Pages frontend, but move the admin authentication session and authenticated Supabase API access behind a server-side backend-for-frontend (BFF).** A same-site Cloudflare Worker/API endpoint is a candidate implementation because it can sit alongside the current static frontend without moving the project to Vercel. This is only an architecture candidate: Cloudflare DNS routing, account limits, session-store choice, operating cost and rollback behaviour must be verified before choosing or deploying it.

Target behaviour:

1. The browser submits credentials to a same-site BFF login endpoint. The BFF exchanges them with Supabase Auth and does not return access or refresh tokens to JavaScript.
2. The BFF maintains the Supabase session server-side, preferably using an opaque session identifier backed by a durable session store. Refresh operations must be serialised per session so concurrent tabs cannot race a rotating refresh token. A cookie containing raw bearer tokens, even if marked HttpOnly, is not the preferred target where a server-side session store is feasible.
3. The browser receives only a host-only `Secure; HttpOnly; SameSite=Lax; Path=/` session cookie. Use a `__Host-` cookie name only when the host, Secure and Path requirements are met; do not set a Domain attribute.
4. Authenticated browser calls go to explicit BFF routes. The BFF forwards the user's Supabase access token to the fixed Supabase project using the publishable key and the user's Bearer token. Keep the existing database RLS and administrator authorization checks. **Do not put a Supabase service-role or secret key in the BFF request path or use it as a substitute for the user's authorization.**
5. For every cookie-authenticated state-changing request, enforce an exact Origin allowlist and a CSRF strategy in addition to SameSite cookies. Configure credentialed CORS for the exact frontend origin only; never use wildcard origins with credentials.
6. The BFF performs logout/revocation server-side, deletes its session record and expires the cookie. The browser receives no refresh token to clean up.
7. Keep the XSS/CSP/dependency work as a separate security layer. HttpOnly cookies reduce token theft and off-device replay, but XSS can still issue authenticated requests from the user's browser while that session is active.

Supabase's current guidance distinguishes its SSR cookie approach from a rich browser application: HttpOnly token storage is suited to a server-only application where the server handles the application logic; browser-side JavaScript cannot read or refresh an HttpOnly session. Supabase's SSR guidance uses cookie-backed sessions and PKCE for SSR frameworks, while the current Swayphics dashboard is a substantial client-rendered static application. See [Supabase User Sessions](https://supabase.com/docs/guides/auth/sessions), [Server-Side Rendering](https://supabase.com/docs/guides/auth/server-side) and [Choosing a server package](https://supabase.com/docs/guides/auth/choosing-a-server-package). For this frontend, an API BFF is more compatible than merely changing the Supabase browser client's storage option.

### Migration sequence and release gates

1. **Architecture and cost decision:** confirm the BFF host/route, Cloudflare account and DNS prerequisites, the session-store technology, expected usage, operational ownership, and any cost. Do not change the current login while this remains unresolved.
2. **Isolated BFF prototype:** implement login, session lookup, refresh and logout in a non-production environment. Store server-side refresh state with per-session serialisation. Use only a publishable key plus the signed-in user's JWT; no service-role key.
3. **Contract and security tests:** cover login failures, malformed/expired cookies, access-token refresh, simultaneous calls from multiple tabs, refresh response loss/retry, revoked sessions, logout, CSRF/Origin rejection, CORS, administrator/non-administrator checks, allowed route/method enforcement, and the absence of Supabase tokens in browser storage, page globals, URLs and logs.
4. **Incremental module migration:** replace direct Supabase fetches and localStorage reads by authenticated BFF routes in controlled groups. Keep the current auth flow available only in the isolated test branch until every module and Edge Function call has a verified replacement.
5. **Full staging walkthrough:** test the complete dashboard, financial operations, InnerMe, BOF assessment viewer, cross-tab behaviour, mobile layout, session timeout, recovery, logout and account permissions against synthetic staging identities and records.
6. **Controlled cutover and rollback:** design a safe reauthentication/session-retirement procedure for existing browser sessions, and a rollback that does not silently reintroduce localStorage bearer tokens. Avoid a blanket/global sign-out unless its effect on all users and devices has been explicitly assessed and approved.

### What was and was not changed in this review

- No login, refresh, logout, token-storage, Supabase Auth, database, Worker or DNS code was changed.
- No tokens or secrets were read from a real browser session.
- No production Supabase users, sessions, configuration or data were accessed or changed.
- No session was revoked, no credential was rotated, and no deployment or merge was performed.
- The assessment is a code-level lifecycle review and migration design, not a penetration test or production security certification.
