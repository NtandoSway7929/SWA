# Business Opportunity Finder Phase 4 — owner and privacy release gate

**Status:** Open. This is a release checklist for Swayphics owner review and, where appropriate, qualified South African privacy/legal advice. It is not a legal opinion or evidence of legal approval.

**Candidate:** `poc/bof-phase4-mainline-reconciliation` (PR #447; last database-tested code snapshot `cca0ad45206d46e59082e0f356a13aea2e182225`; latest BOF browser-tested code/test commit `832eeb7a9e0f7767a7450b3ee2e3b9404f550633`; later commits update release documentation only).  
**Current manual-review consent:** `bof-public-presence-manual-v2`  
**Production status:** Not merged, not deployed, and not active. The production default branch remains `main`.

## Latest candidate verification (14 December 2026)

- PR #447 remains open, draft and unmerged. The last fully database-tested code snapshot is `cca0ad45206d46e59082e0f356a13aea2e182225`. New public/admin browser test code and the mobile report-heading CSS correction were separately tested on `832eeb7a9e0f7767a7450b3ee2e3b9404f550633`; subsequent commits update documentation only.
- Evidence/privacy QA [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254) passed 147 pgTAP assertions across eight suites and all three two-session lifecycle tests (evidence/withdrawal, retention-hold/purge and privacy-request concurrency). Disposable Supabase shutdown succeeded.
- Lead-conversion/rate-limit QA [49154019279](https://github.com/NtandoSway7929/SWA/actions/runs/49154019279) passed 64 database assertions, duplicate-conversion concurrency and the 12-session shared-rate-limit test (10 allowed, 2 denied); disposable Supabase shutdown succeeded.
- Site validation [49154019324](https://github.com/NtandoSway7929/SWA/actions/runs/49154019324) and the isolated admin browser workflow [49154019298](https://github.com/NtandoSway7929/SWA/actions/runs/49154019298) passed on the last database-tested code snapshot. The latter covers desktop/mobile admin browser behaviour and authenticated persistence against disposable local Supabase; it is not a BOF staging walkthrough.
- **BOF browser QA passed** on commit `832eeb7a9e0f7767a7450b3ee2e3b9404f550633` ([run 49271607253](https://github.com/NtandoSway7929/SWA/actions/runs/49271607253)). Playwright/Chromium tested the public five-step assessment, current manual-review consent payload, safe report rendering and internal recommendation links, separate contact consent, preview-origin backend fail-closed behaviour, authorised-admin assessment listing/search/filters, non-admin denial before any assessment read, and desktop/mobile layouts. The test used a local static server bound to `127.0.0.1`, intercepted every Supabase HTTP request and returned synthetic fixtures, and blocked other external requests. The 390px public report overflow found during this work was fixed and the final viewport-width assertion passed. Screenshots were uploaded as the `bof-isolated-browser-preview` artifact. This does not test an active hosted Supabase backend or a real signed-in staging account.
- The Yoco disposable-database job in the earlier full CI run [49154019288](https://github.com/NtandoSway7929/SWA/actions/runs/49154019288) passed on retry after the initial Docker port-bind collision on port `56322`. Its migration, invariant, webhook-lease, payment/refund and repeated two-worker race tests passed, and disposable Supabase shutdown succeeded. SQL grammar and Deno checks also passed. All 15 workflows associated with that earlier fully tested candidate snapshot completed successfully; the newer browser QA is an additional separate run.
- These results are isolated candidate verification only. They do not verify production grants, live administrator membership, actual hosted `cf-connecting-ip` ingress, owner/privacy approvals, backup/log settings or signed-in BOF staging.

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

The isolated database tests check database-stamped review/expiry timestamps, privileged purge access, the scheduled job, deletion after expiry, preservation of recent and held evidence, verified withdrawal controls, and same-assessment correction lineage. They also check the two-session retention race: if the hold locks first, the purge skips the row and preserves it; if the purge deletes first, the waiting hold fails with `P0002` and records no hold event. This was re-verified in current-head disposable Supabase evidence workflow [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254), alongside 147 pgTAP assertions across eight suites.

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

- The database currently accepts only `access`, `correction` and `deletion` request types. It does not have a distinct `objection` request type, although objection handling is included in the owner/privacy checklist above. The owner and qualified reviewer must decide whether objections should be recorded in this register or handled through a separately documented process. Do not represent the current schema as covering all data-subject request categories. The candidate RPCs now explicitly reject NULL request types, channels and target statuses with SQLSTATE `22023`; the privacy-request workflow passed 23 assertions, including those negative cases, in current-head evidence workflow [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254).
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
- **Business-name correction is implemented in the candidate branch.** The CRM creation panel pre-fills an editable business-name field. An explicit administrator-entered value takes precedence when creating the lead; when it differs from the submitted assessment/enquiry name, the original respondent-provided name is retained in the new lead's notes. Possible-match detection continues to use the submitted contact/business identifiers, so correcting the CRM display name does not silently change the duplicate-review basis. The database workflow and the related BOF source/inspection tests passed on the tested code snapshot; the signed-in staging walkthrough remains separate.
- **Database integration coverage is verified on the current tested code snapshot.** The current PR-head disposable Supabase lead-conversion workflow [49154019279](https://github.com/NtandoSway7929/SWA/actions/runs/49154019279) applied the assessment, conversion, relationship-integrity, administrator-helper and rate-limit migrations, then passed 64 database assertions. Its two-session conversion test proved that a second session waits on the shared-identifier advisory lock, then receives `review_required` after the first transaction creates and links one lead. Its 12-session rate-limit test produced exactly 10 allowed and 2 denied responses for one shared bucket, confirmed all 12 attempts were stored, and verified that the counter resets after the configured window expires. The disposable Supabase stack stopped successfully.

These are candidate-branch tests, not evidence that production records are currently inconsistent or that candidate Phase 4 migrations have been applied. A read-only production inventory was checked on 14 December 2026; no production conversion was run and no production data or schema was changed. The current PR-head evidence/RLS and conversion workflows both passed; signed-in BOF staging and owner/privacy approval remain outstanding.

## Change-control boundary

Until the owner/privacy gate is signed off:
- keep the manual review workflow candidate-only;
- keep the automated inspection worker disabled;
- do not apply production migrations or deploy the manual evidence function;
- do not treat prior automated-provider consent as permission for manual review;
- do not merge, close or retarget PR #447 without separate explicit approval.

## 7. Signed-in staging browser verification

**Status as checked on 14 December 2026: signed-in hosted staging remains blocked / not run.**

The current integration candidate is PR [#447](https://github.com/NtandoSway7929/SWA/pull/447), branch `poc/bof-phase4-mainline-reconciliation`. The last database-tested code snapshot is `cca0ad45206d46e59082e0f356a13aea2e182225`; evidence/privacy QA [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254) and lead-conversion/rate-limit QA [49154019279](https://github.com/NtandoSway7929/SWA/actions/runs/49154019279) passed on that snapshot. BOF public/admin browser QA passed separately on `832eeb7a9e0f7767a7450b3ee2e3b9404f550633` ([run 49271607253](https://github.com/NtandoSway7929/SWA/actions/runs/49271607253)); it uses synthetic fixtures and mocked Supabase HTTP, not a hosted staging backend. PR #447 remains open, draft and unmerged. A read-only production inventory check on 14 December 2026 confirmed that the original Phase 3 assessment and lead-conversion migrations are present and `submit-business-assessment` is active at version 2. The Phase 4 evidence/manual-review/retention/privacy migrations and `inspect-business-assessment` function are absent from the production inventory. No Phase 4 candidate migration or Edge Function deployment and no production release has been performed.

The earlier candidate code commit `b767e6f348ac7d4871414c1faada1ebd5f287f11` passed the open-source bridge and Edge Function type-check ([run 46844545535](https://github.com/NtandoSway7929/SWA/actions/runs/46844545535)) and the disposable Supabase database QA ([run 46844545581](https://github.com/NtandoSway7929/SWA/actions/runs/46844545581)). The database workflow applied the Phase 4 evidence migrations and client-document ownership/Storage SQL to a disposable local Supabase stack and passed 122 pgTAP assertions. These automated checks do not prove that the authenticated admin experience works in a real browser.

The repository workflows do not publish a BOF preview for this candidate branch, and the repository configuration does not identify a staging bootstrap or staging administrator. A follow-up Supabase account check on 14 December 2026 found a separate project named `Swayphics Phase 4 Staging`, created on 2 December 2026, but its status is `INACTIVE` (paused). Its schema, Edge Functions, runtime configuration, synthetic test data and suitability for this exact candidate have not been revalidated. The Swayphics Supabase organisation is on the Free plan and currently has two active projects; Supabase's current Free plan limit is two active projects, so restoring this staging project would require a free active-project slot or a plan change. Neither pausing an existing project nor upgrading the plan is approved. The connected-browser integration was unavailable because this session had no originating browser context. The inactive staging resource is not a substitute for a verified preview, active isolated backend and signed-in browser walkthrough.

Do not use the production Swayphics site, production Supabase project, or real assessment records to fill this gap. Before release, provide an isolated preview serving the exact candidate commit, reactivate and validate the existing `Swayphics Phase 4 Staging` project only after resolving the Free-plan active-project limit without an unapproved interruption or charge (or obtain approval for another isolated backend), dedicated admin and non-admin test identities, synthetic assessment records, and an accessible browser session. Do not put passwords, tokens or service-role keys in chat or repository files. Obtain approval before creating any Supabase branch or project, changing plans, or pausing any existing project.

The required test sequence and pass criteria are recorded in [Phase 4 staging browser verification](business-opportunity-finder-phase4-staging-browser-verification.md). The walkthrough must cover authentication and role boundaries, current/old/missing consent, source handling, evidence capture, server-owned timestamps, correction lineage, withdrawal, post-withdrawal RLS, provider isolation and responsive behaviour.

### Staging backend isolation hardening

The assessment admin page now resolves its backend by origin. Only `https://swayphics.co.za` and `https://www.swayphics.co.za` may use the existing production Supabase configuration. A non-production origin must provide `window.SWAYPHICS_SUPABASE_CONFIG` with an HTTPS Supabase project URL and publishable key; the production project is explicitly rejected on preview origins. When no valid staging configuration exists, the page stops before making assessment requests. This guard is code-tested, but the actual staging bootstrap remains unconfigured and untested. A separately named `Swayphics Phase 4 Staging` project exists but was found `INACTIVE` on 14 December 2026; its contents and configuration have not been revalidated, and the Free-plan active-project limit currently prevents treating it as an immediately usable environment.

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
- Disposable database verification: Passed on code snapshot `cca0ad` (147 evidence/privacy pgTAP assertions plus 64 lead-conversion/rate-limit assertions, three evidence/privacy lifecycle concurrency tests, duplicate-conversion concurrency and the 12-session rate-limit concurrency test). BOF browser verification: passed on `832eeb` using local preview, synthetic fixtures and mocked Supabase HTTP. Signed-in hosted BOF staging verification: Pending. The earlier full CI snapshot had 15/15 workflows successful.
- Production release approval: Pending


### Administrator authorization integration audit

- The shared `public.is_swayphics_admin()` helper checks for a matching `public.admin_users.user_id = auth.uid()` row with `active = true`; the owner helper additionally requires `role = 'owner'`. Active admins can read the allowlist; the admin allowlist policies restrict INSERT, UPDATE and DELETE to active owners.
- Candidate migration `20261213140000_harden_swayphics_admin_helper_search_path.sql` hardens both helper functions as `SECURITY DEFINER` with an empty `search_path` and schema-qualified references. Execution is revoked from `PUBLIC` and `anon`, and granted to `authenticated`.
- The isolated lead-conversion database workflow applies the candidate helper migration and tests active/inactive admin recognition, owner recognition, owner-only allowlist management and helper function properties. The combined 62-assertion lead-conversion/rate-limit suite passed on the tested code snapshot. The evidence/RLS workflow still uses a minimal synthetic administrator fixture for its evidence-specific tests; it does not establish live production allowlist membership or settings.
- Production grants, function owner, schema CREATE privileges and current `admin_users` rows were not queried. They remain unverified.

### Assessment-level access and consent-withdrawal concurrency audit

- Static review confirms that assessment rows, inspection runs, inspection evidence, manual evidence, evidence-withdrawal records, privacy requests and privacy-request events grant authenticated browser roles access only under an active Swayphics-admin RLS predicate. Manual evidence and withdrawal records do not grant authenticated browser roles direct UPDATE or DELETE. This is a code-level review, not a live production RLS/grant verification.
- **The manual evidence/withdrawal race has been remediated and tested on the candidate branch.** A shared `SECURITY DEFINER`, empty-`search_path`, explicitly `VOLATILE` trigger function locks the parent assessment row `FOR UPDATE` for both evidence insertion and withdrawal insertion. Evidence insertion re-checks the withdrawal ledger after acquiring the lock. The two-session disposable-database test passed both orderings: evidence-first commits before withdrawal; withdrawal-first blocks the waiting evidence insert. The latest full evidence workflow passed on current PR head `cca0ad` (run [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254)).
- **Privacy-request event identity integrity has been hardened.** A validated composite foreign key now requires `(request_id, assessment_id)` in each event to match the parent request's `(id, assessment_id)`. The isolated privacy-request workflow passed 23 assertions, including the mismatched-pair test and the three NULL-argument validation tests.
- **Retention-event identity integrity has also been hardened.** A validated composite foreign key now requires each retention event's `(evidence_id, assessment_id)` pair to match the evidence row that owns it. The new isolated test passed three assertions, including valid linkage and a mismatched-assessment rejection.
- The full evidence workflow passed 147 pgTAP assertions across eight suites on current PR head `cca0ad`, alongside all three evidence/withdrawal, retention-hold/purge and privacy-request two-session concurrency tests. The separate conversion workflow passed 64 assertions, its two-session conversion concurrency test, and a 12-session rate-limit test (10 allowed, 2 denied, counter reset after expiry). These isolated suites do not prove live production policies, current production grants or actual administrator membership. A read-only production migration/function inventory was queried on 14 December 2026; no production business records were queried, and no production data or schema was changed.

### Public assessment submission and contact endpoint audit

- The `submit-business-assessment` Edge Function is intentionally public (`verify_jwt = false`). It uses the server-side service-role key, accepts POST requests, enforces a 16 KB body limit and normalises assessment payloads server-side. Its Origin/CORS allowlist is a browser control, not authentication; non-browser callers can omit Origin. Public reachability is expected and must be defended by validation, rate limiting and abuse monitoring.
- The candidate now reads only `cf-connecting-ip` for the network rate-limit identity. It no longer uses `x-real-ip` or `x-forwarded-for`, which may be caller-controlled. Supabase documents that its hosted platform sets `cf-connecting-ip` on every request ([Supabase documentation](https://supabase.com/docs/guides/api/query-plans#restricting-access-to-query-plans)). The candidate validates the trusted value as IPv4 or IPv6 and rejects empty, oversized, whitespace-containing, multi-valued and syntactically invalid addresses.
- If the trusted IP header is missing or malformed, both assessment completion and contact requests fail closed with HTTP 503. Neither IP limiter is silently skipped. A verified assessment submission attempt is limited to 10 per trusted IP per hour **before** the idempotency lookup, so same-key retries/replays also consume the allowance. A contact request is limited to 5 per trusted IP per hour and, when an email is provided, 3 per HMAC-derived email identifier per hour.
- Rate-limit infrastructure failures return HTTP 503 rather than bypassing the check. This also corrects the former contact-path behaviour where a rate-limit RPC failure could be surfaced as a HTTP 400 validation error. IP and email identifiers are HMAC-derived in the function; raw values are not stored in the rate-limit identifier column. The rate-limit table is not accessible to browser roles and its RPC is executable only by `service_role`.
- The new `scripts/business-assessment-submission-security.test.mjs` verifies trusted-header selection, rejection of caller-controlled forwarding headers, fail-closed behaviour for missing/invalid header values, and that assessment replay and contact operations are preceded by their rate limits. It passed in current-head evidence workflow [49154019254](https://github.com/NtandoSway7929/SWA/actions/runs/49154019254). The lead-conversion workflow [49154019279](https://github.com/NtandoSway7929/SWA/actions/runs/49154019279) passed 64 database assertions, including rate-limit RPC privilege and argument checks, and a 12-session shared-bucket concurrency test (10 allowed, 2 denied, counter reset after expiry). Both two-session lead conversion and evidence/withdrawal/retention races were also verified in disposable databases.
- **Live ingress verification remains outstanding.** The documentation supports the platform header contract, but no request was made to the actual Swayphics Edge Function in this audit. Confirm the function receives `cf-connecting-ip` in the intended hosted project and staging path before release. Until then, the fail-closed 503 path must remain; do not restore caller-controlled forwarding-header fallbacks. No production function or configuration has been changed by this candidate work.
