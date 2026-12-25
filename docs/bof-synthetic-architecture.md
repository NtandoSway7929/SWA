# BOF synthetic architecture prototype

**Status:** Synthetic-only contract prototype. Not connected to the public BOF page.  
**Provider execution:** Disabled.  
**Data:** Fictional test records only.

## Objective

Define stable hand-off contracts for the original discovery-led BOF workflow without introducing a network client, storage, account system, provider adapter or crawler. The contracts are pure validators and are exercised only by Node.js tests.

## Component boundaries

Visitor input (browser-local)
  -> Discovery request contract
  -> Candidate discovery interface (NOT IMPLEMENTED)
  -> Candidate records + source provenance
  -> Visitor identity confirmation
  -> Manual evidence notes (existing local-only capability)
  -> Evidence-linked report contract (NOT IMPLEMENTED)

The prototype validates the data boundaries only. The candidate discovery interface and report generator are intentionally not implemented. No component calls another service.

## Contracts

| Contract | Purpose | Required boundary |
| --- | --- | --- |
| Discovery request | Describe the business to look for | Business identifier and coarse location only; excludes contact details, visitor identifiers, IP addresses, precise location, credentials, payment data and evidence notes. |
| Candidate | Represent a possible matching business | Must include request scope, candidate ID, display name, location label, public HTTP(S) source URL, source class and provenance. Prototype accepts synthetic_fixture only. |
| Confirmation | Record a visitor's identity decision | Explicit confirm or reject; confirmation does not queue or perform retrieval. |
| Evidence | Record a claim and source supplied by visitor | Must be linked to a confirmed candidate and labelled visitor_entered / not_independently_verified. |
| Report | Link report claims to evidence | Every claim must cite known evidence IDs and carry a confidence label. Prototype requires synthetic_only and provider_execution: false. |

## Files

- business-opportunity-finder/bof-contracts.js: pure contract validators. Not imported by the BOF page.
- scripts/fixtures/bof-synthetic-contracts.json: fictional example request, candidate, confirmation, evidence and report.
- scripts/bof-synthetic-contracts.test.cjs: negative and positive contract tests.

## What this prototype does

- Validates request, candidate, confirmation, evidence and report structures.
- Rejects unexpected personal/sensitive fields in a discovery request.
- Rejects non-HTTP(S) and credential-bearing source URLs at the syntax-validation layer.
- Requires candidate provenance to be synthetic.
- Requires explicit human confirmation before evidence can be associated with a candidate.
- Prevents the prototype contract from representing retrieval as started or complete.
- Requires report claims to cite evidence IDs and labels evidence as unverified.
- Keeps provider execution explicitly false.

## What it does not do

- It does not prove that a URL resolves to a public IP address or prevent SSRF. URL syntax checks are not network security controls.
- It does not search the web, fetch pages, crawl, run a browser, call an LLM or contact a provider.
- It does not persist data, transmit data, authenticate visitors or create accounts.
- It does not independently verify business identity, visitor notes or source claims.
- It does not generate a real business report or establish POPIA compliance.

## Validation

Run locally or in CI:

```bash
node --check business-opportunity-finder/bof-contracts.js
node --test scripts/bof-synthetic-contracts.test.cjs
```

Passing these tests establishes only that the example contracts and their rejection rules behave as expected. It is not a security assessment or approval to activate providers.

## Next decision gate

Before any real discovery integration, decide and approve:
1. The exact minimum discovery query fields and the search provider.
2. The operator, hosting region, upstream engines and logging/retention settings.
3. The responsible-party/operator roles, notices and lawful basis.
4. The security architecture and review required before any retrieval.
5. A separate, explicit approval for each provider and processing purpose.
