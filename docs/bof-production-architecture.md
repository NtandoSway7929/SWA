# Swayphics Business Opportunity Finder (BOF) — Production Architecture & Operations Guide

**Last updated:** 1 January 2027
**Repository:** `NtandoSway7929/SWA`
**Hosting:** GitHub Pages (`swayphics.co.za`) behind Cloudflare Primary DNS/Workers + Supabase (`sqifhribgsqfaxgtobsa`, `eu-west-1`)

---

## 1. Two connected BOF surfaces

1. **Public Guided Business Diagnostic (`https://swayphics.co.za/business-opportunity-finder/`)**
   - Files: `business-opportunity-finder/index.html`, `business-opportunity-finder.css`, `business-opportunity-finder.js`, `bof-discovery-core.js`.
   - Adaptive 5-step diagnostic working for businesses with or without a website.
   - Persists completed assessments to `POST https://swayphics.co.za/api/bof/assessments` (first-party Cloudflare Worker gateway `swayphics-bof-public-gateway` forwarding HMAC-signed requests to `submit-business-assessment` v13 on Supabase `sqifhribgsqfaxgtobsa`).
   - Generates an evidence-labelled 6-category report (`Customer acquisition`, `Conversion architecture`, `Operations and response`, `Brand and credibility`, `Retention and reputation`, `Competitive advantage`) mapped to live Swayphics Investment packages (`Starter` R3,499, `Launch` R9,499, `Growth` R15,499) and individual services.
   - Supports Print / Save as PDF, Copy summary, secure 30-day database-backed `#report_token=...` revisit links (`action: "lookup_report"`), and an optional post-report consultation request (`action: "request_contact"` -> `public.website_enquiries` with `source = 'Business Opportunity Finder'`).
   - Completely separate from `https://insights.swayphics.co.za/business-presence-check/`.

2. **Internal BOF Research Workbench (`https://admin.swayphics.co.za/admin-dashboard/business-assessments.html`)**
   - Files: `admin-dashboard/business-assessments.html`, `business-assessments.css`, `business-assessments.js`, `business-assessment-lead-history.js`.
   - Linked from the Admin Dashboard header (`Business Assessments`).
   - Supports proactive **New business research** (without requiring a website), an **append-only manual evidence ledger** (`observed`, `self_reported`, `inferred`, `not_checked`, `blocked`, `ambiguous`), structured intelligence dossiers, duplicate lead detection, controlled CRM lead promotion (`convert_business_assessment_to_lead`), and **Draft proposal from BOF** handoff into the existing Deliverables-driven Proposal Builder (`admin-dashboard/index.html#proposal-from-bof=<id>`).

---

## 2. Database schema and forward migration

Migration file: `supabase/migrations/20270102090000_bof_production_foundation_and_intelligence.sql` (forward-only and idempotent against production `sqifhribgsqfaxgtobsa`).

- `public.business_assessments`: Extended with `discovery_origin`, `qualification_status`, `qualification_notes`, `qualified_by`, `qualified_at`, `created_by_admin`, `public_presence_urls`, `inspection_consent_granted`, `inspection_consent_version`, `report_access_token_hash`, `report_access_expires_at`.
- `public.business_assessment_manual_evidence`: Append-only table (RLS permits authenticated active Swayphics admins `SELECT` and `INSERT` with `captured_by = auth.uid()`; no `UPDATE` or `DELETE`).
- `public.business_assessment_privacy_requests`: POPIA access/correction/withdrawal/deletion register.
- `public.take_business_assessment_rate_limit`: Hardened 8-day bucket retention and 7 scopes (`assessment_ip`, `contact_ip`, `contact_email`, `testimonial_ip`, `newsletter_ip`, `newsletter_email`, `report_lookup_ip`).
- `public.convert_business_assessment_to_lead`: Hardened 6-argument RPC with backward-compatible defaults, setting new leads to `source = 'Business Opportunity Finder'`, `status = 'new'`, `last_contacted_at = null`.
- `public.admin_create_internal_business_discovery` & `public.admin_update_business_assessment_qualification`: Admin-only `SECURITY DEFINER` RPCs (`set search_path = ''`).

---

## 3. Edge Function and Cloudflare Worker deployment runbook

Run these commands from an authenticated Swayphics **Primary** session (never against the separate CBBS Cloudflare or Supabase account):

```sh
# 1. Apply forward-only BOF migration to Swayphics Supabase (sqifhribgsqfaxgtobsa)
supabase link --project-ref sqifhribgsqfaxgtobsa
supabase db push

# 2. Deploy hardened submit-business-assessment Edge Function (pinned @supabase/supabase-js@2.120.1)
supabase functions deploy submit-business-assessment --project-ref sqifhribgsqfaxgtobsa --no-verify-jwt

# 3. Mandatory first-party Cloudflare Worker public gateway on Primary Swayphics account
# Once BOF_EDGE_GATEWAY_SECRET is configured on submit-business-assessment, direct un-signed
# calls to Supabase are rejected fail-closed with HTTP 403.
cd cloudflare/workers/bof-public-gateway
cp wrangler.toml.example wrangler.toml
npx wrangler secret put SUPABASE_BOF_FUNCTION_URL
npx wrangler secret put BOF_EDGE_GATEWAY_SECRET
npx wrangler deploy
```

---

## 4. Native (Docker-free) SearXNG + Crawl4AI research host activation

The native Linux research engine lives in `deploy/bof-discovery/native/` and supports both `amd64` and `arm64` Ubuntu 24.04 LTS hosts with zero Docker dependency and zero Oracle Cloud lock-in:

1. Provision an Ubuntu 24.04 LTS host (local Ubuntu/WSL2 for R0 on-demand runs, or a low-cost VM such as Hetzner CX32 / xneelo Cloud).
2. Run: `sudo BOF_VM_PUBLIC_IPV4=<public-ip-or-none> bash deploy/bof-discovery/native/install-native-host.sh`.
3. Configure Cloudflare Tunnel + Cloudflare Access Service Tokens per `deploy/bof-discovery/cloudflared-config.example.yml`.
4. Verify services and egress firewall: `sudo bash deploy/bof-discovery/native/health-check.sh` and `sudo bash deploy/bof-discovery/security-tests/run-crawler-egress-tests.sh`.
5. Only after all SSRF, DNS-rebinding, POPIA disclosure, and live synthetic `example.com` checks pass, enable `BOF_DISCOVERY_ENABLED="true"` on `cloudflare/workers/bof-discovery-gateway/`.
