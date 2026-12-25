# BOF provider assessment and approval dossier

**Prepared:** 25 December 2026  
**Decision status:** Research only; no provider selected or approved.  
**Current production boundary:** Browser-local prototype only. Provider execution remains disabled.

## 1. Purpose and scope

This dossier evaluates the three provider directions previously considered for the Business Opportunity Finder (BOF): SearXNG for candidate discovery, Crawl4AI for public-page retrieval, and TinyFish as a hosted web-research/automation service.

This is a preliminary technical and privacy assessment, not a vendor security audit, legal opinion, POPIA compliance determination, penetration test, or approval to process visitor data. Product documentation and vendor policies can change; the exact service plan, contract, configuration, subprocessors and deployment must be rechecked before any decision.

The two functions must remain separate:

1. **Discovery:** return candidate public URLs and search-result metadata for visitor review.
2. **Retrieval:** fetch a visitor-approved public URL and extract bounded evidence.

Approval for one function does not approve the other. Candidate confirmation is not consent to transmit data to a provider and does not prove that a candidate is the correct business.

## 2. Provider comparison

| Candidate | Intended BOF role | Deployment / data boundary | Advantages | Material risks and unresolved items | Preliminary position |
| --- | --- | --- | --- | --- | --- |
| SearXNG | Search and candidate discovery only | Prefer a Swayphics-controlled private instance. Search queries are forwarded to configured upstream search engines; the instance operator controls configuration and logging. | Open-source metasearch; can avoid a single commercial search API; private instance gives Swayphics control over instance logs and access. | Upstream engines still receive query traffic. Need engine allowlist, query minimisation, instance hosting region, access controls, logging policy, abuse/rate controls, terms/licensing review and operational ownership. A public third-party instance is not an acceptable default because its operator may log or aggregate queries. | **Best candidate to investigate for a later, tightly scoped discovery pilot**, conditional on secure hosting and upstream review. Not approved. |
| Crawl4AI | Retrieval and extraction of one visitor-approved public page at a time | Self-hosted deployment offers greater control over request logs and page content, but Swayphics then owns the crawler host, browser runtime, network boundary and patching. A hosted API would add a separate processor and transfer assessment. | Open-source; purpose-built for extracting page content; self-hosting can keep page content within infrastructure controlled by Swayphics. | High SSRF and browser-isolation risk; pages are untrusted input; must constrain redirects, DNS resolution, destination IPs, ports, protocols, response size, content types, time, concurrency and page count. Authentication, secret handling, logging, retention, patch cadence, resource exhaustion and hosting costs need design. Recent release notes document an SSRF issue involving proxy settings, demonstrating that URL validation alone is insufficient. | **Defer until a hardened retrieval service and infrastructure budget exist.** No direct browser-to-crawler connection. Not approved. |
| TinyFish | Hosted search/retrieval/agent alternative | Hosted third-party service. Its published privacy policy says processing occurs in the US and its teams/service providers may access data in Vietnam, China and other countries. Its Trust Center lists multiple subprocessors, including hosting, storage, AI functionality, proxy/search and scraping providers. | Integrated web search, extraction and agent capabilities; avoids Swayphics operating the crawler infrastructure itself. | Broad processing surface and multi-party supply chain; exact endpoint-level data use, retention/deletion, model/provider routing, region controls, subprocessors, contractual commitments and data-use terms must be confirmed. Public privacy disclosures are not a substitute for a signed data-processing agreement and service-specific review. | **Do not shortlist for live visitor data until vendor answers and contractual safeguards are obtained.** Not approved. |

### Evidence reviewed

- SearXNG explains that a private instance allows the operator to control source code, logging settings and private data, while a public instance requires trust in its operator: [Why use a private instance?](https://docs.searxng.org/own-instance.html).
- SearXNG describes itself as a metasearch engine that aggregates other search engines: [About SearXNG](https://docs.searxng.org/user/about.html).
- Crawl4AI documents self-hosting and configurable crawler limits: [Self-hosting guide](https://docs.crawl4ai.com/core/self-hosting/).
- Crawl4AI's published v0.8.9 security release describes an SSRF issue involving proxy destinations and the need to validate them: [v0.8.9 security release](https://github.com/unclecode/crawl4ai/blob/main/docs/blog/release-v0.8.9.md). This is evidence of a concrete risk class, not proof that the current version is vulnerable.
- Crawl4AI's published package information describes both self-hosted and hosted options: [Crawl4AI on PyPI](https://pypi.org/project/Crawl4AI/0.9.5/).
- TinyFish's privacy policy, effective 16 December 2026, describes international processing and retention terms: [Privacy Policy](https://www.tinyfish.ai/privacy-policy).
- TinyFish publishes a subprocessor list through its Trust Center: [Subprocessors](https://trust.tinyfish.ai/subprocessors) and describes its security resources and controls: [Trust Center](https://trust.tinyfish.ai/).

## 3. Recommended architecture for a future pilot

This is a proposed sequence, not an implementation instruction or approval.

### Phase A — discovery only

- Evaluate a private SearXNG instance under Swayphics control.
- Use a fixed, reviewed list of upstream engines; do not accept arbitrary engine configuration from a visitor.
- Send only the minimum query needed to identify a business and location. Do not send manual evidence notes, private contact details, account data or uploaded files.
- Return candidate names, public URLs, source/engine identifiers and retrieval timestamps with clear provenance.
- Present candidates to the visitor for confirmation. Do not automatically attribute findings to a business.
- Do not crawl result pages during this phase.

### Phase B — one-page retrieval

Only after a separate approval:
- Accept only a candidate URL selected by the visitor.
- Route retrieval through a dedicated server-side service, never directly from the public browser.
- Apply network-layer SSRF protections and egress allowlisting. Resolve and pin destination addresses, reject private/reserved/link-local/multicast/loopback ranges, revalidate every redirect and DNS resolution, restrict ports and protocols, and block access to cloud metadata and internal services.
- Apply strict response byte, page, content-type, timeout, concurrency and per-user rate limits.
- Run the browser/crawler in an isolated, disposable environment with no production credentials, no internal network access and minimal filesystem permissions.
- Treat page content as untrusted data. Do not execute instructions embedded in pages, follow arbitrary links, submit forms, authenticate, or perform actions.
- Extract only fields needed for the report, preserve source URL and timestamp, and label inaccessible or uncertain evidence honestly.

### Phase C — report generation

This is a separate design decision. It requires a defined evidence schema, confidence/provenance rules, hallucination controls, human-readable limitations and a correction process. A crawler output is not automatically verified evidence, and an automated summary must not present an inference as a fact.

## 4. Minimum field-level data-flow proposal

The following is a proposed minimisation baseline, not an approved data contract.

| Field | Discovery provider | Retrieval service | Reason / restriction |
| --- | --- | --- | --- |
| Business name or search phrase | Yes, only if necessary | No, unless required to select the confirmed URL | Public business identifier; still may identify a sole trader. |
| Business town/city/area | Yes, only at coarse granularity | No | Disambiguation; do not send precise visitor location. |
| Visitor IP address / user agent | Inherent connection metadata at the service boundary | Inherent connection metadata at the service boundary | Must be documented, secured and retained only as necessary; do not add to search payload. |
| Candidate public URL | No, unless needed to refine a search | Yes, after visitor selection | Do not fetch unconfirmed candidates. |
| Visitor-entered evidence notes | No | No | Keep local unless a separately approved report workflow requires a defined subset. |
| Visitor identity, email, phone | No | No | Not required for discovery/retrieval. |
| Passwords, payment details, private records | Never | Never | Prohibited input. |
| Report content and account identifiers | No | No | Not part of discovery/retrieval request. |

Before implementation, replace this table with an endpoint-by-endpoint data map naming each recipient, field, purpose, legal basis, region, retention period, deletion mechanism and security control.

## 5. POPIA and cross-border review

The Protection of Personal Information Act (POPIA) regulates personal information and imposes conditions for processing. A business name or public URL is not automatically personal information in every case; however, information relating to an identifiable sole proprietor, individual contact, or identifiable person can be personal information. The actual fields and context determine the assessment.

Section 72 restricts transfers of personal information to third parties in foreign countries unless one of its statutory conditions is met. The exact recipient, destination, onward transfers and applicable safeguards therefore need to be established before selecting a hosted provider or foreign hosting region.

Required work before approval:
- identify whether each field is personal information and define the responsible-party/operator roles;
- document purpose, necessity, proportionality, lawful basis and data-subject notice;
- identify every recipient, subprocessor and country, including onward transfers;
- assess the applicable section 72 transfer condition and put required safeguards in place;
- determine retention, deletion, access/correction and incident-response handling;
- obtain legal review where appropriate.

Primary source: [POPIA, Act 4 of 2013, section 72](https://www.justice.gov.za/legislation/acts/2013-004.pdf).

This section is a scoping checklist, not a legal conclusion that a proposed provider or transfer is compliant.

## 6. Vendor questions that must be answered in writing

### SearXNG hosting and upstream engines
1. Who operates the instance and who has administrative access?
2. Which upstream engines are enabled, and what query fields do they receive?
3. What logs are created at the instance, reverse proxy, host and upstream layers?
4. Where are the host and backups located, and who are the hosting subprocessors?
5. Can logs be disabled or minimised, and can deletion be demonstrated?
6. What controls prevent public abuse, scraping, denial of service and unauthorised access?

### Crawl4AI self-hosted or hosted
1. Which exact version and deployment mode will be used?
2. What network egress proxy/firewall prevents private, reserved and metadata destinations?
3. How are DNS rebinding, redirects, alternate IP encodings, proxy configuration and browser subrequests controlled?
4. What authentication, request limits, isolation and patch SLAs are provided?
5. If hosted, what data is logged, retained, used for service improvement or passed to subprocessors?
6. What are the data regions, deletion guarantees, backup lifecycle and incident-notification terms?

### TinyFish
1. Which exact product endpoints and models/processors would handle BOF queries and page content?
2. Can Swayphics select and contractually restrict processing regions?
3. Which subprocessors receive query text, URLs, page content, extracted output and telemetry?
4. Are customer inputs used for model training, product improvement, evaluation or human review? Can each use be disabled contractually?
5. What are request, result, log, cache, backup and account retention periods?
6. What deletion evidence, breach notification timelines, security attestations and data-processing terms are available?
7. Can the service guarantee that it will not log in, submit forms, purchase, message, or otherwise act on websites?

## 7. Approval gates and decision record

| Gate | Required evidence | Status |
| --- | --- | --- |
| Provider selection | Named provider, exact service/plan/version and owner approval | NOT STARTED |
| Data-flow approval | Endpoint-level field and recipient map | NOT STARTED |
| POPIA assessment | Documented lawful basis, notices, operator terms and section 72 analysis where relevant | NOT STARTED |
| Hosting and geography | Confirmed regions, subprocessors, backups and access locations | NOT STARTED |
| Retention/deletion | Approved schedule and verifiable deletion process | NOT STARTED |
| Security architecture | SSRF/egress design, isolation, authentication, rate limits and secrets model | NOT STARTED |
| Independent review | Security review and legal/privacy review appropriate to the design | NOT STARTED |
| Test evidence | Synthetic tests, adversarial SSRF cases, abuse limits, monitoring and rollback | NOT STARTED |
| Release approval | Explicit approval for provider, purpose, fields, recipients and environment | NOT STARTED |

**Decision:** keep the current immutable provider guard disabled. No credentials, adapters, external calls, crawler service, public provider instance or data transmission are authorised by this dossier.

## 8. Next implementation boundary

The next safe engineering task after this assessment is a synthetic-only architecture prototype: define provider-neutral interfaces and test fixtures without network access, credentials, live visitor data or provider adapters. This can validate candidate/evidence schemas and error states while preserving the current local-only release. It must not be mistaken for provider approval or production retrieval readiness.
