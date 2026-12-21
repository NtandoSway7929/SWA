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
  assert.match(
    sendEmailSource,
    /source:\s*\'src="cid:\'\s*\+\s*INSIGHTS_LOGO_CID\s*\+\s*\'"\'/,
  );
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

test("Swayphics Insights logo is embedded inline and remains available in the dashboard preview", () => {
  assert.ok(sendEmailSource.includes('src="cid:${INSIGHTS_LOGO_CID}"'));
  assert.ok(sendEmailSource.includes('width="280" class="sway-email-logo"'));
  assert.ok(sendEmailSource.includes('const INSIGHTS_LOGO_CID = "swayphics-insights-logo"'));
  assert.ok(sendEmailSource.includes('content_id: INSIGHTS_LOGO_CID'));
  assert.ok(sendEmailSource.includes('filename: "swayphics-insights-logo.webp"'));
  assert.ok(sendEmailSource.includes('content_type: "image/webp"'));
  assert.ok(sendEmailSource.includes("const emailAttachments = [logoAttachment, ...proposalAttachments]"));
  assert.ok(sendEmailSource.includes("url: INSIGHTS_LOGO_URL"));
});

test("the homepage call-to-action is shown only for proposal emails", () => {
  assert.ok(sendEmailSource.includes("const ctaMarkup = isProposal"));
});
