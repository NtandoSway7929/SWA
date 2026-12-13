# Business Opportunity Finder — Phase 4 evidence inspection

**Status (1 December 2026):** The provider-driven inspection worker is compile-time hard-disabled. The candidate now introduces a separate append-only manual evidence ledger and browser-only administrator review workflow on `poc/bof-phase4-open-source-reconciled-main`. The new flow uses consent version `bof-public-presence-manual-v2`, opens supplied/known public URLs directly in the administrator's browser, and records only manually authored observations. It does not call SearXNG, Crawl4AI, TinyFish, an external search engine, scraping provider, browser automation service or AI service. The manual evidence migration, consent rules, admin panel and regression tests are candidate-only and have not been deployed. No real assessment has been reviewed as part of this engineering work. Reviewers must use a dedicated browser profile signed out of destination platforms; direct page views may still send normal browser metadata and load third-party page resources.

**Current provider decision:** No external inspection provider is approved for real assessment data. The old TinyFish and SearXNG/Crawl4AI sections below are retained as historical engineering research only. The current design is documented in [the manual-review architecture decision](./business-opportunity-finder-phase4-manual-review-architecture.md).  
**Branch baseline:** `main` at commit `f48893f7a81592076911d5421a42b4bc431e2422` (30 November 2026); all work remains on the isolated candidate branch.  
**Scope:** Manual review of publicly accessible pages supplied by the respondent or already known to the administrator. No automated discovery, scraping, summarisation, public report retrieval or lead conversion is introduced by this workflow.

## 1. Purpose and boundary

Phase 4 adds independent evidence to the existing answer-led Business Opportunity Finder. It must not overwrite, relabel, or silently strengthen the five-question assessment findings that are currently generated from respondent answers.

The inspection layer covers three independent source groups:

1. **Business website** — reachability, page identity, key public information, visible contact or booking routes, and links to other official channels.
2. **Google Business Profile** — whether a likely listing can be identified and verified as the same business, plus the public profile fields actually visible.
3. **Public social profiles** — official business pages/profiles on platforms such as Instagram, Facebook, TikTok or LinkedIn, with only publicly accessible profile-level information inspected.

The source groups must have separate statuses and evidence references. A successful website fetch must not imply that a Google Business Profile or social profile was inspected.

### Current implementation facts

- The public assessment currently collects five answer groups: industry, discovery channels, contact methods, friction/challenges and priority.
- The stored `business_profile` currently contains business name and location. The five assessment questions do not themselves prove that a business owns a particular domain, Google listing or social account.
- The current server rules label findings `self_reported` and explicitly state that no independent website, social or Google Business Profile inspection has been performed.
- The deployed submission function returns the immediate report and an opaque assessment ID. That ID alone is not a public report-access credential.
- Phase 4 must therefore create a distinct inspection record. It must not add inspection observations directly to the existing respondent answers or make a public database read possible.

## 2. Trigger and consent

### Recommended first release

Use an explicit **Inspect public presence** action in the authenticated Business Assessments admin viewer. The action should be available only to a Swayphics administrator and should not be part of public assessment submission.

This first release keeps the public report immediate, preserves existing privacy boundaries, and allows an administrator to review candidate identities before findings are described as belonging to the business.

Before implementation, add an optional public notice/consent control and optional URL fields to the assessment experience:

- Website URL
- Google Maps / Business Profile URL
- Public social profile URLs (platform + URL, limited to five)
- Separate consent to inspect the submitted links and discoverable public business listings for the diagnostic

The contact-request checkbox must remain separate. Permission to inspect public sources is not permission to contact the business, and a contact request must never be inferred from inspection consent.

Do not inspect existing submissions that have no recorded inspection consent. Treat missing consent as `not_requested`; do not backfill consent. A later admin workflow may allow an administrator to record a separately obtained approval, but that approval must be auditable and attributable to the administrator.

Respondent-provided URLs are candidate source references, not proof of ownership. The inspection must still check that the page content and identity signals reasonably relate to the assessed business.

## 3. Inspection workflow

1. An administrator opens an assessment and selects **Inspect public presence**.
2. The authenticated endpoint verifies the user's current Swayphics-admin status. The browser never receives provider credentials or service-role credentials.
3. The endpoint creates an inspection run with a stable ID, version, requested source groups, consent reference, requester and `queued` status.
4. The run transitions to `running`. Each source group is independently processed and persisted; a failure on one source must not erase a success from another.
5. The worker discovers candidates with the configured SearXNG service where a URL was not supplied, then fetches only a small, bounded set of selected public URLs through the configured Crawl4AI service.
6. Candidate identity is checked against the business name and location. Ambiguous search results remain candidates for administrator confirmation; they are not treated as verified business pages.
7. The worker stores source metadata and bounded evidence, not a full copy of the public website or social feed.
8. The inspection run is marked `completed`, `partial` or `failed`. The admin viewer shows all source statuses, observations, links, timestamps and failure explanations.
9. A later proposal may include only selected evidence references and evidence-backed observations in its immutable assessment snapshot. It must retain the original `self_reported` assessment findings separately.

The inspection action must be idempotent. Double-clicking, retrying a timed-out request, or refreshing the admin page must not create concurrent duplicate runs for the same inspection request.

### Background execution

The preferred implementation is a dedicated admin-authenticated Supabase Edge Function that records the run before scheduling a bounded `EdgeRuntime.waitUntil(...)` task. Supabase documents this mechanism for work that continues after the HTTP response, but the worker remains subject to the project's wall-clock and resource limits. The documented hosted wall-clock limit is 150 seconds on Free and 400 seconds on paid plans; the actual Swayphics project plan must be confirmed before setting worker budgets.

Persist each state transition before or immediately after the corresponding external call. Catch failures per source group. If a worker is terminated, leave a detectable stale `running` state and allow an administrator to retry it safely. Do not rely on an in-memory promise as the only record that work exists.

A first implementation should use Search + Fetch only. Do not add TinyFish Agent / browser automation to the default workflow; reserve it for a later, explicitly approved fallback for a specific source that cannot be checked with Search + Fetch.

## 4. Historical TinyFish provider design (superseded; do not implement)

The application must call TinyFish's **REST API from a Supabase Edge Function**. The installed TinyFish MCP/assistant connector is not an application runtime integration and must not be embedded in the website.

### Authentication and secret handling

- Create a dedicated TinyFish REST API key for the Swayphics runtime.
- Store it as Supabase Edge Function secret `TINYFISH_API_KEY`.
- Send it only in the `X-API-Key` request header from server-side code.
- Never place it in HTML, browser JavaScript, GitHub source, assessment data, logs, or error responses.
- Use separate development and production keys and rotate the key if it is exposed.
- Fail closed with `provider_not_configured` when the secret is absent. Do not fall back to a public client-side request.
- The current connected Supabase tools do not expose a secrets-list or secret-write action, so availability of this key has not been verified. Configure it through the Supabase project's secret manager before enabling the worker.

### Mandatory restricted-processing agreement

Live TinyFish inspections are prohibited until Swayphics has a signed written agreement with TinyFish (or the legally responsible contracting entity) that overrides any inconsistent standard self-service terms.

At minimum, the written agreement must:

- Restrict use of submitted business/customer data to processing necessary to provide the specific inspection requested by Swayphics.
- Expressly prohibit using that data to train, fine-tune or evaluate any AI or machine-learning model, including model development or improvement.
- Prohibit using that data for unrelated product or service improvement, general analytics, benchmarking, feature development or any independent purpose not necessary to deliver the requested inspection, including creation or use of aggregated or de-identified data derived from it.
- Apply the same restrictions to relevant subprocessors and prevent onward use inconsistent with the agreement.
- Define retention, deletion, security, incident notification, subprocessors and cross-border processing arrangements sufficiently for Swayphics to assess its legal and operational obligations.

A respondent checkbox, a privacy notice, an API key, a verbal assurance or acceptance of the standard self-service terms is not a substitute for this signed agreement.

The Edge Function has a default-off, server-side gate. It requires both:

- `TINYFISH_RESTRICTED_PROCESSING_AGREEMENT_APPROVED=true`
- `TINYFISH_RESTRICTED_PROCESSING_AGREEMENT_REFERENCE=<signed-agreement-reference>`

The reference must identify the signed agreement/version held in Swayphics' controlled records. Every inspection run stores that reference for audit. If either value is missing, blank, or not exactly approved, the endpoint rejects the request before creating an inspection run or making a TinyFish request.

This gate is separate from respondent inspection consent and the `TINYFISH_API_KEY`. Never set it as part of routine deployment. Only set it after the signed agreement has been reviewed and approved by Swayphics. If TinyFish will not provide the required restrictions, keep the provider disabled and evaluate another provider.

TinyFish REST API authentication is API-key based and is separate from TinyFish MCP authentication. See [TinyFish Authentication](https://docs.tinyfish.ai/authentication).

### Search

Use:

`GET https://api.search.tinyfish.ai?query=...&location=ZA&language=en`

with the `X-API-Key` header. Search results provide ranked candidates with position, site name, title, snippet and URL. They are discovery material only; a result snippet alone is not sufficient evidence that the business currently has a particular feature or service.

Use bounded, deterministic queries. Example query patterns:

- `"<business name>" "<location>" official website`
- `"<business name>" "<location>" Google Maps business profile`
- `"<business name>" "<location>" official Instagram OR Facebook OR TikTok`

Search should return a small candidate set. Save the query, search timestamp and candidate references so that the administrator can inspect how a candidate was found. Avoid repeatedly issuing broad or duplicate searches.

TinyFish currently documents 30 Search requests per minute on its Free and Pay As You Go plans (higher limits on higher plans). Search does not consume credits, but account access is still required. Re-check plan limits at implementation time.

### Fetch

Use:

`POST https://api.fetch.tinyfish.ai`

with `X-API-Key`, `Content-Type: application/json` and a bounded request body, for example:

```json
{
  "urls": ["https://example.com"],
  "format": "markdown",
  "links": true,
  "image_links": false,
  "ttl": 0,
  "include_etag_and_last_modified": true,
  "per_url_timeout_ms": 25000
}
```

TinyFish Fetch accepts up to 10 public HTTP/HTTPS URLs per request. It returns successful items in `results[]` and per-URL failures in `errors[]`; a successful HTTP response can therefore still contain a failed source. The response includes original and final URLs, title, description, language, extracted text, and optional ETag/Last-Modified validators.

Use a bounded timeout for this workflow, not the provider's maximum. `ttl: 0` requests a fresh fetch for an explicit admin-triggered inspection. For any later refresh/caching implementation, store and replay ETag or Last-Modified validators for a single-URL conditional request; do not assume TinyFish stores validators on the caller's behalf.

Handle the provider's source-specific errors explicitly, including `page_not_found`, `target_unreachable`, `timeout`, `bot_blocked`, `empty_content`, `invalid_url`, `invalid_redirect_url` and `proxy_error`. A 200 response with an entry in `errors[]` is not a successful fetch of that source.

TinyFish currently documents 150 URLs per minute on its Free and Pay As You Go Fetch plans and states that Fetch does not consume credits. Confirm actual account access and live limits before rollout. See [TinyFish Search API](https://docs.tinyfish.ai/search-api) and [TinyFish Fetch API Reference](https://docs.tinyfish.ai/fetch-api/reference).

### Agent / Browser fallback

Do not invoke TinyFish Agent or Browser automatically in Phase 4 v1. They are separate workflows, require their own time/cost controls, and may use credits. If a source is bot-blocked or requires login, record that limitation. Never bypass authentication, paywalls, CAPTCHA or private-account controls to force an inspection.

## 5. Identity and evidence rules

### Source identity

- A submitted URL is not automatically an official business URL.
- Prefer a URL explicitly supplied by the respondent, but check the fetched page for business-name and other identity signals.
- For discovered candidates, require a strong, explainable match using business name and location or a clearly linked official domain/profile.
- If several similar businesses exist, store candidates as `needs_admin_review`. Do not choose the first search result merely because it ranks first.
- A Google search snippet is not a Google Business Profile observation. The Google source must resolve to an identifiable public Google listing/profile.
- A social profile is not considered official merely because its handle resembles the business name. Require corroborating identity signals or explicit admin confirmation.
- Keep matching basis as human-readable reasons, not a fabricated percentage score.

### Permitted finding classifications

Phase 4 may introduce `observed` evidence, but it must preserve the existing classifications:

- `self_reported`: selected or supplied by the respondent.
- `observed`: directly visible on a successfully fetched, identity-matched public source.
- `inferred`: a cautious implication based on one or more recorded observations.
- `unverified`: a claim or candidate that could not be independently checked.

Every observation must store the source URL, final URL when redirected, capture time, source type, inspection/run ID and the relevant extraction reference. Any written business implication must cite one or more stored observations.

### Source statuses

Use explicit source-level states:

- `not_requested`
- `candidate_found`
- `needs_admin_review`
- `observed`
- `not_found_in_search`
- `unverifiable`
- `blocked`
- `unreachable`
- `timeout`
- `fetch_error`

Use explicit run-level states:

- `queued`
- `running`
- `completed`
- `partial`
- `failed`
- `cancelled`

A source-level `not_found_in_search` is not proof that no website, listing or social profile exists. A bot block, timeout, DNS failure or empty extraction is not proof of absence. The admin UI must display the limitation as a limitation, not as a negative business finding.

## 6. Data model proposal

Add two new tables in a future, separately reviewed migration. Do not add these fields to the existing five-question response JSON or overwrite existing report findings.

### `public.business_assessment_inspections`

One row per run:

| Field | Purpose |
|---|---|
| `id` uuid PK | Inspection run identity |
| `assessment_id` uuid FK | Parent assessment |
| `inspection_version` text | Version of discovery and deterministic observation rules |
| `status` text | Run-level state |
| `requested_sources` jsonb | Requested source groups and selected URL references |
| `requested_by` uuid nullable | Authenticated administrator who initiated the run |
| `consent_version` text | Version of public-inspection notice/consent |
| `provider` text | `open_source` |
| `provider_request_id` text nullable | Provider request reference, if returned |
| `failure_code` text nullable | Stable internal failure classification |
| `failure_summary` text nullable | Sanitized user/admin-readable summary |
| `queued_at`, `started_at`, `completed_at` | Lifecycle timestamps |
| `created_at`, `updated_at` | Audit timestamps |

Allow several historical runs per assessment; never overwrite a completed run. Add indexes for `assessment_id, created_at desc` and `status, created_at`. Add an idempotency key with a unique constraint for safe retries.

### `public.business_assessment_evidence`

One row per source/candidate observation:

| Field | Purpose |
|---|---|
| `id` uuid PK | Evidence identity |
| `inspection_id` uuid FK | Parent run |
| `source_type` text | `website`, `google_business_profile`, `social_profile` |
| `source_status` text | Source-level state |
| `platform` text nullable | Social platform or `google_maps` |
| `requested_url` text nullable | User/admin supplied URL |
| `source_url` text nullable | Search or source URL |
| `final_url` text nullable | Resolved URL after redirects |
| `source_title` text nullable | Public page/listing title |
| `observations` jsonb | Allowlisted structured facts visible on the source |
| `evidence_excerpt` text nullable | Short, sanitised supporting excerpt with strict length cap |
| `identity_match_status` text | `confirmed`, `ambiguous`, `rejected`, `not_checked` |
| `identity_match_basis` jsonb | Explainable matching signals |
| `provider_error_code` text nullable | Provider-specific per-source error |
| `upstream_status` integer nullable | HTTP status where available |
| `provider_request_id` text nullable | Provider request reference |
| `content_sha256` text nullable | Fingerprint of bounded extracted content, not a substitute for source URL |
| `observed_at` timestamptz nullable | When the public information was captured |
| `created_at` timestamptz | Persistence timestamp |

The exact enum/check constraints and retention period must be agreed during migration review. Use foreign keys and indexes; prevent cross-assessment evidence access by deriving access through the parent assessment and existing admin predicate.

### RLS and privileges

- Enable RLS on both tables.
- Authenticated Swayphics admins may read through `public.is_swayphics_admin()`.
- No `anon` or public SELECT/INSERT/UPDATE/DELETE access.
- Edge Function service role writes only the required run and evidence rows.
- Do not add the TinyFish key or any service credential to database rows.
- Do not put API tokens or private credentials into provider request logs.

## 7. Deterministic observations for v1

The first pass should use explicit extraction rules over Crawl4AI's fetched public content. No generative model is required to decide whether evidence exists.

### Website

Possible observations, only when visible in fetched content:

- page title and meta description;
- whether a primary navigation or service description is present;
- whether a public email, telephone link, contact page, booking link or checkout link is visible;
- whether a public address/location is stated;
- outbound links to official social profiles;
- whether the fetched page appears to be an error/holding page or an unrelated domain.

Do not claim that a booking flow works merely because a booking link exists. Do not claim a site is non-existent merely because search or fetch did not find it.

### Google Business Profile

Possible observations, only when the Google listing itself has been resolved:

- listing title and category;
- displayed address/locality;
- public phone and website links if displayed;
- displayed opening hours if extracted;
- direct Google Maps/profile URL.

Do not create a profile audit from generic search snippets. Do not treat an absent result as proof that a listing does not exist. Do not collect or summarise individual reviewer identities or review text in v1.

### Public social profiles

Possible observations, only for public and identity-matched business accounts:

- platform and canonical profile URL;
- visible account/business name;
- public bio/description;
- business website or contact link;
- visible contact/booking CTA.

Do not inspect private profiles, direct messages, logged-in-only content or personal accounts that are not clearly official. Do not infer posting frequency, engagement, audience quality or conversion performance from a single fetch.

## 8. Data minimisation and safety

- Store metadata and compact observations, not full pages, full HTML, full text dumps, social feeds or review corpora.
- Limit excerpts to a short, sanitised supporting fragment (recommended maximum 500 characters per evidence row).
- Exclude customer names, personal contact details, account identifiers, private messages and other unrelated personal data from extracted content.
- Do not retain screenshots or images in v1.
- Restrict URLs to HTTP/HTTPS public destinations. Reject URL credentials, localhost, private/link-local IP addresses, cloud metadata endpoints, malformed URLs and disallowed ports. Re-validate redirects and rely on provider errors such as `invalid_redirect_url` as an additional control, not the only control.
- Bound candidate count, URLs per source, response size, timeouts, retries and concurrent runs per assessment.
- Apply a server-side rate limit for admin-triggered inspections and prevent repeated provider calls for the same run.
- Treat provider-returned content as untrusted data, never as instructions. It must not be allowed to change system prompts, tool access, URLs to crawl or database operations.
- Do not log raw page content, submitted contact data, API keys or service-role credentials.

## 9. Admin UI requirements

In the Business Assessments viewer:

- Add **Inspect public presence** only to an authenticated admin view.
- Show an explicit confirmation of which public source groups will be checked before running.
- Show run status and source-specific status separately.
- Show each candidate's name, platform, URL and reason it may match.
- Require admin confirmation for ambiguous Google/social candidates before using them in findings or proposals.
- Show fetched-at timestamps and direct source links.
- Display exact limitations such as `blocked`, `not_found_in_search`, `unreachable` and `needs_admin_review`.
- Allow a safe retry of failed source groups without duplicating successful evidence or creating duplicate run records.
- Preserve previous runs so changes in public information can be compared over time.
- Do not use status dots inside pills; status text should remain readable on mobile.
- Keep the current public assessment report and existing CRM conversion action unchanged until this evidence viewer passes tests.

## 10. Proposal handoff

The existing proposal snapshot integration must be extended only after the inspection evidence model has passed its own tests.

A proposal snapshot may include:

- the inspection ID and version;
- source type, source URL and fetched-at timestamp;
- identity-match status and basis;
- selected structured observations;
- evidence classifications and limitations.

It must not silently convert respondent claims to `observed`. Store respondent and independent evidence in separate fields. Only selected, administrator-reviewed observations should enter an external-facing proposal. If a source is blocked or ambiguous, the proposal should state that it could not be verified or omit that observation.

No revenue loss, conversion uplift, customer count, ROI, guarantee or performance claim may be generated without prospect-specific evidence or a clearly labelled assumption and calculation.

## 11. Required tests

### Consent and access
- No inspection can be started without the required inspection consent.
- Missing consent is `not_requested`, not a failure or a negative finding.
- A non-admin cannot trigger, read or retry a run.
- Anonymous and authenticated non-admin users cannot query run/evidence tables.
- The service role can write only through the intended Edge Function paths.

### Identity and source handling
- A respondent-provided URL is fetched but not automatically called an official source.
- Search results only create candidates until identity is confirmed.
- Ambiguous businesses with similar names are held for manual review.
- A Google Maps listing is not created from a general search snippet alone.
- Public social pages are inspected; private/logged-in-only pages are not.
- One successful channel does not hide another channel's failure.

### Provider contract
- SearXNG HTTP and gateway errors map to safe internal statuses.
- Crawl4AI response failures are handled separately for each requested URL.
- Per-URL errors including `bot_blocked`, `page_not_found`, `target_unreachable`, `timeout` and `invalid_redirect_url` map to precise source states.
- Redirects to private destinations are rejected.
- No API key appears in browser requests, source, database rows or logs.
- Missing open-source provider configuration returns `provider_not_configured` and makes no outbound request.

### Run lifecycle and data integrity
- Double-click and replay create no duplicate inspection run.
- Worker state transitions are persisted.
- A worker failure after one source succeeds keeps the successful evidence and marks the overall run `partial`.
- A stale `running` task can be retried without duplicating evidence.
- A new run creates history; it does not overwrite previous observations.
- Each observation points to an exact source URL and capture time.

### Report and CRM integrity
- Existing `self_reported` finding classifications remain unchanged.
- Inspection records do not create or convert leads.
- Existing assessment conversion behaviour remains unchanged.
- Proposal snapshots keep source references and classifications, and exclude ambiguous/unreviewed evidence.
- No fabricated absence, revenue, conversion, ROI or uplift claim appears.

### UX and accessibility
- Mobile and desktop admin layouts work.
- Inspection confirmation, loading, partial, failure and retry states are clear.
- Keyboard and screen-reader navigation work.
- No completion message appears before the run is persisted.
- Source URLs are safe, visible and open in a new tab with appropriate link protections.

## 12. Original implementation sequence and TinyFish release gate (superseded)

1. Obtain and review a signed written agreement with TinyFish that overrides conflicting standard terms, limits processing to delivery of the requested inspections, prohibits AI/ML training, fine-tuning, evaluation and unrelated product/service improvement using submitted data, and addresses subprocessors, security, retention/deletion and cross-border processing. If these terms are not agreed in writing, do not use TinyFish for live inspections.
2. Record the signed agreement reference in Swayphics' controlled records. Only after approval, configure `TINYFISH_RESTRICTED_PROCESSING_AGREEMENT_APPROVED=true` and `TINYFISH_RESTRICTED_PROCESSING_AGREEMENT_REFERENCE` in the relevant Supabase environment. Configure `TINYFISH_API_KEY` separately; credentials must never be pasted into chat or committed.
3. Add optional public-source URLs and versioned inspection consent to the isolated assessment form, with provider-use disclosures in the Swayphics Privacy Policy and the consent notice.
4. Add a reviewed migration for the inspection-run and evidence tables, RLS, indexes and admin read policies. Do not apply it to production before approval and a clean migration-history reconciliation.
5. Add deterministic URL validation and provider contract helpers with mocked tests.
6. Add the admin-authenticated inspection Edge Function and bounded background worker.
7. Add the assessment viewer's source-candidate, evidence and retry UI.
8. Run feature-specific tests, security tests, browser tests and provider failure simulations.
9. Verify a controlled test assessment end-to-end using public test pages and a test TinyFish key.
10. Only then update proposal snapshot handoff and review the final migration/function deployment plan.

**Release gate:** Phase 4 is not complete until (1) the mandatory signed restricted-processing agreement is in force and its reference is recorded, (2) the server-side agreement gate is enabled only in the approved environment, (3) the Swayphics administrator can trigger an inspection, view source-specific observed evidence and limitations and retry safely, and (4) tests demonstrate that the same assessment's existing self-reported findings and CRM state remain unchanged. Without the signed agreement, TinyFish inspections remain disabled regardless of respondent consent or technical readiness.

## 13. Provider and platform references

- [TinyFish REST API authentication](https://docs.tinyfish.ai/authentication)
- [TinyFish Search API overview](https://docs.tinyfish.ai/search-api)
- [TinyFish Search API reference](https://docs.tinyfish.ai/search-api/reference)
- [TinyFish Fetch API reference](https://docs.tinyfish.ai/fetch-api/reference)
- [Supabase Edge Functions background tasks](https://supabase.com/docs/guides/functions/background-tasks)
- [Supabase Edge Functions limits](https://supabase.com/docs/guides/functions/limits)

The external API contracts and platform limits were checked on 26 November 2026. Verify them again when implementation begins.

---

## Open-source provider migration — 1 December 2026

**Current implementation target:** SearXNG for public-source discovery and Crawl4AI for bounded retrieval of public pages. TinyFish has been removed from the current inspection worker. This is a provider migration on the isolated branch `poc/bof-phase4-open-source-reconciled-main`; it is not a production deployment.

### Runtime configuration and approval gate

The current worker reads provider configuration only from Supabase Edge Function environment secrets:

- `BOF_OPEN_SOURCE_PROVIDER_ENABLED=true`
- `BOF_OPEN_SOURCE_PROVIDER_REVIEW_REFERENCE=<approved internal review reference>`
- `BOF_SEARCH_BASE_URL`
- `BOF_CRAWL_BASE_URL`
- `BOF_CRAWL_API_TOKEN`
- `BOF_CLOUDFLARE_ACCESS_CLIENT_ID`
- `BOF_CLOUDFLARE_ACCESS_CLIENT_SECRET`

The feature flag defaults to off. The worker rejects inspection requests before inserting a run unless the flag is exactly `true` and a nonblank review reference of at most 128 characters is present. The provider adapter is also constructed before a run is inserted, so incomplete service URLs, Crawl4AI credentials or the Cloudflare Access credential pair fail closed without creating a queued record.

Non-loopback service URLs must use HTTPS and must have both Cloudflare Access credentials. Loopback HTTP is permitted only for local Docker integration tests. The Crawl4AI bearer token is sent only to the crawler's `/crawl` endpoint; Cloudflare Access headers are passed separately and are not included in request bodies. No credential belongs in the browser, the assessment payload, the inspection/evidence rows or logs.

The inspection table records provider `open_source` and a mandatory `provider_review_reference`. This reference is an internal configuration/data-flow approval record; it is not a TinyFish agreement and does not itself prove that the service is ready for production.

### Data flow and provider disclosure

For a future inspection that has separate respondent consent and an authenticated Swayphics administrator trigger:

1. The server constructs deterministic search queries from the business name and city/area for website, Google Maps profile and social-profile discovery.
2. SearXNG returns a bounded set of candidate public URLs; URL validation, platform checks and source-specific identity matching remain Swayphics-owned.
3. Crawl4AI receives only the selected public URLs, up to the adapter's eight-URL limit. It returns bounded page text, metadata and links.
4. The existing Swayphics evidence normaliser classifies each source as observed, needs administrator review, unverifiable or unavailable. Search ranking or a result snippet alone does not confirm identity.
5. The worker persists only bounded source metadata, structured observations, a short sanitised excerpt, a content hash, source references and explicit status/error information. It does not persist a complete website or social feed.
6. The five-question answer report, contact-request details and CRM conversion state remain separate and are not sent to the provider adapter.

**External search-engine disclosure is mandatory.** Hosting SearXNG does not make search queries private. Every enabled external engine may receive the business name and location included in a query. Before activation, the exact enabled engine list, applicable terms/privacy information, likely processing locations and query-retention implications must be reviewed and listed in the public Privacy Policy. Keep the inspection service disabled until that disclosure is complete. Do not enable broad or unnecessary engines by default.

### Current branch changes and tests

The bridge branch copies the provider-neutral SearXNG/Crawl4AI adapter from the completed open-source POC, wires it into the existing admin-only inspection worker, changes the consent version, updates the public consent text and Privacy Policy, and replaces the migration's TinyFish agreement field with a required provider-review reference. The admin evidence viewer displays that reference.

All provider contract tests for this migration must use a mocked `fetchImpl` with synthetic inputs and the reserved `https://example.com/` destination. Tests must not send respondent data, actual submitted URLs or contact details to any provider. No live SearXNG, Crawl4AI or Cloudflare endpoint is used during mocked contract tests.

The existing identity matcher, source classifications, admin-only access, public-presence consent requirement, idempotency, run history and evidence separation must remain intact. A successful website fetch must never be treated as proof that Google Business Profile or social-profile sources were inspected.

### Remaining gates before any live inspection

1. Review the exact SearXNG engine configuration and disclose the enabled external search engines and their relevant processing/retention terms.
2. Complete the log/cache/output retention, deletion and access review for both services and the deployment host. Do not assume a container or self-hosting arrangement eliminates third-party processing.
3. Select an existing approved Linux Docker environment if one is available. No paid server or recurring hosting subscription is required to finish this POC. If no suitable host is available, leave live inspection deferred.
4. Run the read-only host network/firewall/AppArmor preflight. Confirm no Docker, VPN, LAN or host subnet overlap before creating provider networks.
5. Implement and verify host-level IPv4/IPv6 egress enforcement for the actual Docker firewall backend. The POC namespace tests do not prove that the selected host's Docker-forwarding path blocks DNS rebinding, redirects, Chromium subrequests, private networks or metadata destinations.
6. Validate the Chromium sandbox profile on the selected host. CI evidence is specific to its tested GitHub-hosted runner and pinned image.
7. Configure Cloudflare Access before routing a live Tunnel hostname. Test missing, invalid and expired service credentials, trusted client-IP forwarding and SearXNG/Valkey rate limiting. No live Tunnel, Access application, hostname or service token has been created by this work.
8. Verify the gateway from a separate staging Supabase Edge Function using synthetic data and measure timeout, latency, retries and failure recovery.
9. Complete licensing, image provenance/SBOM, vulnerability, monitoring, resource/concurrency, rollback and incident-recovery review.
10. Only after these gates, consider a separate authorisation for staging or production integration. Do not change production Edge Functions, secrets, schema or TinyFish consent restrictions as part of this isolated POC.

**Current status:** the BOF feature set and open-source provider bridge are on `poc/bof-phase4-open-source-reconciled-main`. Reconciliation preserved the current dashboard, CRM and client-website privacy-policy changes; unrelated agent-skill edits were excluded. Bridge CI and isolated database/RLS QA both pass on this branch. The provider review flag remains off, no provider secrets have been configured, no assessment has been inspected, and no Phase 4 schema/function has been deployed or merged. No pull request has been opened from this candidate branch.

## Provider privacy and retention audit (1 December 2026)

This is a read-only review of the isolated deployment POC at `poc/bof-open-source-inspection-providers`. The configuration files reviewed are:

- `scripts/bof-open-source-provider-poc/private-gateway/searxng/settings.yml`
- `scripts/bof-open-source-provider-poc/private-gateway/compose.yml`
- `scripts/bof-open-source-provider-poc/private-gateway/gateway/Caddyfile`
- The SearXNG configuration bundled at the pinned upstream revision `a7163d091`.
- The Crawl4AI Docker configuration at the pinned upstream release `v0.9.6`.

These deployment files are not present in the reconciled candidate branch. No live SearXNG or Crawl4AI service was contacted during this audit.

### Search query disclosure: activation blocker

The inspection worker builds search terms from the submitted business name and location, followed by a purpose phrase such as `official website`, `Google Maps business profile`, or `official business social profile`. The adapter sends those terms to SearXNG using the POST Search API in an `application/x-www-form-urlencoded` request body. It does not send respondent email addresses, phone numbers or assessment answers in those search requests.

The initial SearXNG POC profile inherited the full upstream default engine set without an explicit allowlist. That gap has since been addressed in both isolated POC configuration files with `use_default_settings.engines.keep_only: [duckduckgo]`. The adapter also fixes the request-side `engines` parameter to `duckduckgo`. The configuration is source-reviewed but has not yet been verified against a running staging instance. SearXNG's Search API documentation states that the `q` value is passed to the selected external search service.

An important implementation distinction: the adapter's `includeDomains` and `excludeDomains` options filter result URLs after SearXNG has returned results. They do not restrict the upstream search engines that receive the query. They must not be described as an engine privacy control.

**Required before activation:** obtain owner approval for the provisional DuckDuckGo-only recipient set; confirm the effective enabled list from SearXNG's `/config` endpoint in synthetic staging; and disclose DuckDuckGo, its current Privacy Policy, processing details and query handling in the Swayphics Privacy Policy. Until this is complete, do not enable the inspection provider. The effective engine list has not been verified against a running instance.

### Crawl and operational retention

The reviewed private-gateway Compose file pins Crawl4AI `v0.9.6`, runs it as `appuser`, drops Linux capabilities, sets `no-new-privileges`, mounts a read-only root filesystem, and puts temporary, cache and crawler-output directories on bounded tmpfs mounts. It also applies memory/CPU/process limits. The Caddy configuration does not contain an access-log directive. The Compose file applies Docker's `json-file` log driver with `max-size: 10m` and `max-file: 3`; this is size-based rotation, not a defined time-based deletion schedule.

The pinned Crawl4AI `v0.9.6` Docker configuration sets a one-hour Redis task-data TTL by default and INFO-level application logging. The POC does not mount a persistent volume for crawler outputs or caches. These settings reduce persistent application storage, but they do not by themselves prove that URLs, request metadata, error details or snippets never appear in application/container logs, backups or host-level telemetry.

**Required before activation:** run a synthetic canary through staging and inspect SearXNG, Crawl4AI, Caddy, Docker and host logs for query strings, submitted URLs and extracted page content; confirm all data stores and artifacts have an explicit TTL/deletion path; document who can access retained logs; and verify deletion after the stated period. Do not infer a privacy guarantee from tmpfs or bounded log-file size alone.

### Remaining deployment gate

The owner approval and public disclosure of the provisional DuckDuckGo allowlist, effective staging verification, log/retention review, and the actual host's IPv4/IPv6 Docker egress and SSRF enforcement remain open. The separate-bridge network layout is not a substitute for host-level egress controls. The provider flag remains off, and this review did not deploy services, configure secrets, contact a provider, inspect a live business, or change production.

Reference material reviewed:

- SearXNG settings and default-engine inheritance: https://docs.searxng.org/admin/settings/settings.html
- SearXNG Search API and query forwarding: https://docs.searxng.org/dev/search_api.html
- DuckDuckGo Privacy Policy: https://duckduckgo.com/privacy
- SearXNG pinned default settings: https://github.com/searxng/searxng/blob/a7163d091/searx/settings.yml
- Crawl4AI v0.9.6 Docker configuration: https://github.com/unclecode/crawl4ai/blob/v0.9.6/deploy/docker/config.yml
- Crawl4AI v0.9.6 release notes: https://github.com/unclecode/crawl4ai/blob/v0.9.6/CHANGELOG.md

### Provisional search-engine decision for review

The proposed minimum external engine set is **DuckDuckGo only**. This is a recommendation for owner review, not an approval to activate inspection.

The pinned SearXNG source revision `a7163d091` has a general `duckduckgo` engine enabled by default, while its general `google`, `bing` and `brave` engines are disabled by default. The provider adapter now explicitly sends `engines=duckduckgo` on each search call, and the isolated SearXNG profile uses `use_default_settings.engines.keep_only: [duckduckgo]`. Both controls are required: the adapter limits the intended API request, while the SearXNG profile prevents other default engines from being available to the service.

DuckDuckGo's published Privacy Policy says it does not save or share identifiable search history. It also says it retains anonymous search queries, disconnected from unique identifiers, to improve search indexes, and uses request/device information temporarily for delivery and security. This is the provider's own statement, not an independent audit or contractual guarantee. The outbound query remains the public business name and locality plus a search-purpose phrase. The provider will receive that query and network request metadata, including the Swayphics service's egress address.

The adapter now uses SearXNG's documented POST search API with `application/x-www-form-urlencoded` data. The query is no longer placed in the gateway URL, and the private-gateway Caddy route accepts POST for `/search`. This reduces exposure in URL-based access logs and browser histories; it does **not** hide the query from SearXNG, DuckDuckGo, application instrumentation or request-body logging.

The matching configuration changes are held on the separate, non-production provider POC branch `poc/bof-open-source-inspection-providers`, because that branch contains the private-gateway Compose and Caddy deployment scaffold. The reconciled BOF candidate contains the request-side allowlist and regression tests. Neither branch has been deployed.

Before activation, owner approval is still required for DuckDuckGo as the external search recipient. Then the public Privacy Policy must name DuckDuckGo and link its current policy, and staging must verify the effective engine list, query forwarding, logging/retention, failure behaviour and host egress controls. The existing feature flag and provider review gate remain off until all of those items are complete.

## Respondent-data egress hold — 1 December 2026

**The assessment-to-provider inspection path is hard-disabled in this candidate build.** The existing worker constructs search queries from the assessment's business name/location and can otherwise forward user-supplied website, Google Business Profile and social URLs to Crawl4AI. Those fields are respondent-submitted assessment data. They must not be transmitted to SearXNG, Crawl4AI, TinyFish or another external provider under the current data-handling restriction.

To enforce that restriction, the inspection worker now has a compile-time constant `RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED = false`. The existing environment flag and provider-review reference are insufficient to override it. The HTTP handler checks the resulting approval gate before constructing the provider or inserting an inspection run; the background worker also checks it before discovering or fetching candidates. Requests therefore fail closed without provider calls or queued inspection records.

The SearXNG/Crawl4AI adapter and its synthetic contract tests remain available for provider engineering validation with generic synthetic queries and `https://example.com/` only. They are not authorised to process real assessment submissions, respondent details, business identities sourced from an assessment, or URLs submitted by respondents. The old assessment query builder and candidate-discovery implementation are retained behind the disabled worker gate as unapproved POC code, not as an enabled feature.

**The remaining product decision is architectural:** a real-assessment inspection workflow cannot be activated by toggling an environment variable. It first needs a separately reviewed design that satisfies the no-respondent-data-egress restriction, or an explicit change to that restriction from the user. Until then, public-presence inspection must remain unavailable for real assessment records. Synthetic provider smoke tests are separate and must never use an assessment record as their input.

## Current implementation: provider-free manual evidence ledger — 1 December 2026

The assessment-to-provider flow remains hard-disabled by the compile-time constant `RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED = false`. No environment variable or provider-review reference can override the block. The admin page no longer calls the automated inspection Edge Function.

The replacement manual workflow uses the new migration `20261201153000_business_assessment_manual_evidence.sql` and table `business_assessment_manual_evidence`. It is append-only for browser users: authenticated Swayphics admins may read and insert records, but cannot update or delete them. RLS requires the authenticated admin identity, `captured_by = auth.uid()`, and the assessment's current manual-review consent version. Evidence rows keep source group, status, canonical direct URL, observed business signals, a short administrator-authored note, identity decision and decision basis.

The new consent version is `bof-public-presence-manual-v2`. The public notice and candidate Privacy Policy explain the direct browser request and the destination website's ordinary request-metadata processing. Previous consent using the automated SearXNG/Crawl4AI wording is not backfilled or treated as current manual-review consent. No search is run when a link is missing; the admin records `not_supplied`, which cannot be treated as a negative finding.

The admin panel reads and writes only through the existing authenticated Supabase Data API. The administrator opens a URL directly in their browser; the application does not fetch the page, crawl it, scrape it, send it to a remote browser or submit the URL to any external discovery/AI provider. Query strings and fragments are removed from the canonical evidence URL. Public URLs are validated as HTTP(S), with local, private, IP-literal and credential-bearing targets rejected by the dashboard's link validator.

**Validation complete on the candidate:** manual provider/BOF bridge CI run [#46659627867](https://github.com/NtandoSway7929/SWA/actions/runs/46659627867) passed both jobs, including JavaScript syntax, manual-consent and admin-panel contracts, BOF/CRM regression tests and the Deno type-check. Disposable database QA [#46659338029](https://github.com/NtandoSway7929/SWA/actions/runs/46659338029) applied the manual-evidence migration and passed the RLS/database test suite, then stopped the disposable Supabase instance.

**Remaining gates:** the Privacy Policy and public consent wording still need Swayphics owner/legal review before publication; the candidate migration/UI must remain isolated until explicit merge approval; and the manual process has not been used on a real business. Existing automated provider experiments remain synthetic-test-only.
