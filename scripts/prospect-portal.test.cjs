"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const portal = read("client-portal/index.html");
const delivery = read("admin-dashboard/proposal-delivery.js");
const deliveryCss = read("admin-dashboard/proposal-delivery.css");
const migration = read("supabase/migrations/20270101183000_swayphics_prospect_portal_and_proposal_workspace.sql");
const onboardingMigration = read("supabase/migrations/20270101090000_swayphics_service_specific_client_onboarding.sql");

assert.match(portal, /isProspectPortal=params\.get\("mode"\)==="prospect"/);
assert.match(portal, /swayphics_prospect_portal_token/);
assert.match(portal, /get_swayphics_lead_portal/);
assert.match(portal, /get_swayphics_lead_onboarding/);
assert.match(portal, /save_swayphics_lead_onboarding/);
assert.match(portal, /respond_swayphics_lead_portal_proposal/);
assert.match(portal, /function renderProspect\(data,onboarding\)/);
assert.match(portal, /function prospectProposalMarkup\(data\)/);
assert.match(portal, /PROPOSAL REVISION/);
assert.match(portal, /prospect-response-form/);
assert.match(portal, /data-prospect-decision="accepted"/);
assert.match(portal, /data-prospect-decision="rejected"/);
assert.match(portal, /if\(isProspectPortal&&key==="assets"\)return false/);
assert.match(portal, /if\(!isProspectPortal\)loadAssets\(\)/);
assert.match(portal, /if\(o\.status==="submitted"&&isProspectPortal\)/);
assert.match(portal, /sessionStorage\.removeItem\(tokenStorageKey\)/);
assert.match(portal, /if\(isProspectPortal\)\{[\s\S]{0,1500}get_swayphics_lead_portal[\s\S]{0,1400}renderProspect\(data,onboarding\)/);

assert.match(delivery, /admin_issue_swayphics_lead_portal/);
assert.match(delivery, /function issueProspectPortal\(leadId, lead, button\)/);
assert.match(delivery, /function addProspectPortalAction\(card, leadId, lead\)/);
assert.match(delivery, /swayphics_lead_portal_onboarding\?select=lead_id,data,status,submitted_at,updated_at/);
assert.match(delivery, /function addProspectBriefAction\(card, leadId, lead\)/);
assert.match(delivery, /function openProspectBrief\(lead, record\)/);
assert.match(delivery, /View submitted brief/);
assert.match(delivery, /sway-prospect-brief-dialog/);
assert.match(deliveryCss, /\.sway-prospect-brief-dialog/);
assert.match(deliveryCss, /\.sway-prospect-brief-field/);

assert.match(delivery, /swayphics_lead_portal_tokens\?select=id,lead_id,active,expires_at,last_used_at,created_at/);
assert.match(delivery, /Workspace access active/);
assert.match(delivery, /Portal setup pending/);
assert.match(delivery, /leadPortalAccessTableAvailable/);
assert.match(delivery, /admin_revoke_swayphics_lead_portal/);
assert.match(delivery, /function revokeProspectPortal\(leadId, button\)/);
assert.match(delivery, /data-prospect-portal-action/);
assert.match(delivery, /client-portal\/\?mode=prospect&token=/);
assert.match(delivery, /functions\/v1\/send-email/);
assert.match(delivery, /email_consent_action = "marketing"/);
assert.match(delivery, /article\[data-ai-record\^="leads:"\]/);
assert.match(delivery, /request\("\/rest\/v1\/leads\?select=id,business_name,contact_name,email,service_interest,email_consent_required,email_consent_status,converted_client_id,status/);
assert.doesNotMatch(delivery, /localStorage\.setItem\([^,]*token/i, "prospect bearer tokens must not be stored in local storage.");

assert.match(migration, /create table if not exists public\.swayphics_lead_portal_tokens/);
assert.match(migration, /create table if not exists public\.swayphics_lead_portal_onboarding/);
assert.match(migration, /token_hash text not null unique/);
assert.match(migration, /extensions\.gen_random_bytes\(32\)/);
assert.match(migration, /extensions\.digest\(v_token, 'sha256'\)/);
assert.match(migration, /public\.is_swayphics_admin\(\)/);
assert.match(migration, /email_consent_required/);
assert.match(migration, /email_consent_status = 'granted'/);
assert.match(migration, /request_count >= 300/);
assert.match(migration, /public\.get_swayphics_lead_portal/);
assert.match(migration, /public\.save_swayphics_lead_onboarding/);
assert.match(migration, /public\.respond_swayphics_lead_portal_proposal/);
assert.match(migration, /public\.admin_revoke_swayphics_lead_portal/);
assert.match(migration, /grant execute on function public\.admin_revoke_swayphics_lead_portal\(uuid\)\s+to authenticated/);
assert.match(migration, /Make acceptance idempotent/);
assert.match(migration, /if found and v_existing\.status = 'submitted' then/);
assert.match(migration, /public\.lead_proposal_versions/);
assert.match(migration, /This quotation belongs to an older proposal revision/);
assert.match(migration, /create trigger trg_transfer_swayphics_lead_portal_onboarding/);
assert.match(migration, /insert into public\.client_onboarding/);
assert.match(migration, /set active = false\s+where lead_id = new\.id/);
assert.match(migration, /revoke all on table public\.swayphics_lead_portal_tokens\s+from public, anon, authenticated, service_role/);
assert.match(migration, /grant execute on function public\.get_swayphics_lead_portal\(text\)\s+to anon, authenticated/);
assert.match(migration, /grant execute on function public\.admin_issue_swayphics_lead_portal\(uuid\)\s+to authenticated/);

assert.match(onboardingMigration, /alter table public\.client_onboarding\s+add column if not exists service_context jsonb/);
assert.match(migration, /coalesce\(v_data->'service_context'/);
assert.doesNotMatch(migration, /insert into public\.clients/i, "prospect invitation must not create a client record.");

for (const [index, match] of Array.from(portal.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)).entries()) {
  if (match[1].trim() && !/application\/ld\+json/i.test(match[0])) {
    new vm.Script(match[1], { filename: "client-portal-inline-" + index + ".js" });
  }
}
new vm.Script(delivery, { filename: "proposal-delivery.js" });

console.log("Swayphics prospect portal and proposal workspace tests passed.");
