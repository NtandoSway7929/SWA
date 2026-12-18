# P2-04 CSP remediation matrix

**Source snapshot:** branch `security/p2-04-homepage-anchor-navigation-js-20261218` at `a1b8af6eeb6df5c03d3673e5a1f9561a4e180dd9` (based on `main` at `1a91adbf48f6295dfc829dc452ea6a5e4411a1e8`).  
**Inventory validation:** the manifest includes literal quoted style attributes found in the HTML source and referenced same-origin JavaScript assets. The full page-level inventory is checked by CI.
**Purpose:** Source-level remediation planning for the deployed `Content-Security-Policy-Report-Only` rules. This document does not change production policy or authorise a host by itself.

## Verified source inventory

| Measure | Result |
|---|---:|
| Repository HTML files scanned (excluding repository metadata/templates) | 51 |
| Pages with inline CSP material | 47 |
| Pages with inline script elements | 23 |
| Inline script elements / bytes | 32 / 273,423 |
| Inline script hash entries / unique hashes | 32 / 22 |
| Pages with inline `<style>` blocks | 20 |
| Inline style blocks / bytes | 72 / 715,534 |
| Inline style hash entries / unique hashes | 72 / 68 |
| Style attributes found in referenced same-origin JavaScript assets | 68 across 3 pages |
| Pages with `style=` attributes in HTML or referenced JavaScript | 23 |
| Inline style attributes, including referenced-script markup | 123 |
| Pages with quoted inline event handlers | 0 |
| External script tags missing SRI | 0 |

The scanner excludes `.github`, `.git`, `node_modules`, `.agents` and `tests`. Four other HTML files in the scanned set have no inline scripts, inline style blocks or inline style attributes: `cookie-policy.html`, `google7bf144dd91c745e0.html`, `privacy-policy.html` and `terms-and-conditions.html`.

The detailed, machine-readable page-level counts and exact hashes are in [p2-04-inline-csp-hash-manifest.json](./p2-04-inline-csp-hash-manifest.json). Hashes are calculated over exact inline block text from this source snapshot. Any source edit changes the corresponding hash and requires a fresh inventory.

## Page-by-page remediation matrix

Columns show inline script count/bytes, inline style block count/bytes, inline style-attribute count, and script-hash/style-hash entry counts.

| Page | Current route scope | Inline scripts / bytes | Inline style blocks / bytes | Style attributes | Script hashes / style hashes |
|---|---|---:|---:|---:|---:|
| `404.html` | Public apex — report-only active | 0 / 0 | 1 / 9,633 | 0 | 0 / 1 |
| `admin-dashboard/bank-reconciliation.html` | Excluded — admin dashboard | 2 / 8,822 | 1 / 6,159 | 2 (1 in JS) | 2 / 1 |
| `admin-dashboard/index.html` | Excluded — admin dashboard | 4 / 72,390 | 37 / 446,622 | 63 (all in JS) | 4 / 37 |
| `admin/index.html` | Excluded — admin path | 2 / 7,041 | 1 / 4,894 | 0 | 2 / 1 |
| `book/index.html` | Excluded — booking path | 0 / 0 | 1 / 22,017 | 0 | 0 / 1 |
| `book/manage/index.html` | Excluded — booking path | 0 / 0 | 1 / 12,759 | 0 | 0 / 1 |
| `card/index.html` | Public apex — report-only active | 1 / 1,381 | 1 / 22,514 | 0 | 1 / 1 |
| `client-portal/index.html` | Excluded — client portal | 3 / 130,651 | 2 / 56,981 | 11 | 3 / 2 |
| `cookie-policy/index.html` | Public apex — report-only active | 0 / 0 | 1 / 9,432 | 0 | 0 / 1 |
| `data-deletion/index.html` | Public apex — report-only active | 0 / 0 | 1 / 9,432 | 0 | 0 / 1 |
| `index.html` | Public apex — report-only active | 3 / 12,197 | 16 / 54,667 | 5 | 6 / 16 |
| `insights/business-briefing/cash-flow-growth/index.html` | Insights — report-only active | 1 / 898 | 0 / 0 | 3 | 1 / 0 |
| `insights/business-briefing/index.html` | Insights — report-only active | 1 / 898 | 0 / 0 | 0 | 1 / 0 |
| `insights/business-presence-check/index.html` | Insights — report-only active | 1 / 1,079 | 0 / 0 | 0 | 1 / 0 |
| `insights/executive-toolkit/cash-flow-forecast-template/index.html` | Insights — report-only active | 1 / 4,849 | 0 / 0 | 0 | 1 / 0 |
| `insights/executive-toolkit/customer-enquiry-framework/index.html` | Insights — report-only active | 1 / 1,059 | 0 / 0 | 0 | 1 / 0 |
| `insights/executive-toolkit/index.html` | Insights — report-only active | 1 / 898 | 0 / 0 | 0 | 1 / 0 |
| `insights/executive-toolkit/pricing-profitability-review/index.html` | Insights — report-only active | 1 / 2,861 | 0 / 0 | 0 | 1 / 0 |
| `insights/executive-toolkit/website-launch-checklist/index.html` | Insights — report-only active | 1 / 1,069 | 0 / 0 | 0 | 1 / 0 |
| `insights/expert-perspectives/index.html` | Insights — report-only active | 1 / 898 | 0 / 0 | 0 | 1 / 0 |
| `insights/google-business-profile-local-visibility/index.html` | Insights — report-only active | 1 / 1,129 | 0 / 0 | 0 | 1 / 0 |
| `insights/how-to-ask-customers-for-google-reviews/index.html` | Insights — report-only active | 1 / 1,129 | 0 / 0 | 0 | 1 / 0 |
| `insights/index.html` | Insights — report-only active | 1 / 1,129 | 0 / 0 | 0 | 1 / 0 |
| `insights/website-checklist-for-small-business/index.html` | Insights — report-only active | 1 / 1,129 | 0 / 0 | 0 | 1 / 0 |
| `insights/why-branding-is-more-than-a-logo/index.html` | Insights — report-only active | 1 / 1,129 | 0 / 0 | 0 | 1 / 0 |
| `paia-manual/index.html` | Public apex — report-only active | 0 / 0 | 1 / 9,432 | 0 | 0 / 1 |
| `privacy-policy/index.html` | Public apex — report-only active | 0 / 0 | 1 / 9,719 | 0 | 0 / 1 |
| `proposal-review/index.html` | Excluded — proposal review | 1 / 13,331 | 1 / 6,110 | 0 | 1 / 1 |
| `services/ai-customer-replies/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/apparel-design/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/booking-systems/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/brand-identity/index.html` | Public apex — report-only active | 0 / 0 | 1 / 467 | 2 | 0 / 1 |
| `services/business-card-design/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/company-registration/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/digital-business-card/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/flyer-design/index.html` | Public apex — report-only active | 0 / 0 | 1 / 60 | 2 | 0 / 1 |
| `services/google-business-profile/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 4 | 0 / 0 |
| `services/letterhead-design/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/packaging-design/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/poster-design/index.html` | Public apex — report-only active | 0 / 0 | 1 / 60 | 2 | 0 / 1 |
| `services/professional-email-setup/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/review-collection/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `services/website-design/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 1 | 0 / 0 |
| `services/website-maintenance/index.html` | Public apex — report-only active | 0 / 0 | 0 / 0 | 2 | 0 / 0 |
| `terms-and-conditions/index.html` | Public apex — report-only active | 0 / 0 | 1 / 9,446 | 0 | 0 / 1 |
| `testimonial.html` | Public apex — report-only active | 1 / 3,728 | 1 / 12,565 | 1 | 1 / 1 |
| `testimonial/index.html` | Public apex — report-only active | 1 / 3,728 | 1 / 12,565 | 1 | 1 / 1 |

## Priority order

### P0 — largest inline surfaces; keep outside the current public rollout

| Surface | Finding | Recommended treatment |
|---|---|---|
| Admin dashboard `admin-dashboard/index.html` | 4 scripts / 72,390 bytes; 37 style blocks / 446,622 bytes; 63 quoted style attributes in referenced JavaScript | First externalisation candidate for admin-specific work. Preserve style order, split CSS into version-controlled same-origin assets, and externalise large scripts. Do not add a blanket unsafe directive. |
| Client portal `client-portal/index.html` | 3 scripts / 130,651 bytes; 2 style blocks / 56,981 bytes; 11 style attributes | Treat as its own profile. Externalise large code and CSS, inspect the 11 style attributes, and test onboarding, documents, milestones and authenticated flows before report-only inclusion. |
| Homepage `index.html` | 3 scripts / 12,197 bytes; 16 style blocks / 54,667 bytes; 5 style attributes (4 emitted from referenced JS markup) | Highest priority within the currently monitored public group. Consolidate inline CSS into same-origin stylesheets while preserving document order and cascade. Externalise the largest inline scripts; retain hashes only for small, stable bootstrap blocks where justified. |

These three files contain 78.0% of all inventoried inline CSS bytes. The large dashboard and client-portal surfaces remain outside the two current public report-only rules and require separate route/Worker review.

### P1 — other excluded application surfaces

| Surface | Finding | Recommended treatment |
|---|---|---|
| Admin bank reconciliation | 2 scripts / 8,822 bytes; 1 style block / 6,159 bytes; 1 style attribute | Group with admin Worker policy; move CSS/JS to same-origin assets and regression-test imports and reconciliation. |
| Legacy admin path | 2 scripts / 7,041 bytes; 1 style block / 4,894 bytes | Profile independently from `admin.swayphics.co.za`; verify actual served route and authentication flow. |
| Booking pages `book/index.html`, `book/manage/index.html` | 2 style blocks, 34,776 bytes total | Keep excluded until booking Worker/runtime dependencies are inventoried; then adopt a booking-specific profile. |
| Proposal review | 1 script / 13,331 bytes; 1 style block / 6,110 bytes | Keep excluded; test proposal loading, signing/review and Supabase requests with its own policy. |

### P2 — public marketing and Insights

- Homepage: convert its 16 inline style blocks (54,667 bytes) into same-origin CSS, preserving cascade order and all existing visual/contrast requirements.
- Service pages: 33 `style=` attributes occur across 16 service pages; prefer CSS classes over permitting inline style attributes.
- Insights: 14 pages contain inline scripts (20,154 bytes total). Several share identical script hashes, so the repeated bootstrap logic can be externalised once or authorised with exact hashes in the Insights-specific policy. One cash-flow article also has three style attributes.
- Testimonials and digital business card pages: review the small inline scripts and their Supabase connections separately; duplicate testimonial HTML routes share the same source hashes.
- Legal pages and the 404 document: inline style blocks are mostly repeated, approximately 9.4–9.7 KB each. Shared styles can be moved to a common same-origin stylesheet rather than carrying duplicate hashes.

## Dependency observations from the current CSP report sample

The initial live Sentry aggregate contained these reported hosts/resources: `fonts.googleapis.com`, `fonts.gstatic.com`, `static.cloudflareinsights.com`, `sqifhribgsqfaxgtobsa.supabase.co`, `images.pexels.com`, `images.unsplash.com`, inline script/style resources and `data:` images. The API attempt to retrieve individual event samples returned 401, so the aggregate report list is not yet correlated to exact document URLs. Treat classifications below as provisional until page-level events or browser Network traces confirm them.

| Resource | Likely directive | Handling |
|---|---|---|
| Google Fonts CSS | `style-src` / `style-src-elem` | Confirm actual requests; scope `fonts.googleapis.com` to pages using remote font CSS. |
| Google Fonts files | `font-src` | Confirm actual font fetches; separately allow `fonts.gstatic.com` only where required. |
| Supabase project origin | `connect-src` | Required for API/auth/realtime calls where used. Verify exact endpoints and methods through browser Network traces. |
| Supabase-hosted images | `img-src` | Keep separate from `connect-src`; confirm the storage paths used by the public pages. |
| Pexels / Unsplash images | `img-src` | Confirm that each host serves an actual image on the relevant page, not merely an outbound link in markup. |
| Cloudflare Insights beacon | `script-src` and possibly `connect-src` | Identify whether this is Cloudflare-injected Web Analytics/Beacon before allowlisting. It is not present as a static script tag in the representative HTML pages inspected. |
| `data:` images | `img-src` | Identify the specific placeholder/inline image use. Keep this exception limited to images if it is genuinely required. |
| `cdn.jsdelivr.net` | `script-src` | Static script tags are version-pinned and SRI-protected; scanner reports zero missing SRI. Dynamic imports and loaders need separate review. |

The static scanner reports only the `cdn.jsdelivr.net` external script host and zero script tags missing SRI. It is not a runtime network trace and does not discover every dynamically created URL, Worker subrequest, CSS `url()`, iframe or browser-injected script.

## Remediation rules and release gates

1. Do not add `'unsafe-inline'` or `'unsafe-eval'` as a blanket workaround.
2. Prefer same-origin external CSS/JS. Preserve CSS cascade order when moving sequential inline style blocks.
3. Where a small inline script or style block must remain, use the exact hash from the manifest in the policy for only the route group that needs it. Recompute hashes after every source edit.
4. Do not use style-block hashes to authorise `style=` attributes. Prefer CSS classes; any `unsafe-hashes` exception requires separate review.
5. Keep separate policies for public marketing, Insights, booking, client portal, admin, and proposal review. The two active public rules do not cover the excluded application routes or dedicated Worker hostnames.
6. Confirm external hosts against event details or browser Network traces before changing source allowlists. A URL present in an anchor, JSON-LD block or comment is not proof of a network request.
7. Keep report-only active while exercising real visitor flows. Enforce only after unexpected reports are resolved and route-specific functional tests pass.

## Status

- Sentry reporting endpoint: verified against the active Sentry client key; synthetic test returned HTTP 200 and appeared as `event.type:csp`.
- Cloudflare report-only rules: active for apex/`www` public pages (with application path exclusions) and Insights; live HTTP header checks passed.
- Sentry aggregate violation groups: retrieved; individual event details still blocked by API 401, so page-level correlation remains pending.
- Inline CSP inventory: corrected to exclude `.github` templates and validated by GitHub Actions run 50287467536 against the current source snapshot.
- CSP enforcement: not deployed.
- This matrix and hash manifest are documentation snapshots, not a production policy change.
