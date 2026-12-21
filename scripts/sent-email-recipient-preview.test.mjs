import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sendEmailSource = readFileSync(
  new URL("../supabase/functions/send-email/index.ts", import.meta.url),
  "utf8",
);

test("sent email records retain the same branded HTML sent to Resend", () => {
  assert.ok(sendEmailSource.includes("const htmlBody = brandedEmailHtml("));
  assert.ok(sendEmailSource.includes("html: htmlBody,"));
  assert.ok(sendEmailSource.includes("html_body:\n            dashboardPreviewHtml,"));
  assert.ok(!sendEmailSource.includes("html_body:\n            null,"));
});

test("dashboard email previews embed the Swayphics logo and proposal media", () => {
  assert.ok(sendEmailSource.includes("async function emailImageDataUri(url: string)"));
  assert.ok(sendEmailSource.includes("async function buildDashboardEmailPreview("));
  assert.match(sendEmailSource, /source:\s*'src="cid:swayphics-logo"'/);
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

test("logo is embedded inline at an email-safe size and remains available in the dashboard preview", () => {
  assert.ok(sendEmailSource.includes('src="cid:swayphics-logo"'));
  assert.ok(sendEmailSource.includes('width="220" class="sway-email-logo"'));
  assert.ok(sendEmailSource.includes('content_id: "swayphics-logo"'));
  assert.ok(sendEmailSource.includes('filename: "swayphics-logo.png"'));
  assert.ok(sendEmailSource.includes("const emailAttachments = [logoAttachment, ...proposalAttachments]"));
  assert.ok(sendEmailSource.includes('url: "https://swayphics.co.za/swayphics-logo.png"'));
});

test("the homepage call-to-action is shown only for proposal emails", () => {
  assert.ok(sendEmailSource.includes("const ctaMarkup = isProposal"));
});
