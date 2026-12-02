# Business Opportunity Finder — provider-free manual evidence review

**Status:** Candidate implementation on `poc/bof-phase4-open-source-reconciled-main`. Not deployed and not merged.

## Decision

Use an **admin-led, browser-only evidence review** for real assessment records. Do not submit assessment-derived business names, locations, respondent details or respondent-supplied URLs to external search, crawl, scrape, browser-automation or AI providers.

The authorised Swayphics administrator reviews only the public URLs already supplied by the respondent, or a URL the administrator already knows independently. The admin page links directly to that public destination. The administrator opens it in a dedicated browser profile used for Swayphics review and signed out of the destination platform, then enters a short, factual evidence note in the private Swayphics dashboard.

No search engine is queried by the application. No crawler, scraper, browser automation, AI model or external extraction API receives the URL or assessment data. If a required URL was not supplied and the administrator does not independently know it, record `not_supplied`; do not run an automatic search.

## Data-flow boundary

1. Assessment and any supplied public URLs remain in the existing Swayphics Supabase assessment record.
2. The authenticated admin dashboard reads those records through the existing Supabase connection.
3. The admin chooses a supplied/known public URL and opens it directly in a new tab from a dedicated browser profile signed out of the destination platform. The browser connects to the destination website and any resources the page loads. Those destinations may see the administrator's IP address and normal browser/device request metadata. Any cookies or session identifiers already stored for those domains may also be sent, so the review profile must not contain active destination-platform sign-ins. The dashboard suppresses the HTTP referrer; this does not isolate cookies or session state.
4. The administrator records a source status, identity decision, visible signals and a short administrator-authored note. Only that manual record is written to the new append-only Supabase evidence table.
5. No website HTML, page text, screenshot, browser profile, login state, cookie, assessment answers or respondent contact detail is uploaded to a provider or pasted into the evidence ledger.

**Important distinction:** this is not zero network disclosure. Opening a URL necessarily sends a normal browser request to that URL's destination. The control is that the assessment data and URL are not forwarded to a separate search/crawl/scrape/AI provider. The direct destination's own privacy practices apply to its ordinary web request.

## Reviewer browser-profile protocol

Before opening any assessment link, the administrator must use a dedicated browser profile for Swayphics review. Sign in only to the Swayphics admin workspace in that profile; do not sign in to Instagram, Facebook, Google, TikTok, LinkedIn or the business's own website. This reduces the chance that a destination can associate the visit with a personal or platform account.

The application opens links in a new tab in the current profile. It cannot force a browser profile switch and does not strip cookies from the browser. `noopener,noreferrer` prevents opener access and referrer disclosure; it does not prevent normal destination cookies, session identifiers or third-party page resources from being sent or loaded. If a page requests sign-in, CAPTCHA completion, payment, or access to restricted content, stop and record the source as unavailable or needing further review. Do not authenticate, bypass restrictions or use a personal account.

## Consent

The public consent must describe this manual process, not the superseded SearXNG/Crawl4AI process. The new consent version is:

`bof-public-presence-manual-v2`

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

The new `business_assessment_manual_evidence` table is separate from provider inspection runs. A database CHECK constraint requires each source group to use its matching platform value and requires the stored public URL domain to match that group: website links cannot be social/Maps links, Google Business Profile links must match the supported Google Maps/Profile hostname/path pattern, and social URLs must match Instagram, Facebook, TikTok or LinkedIn. The database URL boundary also rejects decimal-integer, hexadecimal and octal-style numeric IP literals, as well as canonical IP literals, reserved local/internal domains, credential-bearing URLs, query/fragment values and terminal DNS root dots. The platform value remains required for `not_supplied` records as well. These checks apply to direct PostgREST writes, not only the admin form. The table records:
- assessment and source group (website, Google Business Profile or social profile);
- source status: `observed`, `needs_admin_review`, `unavailable` or `not_supplied`;
- canonical public URL and optional page title;
- a small structured set of visible business signals;
- a short administrator-authored evidence note;
- identity decision: `confirmed`, `ambiguous`, `rejected` or `not_checked`;
- identity decision basis;
- current manual consent version, authenticated administrator and capture time.

The table is append-only for authenticated administrators. RLS requires the current manual consent, the authenticated administrator as `captured_by`, and the assessment's current manual consent record. There is no browser update/delete permission. Corrections are additional evidence rows; the audit history is preserved.

### Consent withdrawal

The public notice tells respondents to email info@swayphics.co.za with the assessment reference displayed in their generated report to withdraw manual-review permission. The report reference is derived from the saved assessment UUID and does not expose the submission idempotency key. Before recording a withdrawal, an administrator must verify the requester’s identity and authority through an appropriate existing contact channel. The admin panel records the channel, verification method, optional internal case reference, authenticated administrator and database timestamp. It must not store identity-document copies, full messages or unnecessary contact details.

The business_assessment_manual_evidence_withdrawals table is append-only and visible only to Swayphics administrators. A unique assessment reference prevents duplicate withdrawal records. The evidence INSERT policy checks this table, so once a verified withdrawal is recorded, new manual evidence rows for that assessment are blocked in the database even if an old assessment record still contains the original consent flag. The admin panel suppresses source links after withdrawal to avoid further destination requests.

A withdrawal record does not automatically delete evidence already captured or the assessment itself. The admin viewer checks the withdrawal ledger before the current consent snapshot, so a later change to that snapshot does not hide the verified withdrawal. Historical evidence remains available to authorised administrators for request handling and is subject to its 90-day expiry unless a separate verified request or legal requirement changes the handling. When current consent is absent or outdated but no withdrawal row exists, the panel still renders prior evidence read-only with source links hidden and no new-capture form. This does not mean every deletion request must wait for the routine expiry; access, correction, objection and deletion requests require separate assessment under the Privacy Policy and applicable law. Re-considering a future manual review requires a new assessment and fresh optional consent.

### Evidence correction lineage

The admin panel can create a correction that references an earlier evidence row from the same assessment and requires a 20–500 character reason. The database validates the assessment link and prevents an earlier row from being superseded more than once. The correction is a new append-only row; the original is not edited or erased. The panel marks superseded entries and displays the correction reason. If an older row expires and is purged, its self-reference is set to null while the correction reason remains with the newer row.

The database stamps observed_at, created_at and expires_at; browser-supplied timestamps are ignored. These timestamps record when the entry was saved, not an independent proof of the exact moment the reviewer first opened the public page.

### Evidence retention

Manual evidence rows have a 90-day fixed-duration retention period (2,160 hours) from the database-generated `created_at` timestamp. A database trigger stamps `created_at` and `expires_at` together; a `pg_cron` job runs daily at 02:15 UTC and purges up to 1,000 expired, unheld rows per run. This deletion scope is limited to the manual evidence ledger and does not cascade to the assessment, enquiry or CRM record. A privileged database operator may place a documented, time-limited hold for a specific legal obligation, dispute or other lawful need. The hold must have an end timestamp and a specific reason; after it expires, the next scheduled purge can delete the evidence if its 90-day period has elapsed. Browser administrators cannot set holds, update evidence or delete rows. The policy and purge routine do not establish immediate deletion from provider-managed backups or logs.

Do not paste complete page content, social posts, customer reviews, personal data about third parties, private messages or unnecessary personal contact details into the notes. Record only observations needed to assess the business's public presence.

## What this workflow can and cannot establish

It can record what the reviewer directly observed at a public page and when it was observed. It can keep three source groups distinct and make identity confidence explicit.

It cannot automatically discover a missing website or profile, confirm changes without another manual review, measure search rankings, scrape social feeds, infer reach/revenue, or provide automated completeness. `not_supplied` is not evidence that the business has no website or social profile. `unavailable` is not evidence that the source does not exist. An `ambiguous` identity is not confirmation.

## Deferred alternatives

- Self-hosted SearXNG with external engines is not acceptable for this restriction because configured search engines receive the query.
- Self-hosted Crawl4AI is not an acceptable substitute for this real-assessment workflow: even if the crawler is operated by Swayphics, it still creates automated processing of respondent-supplied URLs. It remains available only for synthetic tests.
- Third-party browser automation, remote browsers, hosted scraping APIs and AI page summarisation are explicitly out of scope.
- A future provider-based workflow would require a separately documented purpose, lawful basis/consent, recipient/retention assessment and explicit owner approval. The current compile-time worker block must not be removed by an environment-variable change.

## Validation — 1 December 2026

The latest candidate DB QA [run 46722892037](https://github.com/NtandoSway7929/SWA/actions/runs/46722892037) passed all four SQL suites (32 inspection, 17 RLS, 11 retention and 37 governance assertions; 97 total). The bridge/browser suite [run 46722903115](https://github.com/NtandoSway7929/SWA/actions/runs/46722903115) passed the URL-boundary tests. The read-only consent-history viewer change later passed [bridge run 46723835077](https://github.com/NtandoSway7929/SWA/actions/runs/46723835077). The disposable database was stopped. Neither workflow accesses production.

## Reviewer procedure

The reviewer steps, prohibited activity, source/domain classification, evidence minimisation, identity-confidence rules, correction and withdrawal procedures, escalation triggers and per-record close-out checklist are documented in [Phase 4 manual reviewer operating procedure](business-opportunity-finder-phase4-manual-reviewer-operating-procedure.md). It remains pending owner/privacy approval and must not be treated as training or release approval until that gate is signed.

## Acceptance checks

- No new outbound provider request is made when an administrator opens the manual review panel or saves an evidence row.
- The admin dashboard opens supplied/known URLs directly, with safe URL validation and `rel="noopener noreferrer"`.
- Manual evidence writes are blocked unless the administrator is authenticated, is a Swayphics admin, and the assessment has the current manual consent version.
- Non-admin users, anonymous users, and users with only the previous consent version cannot read or append records.
- The table is append-only for browser users and keeps each evidence row attributable to a single admin.
- A verified withdrawal is recorded append-only, visible only to Swayphics administrators, and blocks subsequent evidence inserts in the database.
- An evidence correction must reference a row from the same assessment and include a reason; the original row remains in the history until normal expiry.
- The review timestamp and retention expiry are stamped by the database, not supplied by the browser.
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
