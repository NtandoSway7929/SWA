# Funding & Business Opportunities — legal, privacy and technical readiness assessment

**Assessment date:** 15 December 2026  
**Project:** Swayphics Insights — Funding & Business Opportunities  
**Scope:** pre-build risk assessment and release controls  
**Status:** internal assessment; not a legal opinion, POPIA compliance certificate, penetration test or production security approval.

## 1. Operating model approved for the first release

The initial service is a factual, curated information directory with links to funders' own application channels and a limited, consent-based supplier introduction pilot.

The first release does not:
- recommend a particular loan, credit product, investment or funder as financially suitable;
- assess creditworthiness or calculate approval probabilities;
- complete, submit or negotiate funding applications;
- accept, hold or forward applicant funding documents;
- receive or distribute loan proceeds;
- charge applicants to access public funding information;
- earn loan/funding success commissions;
- promise funding, tender awards, supplier sales or approval;
- accept paid supplier placement or undisclosed referral remuneration.

Any future paid application assistance, funding intermediation, credit brokerage, investment advice, success fee, or procurement-related service requires a separate legal and regulatory review before launch. Do not infer that a referral fee is lawful merely because it is labelled an introduction or marketing fee.

## 2. POPIA assessment

### Roles and accountability

Before collecting personal information, Swayphics must document its role as responsible party for the directory's own processing. A supplier receiving a customer introduction may be an independent responsible party for its own sales and service process, or may act as an operator for a defined processing activity. Determine the actual purpose, decision-making and control for each flow; do not apply a single label automatically.

### Data minimisation for pilot

Initial profile/enquiry fields should be limited to:
- business name and business type;
- province/municipality and service category;
- broad business stage and high-level funding purpose;
- contact name and business contact channel only where the person requests a response;
- enquiry text with a warning not to submit ID numbers, bank details, tax documents, medical information or full financial statements.

Do not request or store copies of identity documents, bank statements, tax clearance certificates, credit reports, full business plans, funding application packs or supplier customer lists in the initial service.

Special personal information (including health information) must not be requested. Demographic/ownership questions must be optional, purpose-limited to a published eligibility criterion and explained to the applicant. Do not infer any protected or sensitive attribute.

### Consent and transparency

The platform must provide a plain-language privacy notice before submission that identifies:
- the responsible party and contact channel;
- what data is collected and why;
- the lawful basis and whether a field is optional;
- recipients and categories of recipients;
- any cross-border processing;
- retention periods or criteria;
- security measures at an appropriate level;
- data-subject rights and how to exercise them;
- complaint route to the Information Regulator.

Consent to receive a response, consent to share information with a named supplier, and consent to receive marketing must be separate choices. No pre-ticked boxes. The supplier and exact information to be shared must be identified before the customer confirms. Record the consent text/version, recipient, fields, purpose, timestamp and withdrawal.

### Retention and rights

Adopt a written retention schedule before collecting data. Delete or anonymise enquiries when the purpose has ended and no lawful retention reason remains. Keep only a minimal consent/audit record where needed to demonstrate the lawful disclosure or handle a complaint. Provide a working route for access, correction, objection, deletion and withdrawal requests, subject to applicable legal exceptions.

### Security and incidents

Implement least privilege, MFA for administrative accounts where available, access logging, secure secrets, encrypted transport, backups, restoration testing, documented incident response and a breach-notification assessment process. Supplier contracts must impose equivalent protection for data received through referrals. Do not send enquiries through personal email accounts or unapproved spreadsheets.

### Cross-border processing — Supabase

The connected Swayphics Web Supabase project is configured in region eu-west-1 (EU West). A South African responsible party must assess POPIA section 72 before transferring personal information to a third party in a foreign country. Section 72 provides specific permitted conditions, including adequate protection through law/binding agreement, consent, necessity for a contract or pre-contractual measures, or the limited data-subject-benefit condition.

Required before personal data is collected:
1. Confirm the exact hosting country and service-provider contracting entity for the Supabase project.
2. Review Supabase's current Data Processing Agreement, subprocessor list, security terms and any onward-transfer terms.
3. Determine and document the applicable section 72 condition(s); do not rely on a generic statement that EU hosting is automatically compliant.
4. Determine whether a separate operator agreement is required and ensure the contract addresses confidentiality, security, incident support, deletion/return and subprocessor controls.
5. Update the privacy notice to explain the actual cross-border processing.
6. Consider a privacy impact assessment for the directory and referral workflow.

Official statutory reference: https://www.justice.gov.za/legislation/acts/2013-004.pdf (POPIA, section 72). The Information Regulator is the authoritative regulator for guidance and complaints: https://inforegulator.org.za/.

## 3. Financial services, credit and procurement boundaries

### FAIS / financial advice and intermediary services

The first release must remain factual and educational. It may describe published eligibility criteria, funding type, amounts, application process and link to the funder's own channel. It must not provide a personalised recommendation that a specific financial product is appropriate, negotiate or arrange a financial product, or act as a representative/intermediary without a proper legal assessment and any required authorisation.

Before introducing any monetised referral, application support or intermediary activity, obtain South African legal advice on the Financial Advisory and Intermediary Services Act and related requirements. This assessment does not determine whether a specific future fee model is regulated or exempt.

### National Credit Act / credit intermediation

Where a funder provides credit, Swayphics must not hold itself out as a credit provider, broker, credit intermediary or agent. Do not collect credit applications, negotiate loan terms, charge a fee for arranging credit, or receive loan proceeds. Obtain legal advice on the National Credit Act and applicable regulations before adding any credit-related paid service.

### Procurement and enterprise/supplier development

A listing is not a tender award, preferred-supplier status or funder endorsement. The platform must not:
- create or facilitate collusive / artificial quotations;
- guarantee a tender award or access to a procurement decision-maker;
- misstate CSD, tax, B-BBEE, licence or supplier credentials;
- arrange referrals contrary to a funder's ESD or procurement rules;
- conceal a supplier's financial relationship with Swayphics;
- permit fronting, bid-rigging, false invoices or undisclosed conflicts.

Suppliers remain responsible for their own CSD registration, tax, licences, tender submissions, declarations and compliance. The customer must be told that the supplier is independent.

## 4. Supabase technical assessment

### Current read-only observations

The connected project is Swayphics Web (sqifhribgsqfaxgtobsa) in region eu-west-1, PostgreSQL 17.6.1.

- 128 public tables were observed; all 128 had RLS enabled in the schema inventory.
- 14 public tables in the earlier table inventory had no RLS policies. The current security advisor separately reports 17 RLS-enabled/no-policy findings across schemas. No-policy tables may be intentionally service-role-only; do not add broad policies to clear a linter warning.
- Existing Insights community tables (insights_profiles, insights_comments, insights_comment_likes, insights_comment_reports, insights_article_reviews) have RLS policies for profile ownership, published content, likes and admin report review. These must remain unchanged by this feature.
- Security advisor currently reports 7 anon-executable SECURITY DEFINER functions and 35 authenticated-executable SECURITY DEFINER functions (42 function findings), plus one leaked-password-protection warning.
- The SECURITY DEFINER findings require function-by-function review of search_path, caller authorization, intended role grants and exposed data. Do not bulk revoke or switch to SECURITY INVOKER; existing portal and admin workflows may depend on carefully scoped definer functions.
- Leaked-password protection is disabled. Enablement should be scheduled and tested as a separate authentication hardening change, not bundled into a funding migration.
- The existing submit-enquiry Edge Function has a service whitelist that does not include Funding & Business Opportunities. Do not modify the existing whitelist or reuse this function as a shortcut. The initial directory can use external funder links; any future enquiry endpoint should be separately designed, rate-limited, spam-protected and privacy-reviewed.

### Migration and branch safety

The feature branch contains a migration reconciliation report documenting 131 hosted migration-ledger records, 105 migration files on main and 76 local timestamp versions absent from the hosted ledger. The live schema and migration history cannot be assumed to replay safely.

The branch comparison on 15 December shows feat/funding-business-opportunities is 46 commits ahead and 41 commits behind main and is diverged. It contains unrelated storage backup/access-control work. Preserve it; do not merge it into main or production as part of Phase 1.

**Deployment prohibition:** do not run supabase db push, supabase db reset, bulk migration repair, or production DDL until each migration has been reconciled, reviewed and approved. No production database changes were made during this Phase 1 assessment.

### Required technical design for Phase 2

- Separate, additive schema objects with clear ownership and naming.
- Separate tables for funders, programmes, opportunity status/history, source checks, suppliers, verification evidence metadata, enquiries and consent records.
- No public access to internal verification notes, supplier evidence, enquiry details or consent logs.
- Public read access only to explicitly published and approved opportunity/supplier profile fields.
- Admin writes restricted to active authorised administrators.
- RLS tests for anonymous, authenticated non-admin, active admin and service-role contexts.
- Edge Function secrets remain server-side; never expose service-role keys in browser code.
- Apply rate limits and abuse protection to any enquiry endpoint.
- No file uploads or personal-document intake in the initial release.
- Audit changes to funding status, amounts, dates, source URLs and verification.
- Test migrations and policies in an isolated project, run regression tests, and verify existing Insights, admin, client portal, payment and email workflows before any production release.

## 5. Release blockers and owners

| Control | Required evidence | Status |
|---|---|---|
| POPIA privacy notice and data map | Approved notice, data-flow map, retention schedule, rights/breach process | Draft required; legal review outstanding |
| Cross-border processing | Confirm hosting entity/country, DPA, subprocessor terms, section 72 assessment | Outstanding |
| Supplier data terms | Final partner agreement and data-sharing/operator terms | Draft created; counsel review outstanding |
| FAIS / NCA boundary | Written legal assessment of the proposed factual directory and any future paid referrals | Outstanding |
| Procurement / ESD integrity | Conflict disclosure and prohibited-conduct controls | Draft operating rules created; legal review outstanding |
| Security advisor | Function-by-function review and documented remediation decisions | Outstanding |
| Auth hardening | Leaked-password protection decision and tested configuration | Outstanding |
| Migration safety | Reconciled migration baseline and isolated test evidence | Outstanding |
| New enquiry endpoint | Separate design, rate limits, RLS, privacy and regression tests | Not built; intentionally deferred |
| Production release | Explicit release approval and successful regression/restore evidence | Not authorised |

## 6. Phase 1 decision

The operating boundaries, source register, eligibility matrix, supplier pilot model and technical/legal risk register are documented. These are sufficient to freeze the discovery and planning scope and to begin detailed Phase 2 design in a non-production environment.

They are **not** sufficient to collect personal information, onboard suppliers, charge fees, give personalised funding recommendations, accept funding documents or deploy a new production database feature. Those activities remain gated by the evidence in section 5.

This document must not be described as a legal compliance certificate or security sign-off.
