# Phase 2 — Funding Directory Data Architecture

**Version:** 1.0  
**Prepared:** 15 December 2026  
**Status:** design specification only — no SQL executed and no production changes made.

## 1. Architectural objective

Create an isolated, read-only public funding directory that presents verified information about South African funding programmes and opportunities. Visitors follow the official funder's application route. The first release does not accept funding applications, personal documents, supplier referrals or enquiries.

The architecture must support funder and programme records, funding instrument classification, programme-specific eligibility criteria, dated calls and application windows, source evidence and verification history, editorial review and controlled publication, and a public read model containing only approved fields.

## 2. Non-negotiable constraints

1. Do not alter existing Insights community, admin, client portal, payment, email or existing enquiry workflows.
2. Do not add a Funding & Business Opportunities option to the existing submit-enquiry function.
3. Do not collect applicant personal information in release 1.
4. Do not accept funding documents or supplier evidence uploads.
5. Do not store private reviewer notes in a publicly readable table or view.
6. Do not assume the existing Supabase migration history can be replayed safely.
7. Do not run production DDL, db push, migration repair or deployment under this design task.
8. Keep the first public interface read-only and link to the funder's official application channel.

## 3. Proposed logical data model

The model is split into a private editorial/source-of-truth layer and a narrowly exposed public read layer. Final physical schema and table names must be checked against the live schema and migration history before implementation.

### Private editorial schema (proposed: funding_private)

| Logical entity | Purpose | Key fields |
|---|---|---|
| Funders | Institution master data | id, canonical_name, institution_type, official_domain, official_contact_url, province_scope, active_status, created_at, updated_at |
| Programmes | Stable programme identity | id, funder_id, programme_name, programme_slug, description_internal, instrument_type, sector_tags, geography_scope, applicant_types, official_programme_url, lifecycle_status |
| Programme criteria | Explicit eligibility rules | id, programme_id, criterion_type, criterion_text, required_or_optional, source_id, effective_from, effective_to |
| Opportunity windows | Dated calls/intakes | id, programme_id, call_name, opens_at, closes_at, status, application_url, status_checked_at |
| Sources | Source register | id, source_url, publisher, source_type, publication_date, accessed_at, source_quality, archived_snapshot_reference |
| Verification checks | Evidence and review history | id, entity_type, entity_id, source_id, checked_by, checked_at, result, reviewer_notes, next_review_due |
| Change history | Material field changes | id, entity_type, entity_id, field_name, previous_value, new_value, changed_by, changed_at, reason, source_id |
| Taxonomy | Controlled labels | id, taxonomy_type, label, slug, active |
| Programme taxonomy links | Many-to-many classification | programme_id, taxonomy_id |
| Publication reviews | Approval workflow | id, entity_type, entity_id, submitted_by, reviewed_by, decision, decision_at, review_notes |

Private records include source evidence, internal notes, draft content, reviewer identities and unpublished records. They must not be exposed to anonymous or ordinary authenticated users.

### Public read model (proposed: funding_public)

Public fields are limited to public programme identifier and slug; funder display name and official website; approved programme name and plain-language description; funding instrument classification; approved funding amount/range only where supported by a current official source; eligible sectors, applicant types and geographic scope; concise published eligibility summary and exclusions; published call opening and closing dates; current status label and last-verified date; official programme and application links; and an information-only disclaimer.

Do not expose internal reviewer notes, source snapshots or private evidence, staff identities or admin metadata, draft/rejected/unpublished records, enquiry/consent data or supplier data.

Implementation preference: a dedicated read-only view or public read model with an explicit column list. If a view is used on PostgreSQL 15+, configure security_invoker = true and verify privileges and RLS behavior. Do not rely on default view behavior. An alternative is a separate public table populated only by an approved publishing process. Confirm the choice after reviewing current Supabase Data API settings and exact Postgres view/RLS behavior.

## 4. Relationships

- One funder can own many programmes.
- One programme can have many criteria, opportunity windows, sources, verification checks, taxonomy links and change-history records.
- One source can support many programme facts.
- One opportunity window belongs to one programme.
- Publication approval applies to a specific version/revision, not an indefinite programme-level permission.
- Public records are generated only from approved private records.

## 5. Controlled vocabularies

### Funding instrument
grant; loan; blended_finance; equity; guarantee; incentive_or_rebate; competition_or_award; procurement_opportunity; enterprise_supplier_development; non_financial_support; other; unknown.

### Opportunity lifecycle
draft; research; verification_required; verified; open; rolling; upcoming; closed; paused; discontinued; archived.

Open must only be used where the current application window has been confirmed from an official source. Rolling must only be used where the official funder explicitly describes a rolling intake. If status cannot be confirmed, use verification_required or status_unconfirmed, not open.

### Source quality
official_primary; official_government; official_funder_document; official_funder_announcement; secondary_context_only; unverified.

Secondary sources may generate a research lead but cannot alone substantiate a published funding amount, eligibility rule or open status.

## 6. Verification and publication workflow

1. Researcher creates a draft funder/programme record.
2. Researcher records at least one official primary source for every material claim.
3. Researcher records accessed date and source publication/effective date where available.
4. Researcher separates confirmed facts from missing or ambiguous criteria.
5. Reviewer checks programme identity, instrument type, eligibility, amount, geography, application URL and status.
6. Reviewer approves, rejects or returns the record for more evidence.
7. Only approved fields are copied to the public read model.
8. A scheduled/manual review marks records due for re-verification; it does not silently keep an old open status.
9. A material change creates a history record and requires review before publication.
10. Expired calls are moved to closed/archived based on source evidence; no automatic extension is assumed.

Internal review targets: active calls with a published closing date checked at least weekly and on/after closing; rolling programmes monthly; stable institutional/product descriptions quarterly; funder-announced changes checked immediately. These are editorial targets, not statements about funder update frequency.

## 7. Access-control model

### Public / anonymous
- Read only approved published programme fields.
- No access to private schemas, reviewer records, source notes, change history or unpublished records.
- No inserts, updates or deletes.

### Authenticated ordinary user
- Same public read access as anonymous visitor.
- No ability to write or moderate directory records merely because they have an account.

### Authorised directory editor
- Create and edit draft records through a protected administrative workflow.
- Cannot approve their own record unless a separately documented low-risk exception is approved. Preferred rule: submitter and approver are different people.
- No access to unrelated community/admin records unless their existing role already grants it.

### Administrator / publisher
- Approve and publish programme revisions.
- Access private source evidence and review history.
- All publication actions audited.

### Service role
- Server-side only. Never expose the service-role key in browser JavaScript.
- Use only for narrow server-side publishing tasks; do not make the browser a privileged data client.

RLS must be enabled on all tables in exposed schemas. For private schemas, use explicit grants and RLS as defence in depth. A missing policy is not a reason to create a broad allow policy. Confirm Data API exposure and grants independently from row-level policies.

## 8. Suggested policy intent (not executable SQL)

| Object | Anonymous | Authenticated user | Editor | Publisher |
|---|---|---|---|---|
| Private funders/programmes | None | None | Draft CRUD within assigned scope | Controlled CRUD |
| Criteria / windows | None | None | Draft CRUD | Controlled CRUD |
| Sources / verification | None | None | Add evidence; no public exposure | Read/write and approve |
| Change history | None | None | Append through trusted workflow | Read and audit |
| Publication reviews | None | None | Submit own revision | Approve/reject |
| Public read model | SELECT published only | SELECT published only | SELECT published only | SELECT published only |

The eventual policy implementation must be tested against anonymous, authenticated non-editor, editor, publisher and service-role contexts. Do not use user-editable user_metadata claims for authorization. Use an established server-controlled role source and validate current membership for sensitive publishing actions.

## 9. Search and filtering design

First release filters: province/national coverage; funding instrument; business stage; sector; applicant/entity type; open/rolling/upcoming/closed status; funding amount range only when officially supported.

Search must not imply eligibility. Filter results are informational, not a suitability recommendation. State that programme criteria and availability can change and applicants must confirm directly with the funder.

## 10. Indexing and performance

Potential indexes after query patterns are confirmed: unique programme slug; funder foreign key; opportunity window programme foreign key; status and close-date composite index; geography and instrument taxonomy link indexes; source lookup by entity and accessed date.

Do not add indexes pre-emptively to production. Validate query plans and row counts in an isolated environment first.

## 11. Test plan

### Data integrity
- Reject duplicate funder/programme slugs.
- Prevent orphan programme, criteria, window and source records.
- Validate date ranges and status/date consistency.
- Prevent a public record without an approval record and official source.
- Prevent publishing a closed call as open.
- Ensure every public amount has an evidence source and effective date.

### Access control
- Anonymous cannot read private schemas.
- Authenticated ordinary user cannot read private schemas.
- Public read model returns only approved fields.
- Editor cannot publish without approval.
- Editor cannot modify published content without creating a new reviewable revision.
- Publisher actions create audit records.
- Service role is never present in client bundles or public configuration.

### Regression
- Existing Insights articles, profiles, comments, likes, reports and reviews remain functional.
- Existing admin authentication and roles remain functional.
- Existing enquiry form and Edge Function remain unchanged.
- Client portal, email, payments and storage workflows remain functional.
- Homepage and service pages remain unchanged.

### Operational
- Backup and restore tested in isolated environment.
- Migration applies cleanly to a disposable project.
- Rollback plan documented.
- Security advisor reviewed.
- No new unintended SECURITY DEFINER functions.
- No unreviewed public grants or policies.

## 12. Phase 2 implementation sequence

1. Reconcile live schema and migration baseline; confirm exact naming and grants.
2. Create an isolated Supabase development project or disposable local database.
3. Implement private schema tables and constraints in isolation.
4. Implement publication workflow and restricted public read model.
5. Add RLS/grants and test every role.
6. Add read-only frontend against the public model.
7. Run regression and security tests.
8. Obtain legal/privacy and release approval before any live data collection or production deployment.

## 13. Explicit non-goals for this architecture

Applicant accounts or saved funding profiles; eligibility scoring or approval probability; automated AI recommendations; funding application submissions; document upload; supplier directory and supplier enquiries; paid placement, referral fees or commissions; procurement/tender brokerage; lender integrations; changes to existing Insights or admin workflows.

These can be separately evaluated only after the first read-only directory is stable and the relevant legal and security gates are cleared.
