# BOF provider processing approval contract

**Status:** Not approved. Provider execution is deliberately disabled.  
**Scope:** Readiness and governance contract only. This document does not select a provider or authorise external processing.

## 1. Two separate decisions

BOF must treat these as independent decisions:

1. **Business identity confirmation:** the visitor selects which candidate appears to be the intended business. This is a request-scoped attribution decision only; it does not prove ownership, domain control or authority to represent the business.
2. **Provider-processing approval:** Swayphics explicitly approves a defined processing operation after reviewing its recipients, fields, purpose, hosting, retention, safeguards and legal/privacy implications.

Confirming a candidate must never imply permission to transmit the business identifier, location, candidate URLs or any other respondent data to a search provider or crawler.

## 2. Current enforcement

The runtime module `business-opportunity-finder/bof-provider-approval.js` is fail-closed:

- Provider execution is a hard-coded immutable `false`.
- Readiness always returns `not_approved`.
- Runtime-supplied flags or approval-shaped objects cannot turn processing on.
- The module has no provider adapter, URL fetcher, network client or persistence API.
- This is an application-level readiness guard, not a network firewall. It does not make an independently added fetch path safe.

A future provider integration must be a separately reviewed change. It must not simply set a browser-visible flag or trust a request-body field such as `approved: true`.

## 3. Approval record required before a future integration

Before any provider is enabled, the review package must identify and approve all of the following:

| Field | Required content |
| --- | --- |
| Approval owner | Named Swayphics decision-maker and approval date |
| Purpose | Exact discovery or retrieval purpose; no secondary use |
| Environment | Explicitly approved environment; development and production are separate |
| Provider | Exact provider, version/configuration and hosting operator |
| Recipients | Every direct provider, upstream search engine, subprocessor and onward recipient |
| Data fields | Exact request fields sent to each recipient, including query terms, URLs, location and metadata |
| Exclusions | No credentials, cookies, private account data, special-category personal data or unnecessary visitor details |
| Geography | Hosting and processing regions, cross-border transfers and relevant POPIA assessment |
| Retention | Field-by-field retention period, deletion trigger, backup/log handling and proof of deletion |
| Security | Authentication, secret storage, access control, egress restrictions, rate limits, isolation and incident handling |
| Provider terms | Applicable terms, licence, acceptable-use, robots and copyright constraints |
| User notice | Accurate privacy notice and consent/other lawful-basis assessment for the actual flow |
| Revocation | How approval is withdrawn and processing is disabled, including in-flight work |
| Verification | Synthetic test evidence, security review, operational owner and rollback plan |

Approval must be specific to the named provider, purpose, data fields, recipients, geography and environment. A generic checkbox, candidate confirmation, verbal assumption or approval for one provider does not approve another.

## 4. Minimum data-flow review

The review must map the complete flow, not just the first API call:

1. Browser intake and candidate selection.
2. Swayphics server or worker receiving the request.
3. Search provider and every upstream engine receiving query terms.
4. Candidate URL handling and any retrieval/crawling service.
5. Logs, telemetry, error reporting, caches and support access.
6. Evidence extraction, report generation, delivery and deletion.

For each hop, record the fields disclosed, purpose, location, retention, access and onward sharing. Do not assume self-hosting makes upstream search queries private.

## 5. Preconditions for implementation

Before a live adapter is proposed:

- Select a provider only after a documented comparison of necessity, data exposure, terms, licence, security and cost.
- Confirm whether a narrower provider or manual-link workflow can achieve the product goal with less data exposure.
- Define server-side egress and SSRF controls independently of browser URL validation.
- Ensure provider credentials never reach browser code, user-visible errors or logs.
- Define bounded timeouts, result counts, response sizes, retries and typed failure states.
- Use synthetic test identities and reserved example domains only.
- Verify that no data is retained outside the approved schedule.
- Review the actual privacy policy and user notice against the selected flow before launch.

## 6. Explicitly out of scope

This milestone does not:

- connect SearXNG, Crawl4AI, TinyFish or another provider;
- issue a search query or fetch a submitted/candidate URL;
- transmit business names, locations, candidate records or user answers;
- store intake, candidate, source-page or report data;
- create provider credentials or production secrets;
- change Supabase, Cloudflare, DNS, billing or deployment configuration;
- certify POPIA compliance or replace legal advice.

## 7. Required tests

The automated tests must prove that the current module stays disabled even when supplied with approval-shaped runtime input, exposes no execution/fetch/persistence function, and returns no submitted business data. These tests verify the application module only; they do not prove network isolation or the security of future infrastructure.
