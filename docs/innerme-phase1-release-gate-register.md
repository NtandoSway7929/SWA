# InnerMe Phase 1 — Release Gate Register

> **Decision: NO-GO — Phase 1 is not authorised for production release.**
>
> This is the consolidated release-control register for PR #495 and its supporting governance work. It records code/CI evidence separately from operational evidence and human approvals. A passing workflow does not close a legal, operational or management gate.

**Last reconciled:** 18 December 2026  
**Phase 1 PR:** [#495 — InnerMe ecosystem core](https://github.com/NtandoSway7929/SWA/pull/495)  
**Supporting work:** [#491 — backup/recovery](https://github.com/NtandoSway7929/SWA/pull/491), [#493 — POPIA governance](https://github.com/NtandoSway7929/SWA/pull/493)  
**Current #495 PR head:** `2e0514e6f5680faa5f52c0d9337aa1cfd09f7597` (documentation-only manual-accessibility plan commit)  
**Latest executable code head:** `1775457f2380b57a0421f6166ddc611f467bb62f`

## 1. Status definitions

- **PASS — automated:** An automated check or isolated test passed for the exact commit identified. It does not establish production deployment or live operational readiness.
- **DRAFTED — not verified:** Source, documentation or test procedure exists, but the real operational activity has not been performed or evidenced.
- **PENDING — human decision:** Requires a named accountable person, written decision, legal review or organisation-specific fact that cannot be inferred from source code.
- **BLOCKED — not released:** The feature or live operation must remain disabled until its prerequisite gates are closed.

## 2. Consolidated release gates

| ID | Gate | Current status | Evidence now available | Evidence required to close |
|---|---|---|---|---|
| G01 | Phase 1 code and CI | **PASS — automated** | All 11 GitHub check runs passed on PR #495 head `2e0514e6f5680faa5f52c0d9337aa1cfd09f7597`. The executable Admin-origin change also passed on `1775457f2380b57a0421f6166ddc611f467bb62f`. | Preserve the exact release candidate SHA and rerun any relevant checks if executable source changes. |
| G02 | Memory database lifecycle and access boundaries | **PASS — isolated tests only** | Five memory migrations and 24 PgTAP tests passed in disposable Supabase CI. Fail-closed policy, expiry worker readiness, scoped access and revoke/delete paths were exercised there. | Apply no hosted migration until separately authorised. Before any release, review the migration plan and execute an approved test-environment rehearsal with evidence; production migration requires separate written approval. |
| G03 | Backup creation, verification and restore | **DRAFTED — not operationally verified** | PR #491 current head `8dd944fa8d4b21a2736120cd30b5e2b9b3897cfb` passes both repository checks: Windows PowerShell parsing/Node contract tests and site validation. It adds a read-only Management API inventory script for Swayphics Web and InnerMe Test, alongside the database export/verifier/isolated-restore scripts. The Swayphics organisation is Free tier; current Supabase docs recommend manual exports and off-site copies for Free projects. The inventory script has not yet been run, and no backup list has been retrieved. | Run the read-only inventory script with a scoped `database:read` / `backups_read` token and retain its JSON report. Then execute a real authorised database export; retain its manifest, checksums, verifier output and archive inventory. Run the isolated local restore test and retain logs/results. Prove an encrypted off-device copy and retrieval. Inventory separate Storage object bytes, secrets, global roles/grants, deployed function parity, DNS, Cloudflare and hosting configuration. Record owner, date, project and recovery result. No production dump or restore is currently evidenced. |
| G04 | POPIA incident response and security-compromise process | **DRAFTED — not operationally verified** | PR #493 contains a section 22 incident response runbook and passed its automated check. The draft correctly distinguishes the statutory “as soon as reasonably possible” standard from an assumed 72-hour rule. | Name accountable incident lead and Information Officer; add reachable internal/vendor/Regulator escalation contacts in a restricted register; verify monitored provider contacts and contracts; approve secure evidence location and decision authority; conduct and document a tabletop exercise. |
| G05 | PIIA and privacy notice | **PENDING — human/legal approval** | PR #495 contains an internal draft privacy-governance review and preliminary risk register. It is explicitly not a completed PIIA or public notice. | Complete a project-specific PIIA based on actual data flows, risks, data subjects and safeguards. Complete legal/privacy review. Approve and publish the member notice before consent collection; record the exact approved notice version and effective date. |
| G06 | Responsible party and Information Officer details | **PENDING — management confirmation** | PR #493's PAIA completion register identifies missing details rather than inventing them. | Verify the registered legal entity name, head of private body, street/postal address, official contact channels, Information Officer/deputy appointment and applicable Information Regulator registration evidence. |
| G07 | Retention, deletion and data-subject requests | **PENDING — owner/legal approval** | PR #493 includes a record retention/deletion register. PR #495's code enforces a bounded technical retention input and expiry process; there is no approved retention period or notice version in the release policy. | Approve a purpose-based retention schedule by record category, including member memory, logs, email, exports and backups. Approve internal request handling targets and response owners. Test access, correction, withdrawal and deletion across the relevant systems and operators. Document backup deletion/expiry limitations and legal holds. |
| G08 | Supabase contract, subprocessors and operator controls | **PENDING — contractual verification** | The draft review records preliminary DPA/subprocessor research and the known Free-tier backup-documentation discrepancy. | Confirm the actual Agreement/DPA governing the Swayphics organisation, current subprocessor list, data paths, locations, onward transfers, operator agreements, incident contacts and update-notice monitoring. Resolve the discrepancy between Free-tier backup documentation and the DPA's daily-backup wording with the project inventory and Supabase confirmation. |
| G09 | POPIA section 72 cross-border transfers | **PENDING — Information Officer/legal assessment** | Primary project metadata was recorded as `eu-west-1`; this does not establish that all processing, support, logs, subprocessors or backups remain in that region. | Map every relevant exporter, importer, onward transfer and data category. Document the actual applicable section 72 condition and safeguards. Do not treat EU SCC text alone as proof of POPIA compliance. |
| G10 | Edge Function runtime region | **DRAFTED — runtime not verified** | The member-memory source sends `x-region: eu-west-1`; the gateway CORS allowlist includes the header. | In an approved non-production deployment, call the memory endpoint and retain evidence of `x-sb-edge-region` plus relevant function logs. Confirm the runtime path and any off-region processing. No such deployed memory endpoint verification is currently evidenced. |
| G11 | Member consent and save interface | **BLOCKED — intentionally withheld** | The member-facing page displays the locked/session-only state and provides status/available management controls. Source does not yet collect new persistent-memory consent or save entries. Database policy remains unapproved and the hard-coded persistence release switch remains false. | After approval of the notice and retention, implement and review a separate, unselected-by-default, purpose-specific consent flow and structured-save controls. Test grant, read, export, revoke and delete in authorised isolated QA. Do not enable before every prerequisite gate closes. |
| G12 | Manual accessibility | **DRAFTED — not executed** | Chromium/Node automated checks pass. `docs/innerme-memory-manual-accessibility-test.md` provides the manual test protocol. | Execute keyboard-only and Windows/NVDA testing on the exact candidate. Run VoiceOver/Safari where the supported Apple environment is available, or document that it was not tested and obtain an explicit release-owner decision. Record versions, commit SHA, outcomes and evidence; fix and retest critical/serious issues. |
| G13 | Final security review | **PENDING — independent review** | Source and automated regression coverage exist for identity, origin, access and memory controls. | Review the exact release candidate, threat model, auth/session boundaries, admin authorisation, rate limits, data handling, logging, dependencies, deployment configuration and incident controls. Record findings, remediation and approval. |
| G14 | Production migration, deployment and enablement | **BLOCKED — no authorisation** | PR #495 is open/draft. Persistent memory remains disabled. No production migration or memory Edge Function deployment is authorised by this work. | Require written management release approval after G01–G13 are closed. Use a separately reviewed rollout plan with backup/recovery, migration, monitoring, rollback and verification evidence. Production deployment and release-policy activation are distinct approvals. |

## 3. Exact automated validation snapshot

PR #495 reports 11 of 11 checks passed on head `2e0514e6f5680faa5f52c0d9337aa1cfd09f7597`. Its parent executable code head `1775457f2380b57a0421f6166ddc611f467bb62f` includes the Admin subdomain allowlist and its regression test. The current tip adds the manual accessibility test plan only.

Supporting draft status at reconciliation:
- PR #491: 2 of 2 checks passed on current head `8dd944fa8d4b21a2736120cd30b5e2b9b3897cfb`: Windows PowerShell parsing/Node contract tests [run](https://github.com/NtandoSway7929/SWA/actions/runs/50179022679) and site validation [run](https://github.com/NtandoSway7929/SWA/actions/runs/50179022298). This validates repository tooling only, not a real project backup, managed backup inventory or restore.
- PR #493: 1 of 1 check passed on `b785bc359c74cc1e48eca0616956a136ca8345ba`. This validates repository checks, not operational readiness, legal approval or completed PAIA details.

Relevant records:
- [PR #495 checks](https://github.com/NtandoSway7929/SWA/pull/495)
- [PR #491 backup/recovery checks](https://github.com/NtandoSway7929/SWA/actions/runs/50124734920)
- [PR #493 validation](https://github.com/NtandoSway7929/SWA/actions/runs/50130109898)

## 4. Release decision rule

Phase 1 remains **NO-GO** while any of G03–G14 is open. Passing CI does not override an operational or human approval gate.

Do not:
- merge or deploy the member-memory feature as though it were approved;
- apply the remaining migrations to hosted environments without a separate change approval;
- set the memory release-policy row to approved;
- set a notice version or retention duration without written approval;
- enable persistent member memory or collect consent before the approved notice and flow are ready;
- state that Swayphics is POPIA-compliant, that backups are verified, or that all processing is confined to Ireland based only on this repository work.

## 5. Evidence record for each closure

For every gate closure, record:
- gate ID;
- accountable owner and reviewer;
- exact environment, project and commit/configuration version;
- action performed and date/time with timezone;
- evidence location and immutable reference/hash where appropriate;
- result, exceptions and residual risk;
- approval decision and approver/date where approval is required.

A gate is not closed by changing this table alone. Link the underlying artifact, test output, signed decision or provider confirmation. Keep sensitive evidence in an access-controlled location rather than committing credentials, customer data, incident records or production backups to Git.
