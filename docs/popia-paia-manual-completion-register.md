# Swayphics PAIA Manual and POPIA Governance Completion Register

**Status:** Internal remediation register; not a substitute for the public PAIA Manual  
**Owner:** Swayphics management / designated Information Officer  
**Last assessed:** 17 December 2026

## 1. Purpose

The public PAIA Manual needs a verified, business-specific review against section 51 of the Promotion of Access to Information Act (PAIA), as amended. This register separates content that can be drafted from facts that require confirmation from Swayphics management or its service-provider accounts.

Section 51(1) covers the head of the private body's contact details, PAIA guide information, record categories and access facilitation, records available under other legislation, and specified POPIA processing information. It includes processing purposes, categories of data subjects and information, recipients, planned transborder flows and a general description of information-security safeguards.

Sources:
- [PAIA, Act 2 of 2000, section 51](https://www.justice.gov.za/legislation/acts/2000-002.pdf)
- [Information Regulator eServices: PAIA Manuals and private-body manual resources](https://eservices.inforegulator.org.za/paiamanuals/default.aspx)
- [POPIA, Act 4 of 2013](https://www.justice.gov.za/legislation/acts/2013-004.pdf)

## 2. Completion register

| Requirement | Drafting status | Evidence / confirmation still needed | Owner action |
|---|---|---|---|
| Legal name and head of the private body | Not confirmed in this register | Confirm exact registered company name and the person who is legally the head | Verify against current CIPC/company records |
| Postal and street address | **Outstanding** | Actual postal and physical/street address | Supply and verify; do not infer from domain or hosting |
| Telephone and fax number; email if available | **Outstanding / verify** | Business contact details and whether a fax number is maintained | Confirm the official channels |
| Information Officer and authorised deputy | **Outstanding** | Confirm designated person, role, current contact details and internal cover | Verify designation and applicable Information Regulator registration/record |
| PAIA section 10 guide | Needs update | Confirm the current Information Regulator guide URL and how a requester obtains a copy | Link to current official guide and explain access |
| How to request a private-body record | Partially covered; review exact procedure | Current form, recipient, delivery channels, fees, identity verification and escalation | Validate against current PAIA regulations and Regulator guidance |
| Categories and subjects of records | Partially described | Cross-check records actually held across CRM, accounts, client projects, website, community, finance, email and contractors | Complete the data/record inventory |
| Records available under other legislation | **Needs legal review** | Identify laws that actually apply to Swayphics and the records retained under them | Obtain a record-class legal review; do not list laws speculatively |
| Processing purposes | Can be drafted from current services | Validate that the listed purposes match live systems and current notices | Reconcile with privacy policy and actual product features |
| Categories of data subjects and personal information | Can be drafted from current services | Verify all current categories, including contractors and any staff records, if applicable | Reconcile against database schema and service-provider records |
| Recipients / recipient categories | Partially known | Verify current operator/sub-processor list and which data each receives | Review connected provider accounts and contracts |
| Planned transborder flows | **Outstanding** | Actual processing regions, provider/sub-processor locations, cross-border services and safeguards | Verify tenant regions, provider terms and contracts before making a public claim |
| General information-security safeguards | Can be drafted with caveats | Verify deployed settings and distinguish existing controls from planned changes | Use only current, evidenced safeguards; state known limitations accurately |
| Voluntary disclosure of record categories | Verify whether any section 52 notice has been issued | Current notice or confirmation none exists | Confirm with Information Officer |
| Availability of manual and review process | Partially covered | Confirm website URL, physical office availability, language and review owner | Validate public and physical access arrangements |

## 3. Records and processing information to reconcile

The codebase shows service workflows involving website enquiries, prospect bookings, client onboarding and portal records, invoices and payment evidence, project documents, testimonials, Insights community/account data, technical/security logs and optional analytics. The final manual must be reconciled against the live database and provider accounts before treating this list as exhaustive.

Potential service-provider categories visible in the implementation include database/authentication/storage hosting, DNS/proxy/security services, analytics/AI services, calendar synchronisation, payment processing and email delivery. The exact legal entity, service, region, sub-processors and data categories must be verified from current account and contract settings. Do not publish an exact country or claim that a transfer is local unless the configuration and contract support that statement.

## 4. Security description: evidence and limitations

The following controls have evidence in the repository or prior technical review and may be considered for a carefully qualified summary:
- HTTPS is used for the public website; TLS 1.0 and 1.1 were rejected during the prior endpoint check.
- Client portal documents are stored in a private Storage bucket and delivered using short-lived signed links.
- Client portal access tokens are hashed before database lookup.
- Public booking, testimonial, enquiry and public AI workflows include server-side abuse/rate-limiting controls, with additional portal limits proposed in a reviewable PR.
- Database access policies and administrative authentication checks exist in several workflows.

The following must not be represented as completed protections until verified:
- Cloudflare Full (strict) mode; the prior audit observed Full mode and deferred the change because the mail/FTP hostname situation was unresolved.
- A comprehensive enforced Content Security Policy and SRI coverage; the prior audit found no global CSP configuration and noted substantial inline scripts.
- HttpOnly server-side administrator sessions; current admin tokens were found in browser local storage.
- MFA enforcement for the Supabase project; this was not confirmed.
- Comprehensive backup/restore coverage for Storage objects, secrets and all account-level configuration; the existing backup workflow has exclusions.

Keep this description aligned with the actual production deployment. A planned PR or un-applied migration is not a live safeguard.

## 5. POPIA operator and cross-border register

For each operator or recipient, record:
- legal provider name and service;
- data categories and processing purpose;
- account/project/tenant region and any other processing locations;
- sub-processor and transfer information;
- contract / data-processing terms and effective date;
- safeguards, access controls and incident contact;
- retention, return and deletion behaviour;
- responsible Swayphics owner and last verification date.

POPIA section 21 requires a written contract between the responsible party and an operator requiring the operator to establish and maintain section 19 security measures. Operators must notify the responsible party immediately where they have reasonable grounds to believe personal information was accessed or acquired by an unauthorised person. This register must be used to identify missing agreements and provider-specific incident contacts.

## 6. Approval blockers before public manual update

The PAIA Manual should not be marked complete or silently published with invented details. Management must provide/confirm:
1. exact registered entity name and head of the private body;
2. postal/street address and official telephone/fax/email details;
3. designated Information Officer and deputy (if applicable), their contact details and registration evidence;
4. provider account regions, current recipient/sub-processor list and cross-border safeguards;
5. applicable statutory record categories and approved retention periods;
6. the current record inventory and public request process.

After confirmation, update the public PAIA Manual, privacy policy, operator register and retention register together, then have the designated Information Officer approve them. This document is an internal checklist and should not be linked as a public compliance statement.
