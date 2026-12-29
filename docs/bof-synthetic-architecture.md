# BOF synthetic architecture contracts

**Status:** Synthetic-only contract prototype. Not connected to the public BOF page.  
**Provider execution:** Disabled.  
**Data:** Fictional test records only.

## Objective

Define stable hand-off contracts for the discovery-led BOF workflow without introducing a network client, storage, account system, provider adapter or crawler. The validators are pure functions exercised by Node.js tests only.

## Component boundaries

Visitor input (browser-local)
  -> Discovery request contract
  -> Candidate discovery interface (not implemented)
  -> Candidate records + source provenance
  -> Explicit visitor confirmation or rejection
  -> Manual evidence notes (existing local-only capability)
  -> Evidence-linked report contract

The prototype validates data boundaries only. The candidate discovery interface and report generator remain unimplemented. The module is not imported by the BOF page and makes no external calls.

## Contracts and limits

| Contract | Purpose | Enforced boundary |
| --- | --- | --- |
| Discovery request | Describe the business to look for | Business identifier and coarse location only; unknown fields are rejected. |
| Candidate | Represent a possible matching business | Request scope, source provenance, status and bounded display fields; synthetic fixture provenance only. |
| Candidate collection | Bound one discovery result set | At most 20 candidates per request; candidate IDs must be unique. |
| Confirmation | Record the visitor's identity decision | Explicit confirm or reject; retrieval must remain not_attempted for both decisions. |
| Evidence | Record a visitor-supplied claim | Must refer to a valid, confirmed candidate and remain not independently verified. |
| Report | Link report claims to evidence | At least 1 and at most 40 claims; each claim must cite 1–10 unique, valid evidence IDs and a confidence label. Reports also require at least one valid evidence record. |

Additional limits: 8 supporting signals per candidate and 50 evidence items per report.

## URL handling boundary

The URL validator checks only HTTP(S) syntax and rejects embedded credentials. It does **not** resolve DNS, classify IP addresses, verify public routability, follow redirects or prevent SSRF. These contracts are data-shape checks, not network security controls. Any future retrieval adapter must independently enforce destination and redirect safety before making requests.

## What this prototype does

- Validates request, candidate, collection, confirmation, evidence and report structures.
- Rejects unknown request, candidate, signal, evidence and report properties.
- Rejects unnecessary personal/sensitive request fields through a strict request-field allowlist.
- Requires candidate provenance to be synthetic.
- Requires explicit human confirmation before evidence or reports can be associated with a candidate.
- Prevents confirmation from queuing or performing retrieval.
- Requires report claims to cite known, valid evidence records.
- Keeps provider execution explicitly false.

## What it does not do

- It does not search the web, fetch pages, crawl, run a browser, call an LLM or contact a provider.
- It does not persist or transmit data, authenticate visitors or create accounts.
- It does not independently verify business identity, visitor notes or source claims.
- It does not establish POPIA compliance or approve provider activation.

## Validation

Run locally or in CI:

```bash
node --check business-opportunity-finder/bof-contracts.js
node --test scripts/bof-synthetic-contracts.test.cjs
```

Passing these tests establishes only that the synthetic data contracts and their rejection rules behave as expected. It is not a security assessment or approval to activate providers.
