# Business Opportunity Finder Phase 4 — provider backup and log retention verification

**Status:** Provider schedule documented; actual Swayphics project configuration remains unverified.  
**Checked against Supabase documentation:** 1 December 2026  
**Candidate branch:** `poc/bof-phase4-open-source-reconciled-main`

## Why this check is separate from the 90-day database purge

The candidate database migration deletes expired manual-evidence rows from the active Postgres database. It does not rewrite historical backups, purge provider-managed log storage, remove downloaded exports, or clean up copies made by an authorised administrator.

A database restore may therefore reintroduce evidence that had already been deleted from the live database. The active-table purge must not be described to respondents as immediate erasure from every recovery copy or operational log.

## Supabase's published retention schedules

The current Supabase documentation distinguishes the following services:

### Automated database backups

Supabase documents daily automated database backups for Pro, Team and Enterprise projects. Its published recovery window is:

| Supabase plan | Daily backup availability | Published daily backup window |
|---|---|---:|
| Free | No automatic daily backups; regular off-site exports are recommended | Not applicable |
| Pro | Daily backups | 7 days |
| Team | Daily backups | 14 days |
| Enterprise | Daily backups | Up to 30 days |

Source: [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups) (documentation updated 12 November 2026).

### Point-in-Time Recovery

Point-in-Time Recovery (PITR) is a separate add-on for Pro, Team and Enterprise plans. The published recovery-retention options include 7, 14 and 28 days. PITR uses physical backups and write-ahead-log (WAL) archiving; it can retain a recoverable earlier database state after an evidence row has been deleted from the active database.

Sources: [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups) and [Manage Point-in-Time Recovery usage](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery).

### API and database logs

The current Supabase logs documentation publishes these retention periods for API and database logs:

| Supabase plan | API/database log retention |
|---|---:|
| Free | 1 day |
| Pro | 7 days |
| Team | 28 days |
| Enterprise | 90 days |

Source: [Supabase Logs in Studio](https://supabase.com/docs/guides/observability/logs).

Log drains can stream service logs to an external destination, which may retain a separate copy according to that destination's configuration and contract. The log-drain feature is available on Pro, Team and Enterprise plans.

Source: [Supabase Log Drains](https://supabase.com/docs/guides/observability/log-drains).

## Project-specific checks still required

No production Supabase project configuration, billing plan, database backup screen, PITR settings, log settings or log-drain destination was accessed during this candidate-branch review. The actual settings for the Swayphics project are therefore **unknown**.

Before release, the project owner or authorised Supabase administrator must record:

| Check | Required evidence | Current status |
|---|---|---|
| Project plan | Plan displayed for the exact Supabase project used by production | Unknown |
| Daily backups | Whether daily backups are enabled and the retention window displayed | Unknown |
| PITR | Enabled/disabled state and configured recovery-retention period | Unknown |
| API/database logs | Project's actual log-retention entitlement and settings | Unknown |
| Log drains | Whether any external destination is configured and its retention policy | Unknown |
| Logged content | Whether request paths, SQL statements, errors or function output include assessment IDs, URLs, evidence notes or contact details | Unknown |
| Exported backups | Whether operators create downloadable dumps or other copies, where they are held, who can access them and how they are deleted | Unknown |
| Restore procedure | Whether restored environments are access-restricted and whether expired evidence is re-purged before the restored database is used | Unknown |

Do not paste log exports, credentials, service-role keys, respondent records or full business URLs into this document.

## Required operational treatment

1. Keep routine evidence expiry at the 90-day active-database policy only while the owner/privacy reviewer accepts that it does not equal immediate erasure from backup and log copies.
2. Avoid logging full source URLs, evidence notes, assessment answers, respondent contact details or verification correspondence. Prefer assessment IDs, source-type labels, status codes and request IDs where operationally sufficient.
3. Do not add a log drain or increase backup/PITR retention merely for this feature without an owner decision, cost review and privacy/contract review.
4. Restrict access to backups, restore operations, log exports and external log-drain destinations to authorised operators.
5. If a restore brings back expired evidence, run the approved retention purge before returning the restored environment to operational use. Confirm whether any separate request-specific erasure instruction must also be reapplied.
6. Define how a verified data-subject deletion or objection request is handled across active data, backups, logs, exports and any external log-drain destinations. The standard 90-day active database purge is not a substitute for that process.

## Release conclusion

**Provider retention documentation:** recorded.  
**Actual Swayphics project settings:** unverified.  
**Proof of complete deletion across backups/logs/exports:** not available.  
**Release status:** blocked pending project-specific verification and owner/privacy approval.

The schedules above are Supabase's published plan-level defaults. They do not establish the Swayphics project's current plan, configured PITR recovery period, external log-drain destinations or actual log contents.
