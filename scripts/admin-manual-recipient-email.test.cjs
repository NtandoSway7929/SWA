const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relative => fs.readFileSync(path.join(root, relative), "utf8");

const workspace = read("admin-dashboard/admin-workspace.js");
const workspaceCss = read("admin-dashboard/admin-workspace.css");
const sendEmail = read("supabase/functions/send-email/index.ts");
const dashboard = read("admin-dashboard/index.html");

test("the general email composer accepts a manually entered recipient address", () => {
  assert.match(workspace, /id="sway-email-recipient-email" type="email"/);
  assert.match(workspace, /autocomplete="email"/);
  assert.match(workspace, /function isValidRecipientAddress\(value\)/);
  assert.match(workspace, /String\(recipientEmailInput\?\.value \|\| ""\)\.trim\(\)/);
  assert.match(workspace, /const isManualRecipient =/);
  assert.match(workspace, /await invokeEmailFunction\(/);
});

test("manually entered addresses require an explicit POPIA-basis acknowledgement in the UI", () => {
  assert.match(workspace, /id="sway-email-manual-confirmation-checkbox"/);
  assert.match(workspace, /manualRecipientConfirmationCheckbox\?\.checked/);
  assert.match(workspace, /popia_direct_marketing_acknowledged:\s*thread\.popia_direct_marketing_acknowledged === true/);
  assert.match(workspace, /Confirm the POPIA direct-marketing basis/);
  assert.match(workspaceCss, /\.sway-email-manual-confirmation/);
  assert.match(workspaceCss, /\.sway-email-manual-confirmation\[hidden\]/);
});

test("the send endpoint accepts an address without requiring a saved lead or client", () => {
  assert.match(sendEmail, /popia_direct_marketing_acknowledged\?:\s*boolean/);
  assert.match(sendEmail, /const validRecipientEmail\s*=/);
  assert.match(sendEmail, /requestedRecipientEmail\.length <= 254/);
  assert.match(sendEmail, /\^\[\^\\s@<>\]\+@/);
  assert.match(sendEmail, /if \(!contactId && !requestedRecipientEmail\)/);
  assert.doesNotMatch(sendEmail, /!contactType\s*\|\|/);
  assert.match(sendEmail, /if \(!contact && requestedRecipientEmail\)/);
  assert.match(sendEmail, /requestedRecipientEmail/);
});

test("the backend requires a POPIA-basis acknowledgement for a new standalone recipient", () => {
  assert.match(sendEmail, /const hasVerifiedContactSelection =/);
  assert.match(sendEmail, /let hasExistingThreadContext = false/);
  assert.match(sendEmail, /\.eq\("thread_id", requestedThreadId\)/);
  assert.match(sendEmail, /\.eq\("message_id", requestedInReplyTo\)/);
  assert.match(sendEmail, /body\.popia_direct_marketing_acknowledged !== true/);
  assert.match(sendEmail, /Confirm the POPIA basis for this one-off message/);
});

test("existing admin authentication and Standard Lead consent enforcement remain server-side", () => {
  assert.match(sendEmail, /authSupabase\.auth\.getUser\(/);
  assert.match(sendEmail, /authSupabase\.rpc\(\s*"is_swayphics_admin"/);
  assert.match(sendEmail, /contact\.email_consent_required === true/);
  assert.match(sendEmail, /contact\.email_consent_status !== "granted"/);
  assert.match(sendEmail, //Initial-outreach consent actions require a verified consent-gated Standard Lead record//);
  assert.match(sendEmail, /Deno\.env\.get\("RESEND_API_KEY"\)/);
  assert.doesNotMatch(workspace, /RESEND_API_KEY|api\.resend\.com/);
});

test("the dashboard loads the updated recipient composer script", () => {
  assert.match(dashboard, /manual-recipient-email=20261221-1/);
});
