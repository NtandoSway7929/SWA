# Tender & Corporate Groups BFF permission audit

**Reviewed:** 18 December 2026  
**Target:** Production Supabase project sqifhribgsqfaxgtobsa (Swayphics Web) and PR #505 source branch.  
**Method:** Source inspection and read-only production PostgreSQL schema, constraint, trigger, RLS, privilege and aggregate checks.  
**Change boundary:** No production database, Edge Function, Auth, Cloudflare, DNS, secret or deployment setting was changed.

## 1. Decision

The first Tender & Corporate Groups BFF slice is strictly read-only:

- GET /api/admin/tender-corporate-groups

It returns the one server-configured campaign, a fixed projection of its prospects and a fixed projection of the associated tender-evidence rows. The campaign key is not caller-selectable. The route does not accept query parameters, table names, select strings, filters or sort expressions.

The existing admin UI has not been migrated. The route is a prototype endpoint; it is not enabled on the deployed Worker.

No Tender prospect workflow mutation, consent request/grant, Do Not Contact update, email send or CRM promotion endpoint is included. The current production database has no campaign-specific RPCs or triggers to enforce those workflows, and the existing client-side rules are not a sufficient security boundary for a BFF mutation.

## 2. Production tables, privileges and RLS

The inspected production tables are:

- public.lead_campaigns
- public.lead_campaign_prospects
- public.lead_campaign_tender_evidence

The read-only catalog/privilege check confirmed RLS is enabled on all three tables. Anonymous SELECT is not granted. The authenticated role has SELECT/INSERT/UPDATE/DELETE table privileges, but each table has one FOR ALL TO authenticated RLS policy:

- lead_campaigns: Active Swayphics admins manage lead campaigns
- lead_campaign_prospects: Active Swayphics admins manage campaign prospects
- lead_campaign_tender_evidence: Active Swayphics admins manage campaign tender evidence

Both USING and WITH CHECK call public.is_swayphics_admin(). Therefore authenticated table access is restricted to active Swayphics administrators. The BFF still forwards only the server-held user JWT; RLS remains an independent authorization layer.

No non-internal triggers were present on any of these three production tables. A read-only function-catalog search for campaign/prospect/tender-specific RPCs in public and innerme_private returned no rows.

The campaign tables have broad active-admin write grants. The BFF therefore does not use generic update/insert/delete helpers; this read slice exposes no mutation method at all.

## 3. Campaign prospect constraints and the DNC limitation

The production schema defines the following CHECK constraints on lead_campaign_prospects:

- qualification_status is one of research_required, qualified or disqualified;
- stage is one of research_required, verified, consent_requested, consent_granted, outreach_ready, engaged, preview_shared, proposal_sent, negotiating, won, lost, nurture or do_not_contact;
- email_consent_status is one of not_requested, requested, granted, declined or revoked;
- a true do_not_contact flag requires stage='do_not_contact';
- source_prospect_id is unique within a campaign;
- original_score is between 0 and 100;
- verified_award_count is non-negative;
- business_name is non-empty and bounded;
- campaign_id/lead_id has a partial unique index when lead_id is non-null.

These constraints validate allowed values and relationships. They do not enforce the workflow transition graph.

In particular, the check "not do_not_contact or stage='do_not_contact'" does not make DNC irreversible. An active admin with table UPDATE privilege can set do_not_contact=false and choose a different stage in the same update, and the database has no trigger or transition RPC to block that. The current UI disables reactivation, but that is a client-side safeguard only.

There is also no database state machine requiring:
- qualification before stage changes;
- granted consent before moving into marketing/outreach stages;
- not_requested -> sending -> requested after a verified email delivery;
- requested -> granted with affirmative responder identity/evidence;
- one-way DNC and revocation;
- protection against a concurrent consent/DNC change during an outbound email operation.

The BFF must not expose PATCH workflow, consent-record or DNC operations as if these UI rules were database-enforced. Those writes require a separately approved transactional database design (or equivalent server-side workflow with an equally strong authority boundary) and tests against bypass/competing requests.

## 4. Standard send-email function does not supply a campaign consent boundary

Source: supabase/functions/send-email/index.ts

The Edge Function verifies the user JWT with Auth getUser() and checks is_swayphics_admin(). Its email_consent_action permission-request/marketing path explicitly requires a resolved Standard Lead record. For Standard Leads with email_consent_required=true, it enforces the consent state and atomically claims a one-time request by changing the lead status from not_requested to sending before sending email.

Tender prospects are stored in lead_campaign_prospects, not public.leads. The existing campaign UI uses a separate composer path and the current send-email handler does not implement a campaign-prospect consent/DNC state lookup or claim. Therefore the Standard Lead consent controls must not be represented as protecting Tender campaign prospects.

No BFF route is exposed for:
- one-time campaign permission-request email;
- campaign marketing/proposal email;
- arbitrary send-email invocation or arbitrary recipient/subject/body.

A future campaign send operation needs its own fixed business action and server-side lookup by prospect UUID, verified contact address, current DNC/consent state, an atomic sending claim, fixed permission-request wording/template, delivery idempotency and a durable audit result. It must not be a generic proxy over send-email.

## 5. CRM promotion is not atomic

Source: admin-dashboard/tender-corporate-groups.js, promoteToCrm()

The present UI:
1. checks qualification_status and do_not_contact in browser state;
2. searches leads by email, then by business_name;
3. if no match is found, inserts a new lead;
4. then separately patches the campaign prospect's lead_id.

This read-check-create-link sequence can race: two requests can both observe no match, create two CRM leads and then link. A partial failure can also leave a CRM lead without the campaign prospect link. The current production schema has a campaign/lead unique index for already-linked prospects, but this does not create a transaction around the general CRM email/company deduplication and lead insert.

There is no campaign promotion RPC in the inspected production function catalog. The BFF does not expose promote-to-crm. A future route requires an approved atomic RPC that normalizes and locks the identity key, verifies the prospect remains qualified and not DNC, safely reuses a verified existing CRM lead without overwriting its content, creates only one new lead otherwise, links the prospect and returns an idempotent result in one transaction. It must not send outreach or create automatic follow-ups as a hidden side effect.

## 6. Point-in-time campaign aggregate

At the 18 December 2026 read-only aggregate check, campaign tender-corporate-groups-2026 was active and contained:

| Measure | Rows |
|---|---:|
| Total prospects | 59 |
| Research required | 59 |
| Qualified | 0 |
| Disqualified | 0 |
| DNC flag true | 0 |
| Stage do_not_contact | 0 |
| Consent not_requested | 58 |
| Consent requested | 1 |
| Consent granted | 0 |
| Consent declined | 0 |
| Consent revoked | 0 |
| Linked to CRM leads | 0 |

These are aggregate counts only, not a claim about any individual prospect's contact eligibility. They may change after the audit.

## 7. BFF read-route contract

The isolated BFF implementation exposes only GET /api/admin/tender-corporate-groups.

The server fixes campaign_key to tender-corporate-groups-2026 and selects a bounded campaign projection. It then reads:
- up to 250 prospects, with a fixed explicit column list that covers the existing workspace's research, website, tender, score, audit, contact and qualification display/export fields;
- up to 1,000 tender-evidence rows, with a fixed explicit projection that excludes source_snapshot.

The query requests one row beyond each supported cap; if the underlying result exceeds the supported cap, the BFF returns HTTP 422 and requires a future paginated route rather than silently truncating the campaign. It verifies campaign/prospect/evidence UUIDs, campaign association, allowed qualification/stage/consent enums, DNC/stage consistency, uniqueness of prospect IDs and evidence-to-prospect linkage.

The route rejects all caller query parameters. It never accepts a campaign/table name, PostgREST filter, select/order fragment or mutation body. It uses only the current administrator's session-held user access token. The active-admin RLS policy remains in force.

Private research_snapshot, tender source_snapshot, campaign email-consent evidence and DNC reasons are not returned by this first read projection.

## 8. Release and migration boundaries

- The existing tender-corporate-groups.js module still uses localStorage tokens and generic browser PostgREST helpers. It has not been migrated to the BFF.
- This route is not deployed and no UI module calls it yet.
- No campaign prospect field is modified by the new BFF route.
- Consent/DNC/workflow writes, outbound email and CRM promotion remain excluded pending a separately approved database/server-side design and its own concurrency/security tests.
Validation evidence: GitHub Actions run #50305550032 passed all 70 site-validation workflow steps on code head c5cc06bbed6536651fdfac1fad1c52c782883380. Focused suites passed 85/85 Node BFF tests, 20/20 route-contract tests and 15/15 Workerd runtime tests; admin routing passed 10/10. Tender-specific tests cover the fixed campaign read, bounded projections, query rejection, campaign/evidence linkage, private-field exclusion and deliberate absence of campaign write/send/CRM-promotion routes.

- No production migration, policy, trigger, RPC, Edge Function, secret or deployment was changed during this audit.
