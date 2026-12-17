# InnerMe provider privacy and release approval record

**Review date:** 14 December 2026\
**Scope:** PR #442, isolated InnerMe Test project, and the proposed Cloudflare Workers AI copywriting route\
**Status:** Internal working record. Not a legal opinion, compliance certification, or approval to process personal information.

## 1. Executive decision

**Privacy approval: NOT GRANTED.**\
**Customer-personal-information use: BLOCKED.**\
**Live inference: BLOCKED pending separate billing clearance and explicit test approval.**\
**Production deployment or traffic routing: NOT APPROVED.**

The feature branch contains a proposed Cloudflare Workers AI provider route for standalone copywriting, but the current branch deliberately disables that route fail-closed: `isCloudflareEligibleWritingRequest()` returns `false` for every free-form request. The published Swayphics Privacy Policy and PAIA Manual reviewed on this branch still identify Google Gemini API as the public InnerMe AI provider and do not identify Cloudflare Workers AI. The documents therefore do not yet describe the proposed provider route accurately enough for any future release that enables it.

This is a documentation and governance finding. It does not establish that a POPIA breach has occurred: the PR remains a draft feature branch, the staging deployment is isolated, the latest fail-closed helper has not been redeployed to staging, and no live inference has been run.

## 2. Evidence reviewed

| Evidence | Observed state | Limitation |
|---|---|---|
| PR #442 | Open, draft, unmerged; feature branch `feat/innerme-serverless-ai-gateway-poc` | Not a production release |
| InnerMe Test Edge Function | Version 54, deployed before the latest branch-only fail-closed helper change | Isolated test project only; current branch code is not yet deployed there |
| Cloudflare Worker | `innerme-ai-gateway-staging`, version `a8095769-af63-486b-add5-d789e2d254ae` | Staging deployment; no inference run |
| Worker configuration | Native Workers AI binding; Logpush, preview URLs and observability/traces disabled | These settings do not prove that no provider metadata is processed |
| Privacy Policy | Last updated 10 December 2026 | Section 05 names Supabase and Google Gemini API; section 06 says public InnerMe messages are sent to Google Gemini API |
| PAIA Manual | Last updated 1 October 2026 | Sections 05–06 name Google Gemini API as the public InnerMe provider and describe that route only |
| Cloudflare Workers AI data-usage documentation | Standard non-stateful inference is described as not retaining Customer Content after processing and response delivery, subject to exceptions; operational metadata may be retained | Provider documentation is not a customer-specific data-flow or residency confirmation |
| Cloudflare DPA | Version 6.4, effective 3 April 2026 | Whether this account accepted or otherwise agreed to it is unconfirmed |
| Cloudflare subprocessor list | Published list reviewed was dated 1 October 2025 | Too old to establish the current complete processing chain or the actual location for this account/model |
| Cloudflare billing | Account/Worker usage model returned `standard` | Does not establish Workers Free/Paid subscription, remaining Neurons or billing clearance |

## 3. Material disclosure discrepancy

The feature branch contains code for a potential copywriting route from the Swayphics backend through the Cloudflare Worker to `@cf/google/gemma-4-26b-a4b-it`, but the current branch eligibility helper returns `false` for all free-form requests, so that route is not selectable from the current branch. The isolated Supabase Edge Function deployed as version 54 predates this latest fail-closed helper and has not been redeployed. The existing direct Cloudflare workspace fallback was also a separate path capable of sending selected workspace records, recent history and, where requested, contact details. The current feature branch now disables that fallback at its provider gate and quota-fallback helper pending privacy approval; version 54 in staging predates this additional change and has not been redeployed. The published Privacy Policy and PAIA Manual currently describe Google Gemini API as the public InnerMe provider.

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

The current branch does not rely on pattern matching as a privacy boundary: copywriting eligibility is fail-closed for every free-form request. The older staging Edge Function version predates that change. This does not establish that other provider paths are free of personal information; each path requires its own payload and privacy assessment. The current feature branch now also disables the direct Cloudflare workspace fallback pending that review, but the deployed staging Edge Function version 54 predates this branch change.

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
- Keep the Cloudflare Worker and Supabase Edge Function isolated to staging. The deployed Edge Function version 54 predates the current branch's fail-closed copywriting helper; do not treat the staging deployment as having incorporated that branch change.
- Do not route production/public traffic to the Cloudflare Workers AI path.
- Keep the current branch's direct Cloudflare workspace fallback disabled. Do not treat the deployed staging Edge Function version 54 as having this disablement; it predates the change.
- Do not submit customer personal information, sensitive business records, health information, children's information, authentication secrets or payment-card data.
- Do not use the staging Edge Function version 54 for real workspace data while it still predates the branch's Cloudflare fallback disablement.
- Do not run live inference until billing clearance and a separately approved bounded test are in place.
- Do not describe keyword or pattern screening as a guarantee or a complete DLP control. The current branch's copywriting fail-closed change does not clear other provider paths.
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


## 9. Published model pricing and bounded cost

**Official source reviewed:** Cloudflare Workers AI Pricing, last updated 11 December 2026: https://developers.cloudflare.com/workers-ai/platform/pricing/

The current published pricing row for `@cf/google/gemma-4-26b-a4b-it` states:

- Input: **$0.100 per million tokens**, or **9,091 Neurons per million input tokens**.
- Output: **$0.300 per million tokens**, or **27,273 Neurons per million output tokens**.
- Workers AI allocation: **10,000 Neurons per account per day** on both Workers Free and Workers Paid.
- Above that allocation, Workers Paid is billed at **$0.011 per 1,000 Neurons**. On Workers Free, usage above the allocation requires an upgrade; it is not described as automatic paid overage.
- Daily limits reset at 00:00 UTC. Some models require paid billing, but Gemma 4 is not among the models listed in the current paid-only set.

### What can be calculated without inference

The configured maximum output is 700 tokens. At the published output rate, that maximum output component is:

`700 × $0.300 ÷ 1,000,000 = $0.00021`

That is the output-only component, not the total request cost.

For an input of **N tokens** and an output of **O tokens**, the published token-price estimate is:

`($0.100 × N + $0.300 × O) ÷ 1,000,000`

The Neuron estimate is:

`(9,091 × N + 27,273 × O) ÷ 1,000,000`

A total maximum request cost cannot be certified from the present controls alone. The gateway has byte and character limits, but those are not a provider-enforced input-token ceiling; tokenization varies with content. The account's remaining daily Neuron allocation is also unknown and may be shared with other Workers AI usage. A 10,000-Neuron free daily allocation is not evidence that 10,000 Neurons remain available to this Worker.

### Cost-gate conclusion

Public pricing now supports a transparent theoretical estimate, but **billing clearance remains unconfirmed** because the connected account checks did not establish the Workers Free/Paid plan or the account's current daily Neuron usage. The API billing endpoints previously returned HTTP 403 for the available credential.

Do not run inference based solely on this estimate. Before any test, obtain the plan and current usage from the Cloudflare dashboard or an account credential with the required read permission. If the owner wants a hard spend ceiling, first add and test a strict input-token cap and a bounded request-count test plan, then confirm whether the account can enforce the intended limit. No live inference has been performed for this pricing review.


## 10. Account AI inference analytics check

A read-only Cloudflare Account Analytics SQL check was performed on 14 December 2026 using the account's available Analytics Read access.

- Cloudflare's dataset catalogue exposes `events.aiInference`, described as requests to Workers AI models, with **adaptive sampling**.
- Its available columns include `modelId`, `neurons`, `inputTokens`, `outputTokens`, `sampleInterval`, and `timestamp`.
- A query covering 14 December 2026 from 00:00 UTC returned **zero rows**.
- A second query covering 7–14 December 2026 also returned **zero rows**.
- These results do not establish the account's current Neuron balance, daily allowance remaining, subscription plan, or invoice liability. The dataset is adaptively sampled, and analytics is not a billing ledger. Zero returned rows must not be interpreted as proof of zero usage or as billing clearance.

This is an additional telemetry observation only. The billing gate remains open; no inference was run.


## 11. Primary Gemini workspace-chat data-flow review

**Review date:** 14 December 2026\
**Scope:** Authenticated InnerMe chat path in `supabase/functions/swayphics-ai/index.ts`, plus `innerme-context-manifest.mjs`, `innerme-workspace-intelligence.mjs` and `innerme-context-compaction.mjs`.\
**Finding:** Gemini remains the active primary provider on this branch. Disabling both Cloudflare routes does not make authenticated workspace chat free of personal information or establish that its payload is minimised sufficiently for release.

### Verified request construction

The primary `requestGemini()` request sends the following to the Google Generative Language API:

1. The server-built system instruction.
2. Up to the last **six** browser-supplied conversation-history entries, each cleaned and limited to **900 characters**. These are sent as Gemini conversation contents.
3. The current admin question.
4. A progressively selected workspace context object, serialised into the current user message. This can include operational summaries, record counts and manifests, plus detailed rows selected by topic, broad-operation intent, or focused-record relationships.
5. If the user explicitly asks about email/message content, the email-body selector can load message bodies; the Gemini compaction call permits up to **1,200 characters** for each selected email body.

The progressive context builder uses the current message and recent history to choose relevant domains. Broad operational questions can expand core collections. A focused record can expand that record's collection and related collections (for example, a lead can bring follow-ups, communications, quotes, email messages and clients). Topic-focused questions expand matching domains and relevant relationships. This is a relevance filter, not a privacy boundary.

### Data categories and minimisation limits

The workspace collections available to the progressive context path include leads, follow-ups, clients, projects, tasks, quotes, payments, enquiries, invoices, portal requests, communications, activities and email messages. Depending on the selected domain and request, detailed context can therefore contain personal or commercially confidential information.

The normal Gemini compaction path defaults to three rows per array and 220 characters per string, with bounded depth and object-key counts. Those limits reduce payload size but do **not** constitute field-level personal-information redaction. The general compactor preserves arbitrary eligible object keys up to its limits; it does not apply a universal denylist for names, email addresses, telephone numbers or other personal data. The more restrictive ultra-compact allowlist is used by the byte-budget helper, but the primary Gemini request path calls the normal compactor, not that ultra-compact mode.

The workspace intelligence module excludes identified self-owned Swayphics leads and self/test enquiries from broad commercial-priority context. This is a business-relevance rule, not a general personal-information filter. Explicit record requests and focused-record paths may retain relevant record detail.

### Controls present, and what they do not prove

- Authenticated workspace reads use the admin-authenticated Supabase client and existing RLS policies.
- Retrieval planning selects collections before reads; the progressive manifest distinguishes loaded detail from record indexes.
- Context is cleaned, progressively selected and bounded before transmission.
- Email bodies are only loaded for prompts matching the explicit email-content intent rules.
- The system prompt instructs the model to treat database content as untrusted evidence and not reveal unrelated personal/client data.

These controls reduce access scope and prompt size. They do not prove that all personal information is removed, that user-provided history is safe to send, or that every record field is necessary for the task. Prompt instructions are not a technical access-control or DLP control.

### Release decision and required work

1. Treat the Gemini workspace-chat path as a provider path that **can process personal information**. Do not describe the current Cloudflare fail-closed state as making InnerMe provider traffic non-personal.
2. Before production approval, produce a field-level allowlist for each collection and task class. Default to excluding direct identifiers and contact details unless the task demonstrably requires them.
3. Apply the same review to focused records, connected context, email metadata and selected email bodies. Email-body access should be separately authorised and limited to the minimum relevant message excerpts.
4. Define and test a minimal conversation-history policy. History must not be treated as automatically safe merely because it was supplied by the authenticated admin.
5. Add regression tests proving excluded fields (including email, phone, mobile, contact-person fields and unrequested email bodies) cannot enter the provider request, while retaining task-required business facts.
6. Verify the current Google service terms, data-processing terms, retention, model-use settings, processing locations and any applicable international-transfer arrangements for the exact Gemini API account/configuration. The present review did not independently verify those account-specific facts.
7. Align the public Privacy Policy and PAIA Manual with the actual authenticated and public Gemini data flows, rather than assuming the public-chat description fully describes admin workspace chat.

**Status:** This is a source-code data-flow finding, not a legal determination or proof of a breach. No live inference was performed. No customer records were submitted to a model during this review. Privacy approval remains **NOT GRANTED**; production release remains **NOT APPROVED**.


### Existing regression coverage reviewed

The current test suites do cover several useful minimisation behaviours: topic/focused retrieval avoids unrelated collections; focused lead email selection stays linked to that lead; generic email-body loading is bounded; email bodies are omitted for counts, lists, broad priorities and ordinary email drafting; and compaction enforces row/string/depth limits.

However, the reviewed tests do not establish a universal field-level privacy boundary for the actual serialised Gemini request. The compaction tests include contact fields as representative workspace data and test size/budget behaviour, not systematic exclusion of direct identifiers. The normal compactor's default behaviour is to retain eligible object keys rather than apply a personal-data allowlist. The email-selection tests validate which message bodies are selected, not whether the selected content is appropriate to transmit in every case.

This confirms a concrete test gap: add payload-level tests around the final Gemini request builder, with sentinel email/phone/contact-person values in unrelated and related records, and assert that fields not required by the task are absent before the provider fetch. Also test that explicitly authorised email-content tasks include only the intended linked excerpt. Do not treat the existing retrieval and size-limit tests as proof of PII redaction.


## 12. Provider-safe Gemini workspace payload allowlist (branch implementation)

**Branch head at implementation:** `d3b5dada` plus regression alignment commit `4d4ea5d6`. This is a branch-only change; it has not been deployed.

The primary Gemini workspace payload now invokes the compactor with `providerSafe: true`. This mode applies the existing collection-specific operational-field allowlists to normal workspace compaction rather than only to emergency ultra-compaction. It excludes contact-person names, email addresses and phone numbers from the allowlisted lead/client/enquiry/email metadata fields; omits the root `user_email`, `connected_context` and optional business-brain details; omits the duplicated raw focused-record object; and removes the generic `name` fallback from the focused-record directive.

Email message bodies are excluded by default. They may be included only when the existing explicit email-content intent selector requests them; the selector chooses the relevant message IDs, and the compactor retains a bounded excerpt (up to 1,200 characters). Sender and recipient email addresses remain excluded even in that case.

New sentinel tests cover removal of contact names, email addresses, phone numbers, unrequested email bodies and unreviewed context roots, plus the bounded explicit-email excerpt exception. The existing workspace fallback regression was also updated to assert the approved fail-closed behaviour instead of the superseded prior fallback contract.

### Remaining boundaries

This is a field-level allowlist for selected workspace-record payloads, not complete DLP or a guarantee that the entire Gemini request contains no personal information. The current user message and up to six recent conversation-history entries are still sent as conversational content; personal information typed or pasted into those fields is not redacted by this workspace compactor. Explicitly requested email excerpts remain content-bearing. Some derived summaries and metadata require separate field-level review. The allowlist must be reviewed against actual task requirements and schema changes so necessary business functionality is not silently removed and new sensitive fields are not accidentally admitted.

**Validation status:** exact-head CI must pass before this change is treated as validated. No model inference, staging deployment or production change was performed. Privacy approval remains **NOT GRANTED**.

## 13. Additional Gemini workspace-data paths identified in source review

**Review date:** 14 December 2026\
**Scope:** Additional Gemini request builders in `supabase/functions/swayphics-ai/index.ts`, beyond the primary authenticated chat request reviewed in sections 11–12.

The provider-safe compaction change in section 12 is applied to the primary chat request builder. It is not a shared boundary for every Gemini request made by this Edge Function. Two additional workspace-related paths were identified:

### Daily executive briefing

The daily briefing request serialises a separately constructed `briefingSource` containing aggregate metrics, priority titles/details, and `revenue_intelligence`. The latter includes a focus item and top-open-opportunity rows. These fields can identify a business or prospect through business names and contextual details, even though the object is smaller than the full workspace snapshot.

The briefing builder does not call `compactInnerMeContextForModel(..., { providerSafe: true })`. Its data shape and any identifying fields therefore require a separate allowlist and payload-level tests. The presence of aggregate counts and totals does not make the entire object anonymous.

### Follow-up draft generation

The follow-up draft request constructs `draftSource` independently and sends it directly to Gemini. The reviewed source explicitly includes:
- the focused record's business name;
- contact person's name;
- email address and telephone number;
- service interest, status, estimated value and next follow-up date;
- recent communication subjects and message excerpts (up to 900 characters each);
- recent email subjects and body excerpts (up to 1,000 characters each);
- related quote numbers, statuses, amounts and validity dates.

This is a distinct, task-specific provider transfer. Some contact context may be useful for drafting, but the current implementation sends direct contact details and communication/email content without passing through the new provider-safe workspace compactor. It must not be described as covered by section 12. Whether any of these fields are necessary, proportionate and properly disclosed requires a separate review.

### Required controls before any provider-wide privacy claim

1. Inventory every Gemini request builder in the Edge Function, including action-specific and background/briefing paths, and trace each source object to the final serialized request.
2. Define a task-specific field allowlist for each path. Exclude direct contact details by default; include only the minimum information demonstrably necessary for the requested task.
3. Review free-text communication and email excerpts separately. Length limits do not remove personal information from their contents.
4. Add sentinel tests against the final serialized provider payload for each path, including names, email addresses, phone numbers, message-body sentinels and indirect identifiers.
5. Ensure the public and admin-facing privacy disclosures accurately describe each enabled provider path and its purpose.

**Finding:** The primary-chat allowlist is a useful partial control, not a universal Gemini boundary. Daily briefing and follow-up draft requests remain separate data flows requiring their own review and controls.

**Status:** No live inference was performed during this source review. No staging or production deployment was made. Privacy approval remains **NOT GRANTED** and production release remains **NOT APPROVED**.

## 14. Task-specific Gemini payload allowlists

**Review date:** 14 December 2026\
**Code commit:** `4e59345` and `32d37ba`\
**Regression tests:** `innerme-provider-payloads.test.ts`

The daily executive briefing and follow-up draft request builders now pass their final source objects through separate provider-payload allowlist functions immediately before JSON serialization.

### Daily briefing

The Gemini payload is limited to approved aggregate numeric metrics, priority categories, approved aggregate revenue metrics/counts, the Johannesburg business date, and a read-only flag. Priority titles/details, focus-record details, top-opportunity rows, arbitrary root fields and non-allowlisted metric keys are excluded.

### Follow-up draft

The Gemini payload retains the requested channel, record type, service-interest label, status, estimated value, follow-up date, communication channel/direction/timestamp metadata, email direction/timestamp metadata, and related quote status/amount/validity date.

The payload excludes business/contact names, email addresses, telephone numbers, record notes, communication subjects and message bodies, email subjects and bodies, quote numbers, and other unallowlisted fields. This reduces the information available for drafting and may result in less individually addressed drafts. It does not prevent personal information from being included in the administrator's free-form prompt or conversation history on other paths.

### Verification and limitations

Sentinel regression tests assert that representative direct identifiers and free-text content do not appear in the serialized output of either allowlist. Tests also verify retention of selected business-operational fields and rejection of malformed dates/non-finite numeric values.

These are field-level controls, not a complete data-loss-prevention system. Free-text fields retained by the primary chat path can still contain personal information; derived labels may themselves be identifying; and every other Gemini call site must remain in the provider-flow inventory. The code change has not been deployed or exercised through live model inference.

**Status:** This closes the two separately identified payload-builder gaps at source level, subject to CI and further review. Privacy approval remains **NOT GRANTED**. Production release remains **NOT APPROVED**.

### Follow-up draft allowlist refinement

A final review identified that `service_interest` is not guaranteed to be a controlled vocabulary and may contain arbitrary user-entered text. It has therefore also been removed from the follow-up draft provider payload. The sentinel test now explicitly verifies that this field is excluded. The draft model receives only the approved structured status/value/date and communication metadata fields.

## 15. Wider Gemini request-builder inventory and remaining exposure

**Review date:** 14 December 2026\
**Scope:** Source-level inventory of Gemini request builders in `supabase/functions/swayphics-ai/index.ts`. This is a review inventory, not a claim that each path has been fully traced or approved.

The Edge Function contains multiple distinct Gemini call sites. The primary chat, daily briefing and follow-up draft paths are not the entire provider data surface. Additional paths identified during the source scan include:

| Request path | Source content observed | Review status |
|---|---|---|
| Public assistant | Visitor message and recent visitor transcript | May contain personal information supplied by visitors; requires a separate public-user data-flow and notice review. |
| Strategic intelligence | A workspace snapshot containing compacted leads, clients, projects, tasks, quotes, invoices, payments, emails, decisions, outcomes and experiments | High-priority review. `compactRows` bounds size but is not, by itself, a privacy allowlist. |
| Feedback-to-knowledge candidate | Admin feedback message, original assistant answer and correction | Free text may reproduce client or other personal information. |
| Knowledge-gap analysis | Feedback messages, answers, corrections, retrieval queries, knowledge statements and existing gap text | Free text and derived content need field-level review; verified knowledge is not automatically non-personal. |
| Knowledge drafting | An administrator-supplied source excerpt | Arbitrary source text; requires explicit user-facing disclosure and content minimisation. |
| Execution and controlled-action planning | Plans, steps, workspace records and contact-directory data | Must be reviewed before any provider-wide minimisation claim. The action-proposal builder explicitly assembles contact names, email addresses and phone numbers, plus workspace rows. |
| Closed-loop learning | Source record, learning/result text, source evidence and verified knowledge candidates | Source records and learning narratives may contain client-identifying or other personal information. |
| Knowledge attribution | Admin question, generated answer and retrieved knowledge candidates | User-provided/generated text can contain personal information even though the knowledge candidate list is structured. |
| Copywriting | The administrator's free-form message | Free-form text is not reliably made non-personal by keyword checks or length limits. |

The inventory also includes specialised evaluation/benchmark and knowledge-maintenance requests. Each must be traced from the actual source object to the serialized request body before it can be classified as safe. A common HTTP wrapper or quota guard does not perform data minimisation.

### Immediate conclusions

1. The three allowlist controls now in source (primary chat, daily briefing, follow-up drafting) are partial and task-specific.
2. Strategic intelligence, controlled-action planning and learning/feedback paths remain priority candidates for field-level allowlists or explicit restrictions on source content.
3. Public visitor messages and administrator-entered free text cannot be assumed to be free of personal information. A field allowlist around workspace records does not redact arbitrary prose.
4. The presence of a record ID, short excerpt, compact row, or derived summary does not establish anonymisation.
5. Do not make a provider-wide statement that Gemini receives no personal information, or that all workspace data is minimised, until every active request path has been reviewed and tested at the serialized-payload boundary.

**Release status:** Provider-wide privacy approval remains **NOT GRANTED**. The remaining paths must be reviewed before enabling any new provider route or treating the Gemini data flow as comprehensively minimised. No live inference or deployment was performed for this inventory.


## 16. Strategic intelligence and controlled-action planning payload minimisation

**Review date:** 14 December 2026\
**Branch implementation:** commits after `7a969ca`; branch-only and not deployed.

### Strategic intelligence

The strategic-intelligence Gemini request now receives aggregate operational metrics only. The payload builder admits a fixed set of numeric counts and financial aggregates for the reviewed domains, plus the generation date. It does not forward the source record arrays. Business names, contact names, email addresses, telephone numbers, titles, notes, free-text outcomes, experiment narratives, record IDs and custom status labels are omitted. The payload includes an explicit `detail_rows_included: false` marker.

This reduces the model's ability to make record-specific recommendations or cite individual records. It is an intentional privacy/functionality trade-off; the model must not be expected to produce record-level evidence from data it no longer receives.

### Controlled-action planning

The action-proposal Gemini request now receives a task-specific projection of the approved plan, ready steps and workspace records. Free-text plan titles, objectives, rationale, evidence, step titles/actions/purposes/notes, workspace names and notes are omitted. Contact directory entries sent to Gemini contain only record type, opaque record UUID and status; email addresses, phone numbers and contact names remain server-side for subsequent validation and recipient resolution. Workspace rows sent to the model are limited to opaque UUIDs, allowlisted workflow statuses, numeric values and bounded dates. Knowledge statements and titles are no longer included; only the knowledge candidate ID and a constrained evidence-level value are supplied.

The server still retains its local contact map for post-response validation. A model-generated email proposal must resolve to an existing server-side contact record with an email address before it can be persisted. This is not a guarantee that generated email content is appropriate or free of personal information; the generated content remains subject to existing proposal review and explicit execution controls.

### Verification and limitations

New helper tests use sentinel business names, contact names, email addresses, phone numbers, free-text plan/step fields, workspace notes and strategic record details to assert that they are absent from the serialized allowlist outputs. Tests also verify that aggregate metrics, structured workflow metadata and opaque UUID references needed for server-side matching remain.

The allowlists intentionally reduce context and may degrade the usefulness of strategic recommendations and action proposals. The change is not a universal Gemini DLP boundary: free-form administrator prompts, public visitor messages, feedback/learning paths, knowledge drafting, copywriting and other request builders remain separate review items. Opaque record UUIDs are pseudonymous references, not anonymisation.

**Validation status:** CI for the latest implementation commit is running; results must be checked against the exact branch head before this change is treated as validated. No live inference, staging deployment or production change was performed. Provider-wide privacy approval remains **NOT GRANTED**.


## 17. Free-text feedback and learning paths held behind a provider gate

**Review date:** 14 December 2026\
**Implementation:** branch-only; not deployed.

A further review confirmed that several administrator-triggered learning workflows submit arbitrary prose to Gemini, including the original question, assistant answer, administrator correction, feedback/retrieval text, source excerpts, reviewed outcome/experiment narratives and knowledge statements. Length limits and administrator-only access do not establish that this text is free of personal information.

The branch now uses a single explicit, fail-closed constant, `INNERME_FREE_TEXT_LEARNING_PROVIDER_ENABLED = false`, to stop Gemini processing for these four actions:

- `generate_learning_candidate`
- `generate_knowledge_gap_candidates`
- `generate_knowledge_draft`
- `generate_closed_loop_learning_candidate`

Each action returns HTTP 409 with code `PROVIDER_PRIVACY_REVIEW_REQUIRED`, states that the provider request was skipped, and confirms that live knowledge was not changed. Existing feedback storage remains available; the gate applies to the subsequent external-model processing actions. This is a temporary functionality restriction, not a deletion of stored feedback or learning records.

A Deno regression test asserts that the shared provider gate remains disabled. The Edge Function checks the gate at the start of each affected action, before loading and serializing source content for Gemini.

**Trade-off:** learning-candidate generation, knowledge-gap generation and knowledge drafting are unavailable until a privacy-reviewed input contract or approved processing basis is established. Do not switch the constant on merely because a prompt is administrator-submitted or because it has been shortened.

**Current validation:** the latest code commit at the time of this record is `9e85e9bb8066ca4ee46c9c738a27b6cf11930331`. The InnerMe Edge Function workflow has passed source type-checking and the initial gateway/runtime test stages; the remaining test stages were still running at the last observation. Site validation, authenticated runtime smoke, and email/push validation passed. Paystack and Yoco disposable QA were still running. Recheck exact-head results before treating the branch as fully validated.

The public visitor conversation, administrator copywriting, knowledge attribution and broader decision/execution-planning requests remain separate review items. This gate does not provide provider-wide DLP or legal approval.

PR #442 remains open, draft and unmerged. No live inference, staging redeployment or production change was performed.


## 18. Secondary knowledge-attribution request held

**Review date:** 14 December 2026\
**Implementation:** branch-only; not deployed.

The Edge Function's post-answer knowledge-attribution helper was called for both streaming and non-streaming responses. It submitted the administrator/visitor question, generated answer and retrieved knowledge candidate statements to a second Gemini request. This duplicated free-form user content and model output in an additional provider call that is not required to deliver the primary answer.

The branch now sets `INNERME_KNOWLEDGE_ATTRIBUTION_PROVIDER_ENABLED = false` and returns the existing empty attribution result before constructing or sending the secondary Gemini request. The primary answer path and initial Gemini response remain unchanged. This prevents the additional attribution request; it does not prevent the primary assistant request from processing the user's message and conversation context.

**Functionality trade-off:** automated knowledge attribution is temporarily unavailable, so responses will not receive provider-generated supporting-knowledge attribution. Do not represent related retrieval matches as verified citations. Re-enable only after a reviewed design establishes a minimised attribution method and validates its effect on answer traceability.

A regression test asserts that the attribution provider gate remains closed. The implementation is in `innerme-provider-payloads.mjs`, `innerme-provider-payloads.test.ts` and `index.ts`.

This is an additional task-specific restriction, not a general privacy clearance. Public visitor conversation content, primary Gemini chat context, administrator copywriting and other remaining paths still require review. No live inference, staging redeployment or production change was performed.


## 19. Explicit email-content and administrator copywriting paths — 14 December 2026

### Explicit email excerpts

The primary administrator-chat path fetches email bodies only when the request matches an explicit email-content intent. The lookup is restricted to selected message IDs linked to the focused or named lead/client; unresolved or differently focused records do not fall back to unrelated inbox messages. This branch further reduces the default selection cap from five to three messages and reduces the per-message excerpt limit from 1,200 to 800 characters. Sender and recipient address fields remain excluded by the provider-safe workspace compactor. The database lookup itself selects only `id,text_body`; the body text remains free-form and can contain personal information, so this is minimisation, not sanitisation or DLP.

Regression coverage now verifies the three-message default cap and the 800-character provider-safe excerpt budget. The administrator can still explicitly request email content; this feature has not been disabled. Do not treat the request-intent matcher as a privacy detector.

### Administrator copywriting

The free-form Cloudflare copywriting eligibility function returns false for every request. The Gemini copywriting fallback is reachable only inside the same `cloudflareWritingEligible` branch, so with eligibility fail-closed it is not invoked either. The primary administrator chat path remains separate and continues to send the current question and bounded recent history to Gemini. This distinction must be preserved in future routing changes; do not re-enable either free-form writing route without a constrained input contract and privacy approval.

### Validation and release boundary

Implementation commits: `cbe376d` (default email-body cap), `83b29d0` (three-message / 800-character limits), `2d780e7` (selection-cap regression test), and `a1cb3c8` (excerpt-budget regression test). Current PR head at this update: `a1cb3c8fd821c2c08f56e5403be3eafa566e5979`. No exact-head workflow runs were returned when queried; the changes are therefore not yet CI-validated. No live inference, staging redeployment or production change was performed. Privacy approval remains NOT GRANTED. These controls do not establish complete DLP, anonymisation, legal compliance or a lawful transfer basis.


## 20. Primary administrator chat transcript minimisation — 14 December 2026

The primary administrator chat remains active and continues to send the current administrator message and a bounded recent conversation transcript to Gemini. The current message remains limited to 4,000 characters. This branch reduces the transcript window from six turns at up to 900 characters each to **four turns at up to 600 characters each** (a maximum of 2,400 transcript characters before JSON/request overhead).

The transcript compactor accepts only array input, retains only `user` and `assistant` roles, requires string content, normalises whitespace, drops empty/invalid entries, and applies the per-turn character cap. The current question remains separately supplied to the model; the transcript is retained for follow-up reference resolution. The compactor does not attempt to detect or redact personal information. A user or assistant turn may still contain personal or sensitive information, including information repeated from earlier exchanges.

The same compacted transcript is also used by workspace retrieval planning. This reduces repeated free-form history across the primary chat and retrieval query, but it does not eliminate the current message or all derived contextual text from provider processing. Workspace context and explicitly requested email excerpts remain separately governed by their existing minimisation controls.

Regression tests cover the four-turn window, 600-character cap, whitespace normalisation, allowed roles, invalid/non-string input and non-mutation of caller history. No regex-based PII redaction or complete DLP claim is made.

**Validation and release boundary:** this is a branch-only change. Re-run and inspect all workflows against the exact resulting PR head before calling the change validated. No live inference, staging redeployment or production change was performed. Privacy approval remains NOT GRANTED; the primary administrator chat still processes free-form content and requires privacy review before production approval.


### Transcript regression-test correction — 14 December 2026

The first exact-head Edge Function run executed the new transcript tests and reported 78 passing tests plus one failure. The failure was in the test fixture's source-array index for the non-mutation assertion; it did not indicate that the compactor mutated the input. The assertion now checks the correct fixture entry. The test suite must be rerun on the resulting commit before this control is treated as validated.

Correction commit: `f1a87f3`. The earlier failing run is not evidence of a passing exact-head test suite. No provider inference or deployment occurred.


## 21. Primary chat request metadata minimisation — 14 December 2026

The primary administrator chat sends the current administrator message as free text, the bounded four-turn transcript, a system instruction, and compacted workspace context to Gemini. The current message remains capped at 4,000 characters. No reliable PII detector or redaction is applied to the current message or retained transcript; either may contain personal or sensitive information. This remains an explicit privacy risk and requires approval before production use.

The provider-safe workspace compactor already excludes the administrator email address, connected-context root, duplicate focused-record row, contact names, email addresses, phone numbers, email sender/recipient identifiers, email body by default, and the InnerMe business-brain detail block. This change additionally omits redundant request-level diagnostic metadata from the provider payload: generated timestamp, focused-record lookup status, loaded-collection lists, loaded business-brain collection lists, and the duplicate retrieval-plan descriptor.

The provider payload retains operationally relevant information: business date, source record counts, query-failure signals, filtered business records, approved focused-record type/opaque ID, and the bounded current workspace evidence. These fields support date interpretation, evidence-quality disclosure, record joins and grounded answers. The administrator email remains available server-side for filtering self/test enquiries and is not included in the provider-safe root.

Regression tests assert that the redundant metadata is excluded while source counts, business date and query-failure signals remain. No claim is made that free-form user content is anonymised, screened, or safe for unrestricted third-party processing.

No live inference, staging redeployment or production change occurred. Privacy approval remains NOT GRANTED.


## 22. Primary chat duplicate transcript removal — 14 December 2026

The primary Gemini chat request already sends the bounded four-turn transcript as separate conversation contents. The progressive workspace context builder can also attach the same turns under recent_history for follow-up questions. That second copy was redundant in the provider request. The provider-facing workspace projection now omits only the recent_history property before JSON serialization. The original progressive context remains available to local retrieval/planning, and the actual bounded transcript remains in Gemini conversation contents. Current administrator message, system instruction, focused-record directive, workspace evidence and source counts are unchanged.

A pure projection helper returns a shallow copy and does not mutate the source context. Regression coverage verifies that duplicate transcript text is absent from the provider workspace JSON while business evidence/counts remain and the original context remains intact. This reduces repeated transmission; it does not remove the free-form transcript or current administrator message, either of which may contain personal information. No PII detection or DLP claim is made.

This is a branch-only request minimisation change. Exact-head CI must complete before validation is claimed. No live inference, staging redeployment or production change occurred. Privacy approval remains NOT GRANTED.


## 23. Proposal drafting payload minimisation — 14 December 2026

The lead proposal drafting route previously sent the lead contact_name directly to Gemini, although the model can draft proposal substance using the business identity and service context without the contact's personal name. The provider payload now excludes contact_name. It retains business_name, service_interest and a finite numeric estimated_value. Free-form assessment fields remain necessary to produce a grounded proposal, but are now individually bounded: business assessment, research findings and solution to 1,200 characters each; recommended services and public source references to 800 characters each. Whitespace is normalised. Source data is not mutated.

This is data minimisation, not PII detection. Free-form assessment text and even a business name may still identify a natural person or contain personal information. Public source references are retained within a bounded field. The route must not be represented as anonymised or safe for sensitive personal data. Regression tests cover contact-name exclusion, field caps, retained business context and source immutability.

No live inference, staging redeployment or production change occurred. Privacy approval remains NOT GRANTED.


## 24. Public visitor transcript bounds — 14 December 2026

The public website chat accepted up to eight browser-supplied history entries at 1,800 characters each, in addition to the current visitor message capped at 1,400 characters. The provider transcript projection now keeps only the four most recent valid user/assistant turns and caps each turn at 600 characters, normalising whitespace. This reduces the maximum prior-history allowance from 14,400 to 2,400 characters (83.3%); the current visitor message remains separately capped at 1,400 characters. Invalid roles and non-string content are excluded. The current message de-duplication check and diagnostic topic ledger remain in place.

This is input-size minimisation only. Public visitor text remains free-form and may contain personal information. The current message and retained history are still sent to Gemini. No PII detection, redaction, anonymisation or DLP is provided. The public chat has no workspace access, but this does not eliminate risks arising from visitor-supplied content. Regression tests cover history count, per-turn length, role allowlisting, invalid input and source immutability.

No live inference, staging redeployment or production change occurred. Privacy approval remains NOT GRANTED.


## 25. Benchmark provider payload bounds — 14 December 2026

The benchmark runner uses administrator-maintained evaluation cases and retrieved knowledge evidence. Its provider request previously forwarded case prompts, expected behaviour, rubrics, signal lists and retrieved evidence fields without a task-specific projection. Although the benchmark selects a fixed number of cases, those text fields could be long or include personal information if entered into evaluation content or knowledge records.

The branch now builds an explicit provider projection. Benchmark case title/category, prompt, expected behaviour and rubric are individually bounded; required/forbidden signal lists are capped by item count and per-item length; severity is restricted to a known enum. Retrieved evidence is limited to the selected 12 entries and each field has a specific character cap. Unknown fields are excluded. The query text passed to the embedding retrieval step is also bounded to 1,200 characters. Both answer models and both judges receive the same projected case/evidence data.

Regression tests cover field caps, unknown-field exclusion and source immutability. This is input-size minimisation only. It does not detect or redact personal information, establish that curated benchmark cases are non-personal, or prevent personal information embedded within retained free text. Benchmark answers, judge rationales and result records are still stored by the existing evaluation workflow; their retention/access controls remain a separate review item.

No live benchmark inference, staging redeployment or production change was performed. Provider-wide privacy approval remains **NOT GRANTED**.


## 26. Benchmark result persistence minimisation — 14 December 2026

Review of the benchmark result write path found that scored results copied the full evaluation-case prompt and descriptive metadata for every retrieved knowledge match into the result row. Execution-error rows also stored the raw case prompt and provider/execution error text in the rationale and returned failure details.

The branch now persists the already-bounded benchmark prompt (maximum 1,200 characters) and compact retrieval references only: opaque knowledge ID, similarity and bounded evidence-level label. Retrieved titles, source names, publisher names and URLs are no longer duplicated into the result metadata. Execution-error rows use a bounded prompt and a fixed generic retry message instead of storing or returning raw error text. Existing score dimensions and generated candidate answers remain stored because the current benchmark result model and review workflow use them.

Residual risk: generated primary/fallback answers and judge rationales can still reproduce personal information present in evaluation prompts or retrieved knowledge. They remain free-form model output, even where bounded. This change is not PII detection, redaction, anonymisation or a retention-policy change. Database access, retention and deletion controls for evaluation runs/results still require separate review.

No live benchmark inference, staging redeployment or production change was performed. Provider-wide privacy approval remains **NOT GRANTED**.


## 27. Benchmark database access and retention review — 14 December 2026

The repository's benchmark schema and retry-safety SQL were reviewed. Row-level security is enabled on evaluation cases, runs and results. Authenticated reads of runs/results and case management are restricted by the `public.is_swayphics_admin()` predicate. The schema revokes table privileges from `anon`; `service_role` receives full table privileges. The retry-safety SQL permits authenticated admins to delete or update only rows marked with the `execution_error` failure flag; ordinary scored result rows are not deletable through that policy. Results cascade when their parent run is deleted, while case deletion is restricted by the result foreign key.

The reviewed schema stores prompts, generated answers, retrieval metadata, judge rationales, score dimensions and run summaries. RLS limits access by role but does not minimise content for authorised administrators or service-role processes.

No explicit retention period, scheduled expiry, archival rule or routine deletion workflow for completed benchmark runs/results was found in the reviewed repository files. This is a finding from repository inspection, not proof that no external database backup or platform-level retention applies. The current retry-error deletion path is not a general retention mechanism.

Decision: do not invent or implement an arbitrary retention period without an approved business, operational and legal requirement. Before provider privacy approval, define a retention schedule for benchmark prompts, generated answers, judge rationales, run summaries and backups; identify the accountable owner; document deletion and backup-expiry behaviour; and verify the deployed database policies/grants against the repository. The privacy review must also consider whether administrators may enter personal information into benchmark cases and whether generated output can reproduce it.

No database query, policy change, deletion, live inference, staging redeployment or production change was performed. Provider-wide privacy approval remains **NOT GRANTED**.


## 28. Benchmark dashboard data minimisation — 14 December 2026

The benchmark dashboard's PostgREST projections were reviewed against the fields actually consumed by its rendering code. The results query previously fetched `run_id`, `id`, `retrieval_matches`, `attributed_knowledge`, `provider_model` and `created_at`, although the current results view does not use those fields. They have been removed from the client-side select projection. The run query no longer fetches unused trigger/provider/model-count/version/baseline/regression-summary fields; it retains the aggregate, status, timing, delta and summary fields used by the latest-run and recent-history views.

The dashboard continues to display the benchmark prompt and scores, and places generated answers and judge rationales behind an explicit expandable disclosure. This is an admin-facing evaluation feature; it is not a content redaction control and does not remove the underlying stored values. The result query still retrieves answer and rationale because the current review workflow uses them. The existing admin-only RLS policy remains the database access boundary.

This reduces unnecessary data transfer to the dashboard but does not change database retention, stored content, admin permissions, provider processing or the possibility that answers/rationales reproduce personal information. No database mutation or live test was performed.


## 29. Benchmark run-summary and error-diagnostic minimisation — 14 December 2026

Review found that the benchmark execution catch path could copy raw exception text into the run's `failures` summary and return it in an error response. Exception messages may contain provider, transport or database diagnostic details. The path now uses the fixed generic message `Execution error; retry required.` for persisted failure summaries and client-facing case errors. Raw caught exception text is no longer constructed for this path or included in its logs.

The same failure path no longer returns raw database error messages in `storage_error` fields. Benchmark run/progress/failure-record/aggregation log statements in the reviewed execution path now record generic failure events rather than raw database error strings. Existing scored answers and judge rationales remain persisted for evaluation review, and model judge rationales may still contain content derived from benchmark inputs. This change does not redact those fields or establish a retention period.

No live benchmark execution, inference, database mutation, deployment or production change was performed. CI must validate the exact commit before this code is considered verified. Provider privacy approval remains **NOT GRANTED**.


## 30. Benchmark answer and judge-rationale duplication — 14 December 2026

Review of the benchmark result writer found repeated copies of the same content: the primary candidate answer was stored both in the result's `answer` column and under `dimension_scores.primary_model.answer`; per-model aggregate judge rationales repeated the individual judge rationales; and a combined `judge_rationale` field repeated the same judge explanations again.

New scored-result writes now retain the primary answer once in `answer`, the fallback answer once in `dimension_scores.fallback_model.answer`, and the individual judge rationales within each model's `judge_scores` entries. Redundant primary-answer and aggregate/combined rationale copies are no longer written. The dashboard now renders the individual judge breakdowns and no longer fetches or displays the unused combined `judge_rationale` field.

This is a write-path and dashboard minimisation change only. It does not remove duplicated content already stored in historical rows, shorten the retained candidate answers or individual judge rationales, or define a retention period. Benchmark answers and judge rationales may contain content derived from the benchmark prompt and evidence; they remain subject to privacy review and access controls.

No live benchmark execution, inference, database mutation, deployment or production change was performed. Exact-head CI remains pending. Provider privacy approval remains **NOT GRANTED**.


## 31. Benchmark database privilege boundary review — 14 December 2026

Static review of the repository's benchmark SQL found row-level security enabled on the cases, runs and results tables. Authenticated access policies call `public.is_swayphics_admin()`; anonymous table privileges are revoked. Run rows have admin select/insert/update policies and no authenticated delete policy in the reviewed SQL. Result rows have admin select/insert policies; the separate retry-safety SQL grants authenticated update/delete but limits those operations through RLS to rows already marked with the `execution_error` failure flag. Case records have admin-only management policies. The service role has explicit table privileges and bypasses ordinary RLS enforcement by design.

The SQL now also explicitly revokes table privileges from PostgreSQL `PUBLIC` as well as `anon`, rather than relying only on the anonymous-role revoke. The retry-safety SQL repeats this revocation for the results table, so applying that script independently does not leave inherited PUBLIC table grants in place.

Important verification limits: this was a repository-source review only. No database catalog, effective grants, deployed policy state, function definition/ownership for `public.is_swayphics_admin()`, or live role-access probe was queried. Therefore the effective production or staging privilege boundary cannot be confirmed from this review. The admin helper's implementation and deployment history must be verified before relying on it as a security boundary. SQL changes have not been applied to any database.

No database mutation, inference, deployment or production change occurred. Provider privacy approval remains **NOT GRANTED**.

## 32. Benchmark application-layer access and dashboard controls — 14 December 2026

The benchmark request path and dashboard reads were reviewed alongside the table policies. The Edge Function validates the bearer token with Supabase Auth, then calls `is_swayphics_admin()` using the caller-scoped Supabase client before reaching the authenticated application actions. Benchmark reads and writes use that same caller-scoped client and JWT, rather than a service-role client. This means the application-layer check and the table's RLS policies are both expected to apply to benchmark requests. The public visitor-chat branch is handled separately before this authenticated path; it does not expose benchmark actions.

The dashboard reads the latest six run summaries, active case labels and the latest run's bounded result projection using the authenticated browser session. The reviewed benchmark UI exposes run, refresh and calibration controls; no run-delete or result-delete control was found. Retry/resume is implemented by re-invoking the benchmark action for the existing run, while the SQL retry policy separately limits direct result-row updates/deletes to execution-error rows.

The source review did not establish the deployed definition, ownership, execute grants or effective behaviour of `public.is_swayphics_admin()`; code search did not locate its defining migration in the reviewed repository results. It also did not establish deployed JWT claims, database grants, RLS state, or whether any external server process uses the service role against these tables. These remain deployment-level verification items. The Edge Function's global authenticated admin check is useful defence in depth, but it does not replace verification of the database helper and effective policies.

No source change to access-control logic was justified by this static review: the checked application path uses the authenticated caller context, and the reviewed SQL policies are admin-scoped. No live role-access probe, database query/mutation, inference, deployment or production change was performed. Retention remains undefined, and provider privacy approval remains **NOT GRANTED**.

## 33. Benchmark retention and deletion design review — 14 December 2026

The repository contains no benchmark retention duration, scheduled expiry job, archival workflow, or dashboard control for deleting completed runs. The current relational behaviour is material to any future retention design:

- Deleting a run cascades to its result rows (`innerme_evaluation_results.run_id ON DELETE CASCADE`).
- A result references its benchmark case with `ON DELETE RESTRICT`; deleting a case is therefore blocked while result rows still reference it.
- A run's optional `baseline_run_id` references another run with `ON DELETE SET NULL`; deleting a baseline does not delete dependent runs, but removes their baseline pointer.
- Authenticated users have no run-delete grant/policy in the reviewed SQL. Result deletion is granted only for admin rows carrying the `execution_error` flag. There is no authenticated policy for deleting scored results or completed runs.
- The dashboard currently has no run/result deletion affordance. Therefore the current application provides no ordinary admin self-service process for removing completed benchmark history.

A safe future retention mechanism should operate on whole completed runs rather than deleting individual scored results. It should preserve active/running or inconclusive runs, protect any run currently referenced as a baseline until dependent comparisons have been reconciled, and retain the fixed benchmark case catalogue independently. Any expiry operation should be auditable (who/what initiated it, run identifier, timestamp, reason, and policy version) and should be restricted to a dedicated server-side maintenance path or explicitly authorised admin action. It must not expose broad run deletion to ordinary authenticated clients. Before enabling it, test the cascade and baseline-reference behaviour against a disposable database and confirm how Supabase backups and point-in-time recovery affect the practical deletion outcome.

No retention duration is selected in this record. Choosing a period without an approved evaluation purpose, privacy/legal review, operational recovery requirements, and a decision on whether benchmark answers/rationales may contain personal information would be arbitrary. The retention decision must explicitly distinguish (1) active benchmark cases, (2) completed run summaries, (3) result prompts/answers/judge rationales, (4) operational error records, and (5) provider/platform backups and logs. Deleting rows from the primary database must not be described as deletion from backups or third-party systems unless those separate retention terms have been verified.

This is a design review only. No cleanup function, cron job, deletion UI, migration, or retention period was implemented. No database query/mutation, inference, deployment or production change occurred. Provider privacy approval remains **NOT GRANTED**.

## 34. Benchmark baseline integrity and retry lifecycle — 14 December 2026

The benchmark lifecycle review confirmed that the server selects the most recent completed run for the current benchmark version and provider model, then compares results by benchmark case ID. In-progress and inconclusive runs can be resumed by an explicitly supplied run ID, provided the run belongs to the authenticated administrator and matches the active benchmark version/provider. Previously scored results are retained; execution-error rows remain unresolved and are eligible for retry. The failure path checks for an already-scored row before writing an execution-error record, preventing a later request failure from overwriting a valid scored result.

The review identified a baseline-integrity gap: when the baseline run reported the expected total case count but its result query failed, the code silently continued with an empty baseline-result map. A baseline with missing result rows could also be used for aggregate deltas without confirming that every configured case had a corresponding result. The comparison path now fails closed if baseline-result retrieval fails or if the result set does not contain exactly one row for every configured benchmark case. It returns an error rather than producing a potentially misleading regression comparison. This is a source-code change only; no existing run was changed.

The retry path still relies on the database unique constraint on (run_id, case_id) and the RLS policy restricting result updates/deletes to admin-owned execution-error rows. This review did not exercise concurrent duplicate requests, provider timeout races, or live retry behaviour. Those require isolated disposable-database tests and bounded inference approval; no such tests were run.

No inference, database query/mutation, deployment or production change occurred. Provider privacy approval remains **NOT GRANTED**.

## 35. Benchmark concurrent execution and retry race review — 14 December 2026

Static source and SQL review found the following safeguards:
- The results table has a unique constraint on (run_id, case_id), preventing duplicate persisted result rows for the same case/run.
- The failure handler re-reads an existing result before recording an execution error and preserves an already-scored row when that row is observed.
- The retry update policy only permits an administrator to update a row that is currently marked with the execution_error flag. A concurrent update that has already converted the row to a scored result should therefore fail the row-level policy check rather than overwrite the scored result.
- Explicit resume requests are scoped to the authenticated administrator, active benchmark version, provider model and running/inconclusive statuses.

The unique constraint does not provide execution serialization. Two concurrent requests can both select the same resumable run and begin provider work for the same unresolved cases. The database prevents duplicate rows, but does not prevent duplicate inference/cost, overlapping writes, or competing run-summary updates. The source does not acquire a per-run database lock or use an atomic claim/lease for each case. No stale-running-run recovery lease was identified. This is a verified design limitation from static review, not evidence that a race has occurred.

No automatic concurrency patch was made. A reliable fix needs an atomic database-side claim/lease or per-run lock, explicit lease expiry/recovery semantics, and tests for duplicate resume, success-vs-error races, and competing summary writes. A client-side button disable or preflight read would not close the server-side race. Such a change requires a reviewed migration and isolated database tests; it was not applied or exercised here.

The review was static only. No provider inference, database query/mutation, deployment or production change occurred. Provider privacy approval remains **NOT GRANTED**.

## 36. Benchmark stale-run recovery and finalization review — 14 December 2026

The run lifecycle review found no automatic stale-running timeout, heartbeat, lease expiry, or recovery process. A run left in `running` after an interrupted request can remain resumable indefinitely. Runs marked `inconclusive` are also resumable, but no age-based rule distinguishes a recoverable interruption from an abandoned run. No arbitrary timeout was introduced because the correct threshold depends on request duration, provider cooldowns, and operational recovery policy.

The final benchmark summary update previously ignored its database error result and returned the computed run status anyway. That could report a completed/failed outcome to the caller even though the corresponding run row remained in an earlier state. The Edge Function now checks the final update result and returns an explicit error with the run ID if persistence fails. It does not claim finalization succeeded. The already-persisted case results remain available for a later retry/reconciliation.

Partial-progress update errors were already checked and surfaced. The stale-run problem remains open and needs a database-backed heartbeat/lease with an explicit recovery policy; client-side timeouts alone are insufficient. Concurrency locking and stale-run recovery should be designed together so an expired lease cannot allow an old worker and a new worker to write competing summaries.

This was a source-code change and static review only. No inference, database query/mutation, deployment or production change occurred. Provider privacy approval remains **NOT GRANTED**.

## 37. Benchmark result reconciliation and active-case consistency — 14 December 2026

The resume path loads saved result rows for a run, then compares their count with the currently active benchmark case catalogue. The run stores a benchmark version, but the result aggregation previously did not filter saved rows to the current active case IDs. If a case were retired and another activated without changing the benchmark version, a historical result for the retired case could be counted toward the current run's completion total. In an edge case, that could make the run appear complete while an active case remained unscored.

The resume path now builds the active case-ID set from the current configured cases and excludes rows for retired/inactive cases from both the initial saved-progress map and the post-execution persisted-result aggregation. This prevents stale rows from inflating the current run's completion count. The unique (run_id, case_id) constraint remains the database-level duplicate-row safeguard.

This is a defensive reconciliation fix, not a complete immutable benchmark snapshot. A stronger future design should bind each run to a versioned case-set manifest or persist the exact case IDs and rubric hashes used at run creation. The current active-case filtering also does not delete historical rows for retired cases.

Static source review only. No inference, database query/mutation, deployment or production change occurred. Privacy approval remains **NOT GRANTED**.

## 38. Benchmark case/rubric and baseline snapshot integrity — 14 December 2026

The benchmark run records a global `benchmark_version` and a knowledge snapshot hash, but does not persist a per-run manifest of the exact case IDs, case prompts, expected behaviour, rubric, signal lists, severity, or case-set hash. On resume, the function reloads the current active case definitions. The active-case-ID filter added in section 37 prevents retired case rows from inflating the denominator, but it does not detect edits to a still-active case's rubric or prompt, or additions/removals within the same global benchmark version. A resumed run can therefore combine scores produced against different case definitions.

A second baseline consistency gap was identified. The function selects the latest completed baseline before it locates an existing resumable run. When that run is resumed later, it can compare its earlier partial results against a newer completed baseline, even though the run row already stores the original `baseline_run_id`. The final regression summary can consequently describe a different comparison than the one associated with the run at creation.

No automatic patch was made because a safe correction requires treating the run's original baseline and case manifest as immutable. A follow-up schema design should persist a canonical case-set manifest/hash and use the run's stored baseline_run_id on every resume. For legacy runs without a manifest, the system should explicitly mark comparison inconclusive rather than silently asserting reproducibility. This is separate from the knowledge snapshot hash, which currently covers only a bounded set of active knowledge metadata and is not a content hash of every evidence statement.

Static repository review only. No inference, database query/mutation, deployment or production change occurred. Privacy approval remains **NOT GRANTED**.

## 39. Immutable benchmark manifest and baseline-pinning design — 14 December 2026

The next corrective change should be delivered as a coordinated schema, Edge Function, and test change. A partial implementation that writes a manifest but continues loading live case definitions on resume would not provide reproducibility.

### Proposed run snapshot

Add nullable run columns:
- `case_manifest` JSONB: ordered array of the exact case definitions used by the run, including case ID/key, title, category, prompt, expected behaviour, expected knowledge IDs, required/forbidden signals, rubric, and severity.
- `case_manifest_hash` text: SHA-256 of canonical JSON for that ordered manifest.

Canonicalisation must use a fixed property order, stable case ordering, explicit JSON representations for arrays/nulls, and UTF-8 bytes. Hash only the evaluation definition; do not include volatile timestamps. At run creation, persist the manifest and hash in the same insert as `benchmark_version`, `knowledge_snapshot_hash`, and `baseline_run_id`. At resume, load the manifest from the run row and verify its hash before any provider request. Do not reload current active case definitions as the source of truth for that run. If the manifest is absent or its hash does not match, stop before inference and mark the comparison unavailable; do not silently reconstruct a legacy manifest from today's catalogue.

### Baseline pinning

Select the latest eligible completed baseline only when creating a new run. Persist its ID once. On every resume, resolve only the run's stored `baseline_run_id`; never select a newer baseline. Validate that the pinned baseline is completed, uses the same benchmark version and provider protocol, has a valid manifest with the same hash, and has exactly one scored result for every manifest case ID. If any check fails, preserve the run's existing results but mark regression comparison inconclusive; do not substitute a different baseline.

### Legacy compatibility and migration

Existing runs have no trustworthy case manifest. Leave their new manifest columns null. They may be displayed and their saved results retained, but must not be resumed as reproducible evaluations or used as new regression baselines. A deliberate new run should establish a fresh baseline under the manifest protocol. Do not fabricate historical manifests from the current case catalogue.

### Integrity and testing requirements

- Add database-side protection against changing a non-null manifest/hash or baseline ID after run creation, including through authenticated dashboard/API updates.
- Ensure manifest size and case count are bounded by the existing maximum of 30 cases; validate every case field against the same provider payload bounds before persistence.
- Test canonical hash stability, case-order stability, edited rubric/prompt detection, added/removed case detection, malformed/tampered manifest rejection, legacy null-manifest handling, pinned-baseline reuse after a newer baseline exists, missing/incomplete baseline results, and zero provider calls when snapshot validation fails.
- Ensure partial and final aggregation use only manifest case IDs and preserve the original run's denominator.
- Keep the knowledge snapshot separate and label its present limitation: it hashes a bounded set of active knowledge metadata, not the full text/content of every knowledge record.

No schema or runtime implementation was applied in this step. This design is intentionally end-to-end because snapshot creation, resume loading, baseline resolution, database immutability, and regression tests must land together to avoid a misleading partial guarantee. Static review only; no inference, database query/mutation, deployment or production change occurred. Privacy approval remains **NOT GRANTED**.

## 40. Snapshot-integrity migration foundation — 14 December 2026

Added migration `20261214143000_innerme_benchmark_run_snapshot_integrity.sql` on the PR branch.

- Adds nullable `case_manifest` JSONB and `case_manifest_hash` columns. Existing rows remain null; no historical snapshot is invented.
- Constrains a supplied manifest to a JSON array of 1–30 cases and requires a lowercase 64-character SHA-256 value whenever a manifest is present.
- Adds a database trigger that rejects updates changing the manifest, its hash, or `baseline_run_id`. The baseline pin is immutable from initial insertion, including when its value is null.
- Leaves all existing run rows and result rows untouched.

The migration has not been applied to any database. It has not yet been wired into benchmark creation/resume logic, and the migration alone does not make current runs reproducible. Runtime canonicalisation, hash verification, pinned-baseline loading, legacy-run exclusion, and automated SQL/runtime tests remain required.

Repository correction note: an initial file-creation call targeted the default branch instead of the PR branch. That file was immediately removed in a follow-up commit on `main`; the migration was then created on the intended PR branch. The default branch has no remaining copy of this migration. No deployment or database operation occurred.

## 41. Benchmark manifest runtime implementation — 14 December 2026

The benchmark Edge Function now creates and verifies immutable case snapshots:

- New runs canonicalise the configured active cases in deterministic order, retain only the evaluation-definition fields, bound text and signal arrays to the same limits used by the provider-safe benchmark payload, and compute a SHA-256 digest.
- New run insertion persists the JSONB manifest and digest alongside the original baseline ID.
- Resume queries exclude legacy rows without manifests. If a requested resumable run has no manifest or its digest does not verify, the function returns a conflict before any benchmark provider request.
- Valid resumed runs replace the live active-case catalogue with the stored manifest. Saved-result filtering, pending-case selection, denominator and scoring then operate against that run-level snapshot.
- Baseline selection for new runs requires a matching manifest hash and a valid baseline manifest. On resume, the function resolves only the stored `baseline_run_id`, verifies its completed status, benchmark version, provider protocol, manifest digest and complete case-result set, and never substitutes a newer baseline.
- If the original pinned baseline is unavailable or invalid, regression comparison is marked inconclusive; no replacement baseline is selected.
- Legacy runs remain untouched and are excluded from automatic resume and baseline selection.

Added `innerme-benchmark-manifest.mjs` and Deno tests for deterministic ordering, hash stability, rubric-change detection, duplicate/empty-manifest rejection, field bounds and unknown-field exclusion. The InnerMe validation workflow now runs those tests without making provider calls.

### Implementation limitations and validation boundary

The manifest captures the bounded case-definition fields used by the benchmark. It does not snapshot the full content of every knowledge record; the separate knowledge snapshot hash retains its previously documented metadata-only limitation. Database immutability depends on applying migration `20261214143000_innerme_benchmark_run_snapshot_integrity.sql`; that migration has **not** been applied to any database. Until it is applied to the isolated test environment and verified there, the database trigger protection is present in source only.

This implementation has not been run against a database, and no live benchmark or model inference was performed. Exact-head CI is required before treating the runtime changes as validated. Privacy approval remains **NOT GRANTED**.


## 42. Benchmark manifest definition validation — 14 December 2026

A follow-up review tightened the canonical manifest builder before hashing or persistence:

- Reject duplicate case IDs and duplicate case keys.
- Reject cases missing a non-empty title, category, prompt, expected behaviour, or rubric instead of silently hashing an incomplete definition.
- Retain deterministic ordering and the existing bounded-field projection.
- Add regression coverage for duplicate case keys and missing rubric text.

This is a validation hardening change; it does not alter existing run rows. The manifest/runtime implementation remains dependent on applying the snapshot migration before the new insert path can succeed. No database query/mutation, inference, deployment or production change was performed. Exact-head CI is pending. Privacy approval remains **NOT GRANTED**.


## 43. Benchmark baseline pinning and legacy-run regression coverage — 14 December 2026

Extracted the run-snapshot and baseline checks into pure helpers in `innerme-benchmark-manifest.mjs`, then wired the Edge Function to use those same helpers.

- Run-manifest verification distinguishes old rows with both snapshot columns null from partially populated or tampered snapshots. Legacy rows cannot be resumed; an explicitly requested, owned legacy run now receives a specific HTTP 409 response with `legacy_run: true` and `provider_request_skipped: true`.
- Baseline selection distinguishes new runs from resumed runs. A new run may look up the latest eligible baseline. A resumed run can resolve only its stored `baseline_run_id`; a null or missing pin remains null and does not fall back to a newer baseline.
- Baseline metadata validation requires a valid baseline manifest with the same hash as the current run, completed status, matching benchmark version, matching provider model, and the expected total case count.
- Baseline result validation requires exactly one row for every manifest case ID. It rejects count mismatches, duplicate IDs, missing IDs, and unexpected IDs instead of allowing a `Map` to conceal duplicate rows.

Added provider-free Deno regression tests for legacy and partial snapshots, manifest tampering, pinned-baseline stability when a newer baseline exists, no-baseline pin preservation, compatible baseline acceptance, mismatched version/provider/hash rejection, and complete/incomplete/duplicate/extra result sets.

The runtime still validates snapshots and the pinned baseline before any benchmark provider request. These tests do not execute inference or contact a model provider. The snapshot migration `20261214143000_innerme_benchmark_run_snapshot_integrity.sql` remains unapplied to every database; database-side immutability is therefore still source-only. Exact-head CI is required before this change is treated as validated.

No database query/mutation, live inference, deployment or production change was performed. Privacy approval remains **NOT GRANTED**.


## 44. Benchmark-run foreign-key and deletion interaction review — 14 December 2026

Reviewed the canonical benchmark schema, retry-safety policy, snapshot migration and dashboard query paths.

- The original `baseline_run_id` relationship used `ON DELETE SET NULL`. That delete action would issue an update to the referencing run, conflicting with the snapshot trigger that makes `baseline_run_id` immutable.
- The snapshot migration now discovers and removes the existing foreign-key constraint by its referencing column, then recreates the relationship with `ON DELETE RESTRICT`. The canonical `supabase/innerme-evaluation.sql` schema uses the same `RESTRICT` rule for fresh schema setup.
- A baseline run therefore cannot be deleted while another run refers to it. Retention cleanup must remove dependent runs before their baseline runs; it cannot silently clear or replace a historical baseline pin.
- The existing `innerme_evaluation_results.run_id` foreign key remains `ON DELETE CASCADE`, so deleting an unreferenced run continues to remove its own result rows. The `case_id` relationship remains `ON DELETE RESTRICT`, protecting cases referenced by historical results.
- Authenticated table privileges on evaluation runs remain limited to SELECT, INSERT and UPDATE; there is no authenticated DELETE policy for runs. The dashboard query path has no run-delete action. The service role retains its existing elevated privileges, subject to the foreign-key restriction.
- Added a provider-free static regression test for the canonical FK action, migration FK replacement, unchanged result/case relationships, immutable trigger fields, and the absence of authenticated run-delete grants/policies.

### Operational consequence

This is a dependency-protection rule, not a retention schedule. No automatic run-retention or deletion process has been introduced. Any future cleanup routine must explicitly account for baseline dependencies, delete dependent runs first, and retain the existing result/case audit semantics. The static test does not replace applying and executing the migration in an isolated database to verify PostgreSQL behaviour.

No database query/mutation, migration application, live inference, deployment or production change occurred. The migration remains unapplied. Privacy approval remains **NOT GRANTED**.


## 45. Disposable PostgreSQL migration integration harness — 14 December 2026

Added `scripts/innerme-benchmark-snapshot-postgres.integration.sh` and a dedicated GitHub Actions job using a temporary PostgreSQL 16 service container.

The harness:
- Creates only the minimum local test scaffolding for the benchmark schema (`auth.users`, the three Supabase role names, and a harmless `is_swayphics_admin()` stub).
- Applies the checked-in canonical `supabase/innerme-evaluation.sql` schema to the ephemeral database.
- Replaces the baseline foreign key with a deliberately renamed legacy `ON DELETE SET NULL` constraint, so the migration is tested against the upgrade case rather than only a fresh schema.
- Applies `20261214143000_innerme_benchmark_run_snapshot_integrity.sql`.
- Checks PostgreSQL's actual constraint metadata for `ON DELETE RESTRICT` and confirms the nonstandard legacy constraint was removed.
- Exercises the database trigger and referential behaviour: changing a pinned baseline is rejected; deleting a referenced baseline or case is rejected; deleting an unreferenced run cascades to its result rows; the baseline can be deleted after its dependent run is removed.

The dedicated CI job uses no Supabase URL, service-role key, production credential, provider endpoint or external database. The container is created for the workflow job and discarded when that job ends. This is a database integration test against a disposable PostgreSQL service, not an application to the InnerMe Test or production Supabase project.

### Exact-head integration result

The disposable PostgreSQL job passed on PR head `fe894fd3fe27e136e9f78fb1f1f6ab0c47ddffa6`. The job confirmed the server was PostgreSQL **16.16**, applied the canonical schema, recreated the legacy `SET NULL` foreign key with a deliberately nonstandard name, applied the snapshot migration twice, and then exercised the database behaviours described above.

The job log confirmed:
- The legacy foreign key was replaced by `ON DELETE RESTRICT`.
- Updating `baseline_run_id` was rejected by the immutable-run trigger.
- Deleting a referenced baseline or referenced benchmark case was rejected.
- Deleting an unreferenced run cascaded to its result rows.

The dedicated PostgreSQL integration job and the companion Edge Function type-check/health job both concluded **success** on that exact commit. The authenticated runtime smoke test, site validation, email/push validation, Paystack QA, and Yoco disposable QA also concluded **success** on that commit.

This test used only the temporary GitHub Actions PostgreSQL service. No Supabase database was queried or mutated, no live inference occurred, and no deployment or production change was made. Privacy approval remains **NOT GRANTED**.


## 46. Benchmark concurrency and stale-run recovery review — 14 December 2026

A follow-up source review after the snapshot migration test confirms that immutable case and baseline snapshots do not serialize concurrent execution.

### Verified current behaviour

- The Edge Function selects an existing run in `running` or `inconclusive` state by owner, benchmark version and provider protocol. There is no atomic server-side claim before the function proceeds into case execution.
- The dashboard disables its own Run button while one request is active in that page. This is a UI-level guard only; a second tab, browser session or direct authenticated request is not serialized by it.
- Two requests can therefore read the same unresolved case set and both issue provider calls for the same case. The unique `(run_id, case_id)` result constraint prevents two persisted rows for that pair, but it does not prevent duplicate inference/cost.
- Scored results are written with an upsert on `(run_id, case_id)`. Competing workers can both complete provider work and the later upsert can replace the earlier score/answer for that case.
- Partial and final run summaries are updated by run ID without a claim/fencing token or compare-and-swap condition. Concurrent workers can overwrite each other's aggregate status and summary.
- The failure path performs a read before writing an execution-error row. This protects a scored row if that row is already visible at read time, but does not serialize the read/write sequence against another worker that is still completing the same case.
- There is no heartbeat, claim lease, or stale-run recovery process. An interrupted `running` or `inconclusive` run can remain eligible for resume indefinitely.

These are source-level race conditions and design gaps. They do not establish that duplicate execution has occurred in a live environment.

### Why no lease duration was selected

A safe lease needs to outlive the longest legitimate invocation while expiring soon enough to recover an abandoned run. Supabase's current hosted Edge Function documentation gives a 150-second request idle timeout and a wall-clock limit of 150 seconds on Free or 400 seconds on Pro and above. The project's applicable plan has not been verified, and a worker's wall-clock duration includes waiting on external I/O. Those published limits therefore do not establish a safe lease duration for this project.

References:
- Supabase Edge Functions limits: https://supabase.com/docs/guides/functions/limits
- Supabase Edge Function shutdown reasons: https://supabase.com/kb/troubleshooting/edge-function-shutdown-reasons-explained

No arbitrary timeout or lease expiry has been introduced.

### Required correction before enabling concurrent benchmark use

The corrective design should be delivered as a single schema/runtime/test change:

1. Atomically claim a run in PostgreSQL before any benchmark provider call, with a cryptographically random claim token and the authenticated admin identity.
2. Fence every case-result write, execution-error transition, partial-summary update and final-summary update using that current claim token. A worker whose token has been replaced must not be able to persist results or summaries.
3. Renew a heartbeat while the worker is active. Lease duration and renewal cadence must be set only after confirming the project's Edge Function plan and agreeing an operational recovery threshold.
4. Permit stale-claim recovery only after the configured lease expires, and require the claim token to change atomically when ownership transfers. If a policy-backed lease is not approved, use explicit administrator recovery with an auditable reason rather than silently taking over a running claim.
5. Add PostgreSQL integration tests for simultaneous claims, token fencing after takeover, duplicate case execution, success-versus-error races, competing summary writes, heartbeat renewal, and interrupted-worker recovery.
6. Keep the unique result constraint as a final integrity guard; it is not a substitute for execution serialization.

The dashboard's local button disable may remain as a usability improvement, but it must not be treated as the security or concurrency boundary.

### Current disposition

The concurrency and stale-run recovery gaps identified in this review have now been addressed in the PR branch by the database-backed claim/fencing implementation recorded in section 47. The implementation remains unmerged and undeployed; it is not active in either Supabase project. Privacy approval remains **NOT GRANTED**.


## 47. Benchmark execution claim, concurrency fencing and stale-run recovery implementation — 14 December 2026

Implemented a database-backed execution claim for paired benchmark runs in migration `20261214173000_innerme_benchmark_run_claim_fencing.sql`, wired it into the benchmark Edge Function, and added provider-free static and disposable PostgreSQL regression tests.

### Claim and serialization behaviour

- Each request creates a cryptographically random UUID fencing token and must acquire a claim before reading saved progress or making any benchmark provider call.
- The claim is an atomic conditional update of the run row. It records the token, authenticated owner, claim time and expiry.
- Claims expire after **450 seconds**. The currently documented maximum hosted Edge Function wall-clock duration is 400 seconds; the additional 50 seconds is a safety margin. The request processes one unresolved benchmark case at a time and renews the claim immediately before starting that case. The lease is not based on an unverified project plan. Reassess it if Supabase changes its published execution limits or if the benchmark request is changed to process multiple cases per invocation.
- A database advisory transaction lock serializes claims for the same authenticated owner, benchmark version and provider protocol, including separate run IDs created by overlapping new-run requests.
- If a competing new run loses that owner/protocol claim race, the claim RPC deletes only its newly created empty candidate row, and only when it has no result rows or dependent runs. A request that is resuming an existing run never deletes the existing run; it receives a conflict and skips provider requests.
- A request resuming the same run cannot acquire a second live claim. A claim may be taken over only after the previous lease has expired. The new claim replaces the token, so writes from the previous worker are fenced.
- Authenticated table-level INSERT and UPDATE on evaluation runs are revoked. The runtime receives a column-scoped INSERT grant that excludes claim metadata. Run-summary and lifecycle updates are performed only through the claim-token-fenced summary RPC; no direct authenticated UPDATE grant remains. Claim metadata can be changed only through the claim/renew/release RPCs.

### Owner-bound fencing

- Claim, renew and release RPCs require an authenticated Swayphics administrator and scope the run to `auth.uid()` and `created_by`.
- Run-summary and lifecycle updates require the current, unexpired token and the same authenticated user who owns the claim.
- Every scored-result upsert and execution-error write carries the current claim token. A database trigger rejects inserts/updates when the token is absent, stale, expired, or belongs to a different authenticated user.
- During an active claim, result deletion is also fenced to that owner/token. Once the claim has been released or expired, the existing retryable execution-error cleanup path remains available.
- Normal partial/final summary writes call the dedicated summary RPC with both the run ID and current claim token. The RPC verifies the authenticated owner, administrator status, claim owner, unexpired lease and a fixed summary-field allowlist. A stale token returns no successful update.
- The browser button's local disabled state remains a usability measure only; the database is the concurrency boundary.

### Lease and interruption behaviour

The request renews its claim before the provider work for its unresolved case. Normal partial/final paths release the claim after the run state is persisted. If the Edge Function is terminated before release, the lease expires after 450 seconds, after which a new request can atomically take over. An old worker cannot write after expiry or after a new token has replaced its token.

No client-side timer or browser state is relied upon for ownership. The lease value is fixed in the migration and covered by a static regression test against the published 400-second maximum plus a 50-second margin. If the platform maximum changes, this value and the test must be reviewed before further use.

### Integration evidence

The dedicated GitHub Actions PostgreSQL 16.16 service applies the canonical benchmark schema, reconstructs a legacy `ON DELETE SET NULL` baseline relationship, applies the snapshot migration twice, and applies the claim/fencing migration twice. It then verifies:

- Legacy baseline-FK conversion to `ON DELETE RESTRICT`, immutable snapshot fields, case/baseline delete restrictions and result-row cascade.
- Only one worker acquires a live claim for the same run.
- A second new-run candidate for the same owner/version/provider cannot claim concurrently and is discarded only while empty.
- A second administrator cannot use the current owner's token to update the run summary or insert a benchmark result.
- An unclaimed or expired run cannot accept summary changes.
- A replacement worker can take over after expiry; the stale token cannot write results or summaries.
- The current owner can renew/release the claim; a stale owner/token cannot renew or release it.
- Retryable execution-error cleanup remains possible after claim release.

On PR head `60973350d5711cbb3f73e7ceca0a128b4e9509ce`, both jobs in **Validate InnerMe Edge Function** passed: the Deno source/type-check and static test job, and the PostgreSQL 16.16 migration/claim integration job. The job log includes explicit PASS notices for owner-token enforcement, competing new starts, lease takeover, stale result fencing, renew/release and retry cleanup.

At the time of this record update, site validation, authenticated runtime smoke, email/push validation and Paystack QA also passed on that exact head. The Yoco disposable QA workflow was still in progress; no outcome is inferred for it. Vercel continued to report its independent build-rate-limit failure; it was not changed.

### Deployment and privacy boundary

All PostgreSQL migration execution described here occurred only in a temporary GitHub Actions service container, which is discarded after the job. The claim/fencing migration has **not** been applied to InnerMe Test or production Supabase. The updated Edge Function has **not** been deployed. No live benchmark inference, external provider call, production database query/mutation or production change occurred.

This implementation is a technical concurrency safeguard, not privacy approval. Keep PR #442 open, draft and unmerged pending the outstanding privacy, contractual, billing and release gates. Privacy approval remains **NOT GRANTED**.


## 48. Supabase role, RPC and fencing-token access review — 15 December 2026

A read-only catalogue audit of the connected **Swayphics InnerMe Test** project identified two compatibility details that the earlier PostgreSQL fixture did not model: Supabase's default function ACLs grant EXECUTE to API roles unless the migration revokes it, and the actual service_role is configured with BYPASSRLS and broad table privileges. The disposable integration fixture now recreates the relevant default function grants and the service_role attribute.

### Permission changes on the feature branch

- Claim, renewal, release and run-summary RPCs explicitly revoke EXECUTE from PUBLIC, anon and service_role, and grant it only to authenticated.
- Trigger-only helper functions revoke EXECUTE from all API roles, including service_role.
- Authenticated run insertion is column-scoped to the fields used by the Edge Function. Claim token, owner and lease fields are excluded.
- Authenticated SELECT on the run and result tables is replaced with explicit column grants. The fencing token and run-claim metadata are not returned through the authenticated Data API.
- Authenticated direct UPDATE on runs is revoked. The new innerme_update_benchmark_run_summary SECURITY DEFINER RPC performs summary updates only after checking the current administrator, run owner, claim token, live lease and an allowlist of writable fields. The run trigger also rejects summary writes that do not execute as the summary RPC owner, including direct service_role writes.
- The Edge Function now calls that RPC for partial and final summaries rather than filtering REST updates on the token column. This preserves stale-worker fencing without exposing the token to ordinary authenticated reads.

The SECURITY DEFINER summary RPC is intentional: it is the narrow write boundary needed after direct table UPDATE has been removed and the token column is no longer readable by authenticated clients. Its public/anonymous/service-role execution is revoked, its search path is empty, its write fields are allowlisted, and the function enforces user/admin/token/lease predicates. Review any authenticated-SECURITY-DEFINER linter finding in the context of these restrictions as part of the release review; do not treat the RPC as an unrestricted endpoint.

### Staging compatibility and validation boundary

The live read-only audit confirmed that InnerMe Test currently has **none** of the `innerme_evaluation_*` benchmark tables. Its migration history does not contain the benchmark base schema, `20261011185833` retryable-error timestamp migration, `20261214143000` snapshot migration or `20261214173000` claim migration. The canonical benchmark setup currently exists as non-versioned SQL in `supabase/innerme-evaluation.sql` and `supabase/innerme-benchmark-retry-safety.sql`; these prerequisites must be put into a coherent migration chain and applied in order before the snapshot/claim migrations can be considered for an isolated staging application. No such application has been attempted.

The disposable PostgreSQL test now also checks Supabase-style function default grants, authenticated column privileges, token non-disclosure, service-role direct claim INSERT/UPDATE rejection, direct summary-write rejection, a successful current-token summary RPC call, stale-token rejection and rejection of an unapproved update field.

On code head `cd58fdaf01c4fd73e43e5deea234a59a17ed20a5`, all six GitHub workflow groups completed successfully: InnerMe Edge Function validation (TypeScript/source checks plus 13 benchmark claim regression tests and the disposable PostgreSQL migration/claim integration), authenticated runtime smoke, site validation, email/push validation, Paystack live-integration QA and PostgreSQL provider-isolation regression, and all three Yoco disposable-QA jobs (Deno, SQL grammar, isolated Supabase migration and transaction scenarios). The PostgreSQL run confirmed the summary RPC accepts the active token and rejects stale tokens and unapproved fields; service_role cannot directly insert or update claim metadata or bypass the summary RPC. Vercel continues to report its separate build-rate-limit failure; it has not been changed.

The staging audit was read-only. No benchmark migration was applied, no database data was modified, no Edge Function or Worker was deployed, and no provider inference was run. Production Supabase was not queried or changed. PR #442 remains open, draft and unmerged. Privacy approval remains **NOT GRANTED**.


## 49. Execution-plan provider payload minimisation — 17 December 2026

The execution-plan request now separates server-side record resolution from the content submitted to Gemini.

### Provider-facing projection

- Workspace collections are reduced to controlled status, numeric value and date metadata. Record UUIDs are replaced with request-local aliases such as `lead_1` and `communication_1`; the UUID-to-alias and alias-to-UUID maps remain server-side.
- The approved decision retains bounded title, decision and expected-impact text so the planner has an objective. Before transmission, the server redacts known names, emails, phone numbers and address values collected from the currently loaded workspace rows. It also applies pattern-based redaction for URLs, email addresses, phone-number-like strings and UUIDs.
- Knowledge records no longer send titles, statements, constraints or application text to the provider. The provider receives opaque knowledge aliases and bounded similarity metadata only. Source IDs remain in server-side lookup maps.
- Decision evidence types are restricted to the supported workspace/knowledge type set, and evidence references must resolve to request-local aliases before they are included in the prompt.
- Regression tests cover known workspace identifiers, contact patterns, URLs, UUIDs, knowledge source text, alias retention and source non-mutation.

### Limitations

This is task-specific data minimisation, **not comprehensive DLP or PII detection**. It cannot reliably identify a person's name, address or other personal detail that is absent from the currently loaded workspace values or that does not match the implemented patterns. Approved decision text remains free-form after best-effort screening. Do not claim that the payload is guaranteed to contain no personal information, and do not treat this change as legal or provider privacy approval. Review any future change to the fields, evidence sources or workspace collections before use.

### Validation and release boundary

On code commit `68038a416d4873c8005b79cc7db4347caecad460`, **Validate InnerMe Edge Function** run `50114525465` completed successfully. The source/type-check job passed, including the existing execution-workspace alias test and the new decision-text and knowledge-payload regression tests. The disposable PostgreSQL benchmark migration job also passed.

The broader PR suite still had unrelated failures at the same head: the service-catalogue pricing sync assertion in `Quote editor, arithmetic and SQL contracts`, and a 25-second timeout while the browser smoke job fetched published dashboard assets. These are not execution-plan payload test failures and remain separately tracked.

No live model inference, staging redeployment or production write was performed for this change. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 50. Proposal drafting bound to authoritative lead records — 17 December 2026

The `draft_proposal` Edge Function previously accepted a browser-supplied lead object and assessment alongside a lead ID. The handler used those supplied values to construct the Gemini prompt without verifying that they belonged to the selected database row. This allowed a mismatched or altered client payload to influence proposal content while returning the requested lead ID.

### Implementation

- The dashboard now sends only `action` and `lead_id` when requesting a proposal draft.
- The Edge Function validates the lead ID as a UUID and loads the selected lead through the caller's authenticated Supabase client, preserving the existing administrator/RLS boundary.
- Lead identity, service interest, estimated value and assessment fields are taken exclusively from that database row. Browser-supplied `lead` or `assessment` properties are ignored.
- Missing or inaccessible leads return a non-disclosing 404 before a provider request. Database lookup errors fail closed with a generic response.
- The response includes the verified lead ID and the bounded assessment snapshot used in the provider prompt. The dashboard checks that the response ID matches the selected lead and stores that returned snapshot with the proposal, rather than saving its potentially stale browser copy.

### Regression coverage and validation

The mocked proposal integration test supplies deliberately spoofed lead and assessment fields while the mocked Supabase lookup returns a different authoritative row. It asserts that Gemini receives the database values, not the spoofed values, and that the lookup is filtered by the requested UUID. A separate test confirms that a missing or inaccessible lead is rejected before any Gemini request. Existing proposal response, malformed-output, fallback and quota-gate tests remain covered.

On code commit `5b433c81d8a59dad8c3494f27994f30e1bd18714`, **Validate InnerMe Edge Function** run `50116030003` completed successfully:
- Deno source/type checks and the combined InnerMe tests passed, including **99 passed, 0 failed** across 25 steps.
- Proposal response-contract, authoritative-record binding and missing-lead fail-closed tests all passed.
- Disposable PostgreSQL benchmark migration validation passed.

### Remaining boundary

This change addresses record integrity, not the separate provider privacy risk from free-text assessment fields. The authoritative assessment remains free text and may contain personal information; it is still subject to the outstanding assessment minimisation/PII review. This implementation is branch-only and does not constitute privacy or legal approval.

No production write, staging redeployment or live model inference was performed. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 51. Proposal assessment free-text minimisation — 17 December 2026

Proposal drafting uses the selected lead's authoritative database record, but its assessment fields are administrator-maintained free text. Those fields can still contain contact details or identifiers embedded in research notes, recommendations or source references. The provider payload now applies task-specific redaction before sending those fields to Gemini.

### Controls

- The Edge Function reads the selected lead's contact name, email and phone through its authenticated/RLS-scoped lookup. Those values are used only as server-side redaction inputs; the payload builder does not include the fields in its provider-facing lead object.
- All proposal assessment text fields are normalised, length-bounded and screened for exact known contact values, email-address patterns, phone-number-like strings, URLs and UUIDs.
- URL paths and query strings are omitted in full, rather than forwarded as source references. The assessment narrative remains available to the model, but any matching contact strings are replaced with a neutral omission marker.
- The same sanitised assessment object is used for the provider prompt and returned as the proposal's `assessment_snapshot`. The dashboard stores that snapshot rather than the raw browser copy.
- Regression coverage confirms that useful business context remains while known names, email addresses, phone numbers, URLs and UUIDs are absent. The source lead and assessment objects are not mutated.

### Limitations

This is **best-effort minimisation, not comprehensive PII detection or DLP**. It can redact the selected lead's known contact values and common identifier patterns, but it cannot guarantee detection of arbitrary third-party names, addresses, account identifiers or sensitive details written in free text. A name or address not present in the selected lead's contact fields may remain. Do not claim that the assessment is guaranteed to be free of personal information. A privacy-reviewed input contract or approved processing basis is still required before provider use can be considered approved.

### Validation and release boundary

On code commit `682c6d8d3d1fa4fcc398f7548089c0bb7ed0180c`, **Validate InnerMe Edge Function** run `50116868791` completed successfully:
- Deno source/type-check and the complete combined InnerMe test suite passed: **99 passed, 0 failed** across 25 steps.
- The proposal provider-payload redaction test passed.
- The authoritative-lead and missing-lead integration tests passed.
- The disposable PostgreSQL benchmark migration job passed.

This evidence validates the branch code and test fixtures. It is not live inference, staging verification, provider approval or a legal assessment. No live model inference, production database write or deployment was performed for this change. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 52. Decision-intelligence provider payload minimisation — 17 December 2026

The Phase 8 `decision_intelligence` action previously sent broad workspace row objects directly to Gemini. This included lead/contact fields, communication and email content, arbitrary row text, existing decision text, existing candidate titles/decisions and free-text retrieved knowledge. Workspace rows were sliced by count but not projected to an approved field contract.

### Provider-facing contract

- Workspace records are now projected to opaque request-local aliases and controlled status, numeric-value and date metadata. Names, contact details, messages, email subjects/bodies, notes, references and arbitrary columns are not included.
- The administrator's question is bounded and screened for known workspace contact values and common email, phone, URL and UUID patterns.
- Retrieved knowledge is limited to bounded title, statement, evidence-level, constraint and similarity fields. Known workspace contact values and common direct-identifier patterns are screened before transmission; arbitrary source-only fields and source IDs are excluded from the provider payload.
- Existing candidate titles and decision descriptions remain server-side. Only the count of current candidate records is sent to Gemini, and duplicate-title checks remain server-side.
- The prompt requires opaque evidence aliases. The server resolves each alias back to the authoritative UUID before saving the candidate evidence. Unknown or invented aliases cannot resolve and are discarded.
- Generated decision fields and evidence explanations are screened with the same known-value and pattern rules before candidate records are persisted.

### Regression coverage

Provider-payload tests verify workspace UUID aliasing, field allowlisting, removal of direct contact values and raw communication text, knowledge aliasing and redaction, exclusion of arbitrary private fields, and source non-mutation. A separate generated-text test verifies screening of known contact values and common identifier patterns.

### Validation and remaining limitations

On code commit `71d50e103f04ec8e178c2f1dce0cf726d0c399f1`, **Validate InnerMe Edge Function** run `50118007086` completed successfully:
- Deno source/type-check and the complete combined InnerMe suite passed: **101 passed, 0 failed** across 25 steps.
- Both new decision-intelligence payload and generated-text tests passed.
- The disposable PostgreSQL benchmark migration job passed.

This is task-specific minimisation, not comprehensive PII detection or DLP. A person or sensitive value not present in the loaded contact fields and not matching a known pattern may remain in a free-text administrator question or knowledge statement. Workspace business names are intentionally not sent in this contract; that reduces record-specific narrative detail in exchange for limiting identity exposure. Provider privacy approval remains **NOT GRANTED**.

No live model inference, production database write, staging redeployment or production deployment was performed for this change. PR #442 remains open, draft and unmerged.


## 53. Authenticated workspace-chat text screening — 17 December 2026

The authenticated workspace chat already used a provider-safe field allowlist and fetched email bodies only for explicit email-content requests, with at most three selected message bodies and an 800-character body limit. However, free-text fields retained by that allowlist, explicit email excerpts, the current admin question, conversation history and retrieved knowledge could still contain direct identifiers.

### Provider request screening

- The request now collects known contact names, email addresses, phone numbers and address values from the authenticated workspace rows loaded for that turn. It does not use business names as contact identifiers.
- The current administrator question, each retained history turn, the system prompt (including retrieved knowledge evidence) and the compacted provider workspace are screened before Gemini submission.
- Recursive workspace screening preserves `id` and `*_id` fields for joins and record references, while screening free-text values for known contact strings and common email-address, phone-number, URL and UUID patterns.
- Explicit email-content requests retain the existing limit of three selected bodies, each capped at 800 characters, but those excerpts now receive the same screening before provider transmission.
- Regression coverage verifies that known contact strings and common patterns are removed from free text while record IDs, foreign keys and business context remain unchanged.

### Limitations

This is best-effort screening, not comprehensive PII detection or DLP. Unknown personal names, sensitive information not present in the loaded workspace, or unusual identifiers that do not match the implemented patterns may remain. Business names are intentionally retained for operational context. Explicit email excerpts remain free text and still require provider-retention, contractual and legal review. The Cloudflare workspace fallback remains disabled; this change does not authorise it.

### Validation and release boundary

On code commit `8aa23f8aedfe595b44dc66418bf8b4650c7cdfaf`, **Validate InnerMe Edge Function** run `50118615708` completed successfully:
- Deno source/type-check and the complete combined InnerMe suite passed: **102 passed, 0 failed** across 25 steps.
- The new provider-workspace text-screening test passed.
- The disposable PostgreSQL benchmark migration job passed.

No live model inference, staging redeployment, production database write or production deployment was performed for this change. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 54. Public visitor-chat input minimisation — 17 December 2026

The unauthenticated public visitor-chat route has no authenticated workspace context and does not load private lead, client, communication or mailbox records. However, the visitor's current message and browser-supplied transcript are free text and may contain personal contact details.

### Provider-facing controls

- The raw current message is checked against the existing 1,400-character request limit before sanitisation. The provider receives the bounded, sanitised version.
- The browser transcript remains limited to the four most recent valid user/assistant turns, each capped at 600 characters. Each retained turn is screened before the transcript is used for diagnostic classification or provider submission.
- Both current input and retained transcript text are screened for common email-address, phone-number-like, URL and UUID patterns. Source objects remain unchanged.
- The server-side public diagnostic ledger is built from the sanitised transcript and carries controlled topic labels only.
- The server-generated quality-repair directive is also screened before being added to a provider request.
- Existing public-chat origin/session checks, server-side rate limiting and provider quota reservation remain in place. The public path still does not read authenticated workspace data.
- A mocked integration test captures the actual Gemini request and verifies that contact-pattern sentinels in both the current visitor message and history are absent, while the visitor's underlying request (logo/branding) remains available to the model.

### Limitations

This route cannot resolve arbitrary names, addresses or other identifiers against an authenticated workspace because it intentionally has no such workspace access. It performs pattern-based screening only. Names, addresses, or sensitive details that do not match the implemented patterns may remain in the provider request. Do not claim comprehensive PII detection or DLP. This control does not establish consent, a legal basis, provider retention terms or privacy approval for external processing.

### Validation and release boundary

On code commit `06c3d432c345134e72167f7d8a9c10cfd4caf172`, **Validate InnerMe Edge Function** run `50119687820` completed successfully:
- Deno source/type-check and the complete combined InnerMe suite passed: **104 passed, 0 failed** across 25 steps.
- The public visitor payload unit test passed.
- The mocked end-to-end public-chat test confirmed the submitted Gemini request excludes the specified contact patterns from current input and prior transcript.
- The disposable PostgreSQL benchmark migration job passed.

No live provider inference, production database write, staging redeployment or production deployment was performed for this change. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 55. Judge-calibration provider guard and batching — 17 December 2026

The Phase 6A judge-calibration path previously used a direct Gemini `fetch` call rather than the shared `guardedGeminiFetch` path. It requested up to 9,000 output tokens, did not use the shared 24 KB request-size guard or daily quota reservation, had no shared 20-second provider timeout, and retained a portion of the upstream error body in `judgeErrors`.

### Controlled implementation

- Calibration cases remain complete units. They are grouped into sequential request batches; a case and its candidate answers are never split across batches.
- Every batch is measured using the serialized UTF-8 provider request envelope before submission. The implementation caps each batch at 12 candidate answers, 18,000 request bytes and 1,800 output tokens.
- Each Gemini call now uses `guardedGeminiFetch`, which enforces the approved-model list, shared 24,000-byte hard limit, 2,048-token hard output ceiling, daily provider quota reservation and 20-second timeout.
- The 1,800-token batch output target is intentionally below the shared 2,048-token maximum. The smaller 18 KB request budget leaves headroom under the shared 24 KB provider cap.
- Batch results are validated against the exact opaque `candidate_id` values included in that batch. Unknown, duplicate, missing or malformed candidate evaluations are rejected. The server maps valid IDs back to the original case and candidate records before persistence.
- A quota guard rejection, malformed response, incomplete batch or exhausted retry leaves that judge's overall evaluation incomplete. The calibration run is not treated as a pass unless both judges return a complete set for every candidate.
- Transient provider failures are retried at most once per batch. Guard-blocked requests and invalid responses are not retried as though they were provider outages.
- Raw upstream provider error bodies are no longer captured in calibration error summaries. Errors use bounded status/category labels rather than possible echoed request content.
- The existing separate calibration result tables and `benchmark_baseline_modified: false` behaviour remain unchanged.

### Regression coverage

The new helper tests verify that the 25-case synthetic fixture is split into bounded batches without losing or duplicating cases/candidates, request byte measurements match the exact serialized body, output-token targets remain below the shared guard ceiling, whole cases stay together, oversized individual cases fail closed, and the batch resolver uses the blind provider `candidate_id` contract.

### Validation and remaining limits

On code commit `1c773f9f4170d971e86cf950138e62e69564d421`, **Validate InnerMe Edge Function** run `50121437298` completed successfully:
- Deno source/type-check and the complete combined InnerMe suite passed: **107 passed, 0 failed** across 25 steps.
- Both judge-calibration batching tests and the candidate-ID contract test passed.
- The disposable PostgreSQL benchmark migration job passed.

This is CI/source validation only. No live calibration provider request was made to measure actual response completeness, and no new live inference, staging redeployment, production write or production deployment was performed. The shared Gemini daily reservation ceiling remains 40 requests per UTC day across Gemini actions. A calibration may become inconclusive if its batch/retry requests encounter that shared limit; quota exhaustion must not be interpreted as a judge-quality failure. Provider privacy approval remains **NOT GRANTED**. PR #442 remains open, draft and unmerged.


## 56. Remaining standalone provider-call boundary — 17 December 2026

A source-wide review of the current PR branch found no direct Gemini `generateContent` or streaming call remaining in `supabase/functions/swayphics-ai/index.ts` outside the shared `guardedGeminiFetch` wrapper. The judge-calibration bypass has been moved to that wrapper and the public, authenticated, proposal and decision paths now submit through the common guard.

The only separate direct Gemini request found in application source is `scripts/innerme-routing-experiment.mjs`. It is a standalone **manual-only synthetic experiment**, not an Edge Function request path. It has its own explicit bounded contract:
- fixed approved model list and four synthetic prompts (eight provider calls maximum);
- one sequential provider request at a time, with a ledger reservation persisted before each request;
- one run per UTC day in the isolated InnerMe Test ledger; a failed/interrupted run does not trigger a same-day retry;
- no provider retries, a 40-second request timeout, a 4 KB serialized request cap and a 256-token output cap;
- dedicated `INNERME_TEST_GEMINI_API_KEY` from a separate Google test project with billing disabled, plus a service-role key only for the isolated InnerMe Test Supabase project;
- provider API key in the `x-goog-api-key` request header, not the URL;
- prompt text and model answers excluded from the ledger and console output. Only aggregate signals, latency, token counts and error codes are stored.

The standalone script cannot reuse the Edge Runtime's `guardedGeminiFetch`; its controls are intentionally independent and narrower. The manual workflow does not run as a PR inference step. Its PR checks execute only syntax/unit tests and a dry run without reading secrets or contacting Gemini/Supabase.

The separate `innerme-retrieval-smoke-test` helper also does not directly call Gemini: its chat cases POST to the isolated `swayphics-ai` function endpoint. Its quota preflight is advisory; the target function's shared quota reservation and provider guard remain the atomic enforcement point. The isolated normal-chat workflow likewise calls the deployed isolated function rather than an external Gemini endpoint directly.

### Validation

On code commit `958de33345bb641ce1c9be57029d9bba5d88f596`, **Validate InnerMe Edge Function** run `50122103115` completed successfully. The routing experiment's new request-contract tests passed, including approved-model enforcement, key-header placement and size-limit rejection. The complete InnerMe Deno/type-check job and disposable PostgreSQL migration job both passed.

No live provider call was made by these PR checks. The eight-call experiment itself was not executed, and no production/staging deployment or database mutation was performed. This isolated experiment remains a reviewed exception, not an alternative production provider route. Provider privacy approval remains **NOT GRANTED**.


## 57. Knowledge-acquisition UI aligned with disabled drafting gate — 17 December 2026

The Edge Function has kept free-text learning and knowledge-draft generation disabled pending provider privacy review. The acquisition UI previously inserted a source record, attached its excerpt to an acquisition task, verified the source and then called the disabled `generate_knowledge_draft` action. The server correctly returned `PROVIDER_PRIVACY_REVIEW_REQUIRED`, but the UI presented the overall workflow as failed even though the source and task changes had succeeded. The verified-source queue also continued to show an active draft-generation button that could only receive the same 409 response.

### Controlled UI behaviour

- The acquisition module now has an explicit local drafting gate aligned with the Edge Function's closed provider flag.
- While drafting is disabled, the source form is labelled **Save source & verify**, not "verify & draft".
- Saving a source still creates the source record, records the excerpt against its task and invokes the existing human source-verification RPC. This is an intentional completed workflow; the verified source remains available in the acquisition queue.
- After successful source verification, the UI reports that drafting is paused, reloads the acquisition queue, and does not call `generate_knowledge_draft`.
- A task already in `source_verified` displays the paused explanation, not an enabled draft-generation button.
- The manual draft handler checks the local gate before any request. The Edge Function's server-side gate remains authoritative and rejects direct/bypassed requests before it reads the acquisition task or calls a provider.
- Knowledge verification, embedding and publication controls for already-existing drafts are unchanged.

### Regression coverage and validation

A new Node regression test checks the closed UI gate, the source-verified queue's disabled branch, the no-generation source-save path and the manual handler's fail-closed guard. The test is included in **Validate InnerMe Edge Function** and the UI module is syntax-checked.

On code commit `0277989a0fe8a2e340d3fb7d409bcec540c9e167`, **Validate InnerMe Edge Function** run `50135205973` completed successfully:
- Deno source/type-check and the combined InnerMe suite passed: **107 passed, 0 failed** across 25 steps.
- The disposable PostgreSQL benchmark migration job passed.
- The knowledge-acquisition UI regression test passed.

### Persistence and release boundary

The source record, source excerpt and source-verification status intentionally remain stored after this workflow. This change does not delete valid, human-reviewed source work and does not create a generated knowledge draft or publish live knowledge. The Edge Function still fails closed for every provider-based free-text learning/drafting path.

No provider inference, database write, staging deployment or production deployment was performed for this code change. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 58. Phase 3 data classification and risk assessment — 17 December 2026

A source- and schema-based classification register has been added at `docs/innerme-data-classification-and-risk-register.md`. It classifies the InnerMe data estate using four internal levels: Public (C0), Internal (C1), Confidential (C2) and Restricted (C3). Direct identifiers, authentication credentials, payment/banking identifiers and unreviewed free text are treated as C3. CRM/commercial records and unpublished knowledge are C2 unless they contain C3 fields.

### Key findings

- Authenticated chat, proposal assessments, public visitor messages, feedback and some decision/knowledge text remain C3 because arbitrary personal or sensitive content may be embedded in free text. Pattern screening is not a complete DLP control and does not downgrade the source classification.
- Business names, CRM statuses, amounts and other commercial workspace metadata remain C2 even when record UUIDs are replaced with aliases. Aliases are pseudonyms, not anonymisation.
- Embeddings inherit the classification of their source text. The `innerme-knowledge-embed` Edge Function reads active `embedding_text` records and generates `gte-small` vectors through the Supabase AI runtime; vectorisation is not treated as de-identification.
- Generated outputs inherit the highest classification of their inputs. Proposals, decisions and answers may reproduce source information and remain subject to human review before sharing or execution.
- Provider telemetry is classified C1 in the reviewed schema because it stores routing/usage metadata rather than prompts, answers, client records or credentials. Retention and privileged-access monitoring still require confirmation.
- The main admin login and dashboard source still persist access/refresh JWTs in `localStorage`. This remains a separate high-priority session/XSS risk; no claim is made that the Phase 2 provider payload controls mitigate it.
- The provider privacy/contract, retention, location/subprocessor, deletion, staging-parity, benchmark-provenance and admin-session gates remain open.

### Decision and limitations

Phase 3's initial classification and qualitative risk prioritisation are recorded. The actual deployed database and sample records were not inspected, and no production query or mutation was made. Accordingly, the register is not a legal classification opinion or proof that any data class is absent from a particular record. Unknown text is handled conservatively as C3.

**Release decision remains HOLD:** customer-personal-information use, live provider inference and production routing remain blocked. Privacy approval remains **NOT GRANTED**. PR #442 remains open, draft and unmerged.


## 59. Phase 4 provider-facing data contract specification — 17 December 2026

The source-backed contract matrix is recorded in `docs/innerme-provider-data-contracts.md`. It specifies individual payload contracts rather than treating all InnerMe provider traffic as one generic prompt.

### Contracts documented

Authenticated workspace chat, public visitor chat, aggregate daily briefing, metadata-only follow-up drafting, authoritative-lead proposal drafting, decision intelligence, execution-plan generation, controlled action proposals, synthetic judge calibration, disabled feedback/knowledge drafting, disabled Cloudflare fallback, the isolated paired-model routing experiment and Supabase AI `gte-small` embeddings.

### Material findings

- The shared Gemini guard enforces the model allowlist, 24,000-byte request envelope, 2,048-token output ceiling, 20-second timeout and 40-request UTC-day quota. These are resource controls, not privacy approval.
- Follow-up drafting's final provider projection excludes contact fields and free-text communication/email bodies even though the server-side source object temporarily contains them.
- Controlled action proposals currently send resolvable database UUIDs for plan, step, workspace and contact references. Decision intelligence and execution-plan generation use opaque aliases instead. Treat the UUIDs as pseudonymous C2 identifiers; further minimisation is required.
- Cloudflare's code model constant `@cf/google/gemma-4-26b-a4b-it` differs from the Cloudflare model currently allowed by quota SQL (`@cf/meta/llama-3.1-8b-instruct-fp8`). The route remains disabled; reconcile model/quota contracts before reactivation.
- A minimal raw-message Gemini copywriting helper has no active call site in the reviewed snapshot. It must not be wired in as a generic fallback without a constrained and screened input contract.
- Workspace/public chat, proposal/decision text and knowledge evidence retain C3 residual risk because heuristic screening is not complete DLP. Supplier terms, retention, transfer, processing location and subprocessor evidence remain open.

### Decision

The field-level provider data-contract design is documented. No provider contract is accepted, no privacy/provider approval is granted, no C3 processing is authorised, Cloudflare and knowledge-learning gates remain closed, and the isolated routing experiment remains unexecuted. The specification does not enable inference, staging or production traffic.

PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 60. Phase 5 controlled-action provider identifier minimisation — 17 December 2026

The controlled-action proposal path previously included real, resolvable database UUIDs in the Gemini prompt for the approved plan, decision, execution steps, workspace rows, contacts and knowledge evidence. This differed from decision-intelligence and execution-plan generation, which already used opaque aliases.

### Implementation

The `buildInnerMeSafeActionPlanningPayload` helper now assigns request-local aliases and holds both alias-to-UUID and UUID-to-alias mappings server-side:

- Plan and governing decision: `plan_active`, `decision_active`.
- Execution steps and linked tasks: `step_1`, `task_1`, etc.
- Workspace records: `lead_1`, `client_1`, `project_1`, `task_1`, `follow_up_1`, `quote_1`, `invoice_1`, `enquiry_1`.
- Knowledge references: `knowledge_1`, etc.
- Contact directory: contact type, opaque record alias and bounded status only.

Gemini receives only the alias-backed plan, step, workspace, contact-directory and knowledge projections. Server-side mapping objects are not included in the serialized provider prompt.

When the model returns an action proposal, the Edge Function resolves every supplied client/project/lead/contact/evidence alias back to its authoritative UUID before checking workspace membership, resolving the server-side contact/email, and inserting the proposal. Unknown aliases are rejected or cause the proposed item to be skipped; raw UUIDs returned by the model do not resolve through the alias map. The stored proposal continues to use the real plan, step, contact, workspace and evidence IDs inside Supabase.

The change does not send the contact email to the model. The email address continues to be obtained from the server-side contact directory after alias resolution. Proposal types remain restricted to `create_task` and `send_email`.

### Approval and execution boundaries

The existing safeguards are unchanged: only approved/active plans are considered; steps must pass the run-controller readiness/dependency/verification rules; duplicate proposals are checked; action types remain allowlisted; generated proposals remain `proposed` and require confirmation; execution remains a separate authenticated, policy-gated operation. The alias change does not execute tasks or send email.

### Regression coverage and validation

- The provider-payload unit test covers opaque aliases for plan, decision, step, linked task, workspace rows and knowledge; it verifies UUID mappings remain server-side, malformed IDs are omitted, free text/contact sentinels are absent, and source records are not mutated.
- A new handler-level static regression suite checks that the real provider prompt serializes only the alias-backed projections, that client/project/lead/contact/evidence aliases are resolved before validation/persistence, that recipient email remains server-side, and that explicit confirmation/execution controls remain in place.
- The new static test is part of `Validate InnerMe Edge Function`.

On exact code/test head `200353dacc033b41f31f69683296d876a2cd9f62`, **Validate InnerMe Edge Function** run `50139117033` completed successfully:
- Type-check/source/health job passed.
- Combined InnerMe regression suite passed: **107 passed, 0 failed** across 25 steps.
- The handler-level action-alias tests passed.
- The disposable PostgreSQL benchmark migration job passed.

### Remaining qualification

Aliases reduce direct identifier exposure but do not anonymise the business data being processed. Statuses, amounts, due dates, step metadata, proposal purpose/message text and other generated content may remain Confidential or Restricted depending on their source. This is a field-minimisation control, not DLP, provider approval or a lawful-processing determination.

No provider inference, email send, live proposal write, staging deployment or production deployment was performed for this code change. PR #442 remains open, draft and unmerged. Provider privacy approval remains **NOT GRANTED**.


## 61. Cloudflare writing route state and model/quota reconciliation — 17 December 2026

A follow-up source trace clarified the precise Cloudflare disposition after the Phase 4 contract matrix described the route too broadly.

### Verified current code state

- `isCloudflareEligibleWritingRequest()` in `innerme-provider-routing.mjs` always returns `false`. The Edge Function derives `cloudflareWritingEligible` directly from this predicate. Therefore the authenticated Cloudflare writing gateway branch and the subsequent Gemini copywriting fallback branch are unreachable in the current source snapshot.
- `CLOUDFLARE_WORKSPACE_FALLBACK_ENABLED` is `false`, and `tryCloudflareFallbackForGeminiQuota()` returns `null` without invoking its callback. Direct Cloudflare workspace fallback is disabled separately.
- The Cloudflare gateway Worker fixes its model to `@cf/google/gemma-4-26b-a4b-it`. The Edge Function's `CLOUDFLARE_MODEL` constant matches that value.
- The shared quota SQL still permits only `@cf/meta/llama-3.1-8b-instruct-fp8` for Cloudflare, with 8,000-byte and 100-request/day limits. A Gemma reservation would fail with `model_not_approved`.
- A raw-message Gemini copywriting fallback helper has a syntactic call site behind `cloudflareWritingEligible && !result`. Since the eligibility predicate is always false, that call site is not reached now. It sends the raw `message` if the gate were changed; it must not be re-enabled without a separately constrained and privacy-reviewed input contract.

### Decision

No Cloudflare or fallback Gemini traffic was run as part of this review. No quota migration, model change, gateway deployment or provider configuration was changed. The current hard-false writing gate and disabled direct workspace fallback remain in place. Do not change the quota allowlist simply to make this dormant route work. Any future activation requires provider/privacy approval, a safe fallback design, a reconciled model/quota contract and provider-payload regression tests.

The Phase 4 provider contract matrix has been corrected to distinguish active, dormant and hard-disabled paths. Privacy approval remains **NOT GRANTED**.
