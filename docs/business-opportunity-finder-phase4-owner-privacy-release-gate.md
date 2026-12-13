# Business Opportunity Finder Phase 4 — owner and privacy release gate

**Status:** Open. This is a release checklist for Swayphics owner review and, where appropriate, qualified South African privacy/legal advice. It is not a legal opinion or evidence of legal approval.

**Candidate:** `poc/bof-phase4-mainline-reconciliation` (PR #447; current head `ad3827fa1b0a87730c5e63e79646217efc572349`)  
**Current manual-review consent:** `bof-public-presence-manual-v2`  
**Production status:** Not merged, not deployed, and not active. The production default branch remains `main`.

## Current technical design

Phase 4 uses a provider-free manual evidence workflow. It does not send assessment names, locations or supplied public URLs to SearXNG, Crawl4AI, TinyFish, external search engines, crawlers, scrapers, browser-automation services or AI services.

An authenticated Swayphics administrator can open public URLs supplied by the respondent and record limited, manually authored observations in a separate evidence ledger. Missing URLs are recorded as `not_supplied`; they are not searched for automatically. Consent to this review is optional and separate from a request for Swayphics to contact the respondent.

The reviewer must use a dedicated browser profile signed out of destination platforms. Opening a page still sends ordinary requests to the destination and resources it loads. Those destinations may receive the reviewer’s IP address and browser/device metadata, and a browser may send cookies or session identifiers already stored for those domains. `noopener,noreferrer` does not isolate the browser profile or remove cookies.

The current consent version is `bof-public-presence-manual-v2`. Earlier versions are not accepted by the candidate manual-review panel or current evidence-write policy.

## Release blockers requiring an owner decision

### 1. Confirm the implemented manual-evidence retention rule

The candidate now implements a **90-day fixed-duration retention period (2,160 hours) for manual evidence rows only**, measured from the database-generated `created_at` timestamp. A database trigger stamps `created_at` and `expires_at` together, exactly 90 days apart; the browser cannot backdate the capture or supply/extend the expiry. A `pg_cron` job runs daily at 02:15 UTC and deletes eligible records in batches of up to 1,000.

The purge applies only to `business_assessment_manual_evidence`. It does not delete the linked assessment, submitted answers, contact request, CRM lead, proposal or transaction record. Those categories require separate retention decisions and are outside this change.

A temporary exception is available for a documented legal obligation, dispute or other specific lawful need. The record's hold fields require an end timestamp and a reason of 20–500 characters. A hold prevents deletion only until its recorded end time; the next scheduled purge can then delete the row if its 90-day expiry has passed. Only a privileged database role can set or clear hold fields; authenticated browser users retain no UPDATE or DELETE permission. Do not use a hold merely to keep interesting sales evidence.

The 90-day period is an engineering/operational policy decision, not a period prescribed by POPIA and not legal approval. A qualified South African privacy/legal reviewer must still assess whether it affords a reasonable access opportunity where section 14(3) applies, and whether any actual processing purpose or exception justifies a different rule. The active-database purge does not prove immediate erasure from provider-managed backups or logs; their lifecycle must be confirmed separately.

The isolated database tests check database-stamped review/expiry timestamps, privileged purge access, the scheduled job, deletion after expiry, preservation of recent and held evidence, verified withdrawal controls, and same-assessment correction lineage.

### 2. Confirm the responsible party’s legal identity and contact details

Review the Privacy Policy to confirm it states the correct legal name of the responsible party and an appropriate physical or postal address, as well as a working privacy contact route. The public policy currently identifies “Swayphics” and gives an email address; the owner must verify whether that is sufficient for the actual legal entity and contact details.

### 3. Approve the final notice and consent wording

A qualified reviewer should confirm that the public notice is understandable, optional, sufficiently specific and informed, and consistent with the actual processing. Confirm the distinction between:
- assessment answers and generated report;
- optional manual public-presence review;
- a separate request for Swayphics to contact the respondent.

The candidate public notice now identifies info@swayphics.co.za as the withdrawal route and explains that a verified withdrawal blocks further manual review for that assessment, but does not itself erase historical evidence. The generated report displays a `BOF-` reference derived from the saved assessment ID so the respondent can identify the correct assessment in a privacy request. This reference is a locator, not an authentication credential or access token. The admin panel records the request channel, verification method, optional internal case reference, administrator and database timestamp. A new assessment and fresh consent are required before a later review can be considered.

The reviewer must still approve the identity/authority verification steps, response timing, who handles the request, and the lawful basis and retention of historical evidence after withdrawal. They must also confirm how a respondent can query or challenge a manual observation.

### 4. Approve the manual reviewer operating procedure

Before the first real review:
- create and document a dedicated browser profile for Swayphics review;
- keep destination platforms and business sites signed out;
- do not complete CAPTCHA, log in, bypass paywalls or access private/restricted material;
- do not paste full page text, social posts, customer reviews, private messages or unrelated third-party personal information into notes;
- record only observable facts and clearly distinguish identity confirmation from ambiguity;
- record the review date and administrator identity;
- stop when the page is unavailable, identity is ambiguous, or the source requires authentication.

The complete candidate procedure, including permitted activity, source/platform/domain mapping, evidence classifications, correction handling, withdrawal handling and close-out checklist, is recorded in [Phase 4 manual reviewer operating procedure](business-opportunity-finder-phase4-manual-reviewer-operating-procedure.md). Business owner, privacy/legal and reviewer-training approval remain pending.

A normal browser request may load assets and third-party resources. This destination-side processing is not eliminated by avoiding a search/crawl provider.

### 5. Confirm data-subject request and evidence-correction handling

The candidate admin interface now supports a verified consent-withdrawal record. The database blocks new manual evidence inserts after withdrawal. The admin viewer checks the withdrawal ledger before evaluating the current consent snapshot, so a changed/expired consent flag cannot hide a recorded withdrawal. When current consent is absent or outdated, any previous evidence is shown read-only for authorised request handling with source links hidden; new review and capture remain disabled. The interface also supports an append-only correction row linked to the earlier evidence entry, with a reason and same-assessment validation. These are technical controls, not a complete data-subject request-management programme.

The owner/privacy reviewer must still define who handles access, correction, objection and deletion requests, how identity/authority is checked, how a disputed observation is reviewed, how a request is acknowledged and resolved, and when historical evidence should be deleted sooner than its routine expiry. A correction row is an audit record; it does not by itself fulfil a data subject's request to correct or erase personal information. Browser clients cannot update/delete evidence rows; this must not be mistaken for an exemption from applicable rights or retention duties.

#### Additional integration-audit findings for the privacy-request register

A static review of the candidate migration `20261202181000_business_assessment_privacy_request_workflow.sql` identified two scope decisions that must be resolved before this register is treated as a complete operational process:

- The database currently accepts only `access`, `correction` and `deletion` request types. It does not have a distinct `objection` request type, although objection handling is included in the owner/privacy checklist above. The owner and qualified reviewer must decide whether objections should be recorded in this register or handled through a separately documented process. Do not represent the current schema as covering all data-subject request categories.
- Both the request and event tables reference the assessment with `ON DELETE CASCADE`. Deleting an assessment therefore also deletes its associated request history and request events. The owner/privacy reviewer must decide whether this is appropriate for the approved records-retention and audit requirements, or whether request records need a separately governed retention path. No change to this relationship is made by this documentation note.

These are code/schema observations, not a legal conclusion. They require an explicit design and retention decision before production migration approval.


#### Additional integration-audit finding for the evidence-retention audit trail

A static review of `20261202180000_business_assessment_manual_evidence_retention_holds.sql` identified a lifecycle dependency that needs an explicit owner/privacy decision:

- `business_assessment_manual_evidence_retention_events.evidence_id` references the evidence row with `ON DELETE CASCADE`, and `assessment_id` also references the assessment with `ON DELETE CASCADE`. When the routine 90-day purge deletes an evidence row, its associated hold-set and hold-release audit events are deleted with it. Deleting the assessment also deletes those events. The retention-event table therefore does not preserve an independent audit history after evidence or assessment deletion.
- Authenticated browser users have SELECT-only access to the event table, but `service_role` has ALL table privileges. The append-only property is therefore enforced against browser roles, not against the privileged service role/database owner.
- The hold-setting RPC requires a future expiry and a documented reason, but the database does not impose a maximum hold duration or require periodic reapproval. An administrator can therefore set a hold far beyond the evidence's 90-day expiry. The owner/privacy reviewer must decide whether holds need a maximum duration, renewal/reapproval, or a review reminder, and document the criteria. No duration limit is inferred from the current code.

The owner and qualified privacy/legal reviewer must decide whether retaining hold-event history after evidence expiry is necessary, and if so define a separate, minimised retention period and deletion rule for that audit metadata. If the intended policy is to erase all linked evidence and hold history together, document that choice explicitly. No schema change is made by this documentation note.

These are code/schema observations, not legal conclusions.

### 6. Confirm the security and operational controls

Before release, verify administrator access, evidence RLS, append-only browser permissions, safe URL handling, the compile-time provider block, logging, backup/retention scope and the staging verification plan. A code-level test does not replace a signed-in browser walkthrough or a production change review.

## Official legal reference points for the reviewer

- [Protection of Personal Information Act 4 of 2013 — official text](https://www.justice.gov.za/legislation/acts/2013-004.pdf). In particular, review the definition of consent, section 14 (retention and restriction/deletion), section 18 (notification to data subjects) and section 19 (security safeguards).
- [Information Regulator of South Africa](https://inforegulator.org.za/popia/).

These references are provided for the owner/legal reviewer to check against the facts and applicable law. They do not establish that the current design is compliant.


### Additional integration-audit findings for CRM lead conversion

A static review of `20261126181839_business_assessment_lead_conversion.sql`, the assessment admin panel and `scripts/business-assessment-conversion.test.cjs` found the following:

- **Atomicity and repeat protection are present.** The conversion RPC locks the assessment row and its linked enquiry row with `FOR UPDATE`. The lead insert and both relationship updates execute in one PostgreSQL function transaction. Repeated conversion of the same assessment returns its existing `lead_id`; the enquiry is constrained to at most one assessment through a partial unique index. Sorted transaction-scoped advisory locks serialize conversions that share a normalized email, sufficiently long phone number or normalized business name.
- **Existing CRM records are not overwritten by the conversion RPC.** The `link_existing` branch updates only the assessment and enquiry links. It does not update the selected lead's contact details, source, status, notes or contact timestamps. A newly created lead is explicitly marked `Business Opportunity Finder` / `new`, assigned to the converting administrator, and does not receive a false contacted timestamp.
- **Relationship-integrity gap addressed in the candidate branch:** the follow-up migration `20261213120000_bof_conversion_relationship_integrity.sql` now locks and reads the linked enquiry before treating an assessment with an existing `lead_id` as converted. If the enquiry is missing or its `converted_lead_id` differs (including NULL), the RPC returns `relationship_conflict` with both stored references for administrator review; it does not silently accept or overwrite the split relationship. When only the enquiry has a lead link, the existing recovery path still synchronises the assessment link. This is a candidate-branch code change only; it has not been applied to production.
- **Duplicate prevention is identity-assisted, not a hard CRM uniqueness guarantee.** The conversion checks all leads matching email, phone or business name and requires an explicit administrator choice to link or create. The candidate RPC returns the reviewed match IDs; separate-lead creation must send that exact snapshot back. After acquiring the shared-identifier advisory locks, the RPC recomputes the match set and returns `review_required` without creating a lead if the set has changed. The admin panel then renders the refreshed matches for another explicit review. This closes the stale-preview gap for concurrent conversions that share the checked identifiers, but it does not establish a global uniqueness constraint for one real-world business. Business-name-only matches can be ambiguous; the administrator must review the displayed matching reasons and records before linking or choosing to create separately.
- **Business-name correction is now supported in the candidate branch.** The CRM creation panel pre-fills an editable business-name field. An explicit administrator-entered value takes precedence when creating the lead; when it differs from the submitted assessment/enquiry name, the original respondent-provided name is retained in the new lead's notes. Possible-match detection continues to use the submitted contact/business identifiers, so correcting the CRM display name does not silently change the duplicate-review basis. This candidate change still requires the database workflow to pass.
- **Database integration coverage has been added to the candidate branch but is not yet verified as passing.** The new disposable Supabase workflow `.github/workflows/bof-lead-conversion-db-qa.yml` applies the assessment, original conversion and relationship-integrity migrations to a dedicated test-only schema, then runs `supabase/tests/business-assessment-conversion.test.sql`. The previous 22-assertion run and the later 26-assertion stale-preview run passed on earlier candidate revisions. The current candidate suite has 30 assertions; four new assertions inject a failure after lead insertion and verify that the CRM lead, assessment relationship and enquiry relationship all roll back. A separate shell-based test now starts two independent PostgreSQL sessions with the same identifiers, proves the second session waits on the advisory lock, and verifies that it receives `review_required` after the first session commits. Both the 29-assertion suite and two-session test are pending in the updated disposable workflow. The evidence/RLS workflow also needs a rerun after correcting a duplicate declaration in its shared source-contract test.

These are candidate-branch test changes, not evidence that production records are currently inconsistent. The connected production database was not queried and no conversion was run. Before release, confirm the 29-assertion rollback suite, two-session concurrency test, and evidence/RLS workflow on the latest candidate head. No production data or schema was changed by this audit.

## Change-control boundary

Until the owner/privacy gate is signed off:
- keep the manual review workflow candidate-only;
- keep the automated inspection worker disabled;
- do not create a production migration or deploy the manual evidence function;
- do not treat prior automated-provider consent as permission for manual review;
- do not merge, close or retarget PR #302 without a separate explicit decision.

## 7. Signed-in staging browser verification

**Status as checked on 13 December 2026: staging browser blocked / not run.**

The current integration candidate is PR [#447](https://github.com/NtandoSway7929/SWA/pull/447), branch `poc/bof-phase4-mainline-reconciliation`, head `ad3827fa1b0a87730c5e63e79646217efc572349`. The PR remains open and draft. The preceding candidate head `b286f793a01aa516f556b9b8742c4d22be80beeb` had 14/14 successful workflow runs. No workflow runs were returned for the current documentation-only head `ad3827fa1b0a87730c5e63e79646217efc572349` when checked, so CI status for that exact head is not confirmed. This does not replace the signed-in staging walkthrough or owner/privacy approvals. No production migration, Edge Function deployment or production release has been performed.

The earlier candidate code commit `b767e6f348ac7d4871414c1faada1ebd5f287f11` passed the open-source bridge and Edge Function type-check ([run 46844545535](https://github.com/NtandoSway7929/SWA/actions/runs/46844545535)) and the disposable Supabase database QA ([run 46844545581](https://github.com/NtandoSway7929/SWA/actions/runs/46844545581)). The database workflow applied the Phase 4 evidence migrations and client-document ownership/Storage SQL to a disposable local Supabase stack and passed 122 pgTAP assertions. These automated checks do not prove that the authenticated admin experience works in a real browser.

The repository workflows do not publish a BOF preview for this candidate branch, and the repository configuration does not identify a separate staging Supabase environment or staging administrator. The connected Supabase project list includes `Swayphics Web` and `Swayphics Payments Test`, but neither is designated as the BOF staging environment; neither was used. The connected-browser integration was unavailable because this session had no originating browser context. This does not rule out an external staging environment, but none could be verified.

Do not use the production Swayphics site, production Supabase project, or real assessment records to fill this gap. Before release, provide an isolated preview serving the exact candidate commit, a separate non-production Supabase environment, dedicated admin and non-admin test identities, synthetic assessment records, and an accessible browser session. Do not put passwords, tokens or service-role keys in chat or repository files. Obtain approval before creating any Supabase branch or project that could incur charges.

The required test sequence and pass criteria are recorded in [Phase 4 staging browser verification](business-opportunity-finder-phase4-staging-browser-verification.md). The walkthrough must cover authentication and role boundaries, current/old/missing consent, source handling, evidence capture, server-owned timestamps, correction lineage, withdrawal, post-withdrawal RLS, provider isolation and responsive behaviour.

### Staging backend isolation hardening

The assessment admin page now resolves its backend by origin. Only `https://swayphics.co.za` and `https://www.swayphics.co.za` may use the existing production Supabase configuration. A non-production origin must provide `window.SWAYPHICS_SUPABASE_CONFIG` with an HTTPS Supabase project URL and publishable key; the production project is explicitly rejected on preview origins. When no valid staging configuration exists, the page stops before making assessment requests. This guard is code-tested, but the actual staging bootstrap and separate project remain unconfigured and must be verified in the signed-in walkthrough.

## 8. Security and operational code review

The candidate's code-level security review is documented in [Phase 4 security and operational code review](business-opportunity-finder-phase4-security-review.md), with the dashboard token-handling details in [Admin session security review](admin-session-security-review.md). The review verified the admin/RLS predicates, browser privilege boundaries, correction and withdrawal controls, database-owned evidence timestamps, 90-day evidence-only purge, provider fail-closed gate, URL canonicalisation and non-production backend isolation. The URL root-dot bypass and preview-to-production backend risk were corrected on the candidate branch and contract-tested.

The candidate's database-level URL boundary now enforces alignment between the source group, platform value and destination URL, rejects canonical and alternate numeric IP literal forms, and limits Google Maps/Profile matching to supported Google-domain hostname/path patterns. These controls can no longer be bypassed by a direct PostgREST write. The expanded disposable-database QA passed on 1 December 2026 (run 46722892037): inspection evidence 32, manual evidence RLS 17, retention 11 and governance 37, for 97 assertions in total. The URL/browser contract bridge passed on the final URL test commit (run 46722903115), including Google-host lookalikes and decimal/hex/octal IP normalisation. The subsequent consent-history admin viewer refactor and its read-only/no-link contract checks passed bridge run 46723835077. The database workflow stopped its disposable Supabase stack successfully.

A separate targeted DOM review found stored-XSS sinks in the admin portfolio/testimonial renderers and an unescaped backend error message in the public enquiry form. The candidate now escapes admin portfolio/testimonial database-backed text and attributes, escapes the public enquiry error output, validates admin/public media URLs as HTTP(S), rejects credential-bearing URLs, hardens bank-reconciliation candidate option IDs and pagination count, and tightens the client-portal signed-storage URL origin/path/userinfo/fragment checks. Regression coverage for these paths was added to the open-source bridge workflow. Uploaded onboarding, client document and bank-transfer proof previews now check MIME and leading file signatures; SVG and extension-only PDF claims are excluded from previews. The full file-handling scope and limitations are documented in [Admin and client uploaded-file security review](admin-uploaded-file-security-review.md). The open-source bridge and disposable database workflows passed on candidate code commit `b767e6f348ac7d4871414c1faada1ebd5f287f11` (runs 46844545535 and 46844545581), including the administrator document-upload tests and 122 database assertions. The signed-in browser walkthrough remains outstanding. This was not a full dashboard XSS dataflow audit; other sinks remain unverified.

This work is not a penetration test or production audit. The existing localStorage token-exposure risk remains, although cross-tab logout/rotation synchronisation is now implemented and contract-tested. Provider backup/log lifecycle, staging bootstrap and signed-in browser experience remain unverified. Production migrations and Edge Function deployment remain prohibited until all release gates are signed off.
## 9. Provider backup and log retention verification

The candidate's database purge covers only active manual-evidence rows. Supabase-managed database backups, optional PITR recovery points, platform logs, external log drains and administrator-created exports have separate lifecycles. Supabase's published retention periods are plan-dependent and are recorded in [Phase 4 provider backup and log retention verification](business-opportunity-finder-phase4-provider-retention-verification.md). The Swayphics project's actual plan and settings were not accessed; they remain unknown. The 90-day active-table purge must not be described as complete erasure from all recovery copies or logs.

Before release, an authorised project owner must verify the exact project plan, daily backup window, PITR setting/window, API/database log retention, external log drains, log content, backup/export access and restore procedure. Do not enable additional retention, PITR, log drains or paid features without an owner decision and cost/privacy review.

## Sign-off record

- Business owner approval: Pending
- Privacy/legal review: Pending
- Retention schedule: 90-day manual-evidence policy implemented on the candidate branch; owner/privacy confirmation pending
- Reviewer browser-profile procedure approved: Pending
- Disposable database verification: Passed on candidate code commit `b767e6f3` (122 pgTAP assertions); signed-in staging browser verification: Pending
- Production release approval: Pending


### Administrator authorization integration audit

- The shared `public.is_swayphics_admin()` helper checks for a matching `public.admin_users.user_id = auth.uid()` row with `active = true`; the owner helper additionally requires `role = 'owner'`. The admin allowlist policies restrict INSERT, UPDATE and DELETE on `admin_users` to active owners, while active admins can read the allowlist. This is the intended authorization path used by the BOF RLS policies and SECURITY DEFINER RPCs.
- The shared helper is SECURITY DEFINER but declares `SET search_path = public`, rather than an empty search path. Its current SQL body schema-qualifies `public.admin_users` and `auth.uid()`, so this audit did not establish an exploitable object-shadowing path. Nevertheless, the fixed non-empty search path is weaker than the empty-search-path pattern used by the BOF RPCs. Confirm effective CREATE privileges on `public` and function ownership in the actual Supabase project; consider hardening the helper to `SET search_path = ''` in a separately tested migration.
- The isolated BOF database QA baseline deliberately replaces the production `is_swayphics_admin()` helper with a synthetic UUID comparison and a minimal assessment table. Its tests therefore validate BOF policy/RPC behaviour against a simulated admin decision, not the production `admin_users` allowlist, active-status changes, owner-only allowlist management, or the real helper's effective privileges. Add an integration test that applies the real admin workspace security definitions (or a faithful isolated fixture) before treating production authorization integration as verified.
- No authorization code or production schema was changed during this audit. The actual production grants, function owner, schema CREATE privileges and current `admin_users` rows were not queried; they remain unverified.


### Assessment-level access and consent-withdrawal concurrency audit

- Static review confirms that assessment rows, inspection runs, inspection evidence, manual evidence, evidence-withdrawal records, privacy requests and privacy-request events grant authenticated browser roles read access only under an active Swayphics-admin RLS predicate. Manual evidence and privacy-request tables do not grant authenticated browser roles direct UPDATE or DELETE; their documented writes use constrained INSERT policies or SECURITY DEFINER administrator RPCs. The inspection evidence read policy checks the linked inspection and the admin predicate. This is a code-level review, not a live production RLS/grant verification.
- **Concurrency edge case requiring remediation or explicit acceptance:** manual evidence INSERT is permitted when the assessment has the required consent and no withdrawal row exists. Withdrawal INSERT is a separate operation. Neither policy nor the relevant triggers lock the parent assessment row or serialize these two operations. Two concurrent administrator transactions could therefore each pass its respective check: one inserts a withdrawal while the other inserts new evidence, allowing both to commit. This would mean a withdrawal does not strictly guarantee that no evidence can be appended after the withdrawal transaction commits under concurrent activity. Before release, consider replacing the direct browser INSERT paths with a transactional RPC that locks the assessment row for both evidence capture and withdrawal, checks consent/withdrawal state under that lock, and records the actor. Add a concurrency-focused database test. No code or production schema was changed during this audit.
- The privacy-request event table stores both `request_id` and `assessment_id` as separate foreign keys; the RPC writes matching values, but the schema does not itself enforce that both identifiers refer to the same assessment/request pair. Authenticated users have SELECT-only access and the RPC creates the rows, so no browser write path was identified; consider a composite integrity constraint if privileged service-role writers are expected to use this table.
- Production database grants, live policies and concurrent transaction behaviour have not been tested against the actual production project. The disposable QA baseline substitutes a simulated admin predicate and does not establish production integration.


### Public assessment submission and contact endpoint audit

- The `submit-business-assessment` Edge Function is intentionally public (`verify_jwt = false`). The function uses the server-side service-role key; the browser sends only the public Supabase key/anon credential. The function limits POST methods, JSON body size (16 KB), and accepts only the configured production/staging origins when an Origin header is present. Origin/CORS checks are browser controls, not authentication; non-browser callers can omit Origin. Public reachability is therefore expected and must be defended by input validation, rate limiting and abuse monitoring.
- Assessment payload normalization is server-side: fixed assessment version, five expected question IDs, enumerated answers, bounded business/location fields and bounded optional public URLs. A cryptographically generated UUID submission key is created in browser memory and is unique in the database. Same-key/same-payload retries return the stored report; same-key/different-payload requests return conflict. The unique database constraint handles concurrent duplicate inserts.
- **Rate-limit gap to resolve:** assessment IP limiting is conditional on `getClientIp()` returning an address. If none of the selected headers is present, the request skips the assessment IP limiter. The implementation reads `cf-connecting-ip`, then `x-real-ip`, then the first `x-forwarded-for` value. The trustworthiness of these headers on the deployed Supabase Edge Function path has not been established from repository code; forwarded headers are not intrinsically trustworthy when supplied by arbitrary clients. Verify the actual ingress/header contract and use only a platform-authenticated client address, or fail closed / add an independent abuse-control dimension when no trusted IP is available. Do not treat CORS as a substitute.
- **Replay lookup precedes the assessment rate limit:** the function checks the submission key and may return the complete stored report before it applies the IP limiter. The UUID is generated using Web Crypto and is difficult to guess, and the current frontend keeps it in page memory; nevertheless, anyone who obtains a submission key can replay it to retrieve the report. Consider applying an abuse limit before the replay lookup and keeping the submission key private. No report is exposed merely by knowing the assessment ID alone.
- Contact requests have separate IP (5/hour) and email (3/hour) limits when the respective identifiers are available, and the database RPC checks the assessment ID together with its submission key under a row lock before creating an enquiry. The unique index on `website_enquiries.assessment_id` and row lock provide per-assessment idempotency. Repeated contact requests for an already-linked assessment return the existing enquiry ID; they do not replace the original contact details.
- The rate-limit table is inaccessible to browser roles and its RPC is executable only by `service_role`. The HMAC identifier is derived server-side using the service-role key; raw IP/email values are not stored in the rate-limit identifier column. The RPC increments attempts atomically using an upsert. Expired buckets are cleaned opportunistically when the RPC is called (two-day cutoff), not by a separate scheduled job.
- Static review only. No live ingress-header verification, load/abuse test, production Edge Function configuration inspection, or production database test was performed. The repository does not establish whether current deployed configuration matches this branch. No code or production configuration was changed.
