# BOF privacy and security gate register

**Review date:** 25 December 2026  
**Release scope:** Current browser-only BOF prototype on the Swayphics GitHub Pages site.  
**Decision:** The local prototype may remain available. External discovery and retrieval processing remain **not approved and disabled**.

This register separates controls verified in the current implementation from decisions and infrastructure controls that cannot be completed until a specific external processing design is proposed.

## 1. Current release data-flow statement

The current BOF page accepts a business identifier, location, visitor-supplied candidate URL, identity decision and optional visitor-entered evidence notes. The BOF application keeps these values in page memory. It does not submit them to a Swayphics backend, Supabase, analytics, search provider, crawler or external API. It does not automatically search for a business, fetch a candidate URL, persist a report or create a server-side record.

The page loads its own site assets and Google Fonts. Google Fonts may receive ordinary browser connection metadata for font requests. If a visitor deliberately opens a supplied source link, the browser connects directly to that third-party website, which processes the visit under its own terms. The BOF form values are not included in those asset or source-link requests by BOF code.

## 2. Technical gate results

| Gate | Current status | Evidence / boundary |
| --- | --- | --- |
| Local intake only | PASS | Intake validation is local in the browser. |
| No provider execution | PASS | Provider guard has an immutable `false` execution constant and returns `not_approved`. |
| No BOF outbound data submission | PASS for current BOF scripts | Automated source-level regression checks prohibit fetch/XHR/beacon/WebSocket/EventSource and browser storage APIs in the BOF application scripts. This is not a network firewall. |
| No BOF persistence | PASS for current BOF scripts | No local/session storage, IndexedDB or cookie writes are used by the BOF application. State is page-memory only. |
| Candidate identity boundary | PASS | Candidate confirmation is visitor selection only; it does not establish ownership or independently verified identity. |
| Evidence provenance | PASS | Manual notes are labelled visitor-entered and not independently verified. |
| Safe rendering | PASS | User-entered values are rendered as text, not HTML. |
| External-link isolation | PASS | Visitor-opened source links use a new browsing context with `noopener noreferrer`. |
| Privacy notice | PASS after this change | Public notice describes the current local-only BOF flow and discloses Google Fonts and visitor-opened external links. |
| Provider dependency / secrets | PASS for current scope | No BOF provider adapter or provider credential is configured. |
| Network-level SSRF protection | NOT APPLICABLE YET / REQUIRED BEFORE RETRIEVAL | BOF does not fetch URLs. Browser URL syntax validation is not SSRF protection. A future retrieval service must enforce DNS, redirect, destination and egress controls outside the browser. |
| Provider and subprocessor due diligence | BLOCKED | No provider has been selected or approved. |
| POPIA lawful-basis and cross-border assessment for provider processing | BLOCKED | Cannot be finalised without the actual data flow, recipients and processing locations. |
| Provider-specific retention and deletion | BLOCKED | No external provider flow or persistence design has been approved. |
| Production egress isolation and SSRF integration tests | BLOCKED / NOT IMPLEMENTED | No retrieval service exists. These controls must be implemented and independently tested before retrieval is enabled. |
| Independent security / legal review | OUTSTANDING | Automated tests do not constitute penetration testing, legal advice or a POPIA compliance certification. |

## 3. Mandatory approval package before external processing

A future proposal must name and document:

1. The Swayphics approval owner, approval date and approved environment.
2. The precise purpose and necessity of each processing operation.
3. The selected provider, version/configuration, hosting operator and every upstream recipient or subprocessor.
4. The exact fields sent to each recipient, including query terms, business name, location, URLs, identifiers and metadata.
5. Processing and storage locations, cross-border transfer mechanism and POPIA assessment.
6. A field-level retention schedule covering requests, candidates, source content, evidence, reports, logs, caches, backups and deletion evidence.
7. Provider terms, licences, acceptable-use rules, robots handling, copyright constraints and rate limits.
8. User-facing notice, consent or other lawful-basis assessment, data-subject request handling and incident response.
9. Server-side secret management, least privilege, authentication, rate limits, bounded responses and isolated egress.
10. Synthetic end-to-end tests, independent security review, rollback and a verified kill switch.

Approval must be specific to the provider, purpose, data fields, recipients and environment. Candidate confirmation, a browser flag, an approval-shaped request object or approval for another provider is not authorisation.

## 4. Release rule

The provider execution guard must remain disabled until the approval package is complete and a separately reviewed implementation passes the required tests. Do not add a generic URL fetcher, browser automation, external search call or provider adapter as a shortcut. Do not claim POPIA compliance based only on this register or the automated tests.

**Current release conclusion:** BOF is a transparent local prototype, not an automated discovery service or independently verified business report.
