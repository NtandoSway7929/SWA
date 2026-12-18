# InnerMe provider-facing data contracts

**Governance phase:** 4 — Provider data-contract design  
**Review date:** 17 December 2026  
**Source snapshot:** PR #442, code commit \`0635f7a36940af624c599697c29ab64a8437be80\`  
**Status:** Source-backed specification only. It does not enable a provider, approve data processing, or authorise inference or deployment.

## 1. Contract principles

InnerMe has separate provider contracts for separate tasks. There is no universal safe prompt.

- **Allowlisting** controls which fields can be sent.
- **Compaction** limits prompt size and record volume.
- **Pattern screening** removes known values and recognisable patterns. It is not complete DLP.
- **Opaque aliases** hide database UUIDs from the model while the server retains reversible mappings. They are pseudonyms, not anonymisation.
- **Provider approval** requires separate purpose, legal, contractual, security, retention, location, transfer and business-owner evidence.

Every contract below describes what the current feature branch sends, then states the minimum release requirement. A field present in code is not automatically an approved field.

## 2. Shared Gemini envelope

All active Gemini \`generateContent\` and chat streaming requests in \`supabase/functions/swayphics-ai/index.ts\` pass through \`guardedGeminiFetch\`.

| Control | Current branch limit |
|---|---|
| Model allowlist | \`gemini-3.8-flash\`, \`gemini-3.5-flash-lite\`, \`gemini-3.1-flash-lite\` |
| Serialized request body | 24,000 bytes maximum after permitted compaction |
| Output | 2,048 tokens hard maximum |
| Request budget | 40 Gemini reservations per UTC day |
| Timeout | 20 seconds at the shared guard |
| Request body | Must be an inspectable JSON string |
| Fail-closed conditions | Unapproved model, malformed body, oversized envelope, missing/unavailable quota infrastructure or exhausted quota |
| Retry/fallback | Some task callers make one fallback attempt after HTTP 429/503; every attempt re-enters the guard and consumes its own reservation |
| Telemetry | Request correlation, task/provider/model, attempt, outcome, HTTP status, latency, token counts and bounded error/fallback codes; no prompt/answer fields in the reviewed telemetry schema |

These are resource and routing controls, not privacy controls. A 24 KB prompt is not necessarily a safe prompt. The shared guard does not determine whether the input contains personal information.

## 3. Task-specific contracts

### 3.1 Authenticated workspace chat

**Purpose:** Answer an authenticated administrator using current workspace evidence.

**Provider/models:** Gemini. Routine stateless requests use \`gemini-3.5-flash-lite\`; history, focused records, long or complex/high-consequence requests use \`gemini-3.8-flash\`. One bounded fallback may use the other model.

| Component | Current provider-visible content |
|---|---|
| Administrator question | Up to 4,000 characters; known workspace contact values and common identifier patterns are screened. |
| Conversation history | Up to 4 recent user/assistant turns, each at most 600 characters; known values/common patterns are screened. |
| System instruction | InnerMe role, operating/evidence rules, relevant knowledge context and optional roadmap details; screened against known workspace contact values. |
| Workspace | Progressive workspace context from the action retrieval plan. Provider-safe compaction applies record/field allowlists, array and string limits, omits retrieval diagnostics and duplicate transcript context, then screens known contact values and common patterns. |
| Focused record | Type and ID are included in a focused-record directive. The full \`focused_record.record\` object is omitted from provider-safe compaction. |
| Email content | Excluded by default. Explicit email intent may load up to 3 selected bodies, each capped at 800 characters before final context compaction. |
| Output | Chat text or stream; request target 1,800 tokens, bounded by the shared 2,048-token maximum. |

The workspace may retain business names, project/task/quote labels, statuses, dates, amounts and selected notes/subjects. Explicit email intent can include selected email-body excerpts. Unknown personal information embedded in retained text may survive screening.

**Classification:** C2 plus C3 wherever unstructured user/history/record text or selected email content is present.

**Release requirement:** No C3/customer-personal information until a reviewed DLP/input contract, lawful processing basis, provider contract and disclosure/retention/transfer approvals exist. Pattern screening alone is insufficient.

### 3.2 Public visitor chat

**Purpose:** Answer website visitors without access to authenticated workspace records.

| Component | Current provider-visible content |
|---|---|
| Current message | Required, 1–1,400 characters; common email/phone/URL/UUID patterns screened. |
| History | Up to 4 valid user/assistant turns, each at most 600 characters; common patterns screened. |
| Diagnostic context | Controlled topic labels only; transcript content remains in the bounded conversation history. |
| System context | Public Swayphics service guidance; no CRM or mailbox retrieval. |
| Output | Structured JSON; request target 1,600 output tokens, subject to the shared 2,048 maximum. |

The route validates website origins and session format, hashes session/network identifiers before rate-limit storage and checks the public rate limit before provider transmission. These controls do not make visitor text anonymous.

**Classification:** C3 for message/history content; C2 for pseudonymous session/rate-limit metadata.

**Release requirement:** Approve visitor notice, purpose, retention/deletion and provider transfer terms. Do not claim this route is free of personal information.

### 3.3 Daily briefing

**Purpose:** Summarise a server-verified daily workspace snapshot. Gemini does not determine which records exist or calculate the underlying totals.

**Provider fields:** validated date; allowlisted numeric metrics (open pipeline value, active leads, overdue follow-ups, due today, overdue invoices, new enquiries, quotes awaiting response); allowlisted revenue metrics/counts (pipeline, quotes-awaiting value, outstanding cash, overdue follow-up pipeline, open leads, overdue invoice/follow-up counts); up to 8 priority category labels (60 characters each); read-only flag.

No row-level leads, clients, contacts, communications, emails or invoice details are part of the briefing snapshot payload.

**Output:** JSON \`headline\` (90-character instruction, server returns at most 120) and \`summary\` (320-character instruction, server returns at most 360); 320 output-token request.

**Classification:** C2: aggregated financial/pipeline metrics remain confidential business data.

**Release requirement:** Keep the allowlist exact, reject unknown metric keys and confirm aggregate values are approved for the selected supplier.

### 3.4 Follow-up drafting

**Purpose:** Draft one WhatsApp or email follow-up for a selected lead/client. This operation is read-only and does not send or save the draft by itself.

**Final provider payload:** channel; record type; record status; numeric estimated value; next-follow-up date; up to 8 recent communication metadata rows (channel, direction, date); up to 8 recent email metadata rows (direction, date); up to 6 related quote rows (status, amount, valid-until date).

The server-side source object temporarily contains additional record/contact fields and recent communication/email subjects and bodies. The final \`buildInnerMeSafeFollowupDraftPayload\` allowlist excludes those fields and excludes direct record IDs.

**Output:** JSON \`subject\` and \`message\`; message capped at 1,800 characters and subject at 180; 700 output-token request.

**Classification:** C2 for status/value/date/commercial context. The source is C3, but the final provider projection excludes contact details and source free text.

**Release requirement:** Preserve sentinel tests proving contact fields and communication/email text never appear in the serialized provider payload. A human must review any generated text before sending.

### 3.5 Proposal drafting

**Purpose:** Draft a reviewable proposal from one selected lead's authoritative record.

**Source binding:** Browser sends only a UUID. The server fetches the lead using the authenticated/RLS-scoped Supabase client. Browser-supplied lead/assessment properties are ignored. Missing/inaccessible leads fail before a provider request.

| Provider field | Bound |
|---|---:|
| Business name | 160 characters |
| Service interest | 120 characters |
| Estimated value | finite number |
| Business assessment | 1,200 characters |
| Research findings | 1,200 characters |
| Swayphics solution | 1,200 characters |
| Recommended services | 800 characters |
| Research/source reference text | 800 characters; URL patterns/URLs are omitted |

Known contact name/email/phone from the selected lead are redacted across text fields. Common email, phone-like, URL and UUID patterns are screened. Contact fields themselves are excluded. This is best-effort: unrecognised names, addresses, third-party identifiers and sensitive narrative may remain.

**Output:** JSON \`title\`, \`subject\`, \`content\`; returned with the verified lead ID and redacted assessment snapshot. The dashboard saves the result as a draft requiring administrator review; it is not automatically sent.

**Classification:** C2 business context and C3 free-text assessment unless reliably reviewed/minimised.

**Release requirement:** Do not submit personal/sensitive assessment text under the current heuristic-only contract. Preserve authoritative-record lookup, spoofing/missing-record tests, redaction tests and human review.

### 3.6 Decision intelligence

**Purpose:** Generate up to 5 ranked decision candidates for administrator review.

**Provider-visible fields:**
- Screened administrator question, up to 1,600 characters.
- Workspace records projected to opaque request-local aliases, enumerated status, finite numeric values and date metadata.
- Up to 10 knowledge records: alias, title (160), statement (800), evidence level (40), constraints (400), similarity clamped to [0,1] and rounded to 3 decimals. Text is screened for known workspace identifiers and common patterns.
- Existing candidate details are withheld; only a count is supplied.
- UUID-to-alias maps remain server-side.

**Output:** Up to 5 decision candidates with bounded title/decision/context/rationale, expected impact, evidence aliases, controlled effort/urgency/confidence values, recommended next action and priority. Evidence aliases are resolved server-side and output text is screened before candidates are saved. Live decisions are not changed automatically. Request target 1,800 output tokens.

**Classification:** C2 workspace metrics; C3 question and knowledge free text where it may contain personal information.

**Release requirement:** Verify knowledge source provenance, personal-data content and third-party usage rights. Unknown free text is not de-identified merely because common patterns were screened.

### 3.7 Execution-plan generation

**Purpose:** Convert one active approved decision into a draft execution plan. Planning does not create tasks, send messages or mutate the operational workspace.

**Provider-visible fields:**
- Decision title (160), decision text (700), expected impact (400), controlled effort/urgency/confidence/priority/status, and up to 8 evidence references by opaque alias.
- Workspace records: leads (40), follow-ups (60), quotes (40), invoices (60), enquiries (40), communications (60), email messages (60), tasks (50), clients (40), projects (40), payments (40), active experiments (20), existing decisions (20), insights (20).
- Each row has opaque alias, enumerated status, finite numeric value where allowed and one approved date field where allowed.
- Up to 10 knowledge aliases plus similarity only; no knowledge title/statement/constraints/application text is submitted.
- Known workspace contact values and common email/phone/URL/UUID patterns are screened from decision text.

**Output:** Model is asked for 3–8 steps; server rejects more than 8 and requires at least 3. Evidence aliases are checked and resolved server-side, then the plan is saved as draft. The caller requests 2,600 output tokens; shared guard clamps to 2,048.

**Classification:** C2 status/value/date metadata; C3 decision text if it contains personal or sensitive content.

**Release requirement:** Review whether per-record commercial values are needed or can be aggregated. Keep UUID maps server-side. Do not reintroduce knowledge source text without a separate content/rights/privacy contract.

### 3.8 Controlled action proposals

**Purpose:** Convert ready execution-plan steps into action proposals requiring separate approval. Allowed types are \`create_task\` and \`send_email\`.

**Provider-visible fields:** plan/decision identifiers and status/duration/effort/urgency/confidence/risk; step IDs/order/due offsets/risk/status/linked-task IDs; bounded workspace rows for leads/clients/projects/tasks/follow-ups/quotes/invoices/enquiries; and contact directory entries containing contact type, database ID and status only. Retrieved knowledge metadata includes its database identifier and evidence level.

**Important difference:** The initial implementation sent resolvable database UUIDs for plans, steps, linked tasks, workspace rows and contacts. The Phase 5 remediation now replaces those provider-visible references with request-local aliases for plan, decision, step, linked task, workspace and knowledge records, and uses contact aliases in the provider contact directory. The server retains the UUID mappings and resolves model-returned aliases before validating and persisting action proposals. The resulting database records continue to use authoritative UUIDs server-side.

**Output:** Up to 8 proposals, only \`create_task\` or \`send_email\`, each requiring confirmation. The server validates references and resolves the selected contact from its own directory. Recipient email is not sent to the model. Action proposal generation does not execute the action; execution requires a separate approval/execution workflow. Request target 2,200 tokens, clamped to 2,048.

**Classification:** C2 due to resolvable IDs and confidential business context; step/notes text may elevate to C3.

**Release requirement:** Prefer request-local aliases and server-side resolution for IDs. Add regression tests proving raw UUIDs are absent before any provider approval, while preserving correct server-side mapping and approval gates.

### 3.9 Judge calibration

**Purpose:** Evaluate model answers against benchmark cases. This is C1 only when all inputs are synthetic and provenance-verified.

**Provider-visible fields:** bounded case title/category/prompt/expected behaviour/signals/rubric/severity plus bounded candidate answer text and selected knowledge evidence.

**Batch controls:** at most 12 candidate answers, 18,000 serialized bytes and 1,800 requested output tokens per batch. Complete cases remain together. The shared guard adds its model, 24,000-byte, 2,048-token, quota and timeout limits. Candidate IDs must be unique and returned exactly; batches execute sequentially and are merged server-side. Prompt/answer content is excluded from the provider-usage telemetry schema.

**Classification:** C1 only while fixtures are synthetic; real client conversations, CRM data, mail or transcripts make the source C2/C3 and fall outside this contract.

**Release requirement:** Maintain fixture provenance and reject real customer data.

### 3.10 Feedback, knowledge drafting and closed-loop learning

**Current status:** Disabled. \`INNERME_FREE_TEXT_LEARNING_PROVIDER_ENABLED\` and \`INNERME_KNOWLEDGE_ATTRIBUTION_PROVIDER_ENABLED\` are false. Provider-based generation actions fail closed with a privacy-review-required response. The source-acquisition UI now saves/verifies sources without calling the disabled generation action.

No provider-facing free-text schema is approved for feedback, corrections, source excerpts, knowledge gaps, learning candidates or closed-loop experiment outcomes. Their existence in internal storage is not permission to submit them to a model.

**Classification:** C3 by default.

**Release requirement:** Keep disabled until source provenance, personal-data minimisation, third-party rights, purpose, retention, human verification and supplier terms are reviewed.

### 3.11 Cloudflare Workers AI writing/workspace fallback

**Current disposition: fail-closed and dormant in the reviewed source snapshot.**
- \`isCloudflareEligibleWritingRequest\` always returns \`false\`. The Edge Function derives \`cloudflareWritingEligible\` directly from this predicate, so the writing-gateway branch and the subsequent Gemini copywriting fallback branch are both unreachable with the current implementation.
- \`CLOUDFLARE_WORKSPACE_FALLBACK_ENABLED\` is \`false\`, and \`tryCloudflareFallbackForGeminiQuota\` returns \`null\` without invoking its callback. The direct workspace fallback is disabled separately.
- The authenticated Cloudflare gateway request code exists in \`index.ts\`, and the gateway Worker is configured with a fixed model, but the caller cannot enter that path while the eligibility function remains hard-false.
- A \`requestGeminiCopywritingFallback\` helper has a syntactic call site inside the same hard-false writing branch. If eligibility were changed, it would place the raw administrator \`message\` directly into a Gemini prompt without the workspace-chat screening contract. It is unreachable today, but must not be re-enabled or treated as an approved fallback without a new constrained input contract, DLP review and regression coverage.
- The isolated Gemini-quota workspace fallback helper remains disabled separately.

**Model/quota discrepancy:** \`CLOUDFLARE_MODEL\` in \`innerme-provider-routing.mjs\` and the model fixed in \`innerme-ai-gateway/src/index.js\` are both \`@cf/google/gemma-4-26b-a4b-it\`. The shared quota SQL currently permits only \`@cf/meta/llama-3.1-8b-instruct-fp8\`, with 8,000-byte and 100-request/day limits. A Gemma reservation would fail with \`model_not_approved\`. This is fail-closed today, not a live provider route.

**Reactivation rule:** Keep the eligibility function hard-false and workspace fallback disabled. Do not change the SQL allowlist simply to make the dormant route work. Before any activation, first obtain provider/privacy approval, replace or separately approve the raw-message Gemini fallback, reconcile code/Worker/quota model identifiers and limits, then add exact provider-payload and routing tests.

### 3.12 Isolated paired-model routing experiment

**Purpose:** Manual-only test using 4 fixed synthetic prompts across 2 Gemini models.

| Contract field | Bound |
|---|---|
| Models | \`gemini-3.5-flash-lite\`, \`gemini-3.8-flash\` |
| Total provider calls | 8 maximum; 4 cases × 2 models; sequential |
| Serialized request | 4,096 bytes maximum |
| Output | 256 tokens maximum |
| Timeout | 40 seconds |
| Retry | None |
| Ledger | Isolated InnerMe Test Supabase project; aggregate/per-case usage metadata |
| Prompt/answer persistence | Not stored |
| Execution | Manual opt-in only; not run in this review |

This direct-fetch script is separate from \`guardedGeminiFetch\`. Its fixed synthetic corpus, dedicated test key/project, call/byte/output caps, no-retry behaviour and isolated ledger are the controls. Do not introduce real client prompts or run it against production.

### 3.13 Knowledge embeddings via Supabase AI

**Purpose:** Embed active knowledge records with pending/error embedding status. This is not a Gemini generative-model request.

**Input:** \`innerme_knowledge.embedding_text\` after bearer-token validation and active-admin verification.

**Processing/output:** Supabase AI \`gte-small\`, mean pooling and normalisation, with 384-dimensional vectors stored alongside model/version/status metadata using server-side access.

**Classification:** The vector inherits the highest classification of its source text. Embedding is not anonymisation.

**Release requirement:** Confirm current Supabase AI processing terms, region, retention, vector/table access, deletion propagation and backup treatment. A successful embedding does not approve source-text use in a generative prompt.

## 4. Cross-contract exclusions

The following are prohibited from provider-visible payloads unless a separate, reviewed task contract explicitly authorises a narrowly scoped exception:

- Access/refresh JWTs, service-role/secret keys, Gemini API keys, Cloudflare credentials, email credentials or other authentication material.
- Passwords, recovery tokens, private keys, API tokens, bank login credentials or payment-card security values.
- Direct contact email addresses, phone numbers and postal/residential addresses.
- Full email/message bodies, call transcripts, customer correspondence, private notes or attachments, except where a future approved feature defines exact fields, recipients, purpose and limits.
- Raw \`select(*)\` rows, arbitrary JSON objects or unreviewed database columns.
- Server-side UUID-to-alias maps, private access/RLS decisions, quota secrets or provider credentials.
- Unpublished knowledge source text or third-party excerpts without rights and processing approval.
- Real customer data in benchmark/judge fixtures without separate approval.

These are design requirements, not a claim that every current path already satisfies them. Controlled action proposals are the known UUID exception and require additional minimisation.

## 5. Minimum future provider contract

Before approving any provider action, create a versioned machine-readable contract and corresponding regression tests. Each contract must specify:

1. Purpose, business/data owner and retention purpose.
2. Exact provider product, legal supplier, account/project, model, region and processing location.
3. Top-level/nested fields, data types, source tables, record limits and per-field character limits.
4. Excluded fields, direct identifiers, credentials, arbitrary text and attachment/file behaviour.
5. Maximum source classification and the control preventing C3 transmission; heuristics must not be described as guarantees.
6. Deterministic transformations: allowlisting, redaction, aggregation, aliasing and evidence-reference resolution.
7. Complete serialized request-byte budget, output-token ceiling, timeout, call count, daily quota, retry/fallback and streaming rules.
8. Output schema, field limits, validation, persistence destination, human-review state and side-effect authority.
9. Metadata-only telemetry, request correlation, access controls, logging and retention.
10. Provider training/use terms, retention, deletion, region, onward transfer, subprocessors and backup treatment.
11. Secret handling, authentication, tenant separation, least privilege and request-integrity boundaries.
12. Synthetic regression fixtures, negative sentinel tests, current provider contract evidence, legal review, staging parity and accountable approval.

No C3 processing contract is approved by this repository review. C2 processing also remains blocked pending supplier and legal approval, even when a narrow field allowlist exists.

## 6. Supplier approval evidence checklist

| Evidence | Gemini | Cloudflare Workers AI | Supabase AI embeddings |
|---|---|---|---|
| Exact provider/model/account inventory | Partially in source | Model/Worker in source; account/plan pending | \`gte-small\` runtime identified; terms pending |
| Current DPA/processing terms | Open | Open | Open |
| Training/use of submitted data for selected service/account | Open | Open | Open |
| Retention/deletion terms | Open | Open | Open |
| Region and onward transfer | Open | Open | Open |
| Subprocessors and change notification | Open | Open | Open |
| Incident, security and support-access terms | Open | Open | Open |
| C2 purpose/field allowlist approved | Open | Open | Open |
| C3 exclusion/DLP independently validated | Open | Open | Open |
| Staging deployment parity | Open | Open | Open |
| Data-subject deletion and backup treatment tested | Open | Open | Open |
| Billing/quota/plan limits confirmed | Open | Open | Open |

## 7. Contract gaps to resolve

1. Authenticated workspace chat is the broadest active contract. Its retained labels, notes, business-brain evidence and selected email excerpts may contain C3 content despite screening.
2. Controlled action proposals disclose real, resolvable UUIDs. Prefer aliases and server-side resolution or obtain a documented exception.
3. Cloudflare code model and quota SQL allowlist do not match. Reconcile before activation.
4. The dormant minimal Gemini copywriting helper sends the raw message and is not an approved active route. Do not wire it in without constrained/screened input.
5. Proposal, decision and public-chat screening is heuristic. Do not claim complete PII removal.
6. Retrieved knowledge may include third-party material. Verify licence, attribution and supplier processing rights before prompt inclusion.
7. Embeddings are a separate processing operation. Confirm supplier region, retention, deletion and vector access.
8. Source control in Git does not prove deployed version parity. Verify staging version/config before any provider test.

## 8. Governance decision

**Phase 4 specification:** documented.  
**Provider contract acceptance:** NOT APPROVED.  
**C3/customer-personal-information processing:** BLOCKED.  
**Cloudflare writing/workspace fallback:** DISABLED.  
**Free-text learning/drafting and secondary attribution:** DISABLED.  
**Manual routing experiment:** NOT RUN; synthetic-only/test-only.  
**Live provider inference, staging deployment and production routing:** NOT AUTHORISED by this specification.

This document is a source-backed design, not a DPA, POPIA assessment, supplier certification or permission to transmit data. Current provider terms, account configuration, processing locations, retention, subprocessors and deletion terms require authoritative evidence and legal review.

## 9. Source files reviewed

- \`supabase/functions/swayphics-ai/index.ts\`
- \`supabase/functions/swayphics-ai/innerme-provider-payloads.mjs\`
- \`supabase/functions/swayphics-ai/innerme-context-compaction.mjs\`
- \`supabase/functions/swayphics-ai/innerme-provider-routing.mjs\`
- \`supabase/functions/swayphics-ai/innerme-judge-calibration.mjs\`
- \`supabase/functions/swayphics-ai/innerme-workspace-intelligence.mjs\`
- \`supabase/functions/innerme-knowledge-embed/index.ts\`
- \`supabase/migrations/20261012160000_innerme_provider_usage_telemetry.sql\`
- \`supabase/migrations/20261012163000_innerme_zero_cost_provider_guard.sql\`
- \`scripts/innerme-routing-experiment.mjs\`
- \`docs/innerme-data-classification-and-risk-register.md\`
- \`docs/innerme-provider-privacy-approval-record.md\`
