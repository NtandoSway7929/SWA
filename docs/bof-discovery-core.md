# BOF local discovery core

**Status:** The local discovery core is connected to the public intake and a browser-based, visitor-supplied candidate review interface. Automated candidate discovery, public-source retrieval, persistence and report generation remain disabled and unimplemented.

## Scope

The core provides bounded intake validation, candidate normalisation with explicit provenance, request-scoped candidate presentation and explicit confirm/reject decisions. The public page uses those functions to let a visitor add a public business page they already know, review the supplied candidate and select or reject it.

The candidate review is deliberately manual. The page does not search for candidates, fetch or inspect supplied URLs, contact a provider, store information, or send it to a server. Candidate URLs are syntax/scheme-checked only; they are not verified as reachable, authentic, safe to fetch or associated with the named business.

## Browser flow

1. Validate the business name or public URL and location locally.
2. Open a request-scoped candidate review panel.
3. Let the visitor add a candidate business name and public HTTP(S) URL.
4. Normalise the candidate with user_supplied provenance and show its supplied URL.
5. Record the visitor's explicit confirm/reject decision in page memory only.
6. After confirmation, optionally record visitor-entered evidence notes with a public source URL, classification and context. Notes remain in page memory only and are explicitly labelled not independently verified.\n7. Clear all local state when the visitor selects Clear or leaves the page.

A confirmation means only that the visitor selected the candidate for a possible next stage. It does not prove ownership, domain control, business existence or independent identity. The core rejects repeat decisions for the same request/candidate, and adding a candidate clears earlier decisions because the candidate set has changed. A candidate's retrieval status remains not_attempted.

## Safety boundary

- URL parsing checks syntax, HTTP(S) scheme and embedded credentials only. It is **not** SSRF protection and does not make a URL safe to fetch.
- No DNS lookup, connection, redirect, crawler, search provider, external API or Supabase operation is performed.
- Candidate provenance is user_supplied / visitor-submitted; the interface does not represent manually supplied candidates as search results.
- Candidate decisions are scoped to the current in-memory request. The core rejects a second decision for the same request/candidate; adding a candidate invalidates all prior decisions. The request ID is a scope label, not an authentication token.
- Manual evidence notes are visitor-entered notes only; a visitor's claim of personal observation is not upgraded to system-level OBSERVED evidence.\n- Notes are cleared on manual Clear, candidate/review reset and page exit.\n- No browser storage, backend persistence, queue, analytics event or report record is created.
- The provider-processing approval guard remains disabled. No real respondent data is sent to an external recipient.

## Automated coverage

The BOF intake suite checks script load order, bounded intake validation, safe text rendering, manual candidate provenance, request scoping, confirm/reject interaction contracts, disclosure language and the absence of network/storage side effects. Core tests cover candidate normalisation, candidate presentation, request scoping and identity decisions.

These tests do not establish provider compliance, network-level SSRF protection, POPIA compliance, URL safety, business identity or production readiness.
