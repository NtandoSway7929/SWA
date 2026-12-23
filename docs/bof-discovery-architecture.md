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
- Enforce request, response, decompression, page-count, concurrency and wall-clock limits.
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
