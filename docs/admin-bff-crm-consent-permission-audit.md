# Standard Lead consent BFF permission audit

**Reviewed:** 18 December 2026  
**Target:** Production Supabase project sqifhribgsqfaxgtobsa (Swayphics Web) and PR #505 source branch.  
**Method:** Read-only source inspection and SELECT-only PostgreSQL function, ACL, column and RLS/policy checks.  
**Change boundary:** No production database, Edge Function, Auth, Cloudflare, DNS, secret or deployment setting was changed.

## 1. Decision and implementation scope

The first CRM/consent BFF slice is deliberately limited to two operations:

- GET /api/admin/leads/email-consent — reads the bounded Standard Lead consent queue using a fixed PostgREST projection/filter/order/limit.
- POST /api/admin/leads/:lead_id/email-consent — records a grant, decline or revocation through the fixed public.record_swayphics_lead_email_consent RPC.

The BFF does not send any email. It does not expose send-email, accept a recipient/subject/body, create a permission-request email, or send marketing content. These are distinct external communication actions and require a separate server-side content, consent, recipient and delivery review.

The existing standard-lead-email-consent.js UI has not been migrated; it continues to use localStorage bearer tokens. These new routes are prototype-only and are not deployed.

## 2. Production migration and table controls

Source: supabase/migrations/20261127140000_standard_lead_email_consent.sql

The migration adds the Standard Lead consent status, request/grant/decline/revoke timestamps, channel, responder name/designation and evidence columns to public.leads.

It creates public.lead_email_consent_events with:
- an event type limited to request_sent, consent_granted, consent_declined and consent_revoked;
- a channel enum;
- responder identity/designation, evidence, actor ID and timestamp;
- an index by lead and created time.

RLS is enabled on the event table. Table privileges are revoked from public, anon and authenticated, then authenticated receives SELECT only; the policy permits reads only where public.is_swayphics_admin() is true. Consent-event writes happen through the SECURITY DEFINER workflow, not direct browser PostgREST inserts.

The migration also installs guard_lead_email_consent_fields() as a BEFORE UPDATE trigger. It prevents ordinary PostgREST callers from modifying consent workflow columns directly; only trusted database roles can bypass the trigger restriction. Therefore the BFF must use the audited consent RPC rather than PATCH the leads row.

The production RLS policy on public.leads is “Swayphics admins can manage leads” for authenticated, ALL, with both USING and WITH CHECK calling is_swayphics_admin(). The BFF query is further fixed to email_consent_required=true and a 100-row maximum.

## 3. Response-recording RPC

Production function: public.record_swayphics_lead_email_consent(p_lead_id uuid, p_decision text, p_response_name text, p_response_role text, p_evidence text)

Read-only production catalog inspection confirmed:
- SECURITY DEFINER with an empty search_path;
- ACL grants execute to authenticated and postgres, after revoking public and anon;
- requires non-null auth.uid() and public.is_swayphics_admin();
- accepts only grant, decline or revoke;
- requires evidence of 8–8,000 characters;
- requires a responder name and designation for grant;
- locks the target lead with SELECT ... FOR UPDATE;
- requires the target record to have email_consent_required=true;
- grant and decline require the prior status to be requested;
- revoke requires the prior status to be granted;
- grant evidence must affirm email-marketing consent;
- updates the status/timestamps/responder/evidence fields and inserts a lead_email_consent_events row;
- derives the audit actor from auth.uid(), not a caller-provided actor ID.

The RPC returns success, lead_id, email_consent_status and recorded_at. The BFF verifies these values against the route UUID and requested decision before returning success to the browser.

The BFF accepts only the fields decision, response_name, response_role and evidence. It validates the decision enum, requires a full name/designation for grants, repeats the affirmative evidence check, caps name/designation at 200 characters and evidence at 8–8,000 characters. It derives p_lead_id from the route and never forwards an actor ID or caller-selected RPC name.

The RPC signature has no idempotency key. If the upstream response is ambiguous, the BFF does not retry. The operator must refresh the consent record/event history before deciding whether another response-recording action is appropriate.

## 4. Permission-request and marketing sends remain separate

Source: supabase/functions/send-email/index.ts

The current send-email Edge Function:
- verifies Supabase Auth identity using the submitted user token;
- calls is_swayphics_admin() and requires exactly true;
- resolves a saved contact record for consent-specific actions;
- requires Standard Lead contact identity for email_consent_action;
- checks permission_request against a lead consent state of not_requested;
- atomically claims the one-time request by changing status to sending before contacting Resend;
- on successful send changes the status to requested and creates a consent request event using the service-role-only record_swayphics_lead_email_request_sent RPC;
- rejects marketing sends for consent-required leads unless status is granted.

The record_swayphics_lead_email_request_sent helper is SECURITY DEFINER and service_role-only; it is not a browser-facing consent-recording RPC and is not exposed through this BFF slice.

There is no do_not_contact column on public.leads in the current verified schema. The Standard Lead marketing gate must therefore continue to rely on the explicit consent status and the existing server-side workflow. Do not claim this module has an independent DNC field. The Tender & Corporate Groups campaign has a separate do_not_contact field and is reviewed as a distinct workflow.

The current send-email function accepts general contact/recipient/message/proposal fields and produces an external email-provider side effect. A safe BFF send route would need a narrower business-operation schema with server-resolved recipient and allowed template/content, a verified consent state at send time, sending/duplicate prevention and delivery reconciliation. It must not become a generic proxy for arbitrary send-email payloads. No such route is included here.

## 5. BFF implementation and tests

The isolated BFF prototype now contains:
- GET /api/admin/leads/email-consent
- POST /api/admin/leads/:lead_id/email-consent

Both use the server-held administrator user JWT. The read route projects only the fields needed by the UI and strips stored consent evidence/responder details. The write route calls only the fixed response-recording RPC and preserves business validation errors without expiring an otherwise valid session.

Validation evidence: GitHub Actions run #50302364703 passed all 70 site-validation workflow steps on code head 38a483d30b558c72f7ec6215cf5258fc8651693a, including 82/82 Node BFF tests, 17/17 route-contract tests and 14/14 Workerd runtime tests. The consent-specific tests cover queue projection, grant/decline/revoke forwarding, actor derivation, invalid decisions/evidence, extra field rejection, preservation of database state errors and absence of send routes. The Workerd runtime suite exercises the queue and consent-record route with synthetic Supabase responses. The route-contract test asserts the fixed route/RPC mapping and source-level SQL controls. Five mainline CI action-pin updates were subsequently merged into the release branch; a fresh post-sync validation is running separately.

No production migration, UI migration, Edge Function change or email send was performed.

## 6. Remaining CRM/consent work

- Tender & Corporate Groups remains a separate route family because its existing UI uses generic table/path helpers and direct prospect updates. It needs explicit workflow transition rules, server-side consent/DNC enforcement and safe CRM promotion/deduplication.
- The existing Standard Lead email composer and all other dashboard consumers remain on the browser-token model until the coordinated shared-shell migration is completed.
- Permission-request email and marketing email are not BFF routes. They require a separate narrowly scoped design and tests before implementation.
