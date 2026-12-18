# Business Opportunity Finder — Phase 3 backend

## Production deployment

- Project: Swayphics Web
- Edge Function: `submit-business-assessment`
- Function authentication: gateway JWT verification disabled for the public assessment route; application validation, origin checks, payload limits, honeypot, HMAC-based rate limiting and server-side validation are enforced in the handler.
- Assessment version: `bof-2026-11-v1`
- Contact notice version: `bof-contact-v1`

## Public endpoint

`POST /functions/v1/submit-business-assessment`

The endpoint has two actions:

### Complete an assessment

```json
{
  "action": "complete_assessment",
  "assessment_version": "bof-2026-11-v1",
  "submission_key": "6e4d8ba9-16e8-4a7c-96cb-1374a63cfe12",
  "business_profile": {
    "business_name": "Example Studio",
    "location": "Pretoria"
  },
  "responses": [
    { "question_id": "industry", "answer": "beauty_personal_care" },
    { "question_id": "discovery", "answer": ["instagram", "google_business"] },
    { "question_id": "contactMethods", "answer": ["whatsapp"] },
    { "question_id": "friction", "answer": ["missed_followups"] },
    { "question_id": "priority", "answer": "responses" }
  ],
  "website": ""
}
```

The server validates the full question set and generates the findings and report. The browser cannot submit its own trusted findings, scores or recommended services. The response contains the immediate report and an assessment reference. Retrying the same submission key with the same normalized payload returns the original record; reusing the key with different answers returns a conflict.

### Request contact after the report

```json
{
  "action": "request_contact",
  "assessment_id": "returned-assessment-uuid",
  "submission_key": "same-submission-uuid",
  "contact_request": {
    "name": "Business owner",
    "email": "owner@example.com",
    "phone": "",
    "preferred_contact_method": "email",
    "message": "",
    "notice_accepted": true,
    "notice_version": "bof-contact-v1"
  },
  "website": ""
}
```

A valid contact request creates one `website_enquiries` row with source `Business Opportunity Finder` and the assessment link. It uses the existing enquiry notification trigger. The assessment row is updated to `contact_requested`; no lead is created and no contacted timestamp is set. Retries return the existing enquiry reference rather than creating duplicates. This is first-write-wins: if a later request reuses the same assessment reference with different contact details, the RPC returns the original enquiry ID and leaves the stored contact fields unchanged. The disposable database regression test covers identical replay and changed-payload replay. A future contact-detail correction flow must be explicit, separately authorised and audited; clients must not assume that retrying updates an existing enquiry.

## Trusted client-IP provenance hold

The Phase 3 hardening candidate uses only `cf-connecting-ip` for IP rate-limit identifiers and fails closed when it is absent or invalid. It deliberately does not fall back to `x-real-ip` or `x-forwarded-for`.

This is a safer parsing policy, but the source helper cannot authenticate who supplied the header. Cloudflare documents `CF-Connecting-IP` as the client address on Cloudflare edge-to-origin traffic ([Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/)). Supabase does not currently publish a formal guarantee that every hosted Edge Function route overwrites caller-supplied `cf-connecting-ip` values or that no alternate ingress bypasses that path; the current Supabase community discussion on this exact question is unanswered ([Supabase discussion #54958](https://github.com/orgs/supabase/discussions/54958)).

Therefore:
- The unit tests prove header selection and IP syntax validation only. They do not prove ingress provenance.
- Treat the header as a deployment assumption, not a verified security boundary.
- Before production use, run a synthetic probe on an isolated Supabase project: send requests with deliberately forged `CF-Connecting-IP`, `x-real-ip` and `x-forwarded-for` values, verify the value visible inside the function is the actual client address, and confirm the public route cannot bypass the managed ingress.
- If that behaviour cannot be verified, do not rely on this header as the sole abuse-control identity. Select a separately verified platform signal or add an independently validated abuse-control layer.

No production probe, deployment or real respondent request has been performed as part of this source review.

## Admin authorization helper compatibility

The candidate helper-hardening migration `20261213140000_harden_swayphics_admin_helper_search_path.sql` now preserves both controls required by the later admin MFA work:

- `SECURITY DEFINER` functions use an empty `search_path` and schema-qualified table references.
- `is_swayphics_admin()` and `is_swayphics_owner()` require a JWT with `aal = aal2`, as well as an active allowlist record (and owner role for the owner predicate).

The helper function definitions are now semantically aligned with PR #496's AAL2 migration, so applying the earlier search-path hardening migration after the AAL2 migration will not remove the second-factor gate. PR #496's separate `generate_admin_due_notifications()` wrapper and five InnerMe RLS policy changes remain separate and still require full review.

The conversion database regression suite now sets synthetic AAL2 claims for privileged fixtures and checks that AAL1 owner sessions are denied both helper authorization and `admin_users` RLS access. Disposable database QA run **50369988405** passed the 68 conversion/AAL2 assertions, 13 contact-replay assertions, two-session lead-conversion concurrency test and rate-limit bucket concurrency test. This is candidate-only work; production AAL2 enforcement remains blocked until TOTP enrollment and the release/security gates are complete.

## Database controls

- `business_assessments` stores versioned answers, server-generated findings and the report snapshot.
- Authenticated Swayphics administrators can read assessment records through RLS.
- Anonymous users have no direct table access.
- `service_role` is the only role granted table-write and submission-RPC privileges.
- `business_assessment_rate_limits` stores HMAC-SHA-256 identifiers, not raw IP addresses or email addresses.
- `request_business_assessment_contact` is an invoker-rights RPC with execute permission restricted to `service_role`.
- The existing `submit-enquiry` function and `convert_swayphics_enquiry_to_lead` RPC are unchanged.

## Current application integration

- The standalone Business Opportunity Finder page now submits the five validated answers to the endpoint and renders the server-generated report.
- The respondent can request contact only after the report is displayed. The request has a separate contact notice and consent checkbox; details are submitted to the linked enquiry path, not stored in the assessment JSON.
- The page remains `noindex, nofollow`. The report and step disclosures explain that answers are stored and that independent website/social/Google Business Profile inspection has not yet occurred.
- A separate `admin-dashboard/business-assessments.html` page uses the existing Swayphics admin access and refresh tokens, verifies the Supabase user and the `is_swayphics_admin` RPC, and reads assessment records under RLS.
- Assessment answers and report content are read-only in the admin viewer. It shows evidence classifications, recommendations and linked enquiry contact details when a contact request exists. It does not expose the submission key.
- The CRM navigation adds a Business assessments destination only after the existing admin session resolves successfully. Assessment-linked enquiry cards have their generic `Contacted → Lead` action removed immediately and receive a Review assessment link, so they cannot be converted through the old Website/contacted conversion path.
- A separate explicit conversion UI now checks for possible existing leads, lets an administrator link a confirmed match without modifying that lead, or deliberately create a separate new lead after confirmation.
- The conversion UI calls the `convert_business_assessment_to_lead` RPC installed in Swayphics Web by production migration `20261126181839_business_assessment_lead_conversion`. The matching SQL file in this branch uses the same version. The database function is live; the public and admin frontend changes remain unmerged and undeployed.
- Proposal snapshot handoff and external digital-presence inspection remain separate follow-on work.

## Rollout boundary

The assessment schema, submission Edge Function and assessment-to-lead conversion RPC are deployed in production. The public assessment and admin viewer code remains on the unmerged feature branch / draft PR; neither page has been deployed to the public website or production admin dashboard. A positive live HTTP submission and signed-in browser review of the new admin page remain outstanding. Keep the page noindex until those checks, privacy review and launch review are complete.


## Assessment-to-lead conversion — production database

Migration `20261126181839_business_assessment_lead_conversion` has been applied to Swayphics Web and is recorded in the production migration history. The matching repository file is `20261126181839_business_assessment_lead_conversion.sql`. It installs an admin-authorised, SECURITY DEFINER RPC with a fixed empty search path. The RPC has three explicit actions:

- `preview`: checks exact email, normalised phone and business-name matches and returns possible candidates without changing records.
- `link_existing`: links the assessment and enquiry to a selected matching lead without changing that lead's details, source, stage or contact history.
- `create_new`: creates a new lead only after explicit confirmation. The new lead uses source `Business Opportunity Finder`, status `new`, and the converting administrator as assignee. It does not set `last_contacted_at` or a follow-up date. The linked enquiry moves to its supported `converted` status; its `contacted_at` remains unchanged.

The matching and conversion controls remain on the unmerged frontend branch. Production currently contains zero business assessments, so there is no real respondent record available for a live conversion walkthrough. A transaction-scoped runtime test using synthetic assessment, enquiry and lead rows exercised matching, existing-lead linking, mandatory new-lead confirmation, new-lead creation, record preservation and the no-false-contact/no-follow-up safeguards; the transaction rolled back. Before frontend rollout, complete a positive live HTTP assessment submission and a signed-in browser walkthrough when a real respondent record is available.
