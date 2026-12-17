# CSP and SRI readiness review

**Reviewed:** 17 December 2026  
**Scope:** Static-source inventory and live Cloudflare response-header configuration. This is not a penetration test, browser network trace, or CSP deployment approval.

## Current conclusion

Do not enable an enforcing Content Security Policy on the live zone yet. The sampled pages contain sizeable inline scripts, dynamic third-party script loading, inline style attributes, and DOM HTML insertion sinks. A strict policy without staged refactoring and real-browser validation is likely to break parts of the public site, Insights, the client portal, administration, booking, or payment workflows.

No CSP or CSP Report-Only header is currently present in the live Cloudflare response-header ruleset. There is also no configured CSP violation-report collector in the reviewed source. A policy should not be deployed in Report-Only mode until its report destination and retention controls exist.

## Static source inventory

The following high-value HTML entry points were sampled. Counts refer to literal script blocks and script source tags in the HTML at the reviewed revision; they are not counts of every JavaScript module imported or executed at runtime.

| Page | Inline script blocks | Inline script characters | Script source tags | SRI attributes |
|---|---:|---:|---:|---:|
| Public homepage | 8 | 58,184 | 1 | 0 |
| Admin login | 1 | 6,356 | 0 | 0 |
| Admin dashboard | 3 | 71,144 | 35 | 0 |
| Admin bank reconciliation | 1 | 8,166 | 1 | 0 |
| Booking page | 0 | 0 | 1 | 0 |
| Booking management | 0 | 0 | 1 | 0 |
| Client portal | 3 | 130,422 | 1 | 0 |
| Insights homepage | 2 | 1,575 | 2 | 0 |
| Business Presence Check | 2 | 1,516 | 3 | 0 |
| Proposal review | 1 | 13,329 | 0 | 0 |
| Testimonial page | 1 | 3,730 | 1 | 0 |

All 11 sampled HTML entry points had zero script tags with an SRI `integrity` attribute. The sample is deliberately weighted toward authentication, client data, finance, bookings and Insights. It does not establish that all 66 repository HTML files have identical characteristics.

### External and dynamic script dependencies observed

- Google Fonts are loaded from `fonts.googleapis.com` and font assets from `fonts.gstatic.com` on the homepage and admin dashboard.
- The admin dashboard loads Supabase JS from jsDelivr. The current mainline URL uses the floating `@2` version. The consolidated supply-chain remediation branch pins this dependency to `2.120.1`; that pin must be merged and deployed before relying on it.
- The admin Sentry loader dynamically imports `@sentry/browser@11.23.0` from jsDelivr. This is a separate third-party executable dependency and needs an explicit self-hosting or integrity strategy.
- The homepage, service-page analytics and Insights analytics dynamically create a script element for Google Analytics after the visitor has accepted optional analytics. A CSP must preserve the existing consent gate and account for the Google script and its subsequent network requests.
- Most other sampled script source tags point to same-origin JavaScript modules.

### Inline execution and DOM handling

- The sampled homepage contains 8 inline script blocks and dynamically loads Google Analytics after consent.
- The client portal contains 3 large inline script blocks, 11 inline style attributes and one inline event-handler attribute. It also uses `innerHTML` to build portal views and dialogs.
- The admin dashboard contains 3 inline script blocks, many same-origin JavaScript modules and multiple `innerHTML` rendering paths.
- The homepage and its inline modules use `innerHTML` for several rendered components and include dynamic script injection.
- No `eval()`, `new Function()`, or `document.write()` calls were found in the sampled inline script blocks. This is a sample-level observation, not a repository-wide guarantee.

CSP can reduce the impact of some injected scripts, but it does not replace safe DOM rendering. The `innerHTML` paths require a separate source-to-sink review and context-appropriate text/HTML sanitisation. Trusted Types should be evaluated after the HTML insertion paths have been inventoried and corrected.

## Live Cloudflare response-header configuration

The live zone `swayphics.co.za` has a zone ruleset named **Swayphics response security headers**, phase `http_response_headers_transform`, version 2.

The enabled rules currently set:

- `X-Content-Type-Options: nosniff` on the apex, www and Insights hosts.
- `Referrer-Policy: strict-origin-when-cross-origin` on those public hosts.
- `Strict-Transport-Security: max-age=2592000` on those public hosts.
- `Referrer-Policy: no-referrer` on the client portal path.

The live ruleset does not currently set `Content-Security-Policy` or `Content-Security-Policy-Report-Only`. No CSP report endpoint was found in the reviewed repository sources. This ruleset was read only during this review; it was not changed.

## Recommended implementation sequence

1. **Complete the script inventory.** Include every production HTML route, every dynamically loaded module, all external fonts, images, frames, media, API connections, payment redirects and worker endpoints. Validate the final origin list in a real browser rather than inferring it solely from source text.
2. **Remove avoidable inline execution.** Move large inline blocks into same-origin versioned JavaScript files, remove inline event attributes, and replace style attributes with classes where practical. Keep script execution behind the existing consent state for optional analytics.
3. **Pin and integrity-protect static third-party assets.** Pin exact package versions. Add SRI to immutable script/style resources where the distribution supports stable content hashes. Consider self-hosting the Sentry browser SDK. SRI is not a substitute for version pinning and is not directly interchangeable with a CSP trust model for dynamically imported scripts.
4. **Design a nonce/hash-compatible policy.** GitHub Pages serves static HTML and does not generate a per-response nonce for inline scripts. Prefer external scripts and hash-authorised remaining inline blocks, or deliberately introduce a reviewed same-origin response layer if a nonce architecture is selected. Do not use `unsafe-inline` as the permanent script policy.
5. **Build a bounded CSP report collector.** Define accepted report formats, body-size limits, rate limits, redaction rules, storage/retention, and alerting before adding `report-uri` or `report-to`. Violation reports are attacker-controlled input and must not be stored as trusted evidence.
6. **Deploy Report-Only on a staging hostname first.** Exercise login, dashboard navigation, client portal documents and uploads, booking and management links, Insights, the Business Presence Check, consent acceptance/rejection, enquiry submission and payment flows. Triage legitimate violations and false positives.
7. **Roll out enforcement gradually.** Keep a documented rollback path and retain the current response-header protections. Do not enable an enforcing CSP until critical routes pass real-browser testing with the intended policy.

## Change-control boundary

This review is documentation and source analysis only. It does not add a CSP header, change script loading, alter third-party dependencies, create a reporting endpoint, or modify Cloudflare rules. Production CSP rollout requires a separate tested implementation and explicit release approval.
