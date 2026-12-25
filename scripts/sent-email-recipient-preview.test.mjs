import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sendEmailSource = readFileSync(
  new URL("../supabase/functions/send-email/index.ts", import.meta.url),
  "utf8",
);
const adminWorkspaceSource = readFileSync(
  new URL("../admin-dashboard/admin-workspace.js", import.meta.url),
  "utf8",
);
const proposalDeliverySource = readFileSync(
  new URL("../admin-dashboard/proposal-delivery.js", import.meta.url),
  "utf8",
);

test("sent email records retain the exact HTML layout sent to Resend", () => {
  assert.ok(sendEmailSource.includes('const htmlBody = emailMode === "personal"'));
  assert.ok(sendEmailSource.includes("html: htmlBody,"));
  assert.ok(sendEmailSource.includes("html_body:\n            dashboardPreviewHtml,"));
  assert.ok(!sendEmailSource.includes("html_body:\n            null,"));
});

test("personal correspondence uses lightweight HTML, a plain-text alternative and no image attachments", () => {
  assert.ok(sendEmailSource.includes("function personalEmailHtml("));
  assert.ok(sendEmailSource.includes("function personalEmailText("));
  assert.ok(sendEmailSource.includes("text: plainTextBody }"));
  assert.ok(sendEmailSource.includes('const emailAttachments = emailMode === "personal"'));
  assert.ok(sendEmailSource.includes("Swayphics · EMPOWERING THROUGH DESIGN"));
  assert.ok(sendEmailSource.includes("Kind Regards,\\nLesego Gumede\\nSwayphics"));
});

test("only verified client correspondence and existing replies can use the personal layout", () => {
  assert.match(adminWorkspaceSource, /email_mode:\s*emailMode\s*\|\|\s*undefined/);
  assert.match(adminWorkspaceSource, /const emailMode =\s*isReply\s*\|\|[\s\S]*?!isManualRecipient[\s\S]*?selectedTypeState === "client"[\s\S]*?proposalTypeState === "not-website-related"[\s\S]*?\? "personal"\s*:\s*"branded"/);
  assert.match(proposalDeliverySource, /email_mode:\s*"branded"/);
  assert.match(sendEmailSource, /!hasExistingThreadContext[\s\S]*?resolvedContactType === "client"[\s\S]*?hasVerifiedContactSelection/);
  assert.match(sendEmailSource, /emailMode === "personal" &&[\s\S]*?isConsentWorkflow/);
});

test("dashboard email previews embed the Swayphics logo and proposal media", () => {
  assert.ok(sendEmailSource.includes("async function emailImageDataUri(url: string)"));
  assert.ok(sendEmailSource.includes("async function buildDashboardEmailPreview("));
  assert.ok(sendEmailSource.includes("source: 'src=\"cid:' + SWAYPHICS_LOGO_CID + '\"'"));
  assert.ok(sendEmailSource.includes('src="cid:swayphics-improvement-website"'));
  assert.ok(sendEmailSource.includes('src="cid:swayphics-no-website"'));
  assert.ok(sendEmailSource.includes('return "data:" + contentType + ";base64," + btoa(binary);'));
});

test("preview-only image failures do not block sending the actual email", () => {
  assert.ok(sendEmailSource.includes("Keep sending even if a preview-only image cannot be embedded."));
  assert.ok(sendEmailSource.includes("console.warn(\"Unable to embed a Swayphics email preview image:\""));
});


test("sent emails use a visible subject heading and an automatic personalised greeting", () => {
  assert.ok(sendEmailSource.includes("const subjectHeading = cleanEmailHeader(subject, 150)"));
  assert.ok(sendEmailSource.includes("const displayTitle = isReply"));
  assert.ok(sendEmailSource.includes("const headingMarkup ="));
  assert.ok(sendEmailSource.includes("Prepared for <strong"));
  assert.ok(sendEmailSource.includes("Good day"));
  assert.ok(sendEmailSource.includes("const greetingMarkup = isReply || alreadyHasGreeting"));
  assert.ok(sendEmailSource.includes("Boolean(inReplyTo || referencesHeader || threadId)"));
});

test("official Swayphics logo is embedded inline and remains available in the dashboard preview", () => {
  assert.ok(sendEmailSource.includes('src="cid:${SWAYPHICS_LOGO_CID}"'));
  assert.ok(sendEmailSource.includes('alt="Swayphics"'));
  assert.ok(sendEmailSource.includes('width="280" class="sway-email-logo"'));
  assert.ok(sendEmailSource.includes('const SWAYPHICS_LOGO_CID = "swayphics-logo"'));
  assert.ok(sendEmailSource.includes('content_id: SWAYPHICS_LOGO_CID'));
  assert.ok(sendEmailSource.includes('filename: "swayphics-logo-320.webp"'));
  assert.ok(sendEmailSource.includes('content_type: "image/webp"'));
  assert.ok(sendEmailSource.includes('const emailAttachments = emailMode === "personal"\n      ? []\n      : [logoAttachment, ...proposalAttachments]'));
  assert.ok(sendEmailSource.includes("url: SWAYPHICS_LOGO_URL"));
  assert.ok(sendEmailSource.includes("https://swayphics.co.za/swayphics-logo-320.webp"));
  assert.ok(!sendEmailSource.includes("insights.swayphics.co.za"));
  assert.ok(!sendEmailSource.includes("swayphics-insights-logo"));
});

test("the homepage call-to-action is shown only for proposal emails", () => {
  assert.ok(sendEmailSource.includes("const ctaMarkup = isProposal"));
});
