# Admin session and DOM rendering security review

**Status:** Candidate-branch code review. Not a penetration test, production security audit or release approval.

**Candidate:** `poc/bof-phase4-open-source-reconciled-main`

## Scope

This review records the dashboard authentication/session design and the targeted DOM-rendering audit performed on the candidate branch. It covers the admin login/dashboard token flow, the cross-tab session guard, the portfolio and testimonial renderers in `admin-dashboard/index.html`, a sample of dashboard modules that build HTML from finance, reconciliation, settings and InnerMe data, selected public website renderers in the root `index.html`, the client-portal rendering and signed-storage-URL boundary, and the uploaded-file/preview controls. See [Admin and client uploaded-file security review](admin-uploaded-file-security-review.md) for the separate file-handling findings and limits.

It is not a complete taint analysis of every script or HTML sink in the admin workspace. No production data, production settings, production secrets or authenticated production browser session were accessed.

## Confirmed stored-XSS issue and candidate fix

The main admin dashboard rendered Supabase portfolio and testimonial rows by interpolating database values directly into `innerHTML` templates. Unescaped fields included record IDs used in `data-*` attributes, portfolio titles/categories/years, testimonial names/businesses/roles/quotes, and image URLs. The two request-error fallbacks also inserted `error.message` without escaping.

If an attacker or compromised authorised account could store markup in one of those fields, the dashboard could interpret it as HTML in the administrator's origin. Because the dashboard stores bearer tokens in `localStorage`, a successful same-origin script injection could read those tokens.

The candidate fix:

- Uses the existing HTML escaping helpers for untrusted text nodes and attribute values in admin portfolio and testimonial cards, including IDs, image alt text and request-error messages.
- Validates admin and public portfolio/testimonial media URLs through the URL parser and permits only HTTP(S) schemes. URLs containing username/password credentials are rejected. Accepted admin values are HTML-escaped before insertion into `src` attributes.
- Escapes the public enquiry form's backend error message before inserting it into the status element. This closes a direct HTML injection sink in the public page's error path.
- Tightens `validatedPortalSignedUrl` in the client portal to require the exact Supabase storage signing path prefix, reject URL userinfo and fragments, and preserve the signature query string. This prevents a foreign URL, a lookalike path prefix or credential-bearing URL from being accepted as a shared file link.
- Also escapes database-derived candidate type/ID values in bank-reconciliation `<option>` values and the imported row count. This is defensive output-context hardening; the identifier columns are expected to be database-generated IDs, and this review does not claim that those values were independently exploitable.
- Keeps the existing video/image rendering behaviour for valid HTTP(S) media and renders no preview when a URL fails validation.
- Adds `scripts/admin-dashboard-html-escaping.test.cjs` and wires it into the open-source bridge workflow.

The regression cases cover markup/attribute escaping, rejection of `javascript:`, `data:` and credential-bearing media URLs, HTTP(S) URL handling, admin portfolio and testimonial identifier escaping, bank-reconciliation candidate option values/row count, public-site enquiry error escaping, public testimonial media validation, and client-portal signed URL origin/path/userinfo/fragment checks. Signed query parameters and same-origin relative public media URLs remain supported.

## Other sampled render paths

The targeted review inspected the dynamic HTML sinks in these modules:

- Payment receipts and manual payment invoice selection.
- Yoco invoice settings and reconciliation views.
- Bank statement import/reconciliation review.
- Bank transfer review and proof preview.
- InnerMe workspace health and autonomy.
- Expanded admin settings and cached communication-template options.

In the inspected paths, dynamic database values were escaped before HTML interpolation or written through `textContent`; the static shell templates did not interpolate respondent-controlled content. This sampling is not proof that every path is safe. A full source-to-sink audit of all dashboard scripts, inline event handlers and DOM APIs remains outstanding.

## Authentication and session storage

The admin login obtains Supabase access and refresh tokens and stores them in same-origin `localStorage` keys:

- `swayphics_admin_access_token`
- `swayphics_admin_refresh_token`

The dashboard and multiple admin modules read those keys. The candidate cross-tab guard listens for token-pair changes and storage clearing, then reloads or redirects other open admin tabs so they re-read the current session. It improves cross-tab logout and token-rotation consistency; it is not an authentication boundary and does not make the tokens inaccessible to same-origin JavaScript.

A move to `sessionStorage` alone was not made: it would break existing cross-module session dependencies and would not prevent a successful same-origin XSS from reading the current tab's token.

## Residual risks

1. **Bearer-token exposure remains.** Tokens are still available to same-origin JavaScript. The portfolio/testimonial sink fixes do not establish that all possible XSS paths have been removed.
2. **Content Security Policy is not established.** The dashboard HTML contains inline scripts. No CSP meta policy was present in the reviewed HTML; the actual deployed response headers and Cloudflare rules were not inspected.
3. **Third-party dependency integrity is not established.** The dashboard includes Supabase JS through a floating `@2` CDN URL. This review did not pin the dependency, add Subresource Integrity, or establish a self-hosted dependency policy.
4. **Media origin trust is not established.** The URL check blocks non-HTTP(S) schemes and userinfo, but it is not a hostname allowlist, content moderation control, privacy boundary or guarantee that an HTTP(S) resource is trustworthy. External media hosts can receive normal browser request metadata.
5. **The DOM audit is not exhaustive.** Many other `innerHTML`, `insertAdjacentHTML`, URL, event and rich-text paths remain to be traced from data source to sink.
6. **Client-portal PDF preview remains a browser-validation item.** The portal renders shared PDFs in an iframe using a signed Supabase Storage URL. The URL origin and exact storage path are checked, but the actual object content type and browser-native PDF behaviour have not been verified in a signed-in staging session. Do not treat the PDF iframe as a completed browser security review.
7. **No signed-in staging browser test was performed.** Syntax and targeted source-level regression checks do not prove the rendered behaviour under real administrator/non-administrator sessions.

The longer-term architecture should move provider tokens behind a server-managed session/BFF, use short-lived `HttpOnly; Secure; SameSite` cookies with appropriate CSRF controls, introduce a nonce/hash-based CSP, pin or self-host third-party dependencies with integrity controls where appropriate, and complete a full dashboard XSS dataflow review.

## Candidate validation

- The modified dashboard, public website and client-portal inline scripts, plus the bank-reconciliation module, passed syntax parsing in the current review session.
- The committed regression test was executed against malicious HTML and URL test cases through an isolated compatibility harness in the current review session, including the admin dashboard, bank-reconciliation module, public website and client-portal signed URL boundary.
- The test is wired into `business-opportunity-finder-open-source-bridge.yml` for Node 22 CI.
- The GitHub combined-commit-status endpoint returned no check statuses for the candidate head when checked. A completed GitHub Actions run for this exact follow-on commit is therefore **not confirmed** in this review.

No production deployment, merge, PR update, production authentication change, migration or Edge Function deployment was performed.
