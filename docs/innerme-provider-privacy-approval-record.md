# InnerMe provider privacy and release approval record

**Review date:** 14 December 2026  
**Scope:** PR #442, isolated InnerMe Test project, and the proposed Cloudflare Workers AI copywriting route  
**Status:** Internal working record. Not a legal opinion, compliance certification, or approval to process personal information.

## 1. Executive decision

**Privacy approval: NOT GRANTED.**  
**Customer-personal-information use: BLOCKED.**  
**Live inference: BLOCKED pending separate billing clearance and explicit test approval.**  
**Production deployment or traffic routing: NOT APPROVED.**

The feature branch adds a Cloudflare Workers AI provider route for eligible standalone copywriting requests. The published Swayphics Privacy Policy and PAIA Manual reviewed on this branch still identify Google Gemini API as the public InnerMe AI provider and do not identify Cloudflare Workers AI. The documents therefore do not yet describe the proposed provider route accurately enough for release.

This is a documentation and governance finding. It does not establish that a POPIA breach has occurred: the route is still a draft feature branch, staging is isolated, and no live inference has been run.

## 2. Evidence reviewed

| Evidence | Observed state | Limitation |
|---|---|---|
| PR #442 | Open, draft, unmerged; feature branch `feat/innerme-serverless-ai-gateway-poc` | Not a production release |
| InnerMe Test Edge Function | Version 54 | Isolated test project only |
| Cloudflare Worker | `innerme-ai-gateway-staging`, version `a8095769-af63-486b-add5-d789e2d254ae` | Staging deployment; no inference run |
| Worker configuration | Native Workers AI binding; Logpush, preview URLs and observability/traces disabled | These settings do not prove that no provider metadata is processed |
| Privacy Policy | Last updated 10 December 2026 | Section 05 names Supabase and Google Gemini API; section 06 says public InnerMe messages are sent to Google Gemini API |
| PAIA Manual | Last updated 1 October 2026 | Sections 05–06 name Google Gemini API as the public InnerMe provider and describe that route only |
| Cloudflare Workers AI data-usage documentation | Standard non-stateful inference is described as not retaining Customer Content after processing and response delivery, subject to exceptions; operational metadata may be retained | Provider documentation is not a customer-specific data-flow or residency confirmation |
| Cloudflare DPA | Version 6.4, effective 3 April 2026 | Whether this account accepted or otherwise agreed to it is unconfirmed |
| Cloudflare subprocessor list | Published list reviewed was dated 1 October 2025 | Too old to establish the current complete processing chain or the actual location for this account/model |
| Cloudflare billing | Account/Worker usage model returned `standard` | Does not establish Workers Free/Paid subscription, remaining Neurons or billing clearance |

## 3. Material disclosure discrepancy

The feature branch routes qualifying copywriting requests through the Swayphics backend to the Cloudflare Worker and then to the Workers AI model `@cf/google/gemma-4-26b-a4b-it`. The published Privacy Policy and PAIA Manual currently describe Google Gemini API as the public InnerMe provider.

Before any release that enables this route for visitors, the responsible owner must decide and document whether the public-facing disclosures need to identify:

- Cloudflare as an additional service provider and the Workers AI service;
- the categories of prompt/conversation information transmitted through the Swayphics backend to Cloudflare and the model service;
- relevant processing purposes, recipients, retention distinctions and operational metadata;
- any applicable international processing or onward-transfer arrangements; and
- the applicable privacy notice and user-facing caution before a visitor submits chat content.

Do not publish guessed data-centre locations, subprocessors, retention promises or claims that prompts are never processed or retained. Confirm those facts first.

## 4. Data-flow questions that remain open

The technical path should be documented end-to-end, including:

1. Browser/session: exact fields sent by the browser and whether conversation history is included.
2. Swayphics Supabase Edge Function: request fields, authentication, authorization, screening, telemetry and any persistence.
3. Cloudflare Worker: request fields forwarded to Workers AI, headers/metadata, error handling and any logging.
4. Workers AI/model serving: current provider/subprocessor chain, processing locations, operational metadata and applicable model terms.
5. Response path: where generated output is held, whether it enters browser state, analytics, enquiry handoff or any database record.
6. Fallback path: conditions under which Gemini is called and whether the same prompt/context is then sent to another provider.

The route's pattern-based screening is not a complete personal-information or sensitive-information detector. Passing the screening check is not proof that a prompt contains no personal information.

## 5. POPIA and contractual approval checklist

The following are release gates, not assertions that every item is necessarily required in identical form for every processing arrangement. The responsible party/operator roles and actual transfer path must be assessed on the facts.

| Gate | Required evidence | Status |
|---|---|---|
| Role allocation | Written determination of Swayphics' role and each provider's role for this processing | OPEN |
| Processing purpose and lawful basis | Documented purpose, necessity, proportionality and applicable lawful basis | OPEN |
| Operator safeguards | Applicable written operator terms and security obligations, including POPIA section 21 where relevant | UNCONFIRMED |
| Security safeguards | Documented technical/organisational controls and incident-notification path | PARTIAL; contractual review open |
| Cross-border transfer | Actual recipient countries, onward transfers and documented section 72 condition(s), where applicable | OPEN |
| DPA acceptance | Evidence of the Cloudflare agreement/DPA applying to this account | UNCONFIRMED |
| Subprocessors | Current authoritative list and confirmation of which subprocessors serve this product/model | OPEN |
| Data location | Provider-confirmed processing/storage locations relevant to this account and model | OPEN |
| Transparency | Privacy Policy and PAIA Manual aligned to the final, enabled data flow; appropriate user notice | NOT ALIGNED |
| Data minimisation | Field-level payload review and exclusions for sensitive/unnecessary information | PARTIAL |
| Retention and deletion | Confirmed provider terms and operational handling of content, metadata, logs and deletion requests | OPEN |
| Model terms | Current terms/licence applicable to the hosted model and provider service | PARTIAL; model licence identified, service terms need confirmation |
| Billing clearance | Confirmed Workers plan, daily Neuron allowance and any possible overage exposure | UNCONFIRMED |
| Owner approval | Recorded approval of privacy, legal, operational and cost gates | NOT GRANTED |

### POPIA review points

- Section 21 concerns an operator's security obligations and the written contract between the responsible party and operator. Confirm the parties' actual roles and the applicable contract.
- Section 19 concerns security safeguards.
- Section 72 concerns transfers of personal information to third parties in foreign countries. Determine whether the actual flow is such a transfer and, if so, identify the applicable statutory condition. Do not assume that a generic statement in a privacy policy itself makes a transfer lawful.
- Review the transparency obligations in section 18 against the actual recipients, purposes and processing.

This record is not a substitute for review by a qualified South African privacy professional or legal adviser.

## 6. Required evidence before reconsideration

Obtain and attach:

1. Current Cloudflare account agreement and evidence of DPA acceptance/applicability.
2. Written Cloudflare confirmation of Workers AI processing locations, subprocessors and onward-transfer arrangements for the deployed model/service.
3. Current Workers AI data-usage, retention, logging and deletion terms applicable to the account.
4. A verified data-flow and payload inventory for both primary and fallback providers.
5. POPIA role allocation, section 21 operator-contract review, security assessment and section 72 transfer assessment where applicable.
6. Updated draft Privacy Policy and PAIA Manual wording reflecting the final provider route. These should be reviewed before publication; do not edit the live legal pages based on unconfirmed provider facts.
7. Billing-plan and Neuron allowance confirmation, plus a separately approved bounded non-sensitive staging test plan.

## 7. Release controls while approval is pending

- Keep PR #442 open, draft and unmerged.
- Keep the Cloudflare Worker and Supabase Edge Function isolated to staging.
- Do not route production/public traffic to the Cloudflare Workers AI path.
- Do not submit customer personal information, sensitive business records, health information, children's information, authentication secrets or payment-card data.
- Do not run live inference until billing clearance and a separately approved bounded test are in place.
- Do not describe the PII screening heuristic as a guarantee or a complete DLP control.
- Do not infer provider processing locations from the Worker deployment region or from an outdated subprocessor list.

## 8. Approval record

| Approval | Approver | Date | Evidence/reference |
|---|---|---|---|
| Privacy / POPIA review | Pending | — | — |
| Provider contract / DPA review | Pending | — | — |
| Security review | Pending | — | — |
| Billing / cost clearance | Pending | — | — |
| Product owner release approval | Pending | — | — |

**Current decision:** HOLD. Reassess only after the evidence in section 6 has been obtained and reviewed.
