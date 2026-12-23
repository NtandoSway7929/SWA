# Swayphics POPIA Security Compromise Response Runbook

**Status:** Operational draft for owner and Information Officer approval  
**Applies to:** Swayphics websites, Insights, administration, client portal, bookings, databases, storage, email and third-party services  
**Owner:** Swayphics management / designated Information Officer  
**Review:** After every security incident and at least annually

## 1. Purpose and legal basis

This runbook gives Swayphics a repeatable way to identify, contain, investigate, document and report a suspected compromise of personal information.

POPIA section 19 requires reasonable technical and organisational measures to protect personal information, including risk identification, safeguards, verification and updates. Sections 20 and 21 address confidentiality and operators. Section 21(1) requires a written contract with an operator that requires the operator to maintain the section 19 safeguards. Under section 21(2), an operator must notify the responsible party immediately where it has reasonable grounds to believe personal information was accessed or acquired by an unauthorised person.

Under section 22, where there are reasonable grounds to believe a data subject's personal information was accessed or acquired by an unauthorised person, the responsible party must notify the Information Regulator and, subject to the statutory exception, the affected data subject. Notification must be made as soon as reasonably possible after discovery, taking account of the Act's stated considerations.

**Do not use an assumed 72-hour deadline as the POPIA statutory rule.** Section 22 uses the standard “as soon as reasonably possible”. A separate law, contract or provider obligation may impose another requirement and must be checked.

Official sources:
- [Protection of Personal Information Act 4 of 2013, sections 19–22](https://www.justice.gov.za/legislation/acts/2013-004.pdf)
- [Information Regulator: guidance on section 22 security-compromise notifications](https://inforegulator.org.za/wp-content/uploads/2020/07/Guidelines-on-completing-a-Security-Compromise-Notification-ito-Section-22-POPIA.pdf)

## 2. Activation and escalation

Activate this runbook when there is a credible indication of:
- unauthorised access to personal information, systems, accounts, databases, storage or backups;
- accidental disclosure, loss, theft or unauthorised alteration/destruction of personal information;
- compromised administrator, employee, contractor or operator credentials;
- malicious code, account takeover, exposed access tokens, misdirected documents or a third-party incident involving Swayphics information.

A security alert is not automatically a reportable section 22 compromise. Record the facts and assess whether there are reasonable grounds to believe personal information was accessed or acquired by an unauthorised person. Do not dismiss an incident merely because the full scope is not yet known.

**Initial escalation:** notify the Swayphics owner and designated Information Officer immediately. The person discovering the incident must not wait for a complete investigation before escalating it.

**Named contacts are intentionally not hard-coded here.** Management must complete and maintain the contact register in the PAIA/POPIA governance records before treating this runbook as fully operational.

## 3. First response

1. Record the time the incident was discovered, who reported it, the affected system and the initial evidence.
2. Preserve available evidence. Keep original logs, relevant alerts, access records, affected files and provider notifications. Record who collected each item, when, where it was stored and any hash/checksum used.
3. Contain the incident proportionately. Examples include disabling an affected credential, revoking sessions or tokens, suspending a compromised integration, restricting a storage object, isolating an affected service or asking a provider to stop a harmful process.
4. Do not destroy evidence, wipe a system or reset an affected account before preserving the evidence reasonably needed for the investigation, unless immediate containment requires it.
5. Use a clean, trusted device and communication channel for administrator credential changes where compromise of the normal environment is suspected.
6. Keep a time-stamped decision log, including actions not taken and the reason.

## 4. Scope and impact assessment

The incident lead must establish, as far as reasonably possible:

- what happened, how it was detected and the likely start/end period;
- which systems, accounts, operators and integrations were involved;
- whether information was merely exposed to a possibility of access or was actually accessed/acquired, and the evidence supporting that assessment;
- the categories of personal information involved (for example contact details, enquiry/booking records, client documents, payment records, account identifiers, technical logs or community content);
- the categories and approximate number of affected data subjects;
- whether special personal information, children's information, credentials, payment information or identity documents may be involved;
- whether the information remains accessible, has been copied, altered, deleted or published;
- reasonably foreseeable consequences for affected people;
- the containment, recovery and prevention measures completed or planned.

Distinguish confirmed facts, reasonable inferences and unknowns in the incident record. Do not invent affected-person counts or state that information was not accessed unless there is evidence for that conclusion.

## 5. Operators and third-party providers

Where an operator or service provider may be involved:

1. Contact its security/incident channel and request preservation of relevant logs and evidence.
2. Require prompt incident details, scope, time period, affected services, containment steps and any affected Swayphics records.
3. Record the operator's notification time and Swayphics' response.
4. Review the written operator agreement and relevant service terms.
5. Assess whether Swayphics must make a section 22 notification independently. An operator's report does not replace the responsible party's statutory responsibility.

Maintain written operator agreements that specify authorised processing, confidentiality, section 19 safeguards, incident escalation, cooperation, sub-processors, deletion/return, and any agreed cross-border processing controls.

## 6. Notification decision

The designated Information Officer and management must document a reasoned decision on:

- whether the section 22 threshold is met;
- the evidence supporting the decision;
- the date/time the decision was made;
- whether the Information Regulator must be notified;
- which data subjects can be identified and notified;
- the appropriate notification method;
- the information required to help data subjects take protective measures;
- any other statutory, regulatory, contractual or law-enforcement requirements.

Where section 22 applies:
- Notify the Information Regulator as soon as reasonably possible after discovery.
- Notify affected data subjects in writing, unless their identities cannot be established.
- Do not delay notification to data subjects unless a public body responsible for preventing, detecting or investigating offences, or the Regulator, determines that notification will impede a criminal investigation.
- A data-subject notice must provide sufficient information for protective action, including possible consequences, measures taken or planned, mitigation recommendations and, if known, the identity of the unauthorised person.

Use the current [Information Regulator section 22 notification guidance and form](https://inforegulator.org.za/wp-content/uploads/2020/07/Guidelines-on-completing-a-Security-Compromise-Notification-ito-Section-22-POPIA.pdf). Verify the current submission route and form immediately before filing.

## 7. Recovery and post-incident review

- Restore services only after the containment and integrity checks are complete.
- Rotate/revoke affected credentials, API keys, sessions and tokens as appropriate.
- Verify database, storage, website and account integrity.
- Check whether backups are safe and usable before relying on them.
- Record vulnerabilities or control gaps and assign a corrective action, owner and due date.
- Review operator contracts, access rights, data minimisation, retention and staff/contractor procedures.
- Test the corrected control and retain evidence of the test.
- Update this runbook and train relevant personnel where the incident reveals a process gap.

## 8. Incident record template

Create one restricted incident record for each event.

| Field | Record |
|---|---|
| Incident reference | Assign a unique internal reference |
| Discovery date/time and timezone | Record exact time |
| Reporter and contact | Record securely |
| Incident lead / Information Officer | Record accountable persons |
| Affected systems and providers | Identify each known system/operator |
| Personal information categories | Record confirmed and suspected categories separately |
| Data subjects affected | Count only where supported; mark unknown otherwise |
| Evidence preserved | Describe source, custodian, timestamp and integrity information |
| Containment and recovery | Record action, owner and timestamp |
| Section 22 threshold decision | Record reasoning and decision-maker |
| Regulator notification | Date/time, submission reference and copy |
| Data-subject notification | Method, date/time, template/version and delivery evidence |
| Operator correspondence | Attach relevant notices and responses |
| Corrective actions | Owner, due date, test evidence and closure date |
| Closure approval | Management / Information Officer decision |

## 9. Approval and maintenance

Before this becomes the approved operational runbook, management must:
- identify the designated Information Officer and alternate;
- add reachable internal and external escalation contacts;
- verify the current Regulator reporting channel;
- ensure operator incident contacts and signed agreements are recorded;
- identify the approved secure location for the incident register and evidence;
- approve who can authorise notifications and who covers that role when unavailable.

Do not publish incident records or this internal operational document on the public website.
