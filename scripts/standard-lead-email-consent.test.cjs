const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");

const migration = read("supabase/migrations/20261127140000_standard_lead_email_consent.sql");
const consentUi = read("admin-dashboard/standard-lead-email-consent.js");
const workspace = read("admin-dashboard/admin-workspace.js");
const sendEmail = read("supabase/functions/send-email/index.ts");
const dashboard = read("admin-dashboard/index.html");
const whatsappConsentUi = read("admin-dashboard/standard-lead-whatsapp-consent.js");
const whatsappConsentMigration = read("supabase/migrations/20261228140823_standard_lead_whatsapp_consent.sql");

test("only the 30 audited Standard Lead records enter the consent-required cohort", () => {
  const update = migration.match(/update public\.leads[\s\S]*?where id in \(([\s\S]*?)\);/i);
  assert.ok(update, "migration must explicitly target audited lead IDs");
  const ids = update[1].match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) || [];
  assert.equal(ids.length, 30);
  assert.equal(new Set(ids.map(id => id.toLowerCase())).size, 30);
  assert.match(update[0], /email_consent_required\s*=\s*true/i);
  assert.match(update[0], /email_consent_status\s*=\s*'not_requested'/i);
});

test("consent evidence is auditable and cannot be directly edited through ordinary lead updates", () => {
  assert.match(migration, /create table if not exists public\.lead_email_consent_events/i);
  assert.match(migration, /create or replace function public\.record_swayphics_lead_email_consent/i);
  assert.match(migration, /create or replace function public\.record_swayphics_lead_email_request_sent/i);
  assert.match(migration, /grant execute on function public\.record_swayphics_lead_email_request_sent\(uuid, text, text, uuid\)\s+to service_role/i);
  assert.match(migration, /create or replace function public\.guard_lead_email_consent_fields/i);
  assert.match(migration, /do \$\$[\s\S]*?\$\$;\s+commit;/i);
  assert.match(migration, /Use the Swayphics email-consent workflow/i);
  assert.match(migration, /for select to authenticated[\s\S]*public\.is_swayphics_admin\(\)/i);
});

test("the Standard Leads UI requests consent once, blocks pending/declined leads, and supports response recording", () => {
  assert.match(consentUi, /emailConsentAction:\s*"permission_request"/);
  assert.match(consentUi, /emailConsentAction:\s*"marketing"/);
  assert.match(consentUi, /email_consent_status/);
  assert.match(consentUi, /record_swayphics_lead_email_consent/);
  assert.match(consentUi, /Record response/);
  assert.match(consentUi, /Withdraw consent/);
  assert.match(consentUi, /awaiting response/i);
  assert.match(consentUi, /email marketing/i);
});

test("an Email click during the consent lookup is replayed for leads outside the consent cohort", () => {
  assert.match(consentUi, /const pendingEmailClicks = new Set\(\)/);
  assert.match(consentUi, /pendingEmailClicks\.add\(id\)/);
  assert.match(consentUi, /currentButton\.click\(\)/);
  assert.match(consentUi, /if \(!lead \|\| lead\.email_consent_required !== true\) return/);
});

test("consent card annotation is idempotent and observes only the workspace", () => {
  assert.match(consentUi, /function leadCardsRoot\(\)[\s\S]*?getElementById\("sway-workspace-main"\)[\s\S]*?getElementById\("sway-admin-workspace"\)/);
  assert.match(consentUi, /cardsRoot\.querySelectorAll\("\[data-lead-email-id\]"\)/);
  assert.match(consentUi, /if \(emailButton\.textContent !== emailLabel\)\s*\{\s*emailButton\.textContent = emailLabel;/);
  assert.match(consentUi, /observer\.observe\(cardsRoot, \{ childList: true, subtree: true \}\)/);
  assert.doesNotMatch(consentUi, /observer\.observe\(document\.documentElement/);
});

test("the branded email composer passes the consent action through to the send function", () => {
  assert.match(workspace, /email_consent_action:\s*thread\.email_consent_action/);
  assert.match(workspace, /campaignOptions\.emailConsentAction/);
  assert.match(dashboard, /standard-lead-email-consent\.js\?v=20261228-channel-aware-consent-1/);
});

test("the send-email Edge Function enforces consent on the server and records a successful permission request", () => {
  assert.match(sendEmail, /email_consent_action\?:\s*"permission_request"\s*\|\s*"marketing"/);
  assert.match(sendEmail, /email_consent_required/);
  assert.match(sendEmail, /email_consent_status !== "granted"/);
  assert.match(sendEmail, /email_consent_channel !== "Email"/);
  assert.match(sendEmail, /email_consent_status !== "not_requested"/);
  assert.match(sendEmail, /email_consent_recorded/);
  assert.match(sendEmail, /record_swayphics_lead_email_request_sent/);
  assert.match(sendEmail, /one-time request for permission only/);
  assert.match(sendEmail, /consent to receive occasional business-to-business marketing emails/);
  assert.doesNotMatch(sendEmail, /from\("lead_email_consent_events"\)/);
});

test("WhatsApp contact permission is separate, evidence-backed, admin-only, and audited", () => {
  assert.match(whatsappConsentMigration, /whatsapp_contact_permission_status text not null default 'unknown'/);
  assert.match(whatsappConsentMigration, /create table if not exists public\.lead_whatsapp_contact_permission_events/i);
  assert.match(whatsappConsentMigration, /alter table public\.lead_whatsapp_contact_permission_events enable row level security/i);
  assert.match(whatsappConsentMigration, /record_swayphics_lead_whatsapp_contact_permission/);
  assert.match(whatsappConsentMigration, /p_source text/);
  assert.match(whatsappConsentMigration, /p_evidence text/);
  assert.match(whatsappConsentMigration, /Active Swayphics administrator access is required/);
  assert.match(whatsappConsentMigration, /Evidence must explicitly show permission to be contacted through WhatsApp/);
  assert.match(whatsappConsentMigration, /whatsapp_contact_permission_status <> 'granted'/);
  assert.match(whatsappConsentMigration, /claim_swayphics_lead_whatsapp_consent_request/);
  assert.match(whatsappConsentMigration, /email_consent_status <> 'not_requested'/);
  assert.match(whatsappConsentMigration, /record_swayphics_lead_whatsapp_consent_request_sent/);
  assert.match(whatsappConsentMigration, /'request_sent', 'WhatsApp'/);
  assert.match(whatsappConsentMigration, /cancel_swayphics_lead_whatsapp_consent_request/);
});

test("WhatsApp consent request uses the shared one-time cross-channel lock and manual sending", () => {
  assert.match(whatsappConsentUi, /whatsapp_contact_permission_status/);
  assert.match(whatsappConsentUi, /permission !== "granted"/);
  assert.match(whatsappConsentUi, /Request consent via WhatsApp/);
  assert.match(whatsappConsentUi, /sway-lead-whatsapp-link\\[hidden\\]\\{display:none!important\\}/);
  assert.match(whatsappConsentUi, /sway-lead-whatsapp-primary-action/);
  assert.match(whatsappConsentUi, /claim_swayphics_lead_whatsapp_consent_request/);
  assert.match(whatsappConsentUi, /record_swayphics_lead_whatsapp_consent_request_sent/);
  assert.match(whatsappConsentUi, /buildUrl\(lead\.phone, message\)/);
  assert.match(whatsappConsentUi, /Click OK only after you have actually sent the message/);
  assert.match(whatsappConsentUi, /The request remains locked as pending/);
  assert.match(whatsappConsentUi, /Withdraw WhatsApp contact permission/);
  assert.match(whatsappConsentUi, /Record WhatsApp contact refusal/);
  assert.match(whatsappConsentUi, /recordPermission\(lead, "decline"\)/);
  assert.match(dashboard, /standard-lead-whatsapp-consent\.js\?v=20261228-whatsapp-consent-1/);
});

test("a WhatsApp-only marketing grant never enables email marketing", () => {
  assert.match(whatsappConsentMigration, /v_channel = 'WhatsApp' and v_evidence !~\* '\\mwhatsapp\\M'/);
  assert.match(consentUi, /lead\.email_consent_channel !== "Email"/);
  assert.match(sendEmail, /email_consent_channel\?: string \| null/);
  assert.match(sendEmail, /email_consent_channel !== "Email"/);
  assert.match(sendEmail, /explicit Email marketing consent/);
});
