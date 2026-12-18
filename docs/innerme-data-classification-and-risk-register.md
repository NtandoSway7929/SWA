# InnerMe data classification and risk register

**Phase:** 3 — Data classification and risk assessment  
**Review date:** 17 December 2026  
**Evidence snapshot:** PR #442 feature branch, commit \`cdb7c2fb7e2153894939b93fbc51747917d72872\`  
**Status:** Source- and schema-based assessment. Not a live data inspection, penetration test, legal opinion, POPIA certification or provider approval.

## 1. Purpose and scope

This register classifies the data categories that InnerMe can read, store, transform, embed, send to a model provider or return to an administrator or visitor. It covers the current Swayphics AI Edge Function, its browser clients, the knowledge-embedding function, provider telemetry, the isolated routing experiment and the relevant admin session flow.

The assessment is based on source files, SQL artifacts and the Phase 2 provider-payload review. No production rows, customer records, prompts, mailbox contents, database exports or live provider requests were inspected for this Phase 3 document. A field being present in a schema or query proves that the application can access it; it does not prove that a particular record contains a particular type of personal information.

The classification scheme below is an internal handling scheme. It is not a statutory classification prescribed by POPIA, and its labels do not determine whether a processing activity has a lawful basis.

## 2. Classification scheme

| Class | Name | Meaning | Default handling |
|---|---|---|---|
| C0 | Public | Information deliberately published for unrestricted public access and approved for that use. | May be used for public-facing assistance, subject to source, copyright and accuracy controls. |
| C1 | Internal | Non-public operational or technical information that would cause limited harm if disclosed. Includes verified synthetic test fixtures and metadata-only operational telemetry where it cannot identify a person or disclose business records. | Restrict to authorised staff and approved systems. Do not publish without review. |
| C2 | Confidential | Non-public Swayphics, prospect, client or partner business information, commercial records, internal strategy, unpublished knowledge, source/licensing records and business-linked metrics. | Minimise and restrict. External processing requires a documented purpose, approved provider/contractual basis and an explicit field-level allowlist. |
| C3 | Restricted | Direct personal information, authentication credentials, secrets, payment/banking identifiers, private email/message content, or unstructured text whose contents are not known and may contain personal or sensitive information. | Do not place in external generative-model prompts. Keep access tightly limited. Use purpose-specific screening and an approved processing basis before any exception. |

**Conservative assignment rule:** classify an unstructured text field at C3 until its provenance and contents are known. Pattern screening does not downgrade a C3 source to C1 or C2. A derived object, including an embedding or generated answer, inherits the highest class of its source material unless a reviewed transformation demonstrates that it can be safely downgraded. No such de-identification proof is established by this review.

The C3 label does not assert that every free-text field contains special personal information. It means that the application cannot reliably rule out personal, financial, confidential or otherwise sensitive content before inspection.

## 3. Data inventory

| Data category | Sources and representative fields | Class | Evidence-based handling and residual concern |
|---|---|---:|---|
| Authentication credentials and provider secrets | Supabase access/refresh JWTs; Gemini API key; Supabase secret/service-role key; Cloudflare gateway secret; provider request headers. | C3 | Secrets are server-side inputs to the Edge Function/gateway and are not valid prompt content. The admin login and dashboard source still persist bearer tokens in same-origin \`localStorage\`; same-origin JavaScript can read them. Token-storage risk is not fixed by prompt minimisation. |
| Direct contact and identity data | \`leads\`, \`clients\`, \`website_enquiries\`, \`communication_logs\`, \`email_messages\`; names, emails, phone numbers, addresses and contact-related notes. | C3 | Some provider payload builders exclude contact fields or redact known contact values. Other paths load these records server-side. Arbitrary names or identifiers embedded in text are not guaranteed to be detected. |
| CRM and operational business records | Lead status and service interest; client/project/task records; follow-ups; quotes; invoices; payment amounts/status/dates; enquiries; activity and communications. | C2, with C3 fields | These records are commercially confidential and may be personal information when linked to an individual or sole trader. Execution-plan payloads retain limited status/value/date metadata under opaque aliases. |
| Email and communication content | Email subject, sender/recipient, text body, communication messages, notes, conversation excerpts. | C3 | Normal workspace chat does not load email bodies by default. An explicit email-content request can include up to three selected message bodies capped at 800 characters, with screening. This is best-effort, not a complete content DLP control. |
| Administrator questions and authenticated chat history | Current question, retained conversation turns, selected workspace context and explicit email excerpts. | C3 | The request is bounded and known workspace contact values/common patterns are screened. Unknown names, addresses and identifiers may remain. |
| Public visitor chat | Current visitor message, recent transcript turns and hashed session/rate-limit identifiers. | C3 for message content; C2 for pseudonymous session metadata | The public route does not load authenticated CRM or mailbox records. Current input/history are length-bounded and pattern-screened. Visitors may still submit identifying or sensitive information that patterns do not detect. |
| Proposal and lead-assessment text | Business assessment, research findings, recommended services, solution text, research/source references, business name and commercial estimate. | C2/C3 | The server loads the authoritative lead by UUID. Known contact name/email/phone, URL, email, phone-like and UUID patterns are redacted. Unknown third-party identifiers or sensitive narrative may remain. |
| Decision, experiment and outcome narratives | Admin questions; decision titles/descriptions/expected impact; experiment hypotheses/actions/results; outcome notes and evidence. | C2/C3 | Decision-intelligence and execution-planning payloads have task-specific projections and screening. Free-text learning/knowledge generation is disabled pending review. |
| Knowledge base and source material | Knowledge title, statement, application, constraints, evidence, jurisdiction, source name/publisher/URL, licence status, excerpt and usage notes. | C2/C3 | Published knowledge is internal business intellectual property and may incorporate third-party licensed content. Knowledge text used for some retrieval paths is still free text. Knowledge-drafting provider generation is disabled. Source verification and indexing remain separate governed steps. |
| Feedback and learning records | User message, assistant answer, correction, feedback type, retrieval/attribution data and learning-candidate fields. | C3 | Feedback may be stored internally for review. The subsequent provider-based learning, knowledge-gap, knowledge-draft and closed-loop candidate actions return a privacy-review 409 before source retrieval/provider submission. Storage is not the same as provider approval. |
| Embeddings and derived vectors | \`innerme_knowledge.embedding_text\`, vectors, model/version metadata and embedding status generated through Supabase \`gte-small\`. | Inherits source class; currently C2/C3 | The embedding function reads active knowledge text and writes vectors using the Supabase AI runtime. Embeddings are derived from the source; they must not be described as anonymous or non-sensitive by default. |
| AI-generated outputs | Assistant replies, proposal drafts, decision candidates, execution plans, evaluation rationales and other generated text. | Inherits highest source class | Outputs may reproduce, summarise or infer personal/commercial information from inputs. Human review/approval and client-send confirmation remain required where applicable. |
| Benchmark and judge-calibration data | Evaluation case prompts, expected behaviour, rubrics, candidate answers, judge outputs, rationales and scores. | C1 only when verified synthetic; otherwise C2/C3 | Judge calibration is bounded and routed through the shared provider guard. Fixture provenance must remain synthetic; importing real customer conversations or real records elevates the data class and is outside the current approval. |
| Provider usage telemetry | Request UUID, attempt number, task category, provider/model, outcome, HTTP status, latency, token counts, error code and fallback reason. | C1 | The telemetry schema deliberately excludes prompts, answers, client records and credentials, and restricts reads to active administrators. Request correlation identifiers and timestamps still require access and retention controls. |
| Execution and email audit records | Action proposal identifiers, recipient snapshot, execution logs, email/message audit records, reconciliation flags and delivery outcomes. | C2/C3 | Recipient email and communication data remain restricted even when absent from the model prompt. Incomplete secondary audit records are surfaced for reconciliation; a confirmed send must not be repeated merely to repair a log. |
| Public sources and published website material | Public website copy, public source metadata and publicly accessible reference pages. | C0 only after publication/source review | A public URL does not make every excerpt freely reusable. Licensing, attribution, source authority and accuracy remain separate controls. |

## 4. Processing-path classification

| Processing path | Data submitted or processed | Maximum classification in the path | Current technical disposition | Residual risk / release position |
|---|---|---:|---|---|
| Authenticated workspace chat → Gemini | Admin question/history, allowlisted workspace context, knowledge evidence and, on explicit request, bounded email excerpts. | C3 | Known-contact/pattern screening and field allowlists; email-body access is opt-in and bounded. Cloudflare workspace fallback is disabled in the current branch. | C3 may remain in unknown free text. Customer-personal-information use remains blocked. Provider privacy approval remains not granted. |
| Proposal drafting → Gemini | Verified lead business name/service/value and redacted assessment/research/solution text. | C3 | Server fetches the lead by UUID; client-supplied lead/assessment values are ignored; known contact details and common patterns are screened. | Third-party personal information or unusual identifiers may remain in assessment text. No comprehensive DLP is established. |
| Decision intelligence → Gemini | Bounded admin question; aliased workspace metadata; selected knowledge title/statement/constraints and similarity; generated candidates screened before persistence. | C3 | Workspace projection, alias resolution and text screening are implemented; existing candidate text is kept server-side. | Unknown personal data in questions or knowledge text may remain. Do not treat screening as de-identification. |
| Execution-plan generation → Gemini | Aliased workspace status/value/date metadata; screened active decision text; knowledge aliases/similarity only. | C2/C3 | Raw workspace rows and UUIDs are not sent; server retains alias maps and resolves evidence references. | Commercial value/status/date data remains confidential; best-effort free-text screening may miss identifiers. |
| Public visitor chat → Gemini | Current visitor message and up to four bounded user/assistant history turns. | C3 | Pattern screening and input limits; no authenticated workspace retrieval. | Visitors may submit names, addresses or sensitive content that is not detected. |
| Feedback/learning and knowledge drafting | Feedback, correction, conversation, source excerpt, knowledge-gap and reviewed outcome/experiment text. | C3 | Provider-generation actions are gated off before reading source content for generation. | Internal feedback/source records still exist and require access, retention and deletion governance. |
| Judge calibration → Gemini | Bounded evaluation cases and candidate answer text in sequential complete-case batches. | C1 only for verified synthetic fixtures | Shared guarded Gemini path, byte/token caps, quota reservation, timeouts, bounded retry and opaque candidate IDs. | If fixture provenance changes from synthetic, classification and approval must be reassessed. |
| Manual routing experiment → Gemini | Fixed synthetic prompts, aggregate results and bounded usage metrics. | C1 only for verified synthetic data | Separate manual-only isolated test script with dedicated test key/project, fixed models, request cap and ledger. | Experiment has not been run; it is not a production route or privacy approval. |
| Knowledge embedding → Supabase AI \`gte-small\` | Active knowledge \`embedding_text\` and resulting vectors. | Inherits C2/C3 | Authenticated active-admin check and service-role server-side access; no Gemini text-generation request. | Supabase AI processing/retention/location and vector access/retention still need to be considered. Do not call vectors anonymous. |
| Provider usage telemetry → Supabase | Routing and token/latency metadata only. | C1 | Schema excludes prompts/answers/client records/secrets; authenticated reads limited to Swayphics admins. | Retention period, export controls and audit of privileged access are not established by this source review. |

## 5. Qualitative risk register

### Scoring method

Likelihood and impact are scored from 1 (low) to 4 (very high). The product is a prioritisation aid, not a measured probability or actuarial estimate. Ratings reflect the code path and controls observed in this repository snapshot. A residual rating remains high where the control is heuristic, deployment state is uncertain or contractual evidence is missing.

| ID | Risk | Inherent rating | Current controls/evidence | Residual rating | Required disposition |
|---|---|---:|---|---:|---|
| R1 | Personal or sensitive information embedded in free text reaches an external model. | 4×4 = 16 Critical | Field allowlists, bounded inputs, known-contact redaction and common-pattern screening across several routes; provider learning/drafting paths are gated off. | 3×4 = 12 High | Keep customer-personal-information use blocked. Require a privacy-reviewed input contract or approved basis, representative DLP tests and provider-specific approval before enabling. |
| R2 | A browser-readable admin bearer token is stolen through same-origin XSS or a compromised script. | 3×4 = 12 High | Authenticated endpoints and active-admin checks exist. Source review confirms access/refresh JWTs are stored in \`localStorage\` and read by dashboard JavaScript. | 3×4 = 12 High | Track as a separate session-security remediation. A cross-tab guard does not protect token confidentiality. The BFF architecture and source-derived migration inventory are documented in docs/admin-session-bff-migration-design.md; implementation, staging validation and CSP/script-integrity work remain open. |
| R3 | Provider contract, retention, processing location, onward transfer or subprocessor facts are insufficiently evidenced. | 3×4 = 12 High | Provider-specific controls and disclosure checklist are documented; no live provider inference is authorised. | 3×4 = 12 High | Keep privacy approval not granted. Obtain authoritative current service terms, applicable DPA/contract evidence, provider-confirmed locations/subprocessors, retention and deletion terms, and legal review. |
| R4 | A stale deployed Edge Function or routing configuration does not contain the latest fail-closed branch controls. | 3×4 = 12 High | PR branch records fail-closed Cloudflare and privacy gates. The privacy record notes deployed isolated Edge Function version 54 predates some branch changes. | 3×4 = 12 High until reconciled | Do not infer deployment parity from GitHub CI. Before any staging test, verify exact deployed commit/version and routing configuration; production remains unchanged. |
| R5 | An embedding/vector reveals or encodes confidential source information. | 2×3 = 6 Moderate | Embeddings are created from active knowledge text through Supabase \`gte-small\`; authenticated admin check and server-side service-role access are present. | 2×3 = 6 Moderate | Apply the source record's classification to its vector. Restrict access, define retention/deletion and review provider/runtime terms. Do not label vectors anonymised. |
| R6 | Generated text reproduces or infers personal or confidential information and is then saved, copied or sent. | 3×3 = 9 High | Proposals require review; controlled email execution requires approval and has recipient snapshot checks; audit gaps are surfaced. | 2×3 = 6 Moderate | Preserve review/approval and client-send controls. Review generated outputs using the highest input classification; never auto-publish or auto-send from an unreviewed result. |
| R7 | Public visitors enter personal or sensitive information into the unauthenticated chat. | 3×3 = 9 High | Origin/session/rate limits, bounded transcript, pattern screening and no workspace data retrieval. | 3×3 = 9 High | Keep user warning/transparency accurate; do not collect unnecessary details. Obtain provider approval before public live inference. |
| R8 | Internal learning, source excerpts or feedback are sent externally before their privacy/rights are reviewed. | 3×3 = 9 High | Provider-based learning/drafting routes are server-gated; acquisition UI now reports source verification as a completed step without attempting a paused draft. | 1×3 = 3 Low for the blocked generation path; C3 storage remains | Keep generation gate closed. Continue to govern stored source/feedback records, licence status, access and retention. |
| R9 | Provider telemetry or application errors unintentionally capture prompt/output content. | 2×3 = 6 Moderate | Provider usage table excludes prompt/answer/client fields; telemetry stores bounded routing/usage metadata. Some separate diagnostic/error responses may include bounded underlying error details. | 2×2 = 4 Moderate-Low | Keep log schemas allowlisted; review all error logging and client-returned error details; enforce retention and admin access monitoring. |
| R10 | Benchmark data ceases to be synthetic and unintentionally introduces customer data into judge-calibration requests. | 2×4 = 8 High | Calibration batches are size/token/quota guarded and tests use synthetic cases. | 1×4 = 4 Moderate while provenance is controlled | Record source/provenance for each case; block real customer transcripts/records from benchmark fixtures without separate approval. |
| R11 | Commercial values/statuses expose non-public prospect/client performance information even when direct identifiers are removed. | 3×3 = 9 High | Plan/decision routes use projections and opaque aliases rather than full rows. | 2×3 = 6 Moderate | Treat aliases as pseudonyms, not anonymisation. Keep numerical values and business context confidential; obtain explicit provider approval for each use case. |
| R12 | Data is retained in Supabase, logs, backups, vectors or provider systems longer than the business purpose requires. | 3×3 = 9 High | Some schemas and provider telemetry are minimised; no end-to-end retention schedule was established by this source review. | 3×3 = 9 High | Define retention/deletion periods by data class and record type, including feedback, chat, email audit, knowledge sources, embeddings, generated outputs, logs and backups. Verify provider-side deletion/retention terms. |

## 6. Mandatory handling rules

1. **C3 is blocked from external generative-model use by default.** Pattern screening does not downgrade the class. Any exception requires documented purpose, minimum fields, a reviewed input contract, an approved processing basis and provider/legal approval.
2. **No credentials or secrets enter prompts, model-visible workspace data, analytics or application logs.** JWTs, service-role keys, provider API keys and gateway secrets remain restricted to their necessary authentication/secret-management role.
3. **C2 is not automatically safe to send externally.** Require task-specific minimisation and a documented allowlist. Business names, commercial values and operational metadata remain confidential even when UUIDs are replaced by aliases.
4. **Pseudonymous aliases are not anonymisation.** The server retains mappings and can resolve the record. Protect both provider payloads and server-side mapping tables.
5. **Embeddings inherit the source classification.** Do not use vectorisation as a justification to bypass access, retention or provider review.
6. **Generated outputs inherit the highest classification of their source inputs.** Human review is required before external sharing, publication or email delivery.
7. **Benchmark inputs must have traceable provenance.** Synthetic fixtures remain C1 only while they contain no real customer/person data or identifiable real-world examples.
8. **Source excerpts require both privacy and rights review.** A publicly reachable URL does not, by itself, establish permission to reproduce or process the full text.
9. **Do not treat CI as a privacy test or deployment proof.** The CI evidence validates source contracts and test fixtures; it does not prove provider retention, residency, lawful basis or that a particular deployed runtime runs the tested commit.
10. **Preserve the current release hold.** Customer-personal-information use, live provider inference and production routing remain blocked pending the open legal, contractual, data-flow, deployment and billing gates.

## 7. Open evidence required to close Phase 3

| Evidence item | Why it is required | Current status |
|---|---|---|
| Representative field-level data map from the actual InnerMe Test schema, including RLS and privileged access | Confirms the inventory against the actual deployed schema, not only checked-in code. | Open; no live records queried in this review. |
| Data-owner and purpose register for each record family | Establishes who owns the information and why each record is collected/used. | Open. |
| Retention/deletion schedule and operational deletion evidence | Covers database rows, chat/feedback, emails/audit logs, vectors, backups and provider records. | Open. |
| Provider-specific data processing/retention/transfer evidence | Needed to determine whether C2/C3 can be processed by Gemini or Workers AI. | Open; privacy approval remains not granted. |
| Confirmed staging deployment parity | Confirms the isolated runtime actually runs the latest fail-closed code before any test. | Open; prior version 54 is documented as predating branch changes. |
| Admin session architecture mitigation | Reduces the risk from browser-readable bearer tokens and XSS. | Open; separate session-security workstream. |
| Benchmark fixture provenance register | Demonstrates that judge-calibration cases remain synthetic and do not include production customer data. | Open. |
| Embedding/vector retention and deletion controls | Confirms derived data is governed consistently with its source records. | Open. |

## 8. Release decision

**Phase 3 source-based classification: completed as an initial code/schema inventory.**  
**Phase 3 residual risk assessment: open pending evidence in section 7.**  
**Privacy/provider approval: NOT GRANTED.**  
**Customer-personal-information provider use: BLOCKED.**  
**Live inference and production routing: NOT APPROVED.**

This register must be refreshed when schemas, query plans, provider paths, data fields, deployed versions, retention practices or supplier terms change. It must not be used as a compliance certificate or as permission to enable a currently disabled provider path.

## 9. Evidence sources reviewed

- \`supabase/functions/swayphics-ai/index.ts\` — authentication, request routing, workspace retrieval, task-specific provider actions and server-side gates.
- \`supabase/functions/swayphics-ai/innerme-provider-payloads.mjs\` and \`innerme-provider-payloads.test.ts\` — payload allowlists, aliases, screening and regression fixtures.
- \`supabase/functions/swayphics-ai/innerme-judge-calibration.mjs\` and \`innerme-judge-calibration.test.ts\` — bounded judge-calibration request batches.
- \`scripts/innerme-routing-experiment.mjs\` and \`scripts/innerme-routing-experiment.test.mjs\` — isolated synthetic routing experiment contract.
- \`supabase/functions/innerme-knowledge-embed/index.ts\` — authenticated \`gte-small\` embedding flow and vector persistence.
- \`supabase/migrations/20261012160000_innerme_provider_usage_telemetry.sql\` — provider usage telemetry schema and RLS.
- \`admin/index.html\` and \`admin-dashboard/index.html\` — browser persistence/use of admin access and refresh tokens.
- \`docs/admin-session-security-review.md\` — separate session-risk review; its candidate-branch cross-tab mitigation is not present as a file in this PR branch.
- \`docs/innerme-provider-privacy-approval-record.md\` — provider disclosure, legal/contractual gates and Phase 2 path-specific payload reviews.
- \`docs/innerme-30-phase-roadmap.md\` — InnerMe knowledge, evaluation, decision and execution feature families.
