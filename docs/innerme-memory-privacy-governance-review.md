# InnerMe Persistent Memory — Privacy Governance Review

> **Status: INTERNAL DRAFT — NOT APPROVED — NOT FOR PUBLICATION**
>
> This document is a preparation record for the proposed persistent InnerMe memory feature. It is not legal advice, a completed Personal Information Impact Assessment (PIIA), a published privacy notice, or management approval. Do not enable persistent memory or deploy the feature on the strength of this document.

**Prepared:** 17 December 2026  
**Scope:** Phase 1 member memory storage and controls for the Swayphics ecosystem  
**Related implementation:** PR #495 — `feat/innerme-ecosystem-core-phase1`  
**Policy version in code:** `2026-12-v1`  
**Release gate:** `INNERME_MEMORY_PERSISTENCE_RELEASED = false`; database policy `approved = false`

---

## 1. Executive release decision

Persistent memory must remain disabled until the Information Officer and management have reviewed and approved the notice, the purpose and lawful basis, the retention period, the operator and cross-border arrangements, the age/special-information scope, the PIIA, and the operational deletion and incident controls.

The current implementation provides a fail-closed storage and gateway foundation. It does **not** establish that Swayphics has completed its POPIA compliance assessment or that the service is ready for personal-data processing.

Do not:
- set the memory release-policy row to approved;
- set a notice version or retention period in the database;
- change the hard-disabled code release constant;
- deploy the memory Edge Function route or enable memory writes in production;
- add persistent-memory consent collection to a live site;
- use stored memory as model-training or fine-tuning data.

## 2. What the current source implements

The following is a description of the Phase 1 feature branch, not a claim that these controls are deployed to production.

### 2.1 Proposed data categories

The finite business-context selections currently coded on the Phase 1 branch are:

- **Business industry:** agriculture; beauty and wellness; construction and property; education and training; financial services; food and hospitality; healthcare; manufacturing; professional services; retail and e-commerce; technology; transport and logistics; creative and media; other.
- **Business goal:** launch a business; increase sales; find customers; improve digital presence; improve operations; secure funding; manage cash flow; hire staff; expand into a new market; other.
- **Primary market:** local area; city or metro; province; South Africa; Southern Africa; Africa; international.

These are controlled stored values, not free-text entry fields. They still require product review and remain personal information where linked to an identifiable account.


| Category | Fields currently allowed | Notes |
|---|---|---|
| Account linkage | Supabase Auth user UUID | Entries and consent are associated with the authenticated account. The member memory table does not copy the account email into each entry. |
| Response preferences | Communication style, answer format, response length, language, currency, business stage | Values are selected from finite allowlists. |
| Business context | Business industry, business goal, primary market | These fields are restricted in source and database to finite selectable values; arbitrary free text is rejected. The selected values can still be personal information when linked to an identifiable account. |
| Consent evidence | Purpose, policy version, notice version, status, grant/expiry/revocation timestamps | The consent record is user-bound and purpose-specific. |
| Memory metadata | Category/key, source surface, creation/expiry timestamps | No transcript or prompt/completion field is defined. |

Current technical limits include a maximum of 40 entries per user, 160 characters and 512 UTF-8 bytes per value, and server-side validation against common direct identifiers and selected sensitive categories. These filters are risk-reduction measures only. They can miss personal or special personal information and must not be described as a guarantee that users cannot submit it.

### 2.2 Proposed purpose and boundary

The intended purpose is to let a signed-in member explicitly save a small number of structured response preferences and business-context details so that InnerMe can provide continuity across authorised Swayphics experiences.

Persistent memory is not:
- full-conversation or transcript storage;
- an archive of user prompts or model responses;
- a public community profile;
- a record shared with other Swayphics members;
- an independent FBO/funding-opportunity catalogue;
- permission to train, fine-tune or evaluate a model using the member's information.

Any future use of stored memory to construct model context or send personal information to an AI provider is a separate data flow and must be assessed, disclosed and approved before it is introduced. Memory-management actions currently do not call Gemini.

### 2.3 Current technical flow

1. A member signs in with Supabase Auth on the Swayphics website.
2. The browser sends a memory-management action and a restricted page/surface context to the existing `swayphics-ai` Edge Function.
3. The Edge Function validates the bearer token with Supabase Auth `getUser()` and derives the owner from the verified user ID. It does not accept a user ID, role or consent state from the client payload.
4. The Edge Function calls narrowly scoped service-role RPCs. The browser cannot directly read or write the private memory tables.
5. The private `innerme_memory_private` schema holds a release policy, consent history and structured memory entries.
6. The database requires an approved policy and a current, purpose-specific consent before a write/read is allowed. Revocation/deletion uses a per-user transaction lock.
7. The expiry function is scheduled every 15 minutes. The consent and entry expiry timestamps are server-set.

**Verified project region (17 December 2026):** Supabase project metadata reports both the production Swayphics Web project (`sqifhribgsqfaxgtobsa`) and the InnerMe Test project (`ofqofhnlzbouclvvrmzd`) in `eu-west-1`, West EU (Ireland). Supabase documents that the chosen project region applies to the primary Postgres database and Auth service. This is not a claim that every processing operation or backup is confined to Ireland.

**Edge Function execution is a separate location question:** Supabase states that Edge Functions execute in the region closest to the caller by default; a specific region can be requested through regional invocation. The member memory page now sends `x-region: eu-west-1` on its `swayphics-ai` requests, and the gateway CORS allow-list accepts that header. This is a source-level routing control only: the memory code is not deployed, so the selected runtime region has not yet been confirmed from the response's `x-sb-edge-region` header or function logs. Verify this after deployment to an approved test environment. Logs, backups, support access, sub-processors and other service locations remain unverified.

**Contract and subprocessor review (17 December 2026):** The linked Supabase Data Processing Addendum is Version 1 dated 1 August 2026. It states that Supabase acts as processor/service provider and the customer as controller/business (clause 2); it permits processing at locations where Supabase or its subprocessors maintain facilities, while a customer-selected region governs storage and primary processing subject to stated exceptions (clause 6.1). The DPA authorises the subprocessors on its linked list, requires written data-protection obligations from them, and provides a change-notice/objection procedure (clauses 6.2–6.3). The latest linked list available during this review is dated 1 June 2026. It includes, among others, AWS hosting, Google hosting, Cloudflare hosting, Upstash serverless data hosting and OpenAI natural-language processing. This list describes Supabase's authorised subprocessor ecosystem; it does **not** establish that each named provider receives Swayphics InnerMe memory data. The current member memory-management route does not forward saved entries to an AI model provider. Confirm the actual Agreement/DPA applying to the Swayphics organisation, the current subprocessor list, which subprocessors are in the relevant data path, their locations, and whether update notices are being monitored.

The same DPA's clause 12 makes EU Standard Contractual Clauses apply only in the circumstances stated there, including certain GDPR/Swiss or other transfer-law conditions. Do not assume that the presence of EU SCC wording by itself establishes a valid transfer mechanism under POPIA section 72 for Swayphics. The Information Officer and South African privacy counsel must identify the actual exporter, importer, onward transfers, applicable section 72 condition, and safeguards for each relevant transfer before release.

**Backup-policy discrepancy requiring resolution:** Supabase organisation metadata identifies the Swayphics organisation as Free tier. The current Supabase Database Backups documentation says daily automatic backups are provided for Pro, Team and Enterprise projects, and recommends Free-tier projects regularly export data with the CLI and maintain off-site backups. However, Schedule 1 of the linked Supabase DPA says Supabase takes daily backups of Customer projects by default and that backups are encrypted in transit and at rest. These statements are not reconciled in this review. Do not claim that these specific Free-tier projects do or do not have daily backups until the project Dashboard/backup inventory and applicable commercial terms are checked, or Supabase confirms the position. Also inventory any Swayphics-created exports or off-site copies, their destinations, access controls, retention and deletion process. The DPA's 30-day return/deletion provisions on termination of the Agreement are not the approved retention period for an individual member's memory entries.

**Data-subject requests and security incidents:** Under DPA clause 7, Supabase forwards data-subject requests it can associate with the customer, while the customer has sole discretion for responding and Supabase provides reasonable assistance. Under clause 10, Supabase says it will notify the customer without undue delay and, where feasible, within 48 hours after becoming aware of a security incident. Swayphics must still own its own POPIA data-subject request process, incident triage, Information Officer escalation and any section 22 notifications; the vendor clause does not replace the responsible party's statutory duties or guarantee a 48-hour vendor notice in every case. Confirm the privacy/security contact details on the Supabase account are monitored.

The gateway actions are source-level on the feature branch. They have not been deployed to the production Edge Function. The memory release switch remains false.

### 2.4 Controls present in source and test fixtures

- Dedicated private schema, with RLS enabled on its tables.
- Direct table privileges revoked from `anon`, `authenticated` and `service_role`; service-role execution is restricted to the RPC boundary.
- Security-definer RPCs pin an empty search path.
- User identity is validated by Supabase Auth and the owner is server-derived.
- The member gateway accepts Website, Insights and Booking memory-management contexts, not the Admin surface.
- Explicit confirmation is required for consent grant, memory save and revoke/delete actions.
- Revocation and entry deletion are atomic and serialised against concurrent saves.
- Account deletion cascades to consent and entry rows.
- Expiry cleanup is scheduled every 15 minutes.
- Current tests include a disposable-database lifecycle, access-boundary, expiry and revocation suite.

**Not established by these source controls:** provider region, contractual operator terms, backup purge timing, encryption configuration/assurance, production deployment, live monitoring, staff access process, registered Information Officer status, completed PIIA, published notice or approved retention period.

---

## 3. Preliminary Personal Information Impact Assessment

This section is a working assessment for the Information Officer. Risk descriptions and ratings are provisional and require validation against the actual deployment, provider contracts, operational practices and affected users.

### 3.1 People and interests potentially affected

- Signed-in Swayphics members who choose to use persistent memory.
- Natural persons operating sole proprietorships or small businesses where business-context fields relate to an identifiable person.
- Potentially children or other persons whose information a member might attempt to include in a selected business-context value or other account interaction.

The service should not be released for children or for storing information about third parties until the Information Officer has assessed the applicable POPIA requirements and any necessary competent-person authorisation. The current implementation does not establish an age-assurance process. Do not solve this by collecting dates of birth without a separate necessity assessment.

### 3.2 Preliminary risk register

| Risk | Potential impact | Existing mitigation | Required action before release |
|---|---|---|---|
| Account takeover or bearer-token compromise | Another person could attempt to access, change or delete the account holder's memory. | Supabase Auth `getUser()`; server-derived owner; no client-supplied user ID; private RPC boundary. | Verify MFA/account recovery posture, token lifetime, session invalidation, rate limits, monitoring and incident response. |
| Cross-account data exposure | One member's preferences or business context could be disclosed to another member. | Private schema, RLS, revoked direct grants, per-user RPC scoping and disposable-database tests. | Obtain independent security review and run cross-user tests against the final release candidate and deployed configuration. |
| Business-context values are misused or misinterpreted | A controlled category can still reveal information about an identifiable person or may not accurately describe their circumstances. | Business industry, goal and market fields use finite values in both the Edge Function validator and database constraint; free-form values are rejected. | Validate that each option is necessary, clear and non-sensitive; do not add free-text fallback fields without a new privacy review. Treat selected values as personal information where linked to an identifiable user. |
| Purpose expansion / unexpected AI-provider disclosure | A member may reasonably expect saved memory to stay in Swayphics storage, while future retrieval could send it to a model provider. | Current memory actions do not call Gemini; model-training is not part of the current memory schema. | Keep model-context retrieval disabled until its recipients, purpose, safeguards, provider terms, locations and notice are separately reviewed. |
| Unclear retention, backup and deletion expectations | Information may be retained in backups or off-site exports beyond deletion of the live memory entry, or a user may assume backup copies disappear immediately. | Expiry timestamp per consent/entry; scheduled cleanup; atomic revocation/deletion. Supabase DPA Schedule 1 describes encrypted backups, but its backup statement conflicts with the current Free-tier backup documentation. | Management must approve a justified entry-retention period. Resolve the Free-plan backup discrepancy from actual project backup inventories/contract terms; locate Swayphics off-site exports; document backup retention, restoration and deletion propagation; disclose any residual backup window. |
| Cross-border processing | Personal information may be stored/primarily processed in Ireland and may also be processed in other locations by Supabase or authorised subprocessors, subject to the DPA and service exceptions. | Primary projects are in `eu-west-1`; memory source requests that region. Supabase DPA clause 6.1 permits processing at subprocessor facilities elsewhere and clause 6.2 authorises listed subprocessors. | Confirm the Agreement/DPA applying to this account, actual services/subprocessors in the memory data path, their locations and onward transfers; assess and document the actual POPIA section 72 condition and safeguards. Do not treat EU SCC wording as automatic POPIA compliance. |
| Consent is not voluntary, specific or informed | Users may believe memory is required for Swayphics services or may not understand what is stored. | Dedicated persistent-memory consent ledger; consent is separate from cookie consent and account authentication. | Publish a specific notice before collection, use a separate unticked opt-in, explain non-consent consequences and withdrawal, and store evidence of the notice version and affirmative action. |
| Children or third-party information enters memory | Personal information may be processed without the legally required authority or under an unsuitable purpose. | Allowlisted categories; filters reject selected sensitive categories. | Decide and document whether the initial release excludes child users and third-party personal information; review legal requirements before expanding. |
| Insider or operator misuse | Privileged access may expose stored member information. | Private schema; restricted RPC execution; service-role access only. | Review privileged access, secrets custody, staff access, operator agreements, support access, audit logging and breach response. |
| Incorrect or outdated saved context | InnerMe may give misleading personalised assistance based on stale or inaccurate values. | User-facing view/export and deletion controls; bounded structured fields. | Define an update/correction workflow, surface the source and last-updated date, and avoid relying on saved context where it is uncertain or consequential. |
| Deletion races with concurrent writes | A write could recreate an entry while consent is being revoked. | Per-user advisory transaction lock and serialised grant/write/revoke routines. | Retain concurrency tests and verify the same database migrations and functions in the final release candidate. |

### 3.3 Data minimisation decision

The business-context fields have now been narrowed on this feature branch to finite values enforced in both the Deno validator and a forward-only database migration. The current value sets are:

- **Business industry:** agriculture, beauty/wellness, construction/property, education/training, financial services, food/hospitality, healthcare, manufacturing, professional services, retail/e-commerce, technology, transport/logistics, creative/media, other.
- **Business goal:** launch business, increase sales, find customers, improve digital presence, improve operations, secure funding, manage cash flow, hire staff, expand market, other.
- **Primary market:** local area, city or metro, province, South Africa, Southern Africa, Africa, international.

The underlying stored codes are stable identifiers (for example, `creative_media`, `secure_funding`, and `south_africa`). Arbitrary free-text business-context values are rejected in the validator and in the database write RPC; a database CHECK constraint also protects the storage boundary if a future write path bypasses the Edge Function validator.

This is a data-minimisation improvement, not proof that the values are anonymous or outside POPIA. A selected business industry, goal or market may still be personal information when linked to an identifiable member. Product review must confirm that the option list is sufficiently useful, understandable and proportionate. Do not add a free-text fallback without another privacy review. The existing pattern checks remain useful as defence in depth, but finite values are the primary content constraint for business context.

### 3.4 AI/model boundary

Persistent memory must not silently become training data. For the initial release:
- no memory item is sent to Gemini or Cloudflare by the memory-management endpoints;
- no memory item is used for supervised fine-tuning, continuous tuning, benchmark datasets or model evaluation;
- no memory item is used to personalise model prompts until a separately assessed and disclosed retrieval flow has been approved.

Any later AI-provider flow must identify the data sent, the provider and operator roles, retention and training settings, data location, transfer basis, security terms and the user's choices. A memory opt-in must not be treated as a model-training opt-in.

---

## 4. Draft member notice — for review only

> **The following is proposed wording, not a publishable notice.** It contains unresolved items. The responsible party's full legal name and address, the approved retention period, the provider/region and any cross-border transfer details must be confirmed before publication and collection.

### InnerMe persistent memory — privacy notice

**Who is responsible?**  
The responsible party is **[confirm full registered legal entity name]**, trading as Swayphics, at **[confirm registered or business address]**. Privacy questions and data-subject requests may be sent to **info@swayphics.co.za**. Confirm that this contact and address are approved for privacy requests before publication.

**What information may be saved?**  
If you choose to enable persistent InnerMe memory, the feature is designed to save limited structured response preferences and business-context details that you explicitly choose to save. These may include your preferred communication style, answer format, response length, language, currency and business stage, together with your selections from predefined business-industry, business-goal and primary-market options. Free-form business-context text is not accepted by the current Phase 1 design. The system also links the saved items and consent record to your signed-in Swayphics account and records relevant creation, expiry and consent timestamps.

Do not enter passwords, account credentials, payment information, identity numbers, contact details, health information, information about children, or sensitive information about yourself or another person into any InnerMe experience. The finite business-context options reduce arbitrary text collection, but selected values can still be personal information when linked to your account and the controls cannot identify every unsafe context.

**Why is it used?**  
The proposed purpose is to retain the selected information so InnerMe can provide continuity and more relevant assistance across Swayphics services where the memory feature is supported. It is not used as permission to publish your information, share it with other members, train or fine-tune an AI model, or use it for unrelated marketing.

**Is providing it required?**  
No. Persistent memory is optional. You can continue using Swayphics without enabling it. If you do not opt in, InnerMe will not create persistent memory entries for your account.

**What is the proposed lawful basis?**  
The proposed basis for this optional memory feature is your voluntary, specific and informed consent under section 11(1)(a) of POPIA. You may withdraw that consent at any time through the memory settings. Withdrawal does not affect the lawfulness of processing carried out before withdrawal, or processing carried out on another lawful basis where applicable.

**Who may process the information?**  
The proposed hosting and database provider is Supabase, which provides the account authentication and database/backend infrastructure used by Swayphics. The linked Supabase DPA (Version 1, 1 August 2026) describes Supabase as processor/service provider and the customer as controller/business. **[Confirm that this DPA and its Agreement apply to the Swayphics organisation and identify the actual Swayphics responsible party/controller.]** Project metadata checked on 17 December 2026 reports the primary database/Auth project region as West EU (Ireland, `eu-west-1`). The DPA authorises a list of subprocessors that includes hosting, support, monitoring and other service providers. The list available during this review is dated 1 June 2026; it must be refreshed before release and mapped to the actual services used. Memory-management actions currently do not send saved memory entries to Google Gemini or another AI inference provider, although the Supabase-wide subprocessor list includes OpenAI for natural-language processing services. That listing alone does not prove OpenAI receives these memory entries. Any later use of saved memory in an AI request must be separately assessed and explained before it is enabled.

**Where may it be processed?**  
The primary Swayphics Supabase database/Auth project is configured in West EU (Ireland). The member-memory source requests `eu-west-1`, but this routing has not yet been verified on a deployed test Edge Function. The Supabase DPA permits processing at locations used by Supabase and its subprocessors, subject to its transfer provisions. **[Confirm the actual `x-sb-edge-region`, applicable Agreement/DPA, subprocessors and onward-transfer locations, support access, backup destination and the applicable section 72 POPIA safeguard or transfer basis. Do not publish a claim that all data remains in Ireland or South Africa.]**

**How long will it be kept?**  
**[Management-approved period required.]** The system is designed to expire consent and associated memory entries after the approved period. Automated expiry cleanup is scheduled every 15 minutes. Withdrawal triggers deletion of the saved memory entries and revocation of the active consent. A minimal content-free revocation record may be retained as evidence that consent was withdrawn. **[Explain the actual backup position and any provider or Swayphics off-site export retention after it has been verified. The organisation is currently on Supabase Free tier; current platform documentation recommends manual exports/off-site backups for Free projects, while the linked DPA Schedule 1 describes daily backups by default. This discrepancy must be resolved before publication.]**

**What choices and rights do you have?**  
You may choose not to enable memory, review the saved items where persistent memory is available, request access or correction, export the currently stored structured items through the available control, and revoke consent and delete your saved memory. You may also contact Swayphics to exercise applicable rights to access, correction, objection or deletion under POPIA.

**How can you raise a concern?**  
Contact Swayphics at **info@swayphics.co.za**. You may also contact the Information Regulator using the current contact details on its official website: https://inforegulator.org.za/.

**Notice version:** [publish a version only after approval]  
**Effective date:** [publication date]

---

## 5. POPIA notice completeness checklist

Section 18(1) of POPIA requires reasonably practicable steps to inform a data subject, before direct collection unless an exception applies, about the information and source, responsible party name/address, purpose, voluntary/mandatory nature and consequences of not supplying it, relevant authorising law, applicable foreign transfers and protection, recipients, nature/category of information, access/correction rights, objection rights and the right to complain to the Regulator with its contact details.

Before the draft above is published, complete and verify:

- [ ] Full registered responsible-party name and physical/business address.
- [ ] Information Officer name and published privacy contact process.
- [ ] Confirm which fields are actually collected and which are optional.
- [ ] Final purpose and separate lawful-basis assessment.
- [ ] Final recipients/operators, operator agreement and sub-processor list.
- [ ] Supabase project region, support/access locations and cross-border assessment.
- [ ] Approved retention duration and backup/restore deletion explanation.
- [ ] Data-subject access, correction, withdrawal and deletion process and response owner.
- [ ] Whether the feature excludes children and how the exclusion is enforced.
- [ ] Whether any third-party business information can be entered and how that is prevented.
- [ ] Final notice version, approval record and publication date.

---

## 6. Management decisions that must not be guessed

| Decision | Current state | Required approval/evidence |
|---|---|---|
| Retention period | Not approved; database accepts 1–365 days | Information Officer recommendation and written management approval, with purpose-based justification. |
| Notice version | None published | Final legal/privacy review, version identifier and effective date. |
| Responsible-party name/address | Not confirmed in this notice | Confirm registered entity name and address. |
| Information Officer | Not evidenced in this implementation record | Confirm appointment, registration and authority to approve PIIA/privacy notice. |
| Supabase location and subprocessors | Primary projects report `eu-west-1`; member-memory source requests that region; actual Edge Function response region, current subprocessors, off-region operations and backup configuration remain unverified | Confirm the applicable DPA/Agreement, map subprocessors/data flows, verify `x-sb-edge-region`, backup inventories and destinations, and assess POPIA section 72 before publication. |
| Cross-border basis | Not assessed to completion | Document section 72 pathway and safeguards for every relevant transfer. |
| Backup retention | Supabase organisation is Free tier. Current backup docs recommend manual/off-site exports for Free projects; DPA Schedule 1 separately states daily backups by default. Actual project backup inventory and any Swayphics off-site exports are not verified. | Resolve the product-doc/DPA discrepancy with the project Dashboard and Supabase, locate all Swayphics exports, and approve retention/deletion rules and recovery handling. |
| Children / third-party information | Not approved for scope | Document initial exclusion or establish compliant handling. |
| Business-context option taxonomy | Finite values enforced in branch validator, RPC and table CHECK migration; product validation outstanding | Confirm the finite options are accurate, necessary and sufficient. Do not add free text without a renewed privacy review. |
| Production release | Not authorised | Formal release approval after all controls and validations pass. |

## 6.1 Related Swayphics governance work

Two related controls are being developed separately and must be tracked as dependencies, not treated as completed release evidence:

- [PR #493 — POPIA incident response and governance registers](https://github.com/NtandoSway7929/SWA/pull/493) adds an internal section 22 response runbook, a retention/deletion register and a PAIA completion register. It remains open. Its content is preparation material; it does not establish a registered Information Officer, approved retention periods, monitored incident contacts, actual incident-response rehearsal or a compliance certification.
- [PR #491 — verifiable database backup and local recovery workflow](https://github.com/NtandoSway7929/SWA/pull/491) adds backup verification and isolated restore tooling. It remains open. Its scope statement says no production dump or restore has been run. It does not resolve the Supabase Free-tier/DPA backup discrepancy, confirm backups for either hosted Supabase project, inventory off-site Swayphics copies, or verify backup deletion propagation.

Neither draft PR is merged or production evidence. Once reviewed and merged, their documented procedures still require named owners, executed evidence and a project-specific operational record before they can close the corresponding InnerMe release gates.

## 7. Release checklist

- [ ] Information Officer is registered and has reviewed this PIIA.
- [ ] Final data flow and asset inventory include the production Edge Function, database, logs, backups, Auth and operators.
- [ ] Business-context values remain finite and are constrained in both the Edge Function validator and database CHECK/RPC; tests reject arbitrary free text.
- [ ] Under-18 and third-party information scope is settled.
- [ ] The applicable Supabase Agreement/DPA has been confirmed; Supabase's processor role and Swayphics' controller/responsible-party role are documented.
- [ ] The current Supabase subprocessor list is reviewed and update notices are monitored; actual data paths, locations and onward transfers are mapped.
- [ ] The `x-sb-edge-region` runtime response is verified for member-memory calls.
- [ ] POPIA section 72 transfer condition and safeguards are documented by the Information Officer/legal reviewer; EU SCC wording is not assumed to settle this.
- [ ] Supabase backup availability for the Free-tier projects is reconciled between current product docs and the DPA; all Swayphics manual/off-site exports, destinations and retention are inventoried.
- [ ] Notice is complete under POPIA section 18 and approved.
- [ ] Retention duration is approved and configured in the release policy.
- [ ] Consent is a separate, unselected-by-default, recorded opt-in.
- [ ] Consent revocation and deletion are verified in the release candidate.
- [ ] Access/export, correction and support-request workflows are documented.
- [ ] Backup deletion/expiry treatment is disclosed accurately.
- [ ] Monitoring, privileged access, incident response and breach-notification procedures are verified; Supabase account contacts are monitored for incident notices, and the customer-owned POPIA section 22 response process and data-subject request workflow are documented.
- [ ] Security review and all required CI/runtime tests pass on the exact release commit.
- [ ] Production migration and Edge Function deployment are separately authorised.
- [ ] The code release switch and database approval row are changed only as part of the approved release.

---

## 8. Legal and regulatory reference points

This is a technical preparation document, not a legal opinion. The Information Officer should validate the final position against the current Act, Regulations, relevant guidance and actual vendor contracts.

- **POPIA section 11:** personal information may be processed on a number of lawful bases; where consent is used, the responsible party bears the burden of proving consent and the data subject may withdraw it. Official Act: https://www.justice.gov.za/legislation/acts/2013-004.pdf
- **POPIA sections 13–14:** collection must have a specific, explicitly defined lawful purpose; retention must not exceed what is necessary, subject to statutory exceptions, and deletion/destruction must be carried out securely when retention is no longer authorised.
- **POPIA section 18:** notice information must be given before direct collection unless an exception applies.
- **POPIA sections 19–22:** reasonable security safeguards, operator arrangements and security-compromise notification must be addressed.
- **POPIA section 23–24:** data subjects have access rights and may request correction or deletion in the circumstances described by the Act.
- **POPIA section 72:** transfers outside South Africa require an applicable statutory condition and adequate protection.
- **Information Regulator — Information Officers and PIIA:** https://inforegulator.org.za/popia/
- **Supabase project regions and data residency:** https://supabase.com/docs/guides/platform/regions
- **Supabase Data Processing Addendum (Version 1, 1 August 2026):** https://supabase.com/legal/customer-resources/data-processing-addendum
- **Supabase subprocessor list** (latest linked PDF available during this review dated 1 June 2026): https://supabase.com/legal/customer-resources/subprocessor-list
- **Supabase database backups:** https://supabase.com/docs/guides/platform/backups
- **Supabase Edge Function regional invocation:** https://supabase.com/docs/guides/functions/regional-invocation

The Act identifies consent as voluntary, specific and informed. It also treats personal opinions, views and preferences as personal information where they relate to an identifiable person. A short text limit or automated pattern filter does not by itself remove information from the scope of POPIA.

## 9. Current disposition

**Phase 1 memory backend:** source and disposable lifecycle tests exist.  
**Member interface:** source implemented on the draft branch.  
**Public homepage:** InnerMe remains excluded from homepage navigation until launch.  
**Production:** no memory migration or Edge Function deployment is authorised.  
**Persistent memory:** disabled in code and database release policy.  
**Next release gate:** Information Officer review, completed PIIA, approved notice, retention decision, provider/transfer review and documented management approval.
