# BOF synthetic pipeline prototype

**Status:** Local test harness only; not connected to the public BOF page.  
**Purpose:** Exercise the pipeline's data contracts and fail-closed behaviour without live business data or external services.

## What is implemented

`business-opportunity-finder/bof-synthetic-pipeline.js` provides pure in-memory operations for:

1. Creating an explicitly marked synthetic session.
2. Adding synthetic candidate records with reserved example-domain URLs.
3. Recording an explicit candidate confirmation or rejection.
4. Attaching evidence records to the active confirmation.
5. Enforcing evidence classifications and inference support references.
6. Counting distinct source-coverage outcomes.
7. Producing a synthetic report with evidence references and explicit limitations.

The module accepts only fixtures marked `fixture: true`, request IDs prefixed with `synthetic-`, and URLs on `example.com`, `example.org` or `example.net`. It does not fetch those URLs.

## Invariants tested

- Real-world session identifiers and unmarked records are rejected.
- Candidate confirmation is single-use and request-scoped.
- Evidence cannot be attributed before confirmation or to a different candidate.
- `OBSERVED` requires an explicitly successful synthetic retrieval fixture; even then, the output marks the evidence as not independently verified.
- `INFERRED` requires supporting evidence IDs, and missing references block report generation.
- `SELF-REPORTED` and `UNVERIFIED` remain distinct classifications.
- Coverage states such as `blocked`, `timeout`, `not_attempted` and `no_candidates` remain distinct.
- The report contains no score or benchmark.
- Provider and retrieval execution remain disabled.

## What this does not do

- It is not loaded by `business-opportunity-finder/index.html`.
- It does not implement a search adapter, crawler, URL fetcher, browser automation, API, queue, database or storage.
- It does not test network-level SSRF controls, DNS rebinding defences, egress restrictions or provider security.
- It does not verify a real business, its ownership, a real public page or any report claim.
- It does not constitute POPIA or legal approval.

## Validation

Run locally with:

```sh
node --check business-opportunity-finder/bof-synthetic-pipeline.js
node --test scripts/bof-synthetic-pipeline.test.cjs
```

The same checks are included in the website validation workflow. A passing synthetic test suite validates only these in-memory contracts; it does not authorise external processing.
