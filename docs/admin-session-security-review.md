# Swayphics Admin Session Security Review

**Status:** Candidate-branch review and code-level mitigation. Not a penetration test or production security assessment.  
**Reviewed:** 1 December 2026  
**Candidate branch:** `poc/bof-phase4-open-source-reconciled-main`

## Scope

This review traces the current static admin login/dashboard session flow and the shared token consumers that are visible in the candidate source. It does not access production Supabase records, inspect live HTTP response headers, review Cloudflare account configuration, or test the dashboard in a signed-in browser.

Relevant entry points:
- `admin/index.html` — password sign-in and token persistence.
- `admin-dashboard/index.html` — token read, refresh, identity verification and primary logout.
- `admin-dashboard/admin-settings-expanded.js` — settings-page refresh and sign-out.
- `admin-dashboard/business-assessments.html` / `business-assessments.js` — standalone authenticated assessment viewer.
- Other same-page modules consume the shared token keys for payments, bank transfers, payment reconciliation, proposals and workspace utilities.

## Existing session flow

1. The login page sends the username/password to Supabase Auth's password-token endpoint.
2. On success, it writes `swayphics_admin_access_token` and `swayphics_admin_refresh_token` to same-origin `sessionStorage` (per-tab, cleared when the tab session ends).
3. The dashboard reads those keys, keeps the access and refresh tokens in JavaScript variables, refreshes near-expiry sessions through the Supabase refresh-token endpoint, and persists the rotated tokens back to `sessionStorage`.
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


## Interim mitigation – 17 December 2026

The current remediation branch moves the administrator access and refresh tokens from persistent `localStorage` to per-tab `sessionStorage` across the login page, dashboard shell and token-consuming dashboard modules. On page load, the legacy persistent token keys are removed. This reduces persistence after the tab session ends and reduces accidental exposure through long-lived browser storage.

**This is not an HttpOnly-session solution.** Both localStorage and sessionStorage are readable by same-origin JavaScript. A successful XSS or compromised third-party script running in the page can still read a live sessionStorage token. The target architecture remains a server-side session/BFF using a Secure, HttpOnly, SameSite cookie, CSRF protection, short-lived server-managed Supabase credentials and an audited allow-list of backend operations. This is not complete until the dashboard API calls are routed through that server-side boundary and the worker is deployed with protected secrets.

The per-tab approach also means a new tab requires its own sign-in; do not reintroduce shared localStorage token persistence to restore cross-tab convenience.
