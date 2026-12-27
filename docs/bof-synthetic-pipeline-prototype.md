# BOF synthetic pipeline and report-generation prototype

**Status:** Local test harness only; not connected to the public BOF page.  
**Purpose:** Exercise discovery-to-report data contracts and fail-closed behaviour without live business data or external services.

## What is implemented

The prototype consists of two pure in-memory modules:

- \`business-opportunity-finder/bof-synthetic-pipeline.js\` manages synthetic sessions, candidate confirmation, evidence records and source-coverage states.
- \`business-opportunity-finder/bof-report-generator.js\` transforms those records into structured findings, category summaries, qualitative confidence explanations and practical validation recommendations.

The pipeline accepts only fixtures marked \`fixture: true\`, request IDs prefixed with \`synthetic-\`, and URLs on \`example.com\`, \`example.org\` or \`example.net\`. It does not fetch those URLs.

## Report model

Evidence classification and business assessment are separate fields:

| Field | Purpose |
| --- | --- |
| \`classification\` | Preserves whether an evidence record is \`OBSERVED\`, \`SELF-REPORTED\`, \`INFERRED\` or \`UNVERIFIED\`. |
| \`category\` | Assigns the record to discoverability, conversion, trust and credibility, customer experience, accessibility, operations, or revenue and partnerships. |
| \`assessment\` | States whether the item is an opportunity signal, strength signal, context, or requires validation. |
| \`finding_id\` | Groups related records without merging or overwriting their individual classifications. |
| \`supporting_evidence_ids\` | Makes the source trail for an inference explicit and machine-checkable. |

The generator does not use language inference to decide a category from free text. An annotation must be supplied and validated. Evidence without annotations remains visible as unclassified evidence and receives no category-specific recommendation.

## Confidence explanations

Confidence is qualitative, not a percentage or score:

- \`provisional\`: represented by a successful synthetic retrieval fixture, but not independently verified.
- \`limited\`: self-reported or inferred material without independent corroboration.
- \`insufficient\`: unverified material that must not be used as a factual basis.
- \`mixed\`: a finding contains more than one evidence type or unresolved unverified material.

An inference never becomes an observed fact because its supporting references exist. The report preserves every record's original classification and explains its limitations.

## Recommendations

Opportunity signals and validation-needed findings receive cautious next steps linked to their evidence IDs. Recommendations include practical validation steps, a risk/caveat and measurement guidance. Impact and effort are explicitly \`not_estimated\`; the generator makes no revenue, savings, conversion-uplift or ranking claims.

The categories use general validation playbooks. They do not prove that a corresponding problem or commercial opportunity exists. An unverified opportunity signal is routed to \`validate_first\`, not implementation.

## Safety boundary

- Neither module is loaded by \`business-opportunity-finder/index.html\`.
- No search provider, crawler, network request, browser automation, API, database, queue or persistence is implemented.
- Only synthetic fixtures and reserved example domains are accepted.
- Provider and retrieval execution remain disabled.
- Evidence is marked as not independently verified, including records classified as \`OBSERVED\`.
- This does not test network-level SSRF protection, DNS rebinding defences, egress restrictions or provider security.
- This does not verify a real business, its ownership, a real public page or any report claim.
- This does not constitute POPIA or legal approval.

## Validation

Run locally with:

\`\`\`sh
node --check business-opportunity-finder/bof-synthetic-pipeline.js
node --test scripts/bof-synthetic-pipeline.test.cjs
node --check business-opportunity-finder/bof-report-generator.js
node --test scripts/bof-report-generator.test.cjs
\`\`\`

The same checks are included in website validation CI. Passing tests validate only in-memory synthetic contracts; they do not authorise external processing.
