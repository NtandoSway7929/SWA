# Business Opportunity Finder — provider-free manual evidence review

**Status:** Candidate implementation on `poc/bof-phase4-open-source-reconciled-main`. Not deployed and not merged.

## Decision

Use an **admin-led, browser-only evidence review** for real assessment records. Do not submit assessment-derived business names, locations, respondent details or respondent-supplied URLs to external search, crawl, scrape, browser-automation or AI providers.

The authorised Swayphics administrator reviews only the public URLs already supplied by the respondent, or a URL the administrator already knows independently. The admin page links directly to that public destination. The administrator opens it in their own browser and enters a short, factual evidence note in the private Swayphics dashboard.

No search engine is queried by the application. No crawler, scraper, browser automation, AI model or external extraction API receives the URL or assessment data. If a required URL was not supplied and the administrator does not independently know it, record `not_supplied`; do not run an automatic search.

## Data-flow boundary

1. Assessment and any supplied public URLs remain in the existing Swayphics Supabase assessment record.
2. The authenticated admin dashboard reads those records through the existing Supabase connection.
3. The admin chooses a supplied/known public URL and opens it directly in a normal browser tab. The browser connects to the destination website itself. The destination site can see the usual request metadata, such as the administrator's IP address and browser headers. The dashboard suppresses the HTTP referrer.
4. The administrator records a source status, identity decision, visible signals and a short administrator-authored note. Only that manual record is written to the new append-only Supabase evidence table.
5. No website HTML, page text, screenshot, browser profile, login state, cookie, assessment answers or respondent contact detail is uploaded to a provider or pasted into the evidence ledger.

**Important distinction:** this is not zero network disclosure. Opening a URL necessarily sends a normal browser request to that URL's destination. The control is that the assessment data and URL are not forwarded to a separate search/crawl/scrape/AI provider. The direct destination's own privacy practices apply to its ordinary web request.

## Consent

The public consent must describe this manual process, not the superseded SearXNG/Crawl4AI process. The new consent version is:

`bof-public-presence-manual-v1`

The public notice must say that:
- the review is performed manually by an authorised Swayphics administrator;
- supplied public links are opened directly in the reviewer's browser;
- no external search/crawl/scrape/AI provider receives the business name, location or supplied URLs;
- no automatic search is run when a URL is missing;
- the destination website receives an ordinary browser request and may process request metadata;
- the review is optional and separate from a request for Swayphics to contact the business;
- no private account, login-only page, paywall, CAPTCHA or restricted content is accessed.

Old consent records under the previous automated-provider wording are not converted or backfilled to the new version. A respondent must submit the new version before manual evidence can be recorded against that assessment.

## Evidence record and audit controls

The new `business_assessment_manual_evidence` table is separate from provider inspection runs. It records:
- assessment and source group (website, Google Business Profile or social profile);
- source status: `observed`, `needs_admin_review`, `unavailable` or `not_supplied`;
- canonical public URL and optional page title;
- a small structured set of visible business signals;
- a short administrator-authored evidence note;
- identity decision: `confirmed`, `ambiguous`, `rejected` or `not_checked`;
- identity decision basis;
- current manual consent version, authenticated administrator and capture time.

The table is append-only for authenticated administrators. RLS requires the current manual consent, the authenticated administrator as `captured_by`, and the assessment's current manual consent record. There is no browser update/delete permission. Corrections are additional evidence rows; the audit history is preserved.

Do not paste complete page content, social posts, customer reviews, personal data about third parties, private messages or unnecessary personal contact details into the notes. Record only observations needed to assess the business's public presence.

## What this workflow can and cannot establish

It can record what the reviewer directly observed at a public page and when it was observed. It can keep three source groups distinct and make identity confidence explicit.

It cannot automatically discover a missing website or profile, confirm changes without another manual review, measure search rankings, scrape social feeds, infer reach/revenue, or provide automated completeness. `not_supplied` is not evidence that the business has no website or social profile. `unavailable` is not evidence that the source does not exist. An `ambiguous` identity is not confirmation.

## Deferred alternatives

- Self-hosted SearXNG with external engines is not acceptable for this restriction because configured search engines receive the query.
- Self-hosted Crawl4AI is not an acceptable substitute for this real-assessment workflow: even if the crawler is operated by Swayphics, it still creates automated processing of respondent-supplied URLs. It remains available only for synthetic tests.
- Third-party browser automation, remote browsers, hosted scraping APIs and AI page summarisation are explicitly out of scope.
- A future provider-based workflow would require a separately documented purpose, lawful basis/consent, recipient/retention assessment and explicit owner approval. The current compile-time worker block must not be removed by an environment-variable change.

## Acceptance checks

- No new outbound provider request is made when an administrator opens the manual review panel or saves an evidence row.
- The admin dashboard opens supplied/known URLs directly, with safe URL validation and `rel="noopener noreferrer"`.
- Manual evidence writes are blocked unless the administrator is authenticated, is a Swayphics admin, and the assessment has the current manual consent version.
- Non-admin users, anonymous users, and users with only the previous consent version cannot read or append records.
- The table is append-only for browser users and keeps each evidence row attributable to a single admin.
- `not_supplied` is stored without a URL and cannot be represented as a failed or nonexistent business presence.
- Existing automated inspection worker remains compile-time disabled.
- CI covers the RLS, consent, audit and UI contracts using synthetic assessment fixtures only.

## Change control

This is a candidate implementation only. It must not be merged or deployed without explicit approval. No production data is migrated, no existing consent is backfilled, and no real assessment is manually inspected as part of this engineering work.

## Validation result — 1 December 2026

The candidate implementation passed [manual provider/BOF bridge CI run #46659627867](https://github.com/NtandoSway7929/SWA/actions/runs/46659627867) on commit `5657628f5331dd609070d5ba3b664553e40a9703`. Both jobs passed:
- Synthetic provider and BOF inspection contract, including assessment submission rules, manual-consent version, provider hard-disable, manual admin evidence panel, existing CRM regression tests and outbound search data-minimisation tests.
- Deno type-check of the still-disabled inspection Edge Function.

The new manual-evidence SQL migration was applied in disposable Supabase and its RLS/database tests passed in [evidence database QA run #46659338029](https://github.com/NtandoSway7929/SWA/actions/runs/46659338029). The disposable Supabase instance was stopped by the workflow. The run did not touch production Supabase.

These checks validate source contracts and the isolated database migration. They do not constitute a production deployment, legal approval, user-facing consent publication or a live business review. The candidate remains unmerged and undeployed; owner approval is still required before a PR, merge or production migration.
