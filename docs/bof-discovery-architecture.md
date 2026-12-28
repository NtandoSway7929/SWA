# BOF discovery architecture and safety boundary

**Status:** Proposed architecture for review. Not approved for live respondent-data processing.  
**Scope:** Discovery-led BOF design only. This document does not authorise provider selection, external processing, data retention, production changes or deployment.

## Product contract

BOF starts with a business name or public business URL and a location. It must identify the intended business before attributing any public-source findings. The existing self-assessment may supplement the report, but it is not the discovery mechanism.

A report must distinguish:

- **OBSERVED** — directly verified on an accessible, identity-matched public source.
- **SELF-REPORTED** — supplied or confirmed by the business owner or visitor.
- **INFERRED** — a cautious conclusion supported by cited observations.
- **UNVERIFIED** — could not be confirmed from accessible evidence.

A missing search result, blocked page, timeout, robots restriction or inaccessible profile is not evidence that a business lacks that presence or feature. Report source coverage, retrieval time, and limitations. Do not fabricate matches, ratings, testimonials, statistics or outcomes.

## Proposed processing stages

1. **Local intake** — collect a business name or public URL and location. Validate basic input shape locally. Do not send it to a provider until the privacy/security gate is approved.
2. **Candidate discovery adapter** — a provider-neutral interface may return candidate public URLs and source metadata. Provider choice and upstream query handling remain undecided. SearXNG and Crawl4AI are historical proposals, not approved dependencies.
3. **Candidate normalisation** — canonicalise URLs, preserve source provenance, deduplicate candidates and classify source type. Treat every URL, redirect and returned field as untrusted.
4. **Identity confirmation** — compare business name, location and corroborating public identifiers. Present ambiguous candidates for user confirmation. Do not attribute findings to an unconfirmed candidate.
5. **Safe retrieval** — retrieve only accessible public pages through an isolated service with network-level SSRF controls. Respect robots, terms, rate limits and platform restrictions. Never bypass authentication, paywalls, CAPTCHAs or private-account controls.
6. **Evidence extraction** — retain only the minimum source excerpts/metadata needed to substantiate a finding. Each observation records the exact source URL, retrieval timestamp, extraction status and limitation.
7. **Finding synthesis** — map observations to transparent opportunity categories. Every claim links to its evidence and evidence class. Inferences must identify their supporting observations.
8. **Report and service mapping** — explain strengths, opportunities, business impact, practical next steps and relevant Swayphics services. Do not imply that a score is a benchmark unless a validated methodology exists.

## Minimum SSRF and crawler controls

Before any retrieval service is enabled, all of the following are mandatory:

- Resolve and validate every hostname and every redirect target; defend against DNS rebinding and validation-to-connection races.
- Block loopback, private, link-local, multicast, reserved and cloud metadata destinations at the network/egress layer, not only in application URL validation.
- Revalidate redirect chains and prevent protocol downgrade or unsupported schemes.
- Isolate and authenticate crawler workers; use non-root execution, least privilege and narrowly scoped egress.
- Enforce request, response, decompression, page-count and wall-clock limits. For the single-host pilot, enforce a global maximum of one active Crawl4AI retrieval across all Worker isolates, with no waiting queue; reject overlap with a retry response. A per-IP rate limiter is not a global concurrency control.
- Do not forward browser cookies, credentials, internal headers or service-role secrets to retrieved sites.
- Log safely: redact tokens, query secrets and unnecessary personal data; bound log retention and access.
- Respect robots directives, provider terms, site terms, copyright constraints and rate limits. Do not circumvent access controls.

## Privacy and approval gate

The historical provider-processing guard remains disabled. This proposal does not change it.

Before live processing, document and obtain explicit owner approval for:

- Data categories collected, purposes and lawful basis/consent wording.
- Every recipient, provider, subprocessor and upstream search engine, including what each receives.
- Hosting locations, cross-border transfers and POPIA obligations.
- Retention/deletion periods for intake, candidate URLs, page content, evidence, reports and logs.
- Access controls, incident handling, user rights and support process.
- Provider terms, configuration, security review and synthetic end-to-end test results.

Do not persist submitted URLs or page content until the retention purpose, consent, access model and deletion process are approved. A consent checkbox alone does not approve provider processing.

## Data and execution boundaries

- The discovery intake prototype is local-only and must remain so until the approval gate is satisfied.
- Synthetic tests may use reserved destinations such as example.com; do not use real customer identities or submitted URLs in provider tests.
- Keep provider credentials server-side. No secrets in browser JavaScript, Git history or logs.
- No production Supabase, Cloudflare, DNS, deployment, billing or provider changes without a reviewed plan and explicit approval.
- The assessment questionnaire is supplementary and must be clearly distinguished from independently observed public evidence.

## Current privacy-policy baseline review

Reviewed on 23 December 2026 against the current main-branch `privacy-policy/index.html`:

- The policy already contains general sections for information sharing, service providers, cross-border processing, retention, security and third-party services.
- Its provider section names current website services such as Supabase, Gemini, Google Calendar and Google Analytics, but does not describe a BOF discovery/search provider or a BOF-specific public-page retrieval flow.
- The general cross-border and retention clauses do not identify BOF-specific recipients, source-page data, exact retention periods or deletion mechanics.
- Therefore, the existing policy is not sufficient evidence that a proposed discovery provider or crawler is covered. Reassess and update the policy only after the provider/data-flow design is selected and approved; do not add speculative provider names or processing claims now.
- This is a source-text review, not legal advice, a POPIA compliance certification or verification of live provider configurations.

## Historical provider reassessment snapshot (23 December 2026)

This is a source-level screening only. It is not a security audit, dependency review, licence opinion or provider approval.

### SearXNG

- The upstream project uses a rolling-release model rather than a conventional GitHub Releases stream. The repository's current master commit checked during this review was `83df62b08fba75f8bc54de31e44a105291cbd125` (23 December 2026); the documentation build was `2026.12.22+3d7dbb6a3`.
- The repository declares AGPL-3.0. Distribution, modification and network-service use need a licence-obligations review before adoption.
- SearXNG is a metasearch engine: it sends queries to configured upstream search engines. Self-hosting it does not make search queries private from those upstream recipients. The `outgoing` configuration exposes request timeouts and connection-pool settings, but these are not a substitute for an explicit upstream-recipient/data-flow assessment.
- GitHub's security overview showed no published advisories at review time. This is not proof that the software has no vulnerabilities.
- Pin a reviewed commit or immutable image digest, not a moving `master` or `latest` reference, if it is ever approved.

### Crawl4AI

- The latest GitHub release checked was `v0.9.6`, published 20 November 2026. Its repository declares Apache-2.0.
- The v0.9.6 changelog describes eleven coordinated-disclosure security fixes. Nine concern the Docker API server and two also affect the library. The fixes include another SSRF path, cross-caller browser-context isolation, hook isolation, chunked request-size enforcement, bounded sitemap processing and a vulnerable Brotli dependency floor.
- The latest release is a security update, not evidence that Crawl4AI is safe to expose to untrusted URLs without Swayphics' own controls. Do not expose its Docker API publicly or accept untrusted caller-supplied crawl/browser configuration. Evaluate the exact deployment mode and all fetch paths, including PDF, sitemap, robots and auxiliary URL-seeding paths.
- If reconsidered, pin exactly `0.9.6` or a later reviewed patched release and lock the complete transitive dependency set. Re-run the security/advisory review at implementation time; this snapshot can become stale.

### Screening outcome

- Neither provider is approved or enabled by this review.
- SearXNG remains a possible discovery component only after upstream engine recipients and query contents are mapped and the AGPL-3.0 obligations are assessed.
- Crawl4AI remains a possible retrieval component only after its full fetch surface, deployment mode, patched version, dependency lock, isolation and network-level egress controls are independently reviewed.
- The historical SearXNG + Crawl4AI pairing is not automatically endorsed. Re-evaluate whether the product can use a narrower, lower-risk discovery/retrieval approach before accepting the operational and privacy cost of both.

## Candidate source and evidence contracts

### Candidate source classes

Candidate discovery should be provider-neutral and return a common record regardless of where a candidate was found. Source class describes provenance; it does not establish authenticity or ownership.

| Source class | Candidate use | Identity evidence to compare | Important limitation |
| --- | --- | --- | --- |
| `user_supplied` | URL or identifier entered by the visitor | Supplied business name, location and URL host/profile identity | A supplied URL is not proof that the business controls or endorses the destination. |
| `search_index` | Public search-result candidate | Business name, location, result URL, result title/snippet and cross-links | Search ranking or absence from results is not a quality or existence verdict. |
| `business_listing` | Public map/business listing | Display name, service area/address where public, category, phone/site links | Listing data may be stale, duplicated, user-edited or incorrectly attributed. |
| `official_website_candidate` | Potential business website | Business name, contact details, location/service area, links to matching public profiles | A matching name or domain alone does not prove ownership. |
| `public_social_profile` | Public business profile | Profile name/handle, bio, location, website/contact cross-links | Do not log in, access private content or bypass platform controls. |
| `public_directory` | Public directory or association listing | Name, location, category and links to first-party sources | Directory records may be stale or copied from other listings. |

Discovery adapters must preserve the exact originating provider and source class. Do not merge candidates solely because their display names match. Do not treat an AI-generated search summary as primary evidence; resolve material claims to the accessible source page.

### Candidate record

Every candidate returned to the identity-confirmation stage must contain, at minimum:

- `candidate_id`: opaque, request-scoped identifier; do not expose internal provider IDs unnecessarily.
- `source_class` and `source_provider`: provenance labels; provider is a controlled identifier, not a free-form instruction.
- `source_url`: original result URL, retained as untrusted input.
- `canonical_url`: normalised URL only after safe parsing; never use canonicalisation as an SSRF control.
- `display_name` and `location_label`: candidate labels, not verified identity claims.
- `supporting_signals`: bounded list of observed identity signals, each linked to its source.
- `retrieval_status`: `available`, `blocked`, `timeout`, `not_found`, `unsupported` or `not_attempted`.
- `limitations`: explicit reasons a candidate could not be assessed.

Candidate state must be explicit: `unreviewed`, `awaiting_user_confirmation`, `confirmed_by_user`, `rejected_by_user` or `unavailable`. The system must not silently promote a candidate to confirmed. If more than one candidate remains plausible, show the alternatives and request confirmation.

### Evidence record

Every report claim must reference one or more evidence records. The minimum evidence contract is:

- `evidence_id`: opaque identifier.
- `classification`: exactly one of `OBSERVED`, `SELF-REPORTED`, `INFERRED` or `UNVERIFIED`.
- `claim`: concise statement that the report makes.
- `source_url` and `source_class`: traceable provenance for public observations.
- `observed_at`: UTC timestamp when the source was accessed; distinguish this from the source's own publication/update date.
- `extraction_status`: `complete`, `partial`, `blocked`, `timeout`, `not_found` or `unsupported`.
- `support`: minimal excerpt or structured fact needed to verify the claim, subject to copyright and retention limits.
- `limitations`: what was not accessible or what the evidence cannot establish.
- `identity_confirmation_id`: reference to the user-confirmed business identity for public-source claims.

An `OBSERVED` claim is valid only when the underlying source was accessible and linked to the confirmed business identity. An `INFERRED` claim must identify its supporting evidence IDs and explain the reasoning in plain language. A `SELF-REPORTED` claim must not be relabelled as independently observed. A `UNVERIFIED` item is a limitation or open question, not a negative finding.

### Identity confirmation rules

- Display candidate name, location, source type and public URL so the visitor can distinguish similar businesses.
- Ask the visitor to select the correct candidate or state that none match; preserve the decision and the candidate provenance for the report.
- Do not use an opaque similarity score as the sole basis for attribution. If ranking is later introduced, document its inputs, uncertainty and validation; always retain user confirmation for ambiguous matches.
- A user confirmation identifies the intended subject for this report; it does not prove legal ownership, domain control or authority to act for the business.
- If no candidate can be confirmed, stop source attribution and offer a transparent manual-link path rather than inventing a match.

### Retrieval coverage contract

Report the sources attempted, sources successfully inspected, sources unavailable and reason categories. Distinguish `not_found` from `blocked`, `timeout`, `unsupported` and `not_attempted`. Never convert a retrieval failure into a claim that the business lacks a website, listing, social profile, feature or contact method.

Do not retain full HTML, screenshots, browser profiles or raw page bodies by default. Prefer transient processing and the minimum evidence needed for the report. Any retained excerpt, URL, candidate history or report requires an explicitly approved purpose, access model and retention/deletion schedule.

## Release acceptance criteria

A live discovery release is not ready until identity matching, evidence provenance, coverage disclosure, SSRF protections, privacy/POPIA approval, consent, retention/deletion, security tests, accessibility, mobile behaviour, staging smoke tests, rollback and monitoring have all been reviewed and approved.

## Open decisions

The following are deliberately unresolved and require evidence and owner approval:

1. Discovery/search provider and any upstream recipients.
2. Retrieval/crawling provider and isolation model.
3. Whether submitted identifiers or source excerpts are retained, and for how long.
4. Report-generation approach and any scoring methodology.
5. Whether a report can be generated without retaining personal or business-linked data.

Until these decisions are resolved, the safe deliverable is an honest local intake prototype, not a simulated or live discovery report.
