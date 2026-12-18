# Swayphics Personal Information Retention and Deletion Register

**Status:** Draft register; retention periods require management and legal review  
**Owner:** Swayphics management / designated Information Officer  
**Purpose:** Map records to a defined purpose, retention trigger, legal basis and disposal process

## 1. Governing rule

POPIA section 14 states that personal information must not be retained longer than necessary to achieve the purpose for which it was collected or subsequently processed, except where a statutory exception applies (including legal requirements, lawful business purposes, contract or consent). Where information is retained longer for historical, statistical or research purposes, appropriate safeguards must be established.

The repository's previous privacy language did not provide a sufficiently operational, category-by-category schedule. This register establishes the information needed to approve one. **It deliberately does not invent numeric retention periods.** Exact periods must be confirmed against the purpose, applicable legislation, contracts, disputes/claims, provider configuration and operational needs before the schedule is adopted or published.

Source: [Protection of Personal Information Act 4 of 2013, section 14](https://www.justice.gov.za/legislation/acts/2013-004.pdf).

## 2. Draft record-category register

| Record category | Examples / system locations to verify | Primary purpose | Retention trigger | Retention period to approve | Disposal / restriction |
|---|---|---|---|---|---|
| Prospective customer enquiries | Website enquiry records, email inbox, WhatsApp/outreach records, CRM/lead records | Respond to and manage a prospective engagement | Enquiry closed, declined, withdrawn or converted to a client | **Management decision required.** Set a period proportionate to follow-up, dispute and recordkeeping needs | Delete or anonymise when no longer required; retain only records subject to a documented exception |
| Client and project records | Client details, proposals, quotes, contracts, project records, approvals, portal records | Perform and evidence contracted services; administer the client relationship | Project/contract closure or termination | **Legal and contract review required.** Distinguish commercial, contractual and statutory records | Restrict access after closure; delete or anonymise when the approved period expires |
| Financial, invoice and payment records | Invoices, receipts, payment attempts, reconciliation and refund records, bank-transfer proof | Accounting, tax, payment administration, dispute resolution and legal obligations | Transaction completion / financial year / end of statutory recordkeeping period, as applicable | **Finance/tax review required by record type.** Do not apply one period to every financial artifact | Preserve legally required records; securely delete duplicates and unnecessary payment proofs |
| Booking and appointment records | Booking requests, appointment details, cancellation and attendance records | Schedule and administer appointments, prevent abuse and resolve disputes | Appointment completed, cancelled or expired | **Management decision required**, taking account of dispute and legal needs | Remove unnecessary contact/detail fields; delete or anonymise when purpose and exceptions end |
| Client portal documents and uploads | Onboarding assets, deliverables, client uploads, signed links, portal access metadata | Provide services, receive materials and deliver client work | Project closure, contractual handover or termination | **Contract and legal review required.** Define separate rules for source uploads, deliverables and financial records | Revoke access when no longer needed; securely delete from active storage; document provider backup expiry |
| Account and community records | Insights profile, display name, comments, replies, likes, review ratings and publication consent | Operate the account/community, moderation and honour publication choices | Account closure, content deletion request, consent withdrawal or moderation event | **Management decision required** by record type; preserve a minimal audit record only where justified | Delete account-linked content where appropriate; anonymise residual statistics where possible; retain only justified moderation/security records |
| Testimonials and publication consent | Submitted testimonial, consent evidence, published copy and media | Evidence consent and publish an approved testimonial | Publication ends, consent withdrawn or business purpose ceases | **Management decision required**; distinguish the public copy from evidence of consent | Remove or unpublish the testimonial when required; retain minimum consent/audit evidence only while justified |
| Marketing preferences | Opt-in/opt-out, campaign recipient list, consent timestamps | Honour marketing choices and demonstrate permission | Withdrawal, objection, or end of relevant campaign/customer relationship | **Management decision required**; keep a minimal suppression record where necessary to honour opt-out | Remove from active marketing lists; preserve a minimal suppression entry to prevent re-enrolment where justified |
| Website analytics and browser identifiers | Consent records, analytics events, technical session identifiers, provider-side analytics | Measure site usage where consented; secure and operate services | Provider-defined expiry, consent withdrawal, or purpose ending | **Must verify provider retention settings** and align website disclosure with those settings | Disable/restrict when consent is absent or withdrawn; expire or anonymise identifiers in accordance with the approved setting |
| Security and access logs | Authentication, rate-limit, administrator, portal access and incident logs | Security monitoring, abuse prevention, access investigation and incident response | Log event / closure of security investigation | **Security owner to approve a proportionate period**, considering investigation and legal requirements | Limit access; rotate/delete or aggregate once the approved period ends |
| Supplier and contractor records | Contact details, contracts, access approvals and operator agreements | Manage business relationships, access and compliance obligations | Supplier/contractor relationship ends | **Legal/contract review required** | Revoke access on exit; retain only necessary contractual and compliance evidence |
| Backups and replicas | Database dumps, storage copies and provider backups | Recovery and business continuity | Backup creation and expiry/rotation | **Backup owner to approve separate backup lifecycle** | Encrypt and restrict access; expire backups on schedule; document exceptions and prove restore tests |

## 3. Required decisions before adoption

For each row, the owner must approve:
1. the exact categories of information and systems in scope;
2. the lawful purpose and basis for processing;
3. any statutory or contractual minimum retention period;
4. the approved period or objective retention event;
5. the responsible owner;
6. the disposal method and the systems/operators that must execute it;
7. the treatment of backups, exports, email copies, logs and legal holds.

Numeric periods must be validated by the responsible person against the applicable law or contract. A retention period should not be selected simply because it is a common industry default.

## 4. Deletion and access-restriction workflow

For a deletion, correction, objection or restriction request:

1. **Receive and log:** record the request date, channel, requested action, affected account/record and internal reference.
2. **Verify identity and authority:** use a proportionate verification process; do not request unnecessary additional personal information.
3. **Locate records:** search relevant live databases, storage buckets, client portal, CRM/lead records, email, community systems, analytics settings and known operator systems.
4. **Determine retention exceptions:** identify whether a record must or may be retained under a legal requirement, a lawful business purpose, contract or other section 14 exception. Record the reason and scope; do not reject an entire request because one record has a valid exception.
5. **Restrict while assessing:** where appropriate, stop optional processing, publication or marketing while the request is assessed.
6. **Execute:** delete, anonymise, correct or restrict the in-scope records; revoke access and signed links; submit corresponding operator/provider requests where relevant.
7. **Backups:** identify backup copies and apply the approved backup expiry/rotation rule. Do not restore a deleted record to production without reapplying the deletion decision.
8. **Verify:** check the live system and provider response; record any records retained under an exception and why.
9. **Respond:** notify the requester of the decision and completed actions using the approved contact channel.
10. **Close and retain evidence:** record completion date, actions, exceptions, system/operator confirmations and reviewer.

**Response SLA:** not set in this draft. Management must approve a practical internal service target after confirming applicable statutory response periods and the system/provider capabilities. Do not publish a made-up SLA.

## 5. System and operator coverage

The final register must map each data store and operator to a responsible owner and deletion method. At minimum, verify:
- Supabase database, authentication records, private Storage buckets, Edge Function logs and backup lifecycle;
- Cloudflare DNS/proxy, Worker and relevant security/analytics logs;
- Google analytics/AI/calendar services actually enabled for the relevant function;
- payment providers and payment evidence;
- email provider, mailboxes and message attachments;
- GitHub repository, issue/PR attachments and any operational evidence that contains personal information;
- administrator workstations and local exports;
- contractors or other operators with access.

The named list, data location, sub-processors and deletion behaviour must be checked against the actual account configuration and contractual terms. This document does not assume that a provider's deletion of live data immediately removes backups.

## 6. Review and approval

- The Information Officer and management should review this register with the relevant finance, service-delivery and technical owners.
- Review it whenever a new service, system, operator, data category or legal obligation is introduced.
- Review after a deletion request reveals an untracked data store or after a security incident.
- Do not treat this draft as a complete retention policy until the approval fields and periods are filled and the real systems are checked.
