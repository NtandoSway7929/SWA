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
const outreachMigration = read("supabase/migrations/20261228152128_initial_outreach_consent_workflow.sql");
const consentStageMigration = read("supabase/migrations/20261228160407_mark_standard_lead_contacted_on_consent_request.sql");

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
  assert.match(consentUi, /emailConsentAction:\s*"initial_outreach"/);
  assert.match(consentUi, /email_consent_status/);
  assert.match(consentUi, /record_swayphics_lead_email_consent/);
  assert.match(consentUi, /Record response/);
  assert.match(consentUi, /Withdraw consent/);
  assert.match(consentUi, /awaiting response/i);
  assert.match(consentUi, /one initial business outreach message/i);
});

test("an Email click during the consent lookup is replayed for leads outside the consent cohort", () => {
  assert.match(consentUi, /const pendingEmailClicks = new Set\(\)/);
  assert.match(consentUi, /pendingEmailClicks\.add\(id\)/);
  assert.match(consentUi, /currentButton\.click\(\)/);
  assert.match(consentUi, /if \(!lead \|\| lead\.email_consent_required !== true\) return/);
});

test("consent annotation creates an entrypoint for every eligible lead and observes the stable workspace shell", () => {
  assert.match(consentUi, /function leadCardsRoot\(\)[\s\S]*?getElementById\("sway-workspace-main"\)[\s\S]*?getElementById\("sway-admin-workspace"\)/);
  assert.match(consentUi, /function ensureConsentEntryButtons\(root\)/);
  assert.match(consentUi, /\.sway-lead-card\[data-admin-table-id\]/);
  assert.match(consentUi, /button\.dataset\.leadEmailId = id/);
  assert.match(consentUi, /root\.querySelectorAll\("\[data-lead-email-id\]"\)/);
  assert.match(consentUi, /if \(emailButton\.textContent !== label\) emailButton.textContent = label;/);
  assert.match(consentUi, /document\.getElementById\("sway-admin-workspace"\) \|\| document\.body/);
  assert.match(consentUi, /observer\.observe\(observerTarget, \{ childList: true, subtree: true \}\)/);
  assert.doesNotMatch(consentUi, /observer\.observe\(document\.documentElement/);
  assert.doesNotMatch(consentUi, /Email unavailable/);
});

test("the branded email composer passes the consent action through to the send function", () => {
  assert.match(workspace, /email_consent_action:\s*thread\.email_consent_action/);
  assert.match(workspace, /campaignOptions\.emailConsentAction/);
  assert.match(workspace, /swayphicsRefreshLeadStageAfterConsent = async function/);
  assert.match(dashboard, /standard-lead-email-consent\.js\?v=20261228-initial-outreach-consent-3/);
});

test("the send-email Edge Function enforces consent on the server and records a successful permission request", () => {
  assert.match(sendEmail, /email_consent_action\?:\s*"permission_request"\s*\|\s*"initial_outreach"/);
  assert.match(sendEmail, /email_consent_required/);
  assert.match(sendEmail, /email_consent_status !== "granted"/);
  assert.match(sendEmail, /email_consent_channel !== "Email"/);
  assert.match(sendEmail, /email_consent_status !== "not_requested"/);
  assert.match(sendEmail, /email_consent_recorded/);
  assert.match(sendEmail, /record_swayphics_lead_email_request_sent/);
  assert.match(sendEmail, /one initial business outreach message/);
  assert.doesNotMatch(sendEmail, /from\("lead_email_consent_events"\)/);
  assert.match(sendEmail, /record_swayphics_lead_initial_outreach_email_sent/);
});

test("pressing Request consent starts a channel-neutral request, moves New leads to Contacted, and displays Awaiting consent", () => {
  assert.match(consentUi, /rpc\("begin_swayphics_lead_consent_request"/);
  assert.match(consentUi, /status === "sending" \|\| status === "requested"\) return "Awaiting consent"/);
  assert.match(consentUi, /status === "sending" && !channel/);
  assert.match(consentUi, /swayphicsRefreshLeadStageAfterConsent/);
  assert.doesNotMatch(consentUi, /Request or outreach in progress · do not retry/);
  assert.match(consentStageMigration, /create or replace function public\.begin_swayphics_lead_consent_request/);
  assert.match(consentStageMigration, /auth\.uid\(\) is null or not public\.is_swayphics_admin\(\)/);
  assert.match(consentStageMigration, /status = case[\s\S]*?then 'contacted'/);
  assert.match(consentStageMigration, /email_consent_status in \([\s\S]*?'sending', 'requested'/);
  assert.match(consentStageMigration, /revoke all on function public\.begin_swayphics_lead_consent_request\(uuid\) from public, anon/);
});

test("Email consent sending accepts the pre-started channel-neutral request and keeps the lead Contacted", () => {
  assert.match(sendEmail, /contact\.email_consent_status === "sending"[\s\S]*?!String\(contact\.email_consent_channel/);
  assert.match(sendEmail, /status: "contacted"/);
  assert.match(sendEmail, /\.is\("email_consent_channel", null\)/);
});

test("the consent request offers only available channels and supports WhatsApp-only leads", () => {
  assert.match(consentUi, /function whatsappUrl\(lead, message\)/);
  assert.match(consentUi, /const hasWhatsApp = Boolean\(whatsappUrl\(lead\)\)/);
  assert.match(consentUi, /if \(hasWhatsApp\)/);
  assert.match(consentUi, /Request via email/);
  assert.match(consentUi, /Request via WhatsApp/);
  assert.match(consentUi, /Request consent/);
  assert.match(consentUi, /if \(validEmail\(lead\.email\)\)/);
  assert.match(consentUi, /if \(emailOption\) emailOption\.remove\(\)/);
  assert.doesNotMatch(consentUi, /whatsapp_contact_permission_status/);
  assert.match(dashboard, /standard-lead-email-consent\.js\?v=20261228-initial-outreach-consent-3/);
  assert.doesNotMatch(dashboard, /standard-lead-whatsapp-consent\.js/);
});

test("the consent request is limited to one initial business-specific outreach message", () => {
  assert.match(consentUi, /one initial, personalised business outreach message/);
  assert.match(consentUi, /not a subscription/);
  assert.match(consentUi, /does not authorise ongoing marketing or follow-up messages/);
  assert.match(consentUi, /No response will be treated as no consent/);
  assert.match(consentUi, /I consent to receive one initial business outreach message/);
  assert.match(consentUi, /https:\/\/booking\.swayphics\.co\.za/);
  assert.match(consentUi, /reply must clearly confirm agreement to the one-time request/);
  assert.doesNotMatch(consentUi, /occasional business-to-business marketing emails/);
});

test("WhatsApp consent and the initial WhatsApp outreach use protected one-time state transitions", () => {
  assert.match(outreachMigration, /claim_swayphics_lead_whatsapp_consent_request/);
  assert.match(outreachMigration, /record_swayphics_lead_whatsapp_consent_request_sent/);
  assert.doesNotMatch(outreachMigration, /set search_path = ''\s+as \$(?!\$)/);
  assert.doesNotMatch(outreachMigration, /^\$;$/m);
  assert.match(outreachMigration, /record_swayphics_lead_initial_outreach_email_sent\([\s\S]*?\nend;\n\$\$;/);
  assert.match(outreachMigration, /claim_swayphics_lead_initial_outreach/);
  assert.match(outreachMigration, /record_swayphics_lead_initial_outreach_sent/);
  assert.match(outreachMigration, /record_swayphics_lead_initial_outreach_email_sent/);
  assert.match(outreachMigration, /cancel_swayphics_lead_initial_outreach/);
  assert.match(outreachMigration, /'outreach_sent'/);
  assert.match(outreachMigration, /'initial_outreach_sent'/);
  assert.match(consentUi, /claim_swayphics_lead_whatsapp_consent_request/);
  assert.match(consentUi, /record_swayphics_lead_initial_outreach_sent/);
});

test("a consent grant authorises only one initial outreach, never ongoing marketing", () => {
  assert.match(sendEmail, /emailConsentAction === "initial_outreach"/);
  assert.match(sendEmail, /record_swayphics_lead_initial_outreach_email_sent/);
  assert.match(outreachMigration, /email_consent_status = 'outreach_sent'/);
  assert.match(outreachMigration, /'initial_outreach_sent'/);
  assert.match(sendEmail, /initial_outreach_recorded/);
  assert.doesNotMatch(sendEmail, /emailConsentAction === "marketing"/);
  assert.match(outreachMigration, /Only consent that has been granted and not yet used can be withdrawn/);
  assert.match(outreachMigration, /clear affirmative response to the one-time request/);
  assert.doesNotMatch(outreachMigration, /set search_path = ''\\s+as \\$(?!\\$)/);
});
