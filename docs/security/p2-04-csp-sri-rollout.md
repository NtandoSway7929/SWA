# P2-04: CSP and Subresource Integrity rollout

**Assessment date:** 18 December 2026  
**Status:** design and inventory only; no CSP or SRI production change is included in this document.

## Executive finding

Swayphics does not yet have a Content Security Policy (CSP) response header in the inspected Cloudflare response-header ruleset. The site is suitable for a staged rollout through Cloudflare Response Header Transform Rules, but a strict policy must not be enabled as one blanket rule: several static pages contain substantial inline JavaScript, and the client portal also contains inline event-handler attributes.

The next safe step is to establish reporting and route-specific policy definitions, reduce inline execution, and add integrity metadata to stable third-party scripts. Start with `Content-Security-Policy-Report-Only`; move to enforcement only after real browser flows have been exercised and violations are resolved.

## Current edge configuration (read-only audit)

The active Cloudflare zone for `swayphics.co.za` has a zone-level response-header ruleset named **Swayphics response security headers** in phase `http_response_headers_transform`.

The inspected ruleset currently sets:

- `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security: max-age=2592000`, and `X-Content-Type-Options: nosniff` for `swayphics.co.za`, `www.swayphics.co.za`, and `insights.swayphics.co.za`.
- `Referrer-Policy: no-referrer` for the `/client-portal/` path on the apex hostname.

No `Content-Security-Policy` or `Content-Security-Policy-Report-Only` header was present in that ruleset at the time of inspection.

The current baseline expression does not include `booking.swayphics.co.za`. That hostname is proxied through Cloudflare and has a dedicated Worker route. The Worker response should be tested and assigned its own CSP profile; do not assume the apex-host response-header rules cover it.

Cloudflare documents that Response Header Transform Rules can set a static response-header value and run in the `http_response_headers_transform` phase:
- https://developers.cloudflare.com/rules/transform/response-header-modification/
- https://developers.cloudflare.com/rules/transform/response-header-modification/create-api/

## Source inventory and compatibility risks

This was a static source review of production HTML and representative script files. It is not a browser network trace and does not prove every runtime request has been discovered.

High-inline-code pages identified:

| Page | Inline script content (approx.) | Other relevant observations |
|---|---:|---|
| `client-portal/index.html` | 130 KB | Four script elements; the pre-remediation source contains one inline `onclick` attribute in a dynamically generated boot-error button; inline style attributes are also used |
| `admin-dashboard/index.html` | 71 KB | 38 script elements; many local modules; Supabase SDK loaded from jsDelivr |
| `index.html` | 58 KB | Nine script elements |
| `proposal-review/index.html` | 13 KB | Inline proposal-review application |
| `admin-dashboard/bank-reconciliation.html` | 8 KB | Inline workflow code |
| `admin/index.html` | 6 KB | Inline application code |

Additional observed script and connection dependencies:

- Supabase project API: `https://sqifhribgsqfaxgtobsa.supabase.co`.
- jsDelivr: Supabase browser SDK and the Sentry Browser SDK loader.
- Google Fonts: `fonts.googleapis.com` and `fonts.gstatic.com`.
- Google Analytics / Tag Manager: the Insights analytics module creates a Tag Manager script only after analytics consent.
- Sentry: the SDK is dynamically imported from `https://cdn.jsdelivr.net/npm/@sentry/browser@11.23.0/+esm`; event delivery uses the Sentry ingest service and the first-party Sentry tunnel path.
- The booking frontend makes API requests to the Supabase project; its public hostname is handled by the booking-domain Worker.

At the `main` baseline used for this assessment, the browser SDK references were floating or pinned without SRI. PR #499 now standardises the admin dashboard and five published Insights article pages on the same explicit asset, `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js`, and adds `integrity` plus `crossorigin="anonymous"` to all six script tags. GitHub Actions fetched the exact CDN response (223,654 bytes, HTTP 200, `application/javascript; charset=utf-8`) and calculated `sha384-V+KTTH5qFQ2FKXkwDJbJkd5KhuoOBeWMCGwL6IS/ahG129RyLqS6OGJVfo2DPCyJ`. The CDN returned `Access-Control-Allow-Origin: *` when requested with the apex, Insights and admin origins. A repeatable CI verifier now re-fetches the asset, recalculates SHA-384, checks CORS, and compares the result against all six HTML declarations. This is branch-level work in PR #499, which remains unmerged; the `main` baseline is not yet changed.

The Sentry SDK is loaded with a JavaScript dynamic `import()`, not a normal `<script src>` element. A regular script-tag SRI attribute cannot simply be added to that import expression. The safer options are to bundle and self-host a reviewed Sentry SDK artifact, or to document and accept the pinned external module as a temporary exception.

## Reproducible source inventory

The branch now includes a no-dependency Node.js scanner at `scripts/csp-source-inventory.cjs` and regression tests at `scripts/csp-source-inventory.test.cjs`. It walks production HTML (excluding fixtures, tests and dependency directories) and reports inline-script byte counts and SHA-256 CSP hashes, external script URLs/hosts, third-party script tags without SRI, statically detectable dynamic imports, quoted inline event-handler attributes, and style attributes.

Run it locally with:

```sh
node --test scripts/csp-source-inventory.test.cjs
node scripts/csp-source-inventory.cjs
node scripts/csp-source-inventory.cjs --json
```

The site validation workflow also runs the tests and prints the summary. This is a source-level inventory, not a browser network trace: it does not identify every runtime-loaded URL, CSS `url()` request, iframe navigation, or dynamically assembled URL. Browser tests and report-only CSP reports remain necessary before enforcing a policy.

### CI inventory baseline (18 December 2026)

The site-validation workflow ran the source scanner against 52 production HTML pages. Its output was:

- 24 pages contain inline scripts.
- Total inline script content: 318,397 bytes.
- Five pages contain statically detected quoted inline event-handler attributes.
- The only external script host detected by the scanner was `cdn.jsdelivr.net`.
- Two external script URLs were missing SRI metadata:
  - `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2`
  - `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.50.0/dist/umd/supabase.min.js`

The five affected source files in that CI snapshot were:

| Page | Attribute | Remediation status |
|---|---|---|
| `client-portal/index.html` | `onclick` on the dynamically generated retry button | PR #501 replaces it with an event listener; the PR's four CI workflows passed, but the change is not merged yet |
| `insights/executive-toolkit/cash-flow-forecast-template/index.html` | `onclick="window.print()"` | PR #503 replaces it with an event listener; validation is pending |
| `insights/executive-toolkit/customer-enquiry-framework/index.html` | `onclick="window.print()"` | PR #503 replaces it with an event listener; validation is pending |
| `insights/executive-toolkit/pricing-profitability-review/index.html` | `onclick="window.print()"` | PR #503 replaces it with an event listener; validation is pending |
| `insights/executive-toolkit/website-launch-checklist/index.html` | `onclick="window.print()"` | PR #503 replaces it with an event listener; validation is pending |

The two SRI findings are separate from the dynamically imported Sentry module described above. The `@2` URL is a floating major-version reference and must first be changed to a reviewed, exact version before an integrity digest can be treated as reproducible. The `2.50.0` URL is versioned but still needs its digest calculated from the exact bytes that the browser will receive, plus confirmation of the CDN's CORS response. Do not copy an integrity hash from a different version or build.

These are source-scan findings from the tested commit, not a live browser request trace. The two URLs above are the pre-pin baseline: PR #499 changes both references in its branch to the exact version `2.120.1`, but that PR is not merged and the pinned scripts still require independently verified SRI digests. Re-run the scanner after PRs #501 and #503 are merged; the inline-handler page count should then fall from five to zero only if both remediations are present and no new handlers have been introduced. Re-run it after PR #499 lands to confirm the final script URLs and SRI state.


## CSP reporting collector selection

**Preferred collector: Sentry Security Headers / CSP reporting.** Swayphics already sends browser error events to a Sentry SaaS project, and Sentry's current SaaS guidance supports browser-generated CSP reports as a separate event type. Once reports arrive, use `event.type:csp` in Issues or Discover and inspect the `effective-directive`, `blocked-uri`, and `blocked-host` tags. Sentry also exposes project-level CSP ignored-source filters; keep these unset during the initial baseline so that real violations are not hidden.

Sentry's exact CSP report endpoint is displayed in **Project Settings → Security Headers**. The inspected Swayphics dashboard code contains this public DSN:

- Ingest host: `o4512540092923904.ingest.us.sentry.io`
- Project ID: `4512540160425984`
- Public key: `053e32b61ce722dd31d64ec27cbd613a`

From those DSN fields, the expected endpoint format is:

```text
https://o4512540092923904.ingest.us.sentry.io/api/4512540160425984/security/?sentry_key=053e32b61ce722dd31d64ec27cbd613a
```

**This is a derived candidate, not a verified project setting.** Do not put it into a response-header rule until it has been compared byte-for-byte with the URL Sentry displays in Project Settings → Security Headers. The connected Sentry account was not available for a read-only settings check in this assessment. If the project settings show a different host, project ID, key, or endpoint, the Sentry UI value is authoritative.

Use Sentry's legacy `report-uri` directive for the first compatibility pass, because Sentry's SaaS guidance documents that hook and notes browser support limitations for the newer `report-to` path. Include the verified endpoint in the report-only policy only after a real test report has arrived in Sentry. CSP reports are sent directly by the browser, not by the JavaScript SDK: they do not automatically inherit the SDK's release or environment. Sentry documents optional `sentry_release` and `sentry_environment` query parameters; only add a release value once Swayphics has selected a consistent web release identifier.

The existing first-party Sentry tunnel is **not** the CSP reporting endpoint. It accepts Sentry envelope payloads at the DSN-derived path, validates an envelope DSN, and forwards only to the event-ingest endpoint. It does not implement the Sentry Security Headers `/security/` report handler and must not be pointed to browser CSP reports.


### Proposed initial report-only policy

After the Sentry endpoint has been verified and a controlled test report has arrived, start with this short discovery policy on the public marketing and Insights route group:

```http
Content-Security-Policy-Report-Only: default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; report-uri <VERIFIED_SENTRY_SECURITY_REPORT_URI>
```

The placeholder must be replaced with the exact URL copied from Sentry Project Settings → Security Headers. Do not deploy the literal placeholder or the unverified DSN-derived candidate. This policy is intentionally a **report-only discovery baseline**, not an enforcement policy: it will report external resource loads and inline execution that fall outside the same-origin fallback while leaving current page behaviour unchanged. It is expected to produce violations; that is the purpose of the initial inventory.

Roll this baseline out in separate Cloudflare rules for marketing and Insights first. Apply a separate rule to the booking hostname only after inspecting the booking Worker response path and its runtime dependencies. Add the admin dashboard and client portal after the lower-risk groups have been observed and the Sentry collector is known to work. Keep the same report URI across hostnames only if each hostname can be correlated through the report's document URI; otherwise use a verified environment/group tag in the endpoint query string. Do not introduce unsafe-inline, unsafe-eval, nonce placeholders or a final source allow-list as part of this discovery step.
### Reporting endpoint acceptance test

Before any report-only header is applied:

1. Copy the exact Security Headers report URI from the intended Sentry project and compare it with the DSN-derived candidate above.
2. Send a deliberately triggered, non-sensitive CSP test violation from a controlled test page / test environment using the report-only header. Do not use a real customer journey as the first endpoint test.
3. Confirm the event appears in the intended Sentry project as `event.type:csp`, with the expected document URI, effective directive and blocked host.
4. Confirm the endpoint does not require the JavaScript SDK to be loaded and that the event is not being routed through the normal Sentry envelope tunnel.
5. Record the endpoint, project owner, test timestamp, retention choice and any source filters before extending reporting to production route groups.

Sentry references:
- https://docs.sentry.io/product/security-policy-reporting/
- https://www.sentry.help/en/articles/13964205-how-do-i-check-csp-reports-in-sentry
- https://www.sentry.help/en/articles/13964218-why-does-the-csp-report-not-contain-a-release-tag
- https://www.sentry.help/en/articles/13964292-how-do-i-filter-csp-reports

## Why not deploy one strict policy immediately?

A strict CSP blocks inline scripts, inline event handlers, and inline style attributes unless explicitly authorised. The portal's large inline application scripts and its dynamically generated inline `onclick` handler are incompatible with a simple `script-src 'self'` policy. The source scan was refined to exclude JavaScript identifiers such as `onlineUnavailable` and `onAnimationEnd`, which a simple text search had initially miscounted as HTML event-handler attributes. Adding `'unsafe-inline'` globally would allow the current code to continue running, but it would substantially weaken CSP's XSS protection.

A static site also cannot safely use a fixed nonce: nonces must be unpredictable per response and the exact nonce must be present in both the response header and the HTML. A static value embedded in GitHub Pages HTML is not a per-response nonce. Hash-based authorisation or progressive externalisation of inline code is the more practical route.

CSP report-only mode must be delivered as an HTTP response header. It cannot be delivered through a `<meta>` element. To collect reports centrally, a reporting endpoint must be configured and tested; the presence of a report-only header alone is not proof that violations are being collected. See:
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy-Report-Only
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP
- https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy

## Recommended rollout

### Stage 1 — establish reporting and route groups

1. Verify the exact Sentry Security Headers report URI and complete the controlled acceptance test above. Do not use the derived URL until it has been checked against Project Settings → Security Headers.
2. Deliver a **report-only** policy through Cloudflare response-header rules. Keep the policy scoped to route groups instead of one global allow-list.
3. Include the booking hostname in the inventory and test its Worker response independently. Do not expand existing production rules until a reviewed change is approved.
4. Capture reports and browser-console violations from real flows, including logged-in admin and portal journeys. Avoid filtering reports during the initial baseline.

### Stage 2 — reduce inline execution and pin browser dependencies

1. Refactor inline event handlers to `addEventListener`, starting with the client portal.
2. Externalise large inline script blocks from the homepage, admin dashboard, client portal, and proposal-review page into first-party, version-controlled assets.
3. Where inline scripts must remain, generate and verify SHA-256/384 CSP hashes from the exact deployed bytes. Recompute hashes whenever the content changes.
4. Add `integrity` and `crossorigin="anonymous"` to stable cross-origin script or stylesheet resources only after computing the digest from the exact versioned bytes and confirming the CDN's CORS response.
5. Review the dynamically imported Sentry module and consent-gated Google Tag Manager separately. Do not claim that SRI covers dynamic imports or a third-party loader that injects its own script.

### Stage 3 — enforce by route group

After report-only results and functional tests are clean, introduce an enforcing `Content-Security-Policy` for low-risk static pages first. Keep separate, reviewed policies for:

- Public marketing and service pages.
- Insights articles and community-enabled Insights pages.
- Booking pages and the booking-domain Worker.
- Proposal review.
- Admin dashboard.
- Client portal.

The admin dashboard and client portal should be among the last groups to move to enforcement because they have the largest inline application surfaces and the most consequential workflows.

## Minimum release gates

- Report endpoint receives valid reports and rejects oversized or malformed requests.
- No unexpected report-only violations remain in the tested route group.
- No `unsafe-inline` or `unsafe-eval` is introduced as a blanket workaround.
- Static third-party scripts have verified, version-specific integrity hashes or a documented exception and owner.
- Admin sign-in/TOTP, admin navigation, InnerMe, Insights consent and community flows, booking creation/management, proposal review, portal onboarding, document downloads, and bank-transfer proof upload all pass browser tests.
- Response headers are verified on apex, `www`, Insights, and booking hostnames, including the client-portal `no-referrer` override.
- Rollback instructions restore the previous response-header ruleset version if a production regression occurs.

## Scope and safety

This document records read-only findings and a recommended implementation sequence. It does not modify Cloudflare rules, DNS, Workers, GitHub Pages, Supabase settings, or production code. A report-only header rollout is still a production configuration change and requires an explicit, reviewed change before deployment.
