# Phase 1 closeout — Funding & Business Opportunities

**Prepared:** 15 December 2026  
**Branch:** feat/funding-business-opportunities  
**Decision:** CONDITIONAL CLOSE — discovery and planning baseline completed; external verification and release controls remain open.

## 1. Executive decision

Phase 1 has produced the core planning artefacts required to move from concept definition into controlled Phase 2 design:

1. National and provincial funding-source register covering all nine provinces.
2. Programme eligibility and matching matrix with explicit limitations and QA cases.
3. Johannesburg supplier pilot operating model and draft partner terms.
4. Legal, privacy and technical readiness assessment.
5. Privacy data-flow map and draft notice.
6. Existing Supabase migration and Storage safety findings preserved in the existing branch.

This closes the **internal discovery and planning deliverables** for Phase 1. It does not certify legal compliance, prove every funder product is currently open, authorise supplier onboarding, or approve production deployment.

## 2. Decisions frozen for the project baseline

| Decision | Agreed baseline |
|---|---|
| Section name | Funding & Business Opportunities |
| Funding geography | National — all nine South African provinces |
| Opportunity classes | Grants, loans, blended finance, equity, incentives, competitions, procurement, ESD, supplier-development and non-financial support |
| Initial supplier pilot | Johannesburg / Gauteng |
| Priority areas | Sandton, Rosebank and Randburg; selective Fourways and Midrand coverage |
| Pilot size | 10–15 suppliers |
| Supplier categories | Accounting; Business advisory; Equipment; Marketing; Manufacturing; Digital |
| Verification levels | Business identity checked; Credentials checked; Delivery capability assessed |
| Referral model | Named-recipient, purpose-specific, consent-based introduction |
| Funding applications | Applicant applies directly to funder |
| Personal documents | Not collected in the initial release |
| Funding commissions | Excluded |
| Paid supplier placement | Excluded from initial pilot |
| Revenue baseline | Swayphics services remain the initial revenue source; future fees require separate legal and commercial approval |
| Infrastructure | Existing Swayphics GitHub Pages and Supabase infrastructure subject to separate review; no production schema changes in Phase 1 |

## 3. Deliverables created

| Deliverable | Repository path | Result |
|---|---|---|
| National source register | docs/funding-opportunities/national-source-register.md | All nine provinces represented; official programme links, evidence grades and verification queue documented |
| Eligibility and matching matrix | docs/funding-opportunities/eligibility-and-matching-matrix.md | Applicant fields, product fit, unknowns, safe output language and manual QA cases documented |
| Supplier operating model and draft terms | docs/funding-opportunities/supplier-network-operating-model-and-draft-terms.md | Six categories, 10–15 supplier pilot, three verification levels, consent workflow and draft terms documented |
| Legal/privacy/technical readiness | docs/funding-opportunities/legal-privacy-and-technical-readiness.md | POPIA, cross-border, FAIS/NCA, procurement, Supabase findings and Phase 2 technical controls documented |
| Privacy data flow and notice draft | docs/funding-opportunities/privacy-data-flow-and-notice-draft.md | Read-only first release data flow and future referral notice draft documented |
| Existing migration reconciliation | docs/funding-opportunities/migration-reconciliation.md | Existing 76-version timestamp mismatch risk retained; no migration repair or bulk deployment |

## 4. Funding research findings

- SEDFA's OneSEDFA channel is the current new-application route described by the agency.
- The dedicated SEDFA TREP page describes enhanced blended-finance terms, but the agency's other summary material has shown a different ceiling. The listing must not publish a single amount until SEDFA confirms the applicable current product terms.
- DSBD's programme directory includes Asset Assist, BISP, TREP, Youth Challenge Fund, Amavulandlela and other support programmes. Product pages and current calls must be checked individually.
- NEF, IDC, NYDA and TIA have distinct applicant classes and funding instruments; they must not be represented as generic grants.
- The nine provincial coverage leads are recorded. Evidence maturity differs: ECDC, GEP, Ithala, LEDA and MEGA have published product information; FDC and NWDC materials need current confirmation; NCEDA's institutional mandate is identified but a current direct funding product was not verified.
- The TIA Institutional Early-Stage Fund-of-Funds Manager call had a 21 December 2026 deadline at the research snapshot. It is an institutional fund-manager call, not an ordinary SMME grant.
- TIA's Living Labs call for Ehlanzeni and Bojanala closed on 4 December 2026 and must remain archived as closed.

No third-party directory has been used as proof of a current open funding window. The official funder remains the source of truth.

## 5. Risk and release-gate register

| Gate | Current decision | Required before the affected activity |
|---|---|---|
| Funder product verification | Partially complete | Direct confirmation of FDC, NWDC, NCEDA and selected provincial product availability; reconcile SEDFA TREP discrepancy |
| POPIA legal review | Draft completed; external sign-off outstanding | Counsel review of responsible-party/operator roles, notice, retention, rights and consent |
| Cross-border processing | Assessment documented; confirmation outstanding | Confirm exact hosting country/entity, DPA/subprocessors and applicable POPIA section 72 condition |
| FAIS / NCA | Conservative boundaries documented; legal opinion outstanding | Counsel assessment before any paid referrals, application support, credit broking or personalised financial recommendation |
| Procurement / ESD | Prohibited-conduct rules documented; legal review outstanding | Counsel review before supplier referrals intersect with a funder's procurement or ESD process |
| Supplier agreements | Draft completed; not enforceable or ready to sign | Final agreement and data-sharing/operator terms reviewed and approved |
| Supabase SECURITY DEFINER findings | 7 anon + 35 authenticated warnings recorded | Function-by-function authorization and search_path review; no blanket changes |
| Leaked-password protection | Disabled in current advisor result | Decide, enable and regression-test separately |
| RLS no-policy findings | 17 advisor findings across schemas; 14 public tables in prior inventory | Confirm intended service-role-only design; do not add broad policies merely to silence warnings |
| Migration history | Unsafe for blind replay | Reconcile missing versions and test additive migration in isolated project |
| Branch divergence | 46 ahead / 41 behind main at comparison | Preserve branch; do not merge or deploy as part of Phase 1 |
| Production changes | None made | Explicit release approval, backup/restore evidence, tests and rollback plan required |

## 6. Phase 1 acceptance

### Accepted for internal project planning

- National scope and all-nine-province coverage model documented.
- Funding opportunity taxonomy and source-record fields defined.
- Eligibility and matching guardrails documented.
- Johannesburg supplier pilot size, geography, categories and verification levels documented.
- Consent-based introduction workflow and draft partner terms documented.
- Initial commercial exclusions and revenue boundaries documented.
- POPIA, cross-border, financial-services, procurement and technical risks documented.
- Existing production systems left unchanged.

### Not accepted / not authorised

- Legal compliance certification.
- Confirmation that every listed provincial product has an active budget or application window.
- Public supplier onboarding.
- Enquiry form or personal-data collection.
- Funding application intake or document upload.
- Personalised funding-product recommendations.
- Paid supplier listings, applicant fees, commissions or credit-intermediation revenue.
- Production database migration, Edge Function changes or deployment.

## 7. Phase 2 entry conditions

Phase 2 may begin as **non-production design work** using the approved scope and data model. It may not activate public data collection or deploy to production until the relevant gates in section 5 are satisfied.

Phase 2 design must:
1. Keep public opportunity content separate from internal verification and source notes.
2. Keep supplier verification evidence, enquiry details and consent logs private.
3. Use direct official funder application links.
4. Include opportunity status history and source-check timestamps.
5. Use additive, isolated migrations with RLS and regression tests.
6. Preserve all existing Swayphics Insights, admin, client portal, payment and email workflows.
7. Start with a read-only public directory; do not add a funding enquiry intake flow in the first release.

## 8. Final status

**Phase 1: CONDITIONAL CLOSE — internal discovery and planning baseline complete.**

The remaining items are not silently waived. They are external confirmation, legal approval, security remediation and production-release gates. The project can proceed to non-production Phase 2 design, but it is not approved for public launch or production deployment.

**No production database, live website, existing Insights community workflow or existing Edge Function was changed to complete this Phase 1 closeout.**
