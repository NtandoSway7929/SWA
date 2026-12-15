# Phase 2 — Funding Directory Data Dictionary

**Version:** 1.0  
**Prepared:** 15 December 2026  
**Status:** logical data dictionary; not executable SQL.

This dictionary refines the architecture specification. It defines intended records and constraints without prescribing a production migration. Final names, types, grants and RLS must be reconciled against the live schema, migration baseline and Data API configuration first.

## 1. Schema boundary

Proposed private schema: funding_private. It is not currently present as a populated schema in the inspected project. It must be created only in an isolated development environment after migration-baseline approval.

Public delivery: do not expose funding_private. Prefer a narrow, explicitly granted public read model in a dedicated exposed schema only after checking Supabase Data API configuration. If the current API exposes only public, the team must decide whether to expose an explicit public view there or configure a separate exposed schema. Never expose the private source tables for convenience.

## 2. Core entities

### 2.1 funders

One record per funding institution or programme owner.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key, generated server-side. |
| canonical_name | Text | Yes | Trimmed; unique under case-insensitive comparison. |
| slug | Text | Yes | Unique URL-safe identifier. |
| institution_type | Enum/text taxonomy | Yes | National department, public agency, provincial agency, DFI, corporate, municipality, other. |
| official_domain | Text | Yes | HTTPS domain controlled by the institution where possible. |
| official_homepage_url | Text | No | HTTPS URL. |
| official_contact_url | Text | No | Official enquiry/contact route. |
| geographic_scope | JSONB or link table | Yes | National, province(s), or explicitly defined area. |
| lifecycle_status | Enum/text | Yes | Active, inactive, merged, archived, verification_required. |
| created_at / updated_at | Timestamptz | Yes | Server-managed. |

Constraints:
- No duplicate canonical institution under a different spelling without an explicit alias record or reviewer decision.
- Do not infer official ownership of a domain from its appearance; verify the link from an official source.
- Preserve historical programme records when an institution is renamed or consolidated.

### 2.2 programmes

One stable record per distinct funding/support product. A product with different rules or instruments must not be collapsed into one generic programme.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key. |
| funder_id | UUID FK | Yes | References funders. |
| programme_name | Text | Yes | Official name where available. |
| slug | Text | Yes | Unique URL-safe identifier. |
| public_summary | Text | No | Approved plain-language description only. |
| internal_description | Text | No | Private research notes; never exposed publicly. |
| instrument_type | Controlled value | Yes | Grant, loan, blended finance, equity, guarantee, incentive, competition, procurement, ESD, non-financial support, other, unknown. |
| business_stages | Controlled values | No | Pre-start, start-up, trading, growth, recovery, other; do not infer eligibility. |
| sector_tags | Link table | No | Controlled taxonomy, not free-form only. |
| geographic_scope | Link table | Yes | National and/or specific province/municipality/area. |
| applicant_types | Link table | No | Company, co-op, sole proprietor, NPO, public entity, intermediary/fund manager, other. |
| official_programme_url | Text | Yes | Official primary source. |
| official_application_url | Text | No | Direct funder route; verify before publication. |
| lifecycle_status | Controlled value | Yes | Draft/research/verification/verified/open/rolling/upcoming/closed/paused/discontinued/archived. |
| public_visibility | Boolean | Yes | Default false; true only after publication approval. |
| created_at / updated_at | Timestamptz | Yes | Server-managed. |

Constraints:
- Unique slug.
- Foreign key to funder.
- Public visibility must not be writable by an ordinary editor directly; publication workflow controls it.
- Funding amounts and status must not be embedded as permanent programme facts where they vary by call.

### 2.3 programme_criteria

One row per independently reviewable eligibility requirement or exclusion.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key. |
| programme_id | UUID FK | Yes | Parent programme. |
| criterion_type | Controlled value | Yes | Age, ownership, registration, location, sector, trading_history, turnover, project_stage, co_funding, credit, security, compliance, applicant_type, other. |
| criterion_text | Text | Yes | Faithful plain-language representation of the official criterion. |
| criterion_polarity | Controlled value | Yes | Required, preferred, excluded, conditional, unknown. |
| source_id | UUID FK | Yes | Source supporting this criterion. |
| effective_from / effective_to | Date | No | Dates where specified by funder. |
| certainty | Controlled value | Yes | Confirmed, ambiguous, not_published, needs_confirmation. |
| public_display | Boolean | Yes | Only reviewed criteria can be displayed. |
| created_at / updated_at | Timestamptz | Yes | Server-managed. |

Constraints:
- A criterion cannot be published without a supporting source.
- Unknown or ambiguous criteria must be labelled as such, not rewritten as a definitive rule.
- Do not store applicant-level demographic or financial details in this table.

### 2.4 opportunity_windows

A programme may have multiple calls/intakes over time.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key. |
| programme_id | UUID FK | Yes | Parent programme. |
| call_name | Text | No | Official call title. |
| opens_at / closes_at | Timestamptz | No | Use timezone-aware values; preserve source timezone. |
| status | Controlled value | Yes | Upcoming, open, rolling, closed, paused, cancelled, unconfirmed. |
| amount_min / amount_max | Numeric | No | Currency-qualified; no implied amount if not published. |
| currency | Char(3) | No | ISO 4217; ZAR when explicitly applicable. |
| application_url | Text | No | Official call/application page. |
| status_checked_at | Timestamptz | Yes | Last confirmed timestamp. |
| source_id | UUID FK | Yes | Source supporting status and dates. |
| created_at / updated_at | Timestamptz | Yes | Server-managed. |

Constraints:
- Minimum amount cannot exceed maximum amount.
- Closing time cannot precede opening time.
- A call cannot be labelled open when its verified closing time has passed.
- Rolling requires official evidence of rolling intake.
- Missing closing date does not automatically mean rolling.
- Store source timezone and original date wording if date-only or ambiguous.

### 2.5 sources

One row per source page/document/version used to substantiate programme facts.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key. |
| source_url | Text | Yes | Canonical HTTPS URL where possible. |
| publisher | Text | Yes | Institution/publisher name. |
| source_type | Controlled value | Yes | Official programme page, official call, official PDF, legislation, official announcement, secondary context. |
| title | Text | No | Page/document title. |
| published_at | Timestamptz/date | No | Only if shown by source. |
| accessed_at | Timestamptz | Yes | System-generated review timestamp. |
| source_quality | Controlled value | Yes | Official primary, official government, official funder document, official announcement, secondary context, unverified. |
| content_fingerprint | Text | No | Hash of locally retained permitted snapshot/normalised extract; do not bypass copyright or site terms. |
| snapshot_reference | Text | No | Private controlled storage reference only; no public bucket. |
| supersedes_source_id | UUID FK | No | Links to replaced source version. |
| created_at | Timestamptz | Yes | Server-managed. |

Constraints:
- Secondary sources cannot be the sole evidence for a published amount, eligibility rule or open status.
- Snapshot retention and copyright permission must be reviewed. A URL plus notes may be preferable to copying full PDFs.
- Never store credentials or authenticated source-session data.

### 2.6 verification_checks

Append-only record of what was checked and by whom.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key. |
| entity_type | Controlled value | Yes | Funder, programme, criterion, window, source. |
| entity_id | UUID | Yes | Target record identifier. |
| source_id | UUID FK | Yes | Evidence used. |
| check_type | Controlled value | Yes | Identity, eligibility, amount, geography, application_url, status, dates, contact, other. |
| result | Controlled value | Yes | Confirmed, contradicted, ambiguous, unavailable, expired. |
| checked_by | UUID | Yes | Authenticated reviewer identity. |
| checked_at | Timestamptz | Yes | Server timestamp. |
| next_review_due | Timestamptz | No | Internal reminder. |
| reviewer_notes | Text | No | Private, never public. |

Constraints:
- Append new checks; do not overwrite history.
- Reviewer notes must not contain unnecessary personal information.
- Do not rely on entity_id alone as an unvalidated polymorphic foreign key; use explicit relationship tables or a controlled integrity mechanism.

### 2.7 publication_revisions

Versioned approval workflow for public content.

| Field | Logical type | Required | Rules |
|---|---|---:|---|
| id | UUID | Yes | Primary key. |
| programme_id | UUID FK | Yes | Programme being published. |
| revision_number | Integer | Yes | Monotonically increasing per programme. |
| proposed_public_payload | JSONB | Yes | Exact proposed public fields; schema validated before approval. |
| submitted_by | UUID | Yes | Editor identity. |
| submitted_at | Timestamptz | Yes | Server timestamp. |
| decision | Controlled value | Yes | Pending, approved, rejected, changes_requested, withdrawn. |
| reviewed_by | UUID | No | Must differ from submitter under two-person review. |
| reviewed_at | Timestamptz | No | Server timestamp. |
| review_notes | Text | No | Private. |
| published_at | Timestamptz | No | Set only by publishing workflow. |

Constraints:
- One approved revision per programme at a time.
- Do not allow submitter to approve their own revision in the normal workflow.
- An edit to a published programme creates a new revision; it must not silently alter the currently published version.
- Only approved revision payload is eligible for the public read model.

### 2.8 change_history

Append-only audit log of material edits and publication transitions.

Fields: id, entity_type, entity_id, field_name, previous_value, new_value, changed_by, changed_at, reason, source_id. Access restricted to authorised reviewers/publishers. Do not store secrets or unnecessary personal information in before/after values.

### 2.9 taxonomy and programme_taxonomy

Controlled lookup values for sectors, geographies, applicant types, business stages and instruments. Prefer separate taxonomy types and a junction table to avoid inconsistent free-text filters. Keep stable slugs and allow deactivation without deleting historical labels.

## 3. Public read model contract

Public response contains only:
- public programme id and slug;
- funder display name and official homepage;
- approved programme name and summary;
- instrument type;
- verified amount range/currency where applicable;
- published sectors, applicant types and geographic scope;
- published eligibility summary and explicit unknowns;
- opportunity status, open/close date and last verification time;
- official programme/application URL;
- disclaimer.

The public contract must not include:
- reviewer notes, internal descriptions, source snapshots;
- source-checker identity or staff email;
- rejected or pending revisions;
- private source metadata not intended for public use;
- unpublished programmes;
- any applicant, supplier or enquiry data.

## 4. Data validation rules

- URLs must use HTTPS unless a documented official legacy endpoint requires otherwise.
- Amounts must include currency and source. Do not translate “up to” into a guaranteed award.
- Date/time values must preserve source timezone and date-only ambiguity.
- Programme and call status must be independently represented.
- “Open” requires current official evidence and a future closing date or explicit official rolling-intake statement.
- Every public factual field must be traceable to one or more source IDs.
- Every public revision must have a reviewer, approval timestamp and evidence check.
- Do not store inferred applicant eligibility, suitability scores or approval probabilities.

## 5. Unresolved design decisions before SQL

1. Confirm the exposed schema configuration and whether a dedicated public schema can be exposed through the Supabase Data API.
2. Decide between an explicit security-invoker view and a separately populated public read table after a proof-of-concept RLS test.
3. Confirm whether editors/publishers are managed by the existing Swayphics admin role system or a separate narrow directory-role table. Do not duplicate admin authority without need.
4. Decide whether source snapshots are retained at all; if so, approve storage, copyright and retention controls.
5. Confirm currency/amount semantics for grants, loans, guarantees, rebates and competitions.
6. Confirm timezone display policy for South African and national/international calls.
7. Reconcile the migration baseline and backup/restore gates before writing a deployable migration.

## 6. Implementation gate

This data dictionary is not permission to create database objects. Next technical step is an isolated proof-of-concept for the public read model and RLS, using synthetic programme records only. No production SQL or migration should be generated until the unresolved decisions above are recorded.
