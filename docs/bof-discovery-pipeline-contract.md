# BOF provider-neutral discovery pipeline contract

**Status:** Proposed interface contract for review. No provider is selected or authorised.  
**Execution status:** Specification only; no network adapter, crawler, storage, queue or production function is implemented by this document.

## Purpose

Define the boundary between business discovery, identity confirmation, public-source retrieval and report synthesis before any provider-specific implementation is considered. The contract is designed to keep provider choices replaceable and to make unsafe or unsupported processing fail closed.

## Request lifecycle

A future request should follow this order:

1. `validateIntake(input)` — validate a business name or public URL and location; reject unsupported schemes and malformed input. This is input hygiene, not SSRF protection.
2. `discoverCandidates(request, adapter)` — request candidate metadata through an approved adapter. Adapter execution is forbidden while the provider-processing approval gate is false.
3. `normaliseCandidate(raw, provenance)` — produce a bounded common candidate record; preserve source provenance and treat every returned field and URL as untrusted.
4. `presentCandidates(candidates)` — show useful identity signals and limitations to the visitor.
5. `confirmIdentity(candidateId, visitorDecision)` — record an explicit request-scoped confirmation or rejection. No public-source retrieval or attribution occurs before confirmation.
6. `retrievePublicSource(confirmedCandidate, retrievalPolicy)` — fetch only permitted public resources through an isolated, network-restricted retrieval service.
7. `extractEvidence(retrievalResult, identityConfirmation)` — create minimal evidence records tied to the confirmed identity and exact source.
8. `synthesiseFindings(evidence, coverage)` — produce claims only when evidence supports them; label inferences and preserve uncertainty.
9. `buildReport(findings, coverage, limitations)` — explain strengths, opportunities, practical next steps and relevant Swayphics services without implying unvalidated scoring.

The pipeline must stop when identity is not confirmed, a required approval is absent, or a safety check fails. It must not silently fall back to a different provider or to unreviewed browser automation.

## Adapter boundary

A discovery adapter is a future server-side component. Its conceptual input is a validated request containing a business name, location and a request-scoped identifier. Its output is a bounded list of candidate records plus provider and coverage metadata.

The adapter contract must:

- Declare a stable provider identifier and version/configuration reference.
- Declare every upstream recipient and the exact fields sent to each recipient.
- Return candidate URLs and provenance, not unsupported assertions that a candidate is the business.
- Apply result-count, response-byte, time and concurrency limits.
- Return typed failure states rather than throwing raw provider responses into the report layer.
- Never receive secrets or privileged credentials belonging to another service.
- Be disabled unless the owner-approved processing configuration explicitly permits that exact provider, purpose, data flow and environment.

No generic `fetch(url)` helper should be exposed to a discovery adapter. Search-result URLs must pass through the separate retrieval policy before any connection is attempted.

## Typed outcome model

Every stage should return a discriminated outcome rather than treating all failures as an empty result:

| Outcome | Meaning | Report treatment |
| --- | --- | --- |
| `success` | Stage completed with validated output | Use only the validated output. |
| `no_candidates` | Search completed but returned no candidates | Say no candidates were returned by the attempted source; do not claim no online presence exists. |
| `not_attempted` | Stage was not run, including because approval or confirmation is absent | Disclose that the source was not checked. |
| `blocked` | Provider, site, policy or network refused access | Disclose the block; make no negative inference. |
| `timeout` | Stage exceeded its deadline | Disclose timeout; make no negative inference. |
| `unsupported` | Source type or content could not be processed | Disclose unsupported coverage. |
| `invalid_input` | Input failed validation | Request corrected input; do not call a provider. |
| `safety_rejected` | URL, DNS answer, redirect, content or execution policy failed | Stop that retrieval; do not retry through a less restrictive path. |
| `provider_error` | Approved adapter failed unexpectedly | Return a safe generic message and correlation ID; do not expose secrets or raw provider output. |

An empty candidate list is not interchangeable with a timeout, block, provider error or stage that was never attempted.

## Identity confirmation invariants

- Candidate IDs are scoped to one request and are not provider IDs.
- Confirmation must reference a candidate returned in that same request.
- A rejected or unavailable candidate cannot be confirmed.
- Changing the business name, location or candidate set invalidates prior confirmation.
- Confirmation records the visitor's selection and timestamp; it does not prove legal ownership, domain control or authority to represent the business.
- Every public-source evidence record must reference the active confirmation record.
- If no candidate is confirmed, stop public-source attribution and offer manual public-link submission as a separate, clearly labelled path.

## Retrieval safety invariants

The retrieval service must independently enforce URL, DNS, connection and redirect controls. Validation in the browser or adapter is insufficient.

- Permit only explicitly supported public web schemes and ports.
- Resolve hostnames at connection time and reject loopback, private, link-local, multicast, reserved and metadata destinations for IPv4 and IPv6.
- Defend against DNS rebinding and validation-to-connection races by binding policy checks to the actual connection destination.
- Re-check every redirect and prohibit redirects to blocked address ranges, unsupported schemes or unapproved ports.
- Enforce network egress restrictions outside the application process.
- Bound response bytes, decompressed bytes, redirects, page count, CPU, memory, concurrency and wall-clock time.
- Do not execute downloaded scripts, accept caller-supplied browser hooks, forward cookies or credentials, or expose internal service headers.
- Respect access controls, robots directives, terms, rate limits and platform restrictions. Do not attempt login, CAPTCHA, paywall or private-content bypass.
- A safety rejection is terminal for that URL. Do not retry through a weaker network path.

## Data minimisation and retention

The default design is request-scoped transient processing. It must not persist intake values, candidate history, source HTML, screenshots, browser profiles or evidence excerpts by default.

Before any persistence is proposed, the design must identify the exact fields, purpose, recipients, access controls, retention period, deletion process, legal basis/consent and POPIA implications. Logs should use request correlation IDs and bounded operational metadata, not raw submitted identifiers or page bodies.

## Report integrity

- Each claim must link to one or more evidence IDs or be explicitly marked self-reported.
- `OBSERVED` requires an accessible, identity-matched source and a recorded retrieval timestamp.
- `INFERRED` requires supporting evidence IDs and a plain-language rationale.
- `UNVERIFIED` describes an unresolved question or coverage limitation, never a presumed deficiency.
- `SELF-REPORTED` must remain distinct from independently observed information.
- Coverage must count attempted, inspected, blocked, timed-out, unsupported and not-attempted sources separately.
- No score, benchmark, testimonial, outcome estimate or ranking may be presented as validated until its methodology and evidence have been independently tested and documented.

## Test strategy before implementation

Use synthetic inputs and reserved destinations only. Tests must cover:

- Approval gate false: adapter is not invoked and no outbound request occurs.
- Unconfirmed or rejected candidate: retrieval and evidence attribution are refused.
- Changed intake: previous confirmation is invalidated.
- Candidate URL and redirect to private, loopback, link-local or metadata addresses: rejected at network enforcement.
- DNS answer changes between validation and connection: connection is blocked.
- Oversized, compressed, redirected, slow and malformed responses: bounded and safely terminated.
- Blocked, timeout, unsupported, not-found and not-attempted states: remain distinct in report coverage.
- Every observed claim: requires an accessible source and active identity confirmation.
- No storage configured: no respondent or source content is persisted.
- Logs and errors: contain no tokens, secrets, raw request bodies or unnecessary personal data.

A passing unit test suite does not prove network-level SSRF protection, provider compliance, POPIA compliance or production readiness. Those require isolated integration tests, configuration review and explicit approval.

## Approval boundary

This contract does not authorise implementation of external processing. The historical provider-processing guard remains disabled. Provider selection, recipients, data flow, retention, hosting location, security controls and legal/privacy review must be approved before an adapter or retrieval service is enabled.
