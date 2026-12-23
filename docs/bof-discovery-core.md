# BOF local discovery core

**Status:** Implemented as an isolated, local-only domain layer on the BOF feature branch. It is not connected to a discovery provider, public-page retriever, database, queue or report generator.

## Scope

The core provides bounded intake validation, candidate normalisation with explicit provenance, request-scoped candidate presentation and explicit confirm/reject decisions. Candidate retrieval remains `not_attempted`; this module does not search for or fetch any URL.

The module is usable from the browser and Node tests. It has no DOM, network, browser-storage or persistence side effects. It does not change the existing public preview page.

## Safety boundary

- URL parsing here checks syntax, HTTP(S) scheme and embedded credentials only. It is **not** SSRF protection and does not make a URL safe to fetch.
- No DNS lookup, connection, redirect, crawler, search provider, external API or Supabase operation is performed.
- A candidate must carry a request ID and recognised source class/provider. Confirmation only accepts a candidate from the same request.
- Confirmation means the visitor selected the candidate for this report; it does not prove ownership, domain control or authority to represent the business.
- This local core does not persist the request, candidates or confirmation. The request ID is a scope label, not an authentication token.
- The provider-processing approval guard remains disabled. No real respondent data is sent to an external recipient.

## Automated coverage

The dedicated GitHub Actions workflow checks JavaScript syntax and tests intake bounds, URL scheme handling, provenance, candidate limits, request scoping, confirm/reject states and the absence of network/storage/DOM side effects.

These tests do not establish provider compliance, network-level SSRF protection, POPIA compliance or production readiness.
