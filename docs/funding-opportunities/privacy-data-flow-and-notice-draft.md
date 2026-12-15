# Funding & Business Opportunities — data-flow map and privacy notice draft

**Prepared:** 15 December 2026  
**Status:** internal draft only. Do not publish or activate forms until the controller/contact details, exact data flows, cross-border arrangements, retention periods and legal review are completed.

## 1. Initial directory data flow

The lowest-risk initial release is a read-only directory:

1. Swayphics researchers identify an opportunity from an official public source.
2. A reviewer records the funder, programme, eligibility summary, official link, status, evidence and verification date.
3. A second check approves the listing for public display.
4. The visitor reads the listing and follows the funder's official link.
5. The visitor submits any application directly to the funder.

**Personal information collected from visitors:** none required for browsing or following external links. Standard hosting/security logs may still be processed by website providers; their actual fields, location and retention must be checked.

## 2. Future supplier-introduction data flow (not enabled)

If the supplier pilot is activated after legal and security approval:

1. Visitor voluntarily requests a supplier introduction.
2. The form collects only the minimum business/contact details needed to route that request.
3. Visitor sees the named supplier, exact fields to be shared and purpose.
4. Visitor separately consents to the disclosure.
5. Swayphics shares only the authorised fields with that supplier.
6. Supplier contacts the visitor for the stated enquiry and contracts directly with them.
7. Swayphics stores a minimal consent and outcome record for audit, support and dispute handling.

No bulk distribution, multiple supplier sharing without separate consent, or resale of enquiries. Do not upload identity documents, bank statements, tax certificates, credit reports, medical information or full funding packs.

## 3. Data inventory and proposed controls

| Data element | Purpose | Proposed collection point | Proposed recipient | Retention decision |
|---|---|---|---|---|
| Supplier legal/trading name | Public supplier profile | Supplier onboarding | Public | Keep while listing active; archive minimal history for disputes |
| Supplier business contact details | Enable customer contact | Supplier onboarding | Public only if supplier opts in; otherwise internal | Recheck periodically; remove on request or listing removal subject to lawful retention |
| Supplier registration / credential status | Verification | Supplier onboarding | Internal reviewer; public status summary only | Store result, source and expiry; avoid unnecessary document copies |
| Supplier portfolio samples | Assess capability | Supplier onboarding | Public only with explicit permission | Remove on withdrawal or listing removal, subject to contract |
| Customer business name | Identify business enquiry | Future introduction form | Named supplier only after consent | Define short period after enquiry closure |
| Customer contact name and business email/phone | Respond to requested introduction | Future introduction form | Named supplier only after consent | Define short period after enquiry closure |
| Province / municipality / category | Route enquiry and match supplier | Future introduction form | Named supplier only after consent | Retain only as long as needed for routing and aggregate reporting |
| Enquiry summary | Explain requested service | Future introduction form | Named supplier only after consent | Do not request financial/identity documents; delete after defined period |
| Consent record | Evidence of specific disclosure permission | Consent action | Restricted administrators | Retain minimum record for defined legal/audit period |
| Security logs | Protect platform and investigate abuse | Hosting / application infrastructure | Authorised administrators and relevant providers | Confirm provider retention and document purpose |

Before enabling collection, set actual numeric retention periods based on the purpose, legal obligations and provider capabilities. Do not leave retention as an indefinite default.

## 4. Draft public privacy notice

### Funding & Business Opportunities — privacy notice

**Who is responsible for your information?**

Swayphics is responsible for personal information processed through the Funding & Business Opportunities service. The final published notice must identify the correct legal entity, Information Officer / privacy contact and a working contact route. These details must be confirmed before publication.

**Browsing funding information**

You can browse the funding directory and follow official funder links without creating an account or submitting personal information. Funding applications are submitted directly to the relevant funder, under that funder's own privacy notice and application process.

**Supplier introduction requests**

If supplier introductions are activated, we will explain what information is required, why it is needed and which named supplier will receive it. We will share your details only after you actively consent to that specific disclosure. You may decline an introduction without losing access to public funding information.

**What we will not ask you to submit**

The initial service will not ask for identity documents, bank statements, tax certificates, credit reports, medical information, passwords or complete funding applications. Do not include these details in free-text enquiry fields.

**Why information may be processed**

Where a supplier introduction is requested, information may be used to respond to that request, route the enquiry to the supplier you selected, maintain a minimal consent record, prevent misuse and resolve complaints. Marketing consent, if ever offered, will be separate and optional.

**Who may receive information?**

For an introduction, only the supplier named before consent receives the specific details authorised by you. Relevant service providers may process information to host and secure the service. The final notice must identify the relevant service-provider categories and cross-border processing accurately.

**International processing**

Some technology service providers may process or store information outside South Africa. Before this service collects personal information, Swayphics will confirm the relevant locations, contractual safeguards and lawful transfer basis, and update this notice accordingly.

**How long information is kept**

Information will be retained only for as long as needed for the stated purpose, applicable legal requirements, security and dispute handling. The final notice will state the actual retention periods or criteria once approved.

**Your rights**

Subject to applicable law, you may request access to or correction of your personal information, object to certain processing, request deletion where applicable, or withdraw consent for future sharing. A final privacy contact and request process must be published here before activation.

**Security and complaints**

Swayphics will apply appropriate technical and organisational safeguards and assess suspected incidents under applicable law. You may also raise a complaint with the Information Regulator of South Africa at https://inforegulator.org.za/.

**This draft is not yet the published privacy notice.** It must be completed with verified controller/contact details, exact provider locations, retention periods, lawful bases, operator arrangements and counsel review.

## 5. Pre-activation privacy checklist

- [ ] Confirm Swayphics legal entity and Information Officer / privacy contact.
- [ ] Confirm all website, form, email and database data flows.
- [ ] Confirm hosting country, provider contracting entity, DPA and subprocessors.
- [ ] Complete POPIA section 72 assessment and record applicable condition(s).
- [ ] Determine supplier responsible-party / operator roles for each data flow.
- [ ] Approve data-sharing and operator clauses.
- [ ] Set and implement retention and deletion periods.
- [ ] Implement separate consent for named-supplier sharing and marketing.
- [ ] Version and retain consent wording and recipient details.
- [ ] Provide access/correction/objection/deletion/withdrawal request route.
- [ ] Test unauthorised access denial and admin access.
- [ ] Approve incident response and breach escalation.
- [ ] Obtain legal review and sign-off.
- [ ] Publish the final notice before enabling any collection.

## 6. Design decision

Until the checklist is complete, the first directory release should remain read-only: no account requirement, no application intake, no personal-document upload and no supplier-introduction form. Visitors should apply directly through the official funder channels.
