# Swayphics POPIA security-compromise response runbook

**Document owner:** Information Officer / Head of Swayphics  
**Status:** Operational draft; approve named deputies and emergency contacts before use  
**Version:** 1.0  
**Prepared:** 17 December 2026

## 1. Objective

Provide a repeatable response for suspected or confirmed loss, unauthorised access, acquisition, disclosure, alteration, destruction or unavailability of personal information held by or for Swayphics.

This runbook supports POPIA sections 19–22. It does not replace legal advice, provider incident procedures or a decision by the Information Officer.

## 2. Activation and reporting

Any person who discovers a suspected incident must notify the Information Officer immediately through the approved internal channel. Do not wait to prove that personal information was accessed.

**Internal escalation**
- Information Officer: Head of Swayphics (confirm named person and direct contact).
- Deputy / alternate incident lead: **Management to appoint before operational adoption**.
- Technical incident lead: **Management to appoint before operational adoption**.
- Legal / privacy adviser: **Management to appoint or identify on retainer**.

Use a restricted incident ticket. Do not post names, records, passwords, tokens, access links or screenshots containing personal information in public issue trackers or ordinary team chat.

## 3. First response

1. Record discovery time, reporter, affected systems, observed symptoms and immediate containment steps.
2. Preserve logs, configuration snapshots, relevant messages, file hashes and provider case references. Record who collected each item and when. Do not alter evidence unnecessarily.
3. Contain the incident proportionately: revoke exposed sessions/tokens, disable compromised credentials, restrict access, isolate affected functions or storage, block malicious traffic and pause unsafe processing where necessary.
4. Preserve service and legal evidence. Avoid deleting affected accounts, records, buckets or logs before evidence and recovery needs have been assessed.
5. Notify affected operators/providers and request their incident details, evidence, affected data categories, time window, containment actions and restoration status.
6. Restore only from trusted sources after the compromise path has been addressed. Confirm integrity, access controls and monitoring before resuming affected processing.

## 4. Assessment

The Information Officer and technical lead must document:

- systems, operators and locations potentially involved;
- whether personal information was accessed/acquired by an unauthorised person, lost, altered, disclosed or destroyed;
- data-subject categories and estimated scope, without unnecessary copying;
- data categories and sensitivity, including identity, financial, authentication, client, employee or special personal information;
- likely consequences and foreseeable harm;
- whether the threat remains active and what containment is complete;
- legal, contractual, insurer, law-enforcement and provider notification duties;
- whether data subjects can be identified and contacted safely.

Treat uncertainty as an open assessment, not as proof that no compromise occurred.

## 5. POPIA notification decision

Where there are reasonable grounds to believe a data subject's personal information has been accessed or acquired by an unauthorised person, POPIA section 22 requires the responsible party to notify the Information Regulator and, subject to the Act, the data subject as soon as reasonably possible after discovery. A data-subject notice may only be delayed in the statutory circumstances where the relevant public body or Regulator determines notification would impede a criminal investigation.

The notice should provide enough information for affected people to take protective action, including:
- what happened and when, to the extent known;
- the categories of information and possible consequences;
- measures taken or planned to address the compromise;
- practical steps people should take to mitigate harm;
- the identity of the unauthorised person, if known and lawful to disclose.

The Information Officer must document the legal decision, timing, recipients, notice content and reasons for any delay or staged notification. Do not use a blanket “no harm” assumption to avoid escalation.

**Regulator channels must be rechecked at the time of an incident:**
- Information Regulator: [Contact details](https://inforegulator.org.za/contact-us/)
- PAIA / POPIA complaints channels are not interchangeable with the section 22 security-compromise notification process. Use the Regulator's current security-compromise reporting channel and preserve proof of submission.

## 6. Operator and customer coordination

Where a service provider processes information on Swayphics' behalf, POPIA section 21 requires the written operator contract to address the security measures in section 19, and the operator must notify Swayphics immediately where it has reasonable grounds to believe that personal information has been accessed or acquired by an unauthorised person.

Where Swayphics processes information on behalf of a client, notify the client immediately under the contract and provide enough detail for the client to discharge its own legal duties. Do not independently notify the client's data subjects unless authorised or legally required.

## 7. Recovery and closure

- Rotate affected credentials and revoke active sessions.
- Fix the vulnerability and verify the fix through tests.
- Review access logs and data integrity; document any records that could not be recovered.
- Confirm provider remediation and backup restoration boundaries.
- Complete required notifications and respond to follow-up requests.
- Track remediation actions to named owners and closure evidence.
- Conduct a post-incident review and update the risk register, retention schedule, operator register and security controls.

## 8. Incident record template

| Field | Entry |
|---|---|
| Incident reference | |
| Discovered / reported at (timezone) | |
| Reporter and contact | |
| Incident lead / Information Officer | |
| Affected service / provider | |
| Type of incident | |
| Personal information categories | |
| Data-subject categories / scope | |
| Containment actions and timestamps | |
| Evidence and custody references | |
| Operator / client notices and timestamps | |
| Section 22 assessment and decision | |
| Regulator notice reference / timestamp | |
| Data-subject notice method / timestamp | |
| Recovery validation | |
| Root cause / remediation owners | |
| Closure approval and date | |

**Do not close an incident while required notifications, evidence preservation, remediation or recovery checks remain outstanding.**
