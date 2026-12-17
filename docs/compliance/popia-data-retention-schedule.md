# Swayphics personal-information retention schedule

**Document owner:** Information Officer / Head of Swayphics  
**Status:** Management approval required before adoption  
**Version:** 1.0  
**Prepared:** 17 December 2026

## 1. Purpose and control

This schedule converts the retention principles in the Swayphics Privacy Policy into operational record classes, review points and disposal actions. It is a proposed working schedule, not evidence that deletion automation or a retention process is already active.

POPIA section 14 requires personal information not to be retained longer than necessary for the collection/processing purpose, subject to lawful exceptions. When retention is no longer authorised, records must be destroyed/deleted or de-identified as soon as reasonably practicable and in a manner that prevents reconstruction in an intelligible form.

## 2. Statutory minimums and legal holds

| Record class | Minimum / trigger | Authority and handling |
|---|---|---|
| Company records required by the Companies Act or another public regulation | Seven years, or longer if another applicable public regulation requires it | Companies Act 71 of 2008, section 24. Identify personal information in the record and restrict access during retention. |
| Tax records, books of account and documents | Generally five years from submission of the relevant return; special rules apply where a return is outstanding, no return is required, or an audit/investigation/objection/appeal is active | Tax Administration Act 28 of 2011, sections 29 and 32; follow current SARS guidance and keep relevant records until the audit/investigation or dispute is concluded. |
| Records subject to litigation, dispute, investigation, regulator request or legal hold | Until the hold is formally released and no other retention obligation remains | Suspend routine deletion for the affected records only; document the reason, owner, scope and release date. |

Do not shorten a statutory or litigation hold because a proposed operational period expires. Where two requirements apply, retain only for the longer lawful requirement and delete promptly after it ends.

## 3. Proposed operational periods (management decision required)

The following periods are operational proposals for record types where this schedule does not identify a fixed statutory period. The Information Officer must approve, amend or reject each proposed period after confirming contracts, actual system configuration, tax/accounting advice and business necessity.

| Record class | Proposed review / disposal trigger | Required controls |
|---|---|---|
| Unconverted website enquiries and prospect correspondence | Review 12 months after last meaningful interaction; delete or de-identify unless an active proposal, dispute, consent, suppression or lawful business need remains | Keep a suppression record only where needed to honour opt-outs; separate marketing consent from enquiry records. |
| Booking details for completed/cancelled appointments | Review 12 months after appointment/cancellation; preserve only records needed for accounting, dispute, security or contractual obligations | Restrict access; remove unnecessary free-text details. |
| Client project working files and portal uploads | Review 12 months after project close or the contractual support period, whichever is later; delete or return where no retention basis remains | Contract terms and client instructions control; statutory project/financial records are separately retained. |
| Final accepted deliverables, signed agreements, approvals, invoices and payment evidence | Apply statutory company/tax retention rules above where the record falls within them; otherwise review at project close and periodically | Separate financial/contract records from working copies and drafts. |
| Testimonial publication and consent record | Retain while the testimonial is published and for a documented period after withdrawal/removal sufficient to evidence the consent and removal decision; review annually | Remove public display when consent is withdrawn or another lawful basis ends; keep restricted proof only if necessary. |
| Insights account profile, comments, ratings, likes and replies | Retain while the account and content remain active; on verified deletion request, erase linked active community records unless a specific lawful hold applies | Maintain a deletion ticket and result log; do not leave orphaned user-linked content. |
| Authentication/security logs and rate-limit identifiers | Review after 90 days; keep longer only for a documented security incident, fraud investigation or legal hold | Restrict access; minimise identifiers; expire hash-only rate-limit rows automatically where possible. |
| Analytics data | Follow the actual Google Analytics retention configuration and cookie-consent rules; verify the setting quarterly | Do not claim a fixed duration until the property-level setting is checked. |
| Backups | Follow provider lifecycle and documented backup retention; test deletion from active systems and document expiry from backups | Do not represent deletion from active tables as immediate purge from immutable provider backups. |
| Email / supplier / contractor records | Apply statutory company/tax rules where relevant; otherwise review at relationship termination and delete once the purpose and any claims/contractual need end | Keep only necessary correspondence and contract records. |

## 4. Operating procedure

1. Each record category must have a named system owner and a documented purpose.
2. Run a quarterly retention review. Record the categories reviewed, records deleted/de-identified, legal holds and exceptions.
3. Before deletion, check statutory requirements, contracts, disputes, audits, objections, appeals, consent status and security investigations.
4. Delete securely or irreversibly de-identify from active databases, storage buckets, email systems and local working copies. Where a provider backup cannot be selectively purged, record the provider's expiry lifecycle and prevent restored copies from reintroducing data.
5. Keep a minimal deletion log with request/reference ID, category, completion date, systems covered, exceptions and approver. Do not copy deleted personal information into the log.
6. Escalate a missed deletion, failed purge or retention exception to the Information Officer.

## 5. Approval register

| Proposed period | Information Officer decision | Date | Notes |
|---|---|---|---|
| Unconverted enquiries: 12-month review | Pending | | |
| Bookings: 12-month review | Pending | | |
| Client working files/uploads: 12-month review after close/support end | Pending | | |
| Security logs: 90-day review | Pending | | |
| Testimonial consent and publication | Pending | | |
| Insights community deletion and backup expiry | Pending | | |
| Analytics property retention | Verify actual setting | | |

## 6. Legal references

- POPIA, section 14: retention and restriction of records.
- Companies Act 71 of 2008, section 24: retention of company records.
- Tax Administration Act 28 of 2011, sections 29–32: keeping and retaining tax records and extended retention for audits, investigations, objections and appeals.
- SARS, [Record keeping](https://www.sars.gov.za/client-segments/record-keeping/).

This schedule requires review by the Information Officer and the company's accounting/legal advisers before being adopted or published as a binding retention promise.
