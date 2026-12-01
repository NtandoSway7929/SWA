# Business Opportunity Finder Phase 4 — owner and privacy release gate

**Status:** Open. This is a release checklist for Swayphics owner review and, where appropriate, qualified South African privacy/legal advice. It is not a legal opinion or evidence of legal approval.

**Candidate:** `poc/bof-phase4-open-source-reconciled-main`  
**Current manual-review consent:** `bof-public-presence-manual-v2`  
**Production status:** Not merged, not deployed, and not active. The production default branch remains `main`.

## Current technical design

Phase 4 uses a provider-free manual evidence workflow. It does not send assessment names, locations or supplied public URLs to SearXNG, Crawl4AI, TinyFish, external search engines, crawlers, scrapers, browser-automation services or AI services.

An authenticated Swayphics administrator can open public URLs supplied by the respondent and record limited, manually authored observations in a separate evidence ledger. Missing URLs are recorded as `not_supplied`; they are not searched for automatically. Consent to this review is optional and separate from a request for Swayphics to contact the respondent.

The reviewer must use a dedicated browser profile signed out of destination platforms. Opening a page still sends ordinary requests to the destination and resources it loads. Those destinations may receive the reviewer’s IP address and browser/device metadata, and a browser may send cookies or session identifiers already stored for those domains. `noopener,noreferrer` does not isolate the browser profile or remove cookies.

The current consent version is `bof-public-presence-manual-v2`. Earlier versions are not accepted by the candidate manual-review panel or current evidence-write policy.

## Release blockers requiring an owner decision

### 1. Set and implement a retention schedule

The manual evidence table currently has no evidence-specific expiry field, deletion schedule or automated retention job. The generic Privacy Policy says information is retained only as long as reasonably necessary, but does not set a defined period for Business Opportunity Finder assessments and manual evidence.

The owner must document the purpose for retaining each relevant class of data and decide a defensible retention period or event-based retention rule. The implementation must then support that decision, including:
- retention periods for the assessment submission, submitted source URLs, manual observations and contact-request details;
- an automated or scheduled review/deletion process;
- treatment of records subject to a legal hold, dispute, active proposal or other documented exception;
- audit-safe handling of corrections, consent withdrawal and deletion requests;
- confirmation that backups and logs are covered by a documented lifecycle where technically possible.

Do not choose a generic number simply to complete this checklist. South Africa’s POPIA section 14 generally limits retention to what is necessary for the collection/processing purpose, subject to specified exceptions. Section 14(3) also addresses records used to make decisions about a data subject: where no law or code prescribes a period, consider what period gives the data subject a reasonable opportunity to request access. The owner/legal reviewer should select and document the applicable period or event-based rule for each data class, taking account of the actual BOF purpose, legal obligations and exceptions.

### 2. Confirm the responsible party’s legal identity and contact details

Review the Privacy Policy to confirm it states the correct legal name of the responsible party and an appropriate physical or postal address, as well as a working privacy contact route. The public policy currently identifies “Swayphics” and gives an email address; the owner must verify whether that is sufficient for the actual legal entity and contact details.

### 3. Approve the final notice and consent wording

A qualified reviewer should confirm that the public notice is understandable, optional, sufficiently specific and informed, and consistent with the actual processing. Confirm the distinction between:
- assessment answers and generated report;
- optional manual public-presence review;
- a separate request for Swayphics to contact the respondent.

The reviewer should also confirm how consent withdrawal is received, logged and actioned, and how a respondent can query or challenge a manual observation.

### 4. Approve the manual reviewer operating procedure

Before the first real review:
- create and document a dedicated browser profile for Swayphics review;
- keep destination platforms and business sites signed out;
- do not complete CAPTCHA, log in, bypass paywalls or access private/restricted material;
- do not paste full page text, social posts, customer reviews, private messages or unrelated third-party personal information into notes;
- record only observable facts and clearly distinguish identity confirmation from ambiguity;
- record the review date and administrator identity;
- stop when the page is unavailable, identity is ambiguous, or the source requires authentication.

A normal browser request may load assets and third-party resources. This destination-side processing is not eliminated by avoiding a search/crawl provider.

### 5. Confirm data-subject request and evidence-correction handling

Define who handles access, correction, objection, consent withdrawal and deletion requests, how identity/authority is checked, how disputed evidence is marked, and when an append-only record may be superseded or removed under an approved retention/privacy process. Browser clients cannot update/delete evidence rows; this must not be mistaken for an exemption from applicable data-subject rights or retention duties.

### 6. Confirm the security and operational controls

Before release, verify administrator access, evidence RLS, append-only browser permissions, safe URL handling, the compile-time provider block, logging, backup/retention scope and the staging verification plan. A code-level test does not replace a signed-in browser walkthrough or a production change review.

## Official legal reference points for the reviewer

- [Protection of Personal Information Act 4 of 2013 — official text](https://www.justice.gov.za/legislation/acts/2013-004.pdf). In particular, review the definition of consent, section 14 (retention and restriction/deletion), section 18 (notification to data subjects) and section 19 (security safeguards).
- [Information Regulator of South Africa](https://inforegulator.org.za/popia/).

These references are provided for the owner/legal reviewer to check against the facts and applicable law. They do not establish that the current design is compliant.

## Change-control boundary

Until the owner/privacy gate is signed off:
- keep the manual review workflow candidate-only;
- keep the automated inspection worker disabled;
- do not create a production migration or deploy the manual evidence function;
- do not treat prior automated-provider consent as permission for manual review;
- do not merge, close or retarget PR #302 without a separate explicit decision.

## Sign-off record

- Business owner approval: Pending
- Privacy/legal review: Pending
- Retention schedule approved: Pending
- Reviewer browser-profile procedure approved: Pending
- Staging browser and database verification: Pending
- Production release approval: Pending
