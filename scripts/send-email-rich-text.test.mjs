import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  looksLikeRichEmailHtml,
  richHtmlToPlainText,
  sanitizeEmailRichHtml,
} from "../supabase/functions/send-email/rich-text-helpers.mjs";

const sendEmailSource = await readFile(
  new URL("../supabase/functions/send-email/index.ts", import.meta.url),
  "utf8",
);

test("recognises formatted editor content while leaving ordinary text alone", () => {
  assert.equal(looksLikeRichEmailHtml("<p><strong>Hello</strong></p>"), true);
  assert.equal(looksLikeRichEmailHtml("Hello < customer"), false);
});

test("preserves approved formatting and removes executable or unsupported markup", () => {
  const safe = sanitizeEmailRichHtml(
    '<p style="font-family:Arial;font-size:18px;color:#123456" onclick="alert(1)">Hello <strong>there</strong><script>alert(2)</script></p>' +
    '<img src=x onerror="alert(3)"><iframe src="https://bad.example"></iframe>'
  );
  assert.match(safe, /<strong>there<\/strong>/);
  assert.match(safe, /font-size:18px/);
  assert.doesNotMatch(safe, /onclick|script|iframe|img|onerror/i);
});

test("normalises Word RGB colours and preserves checklist semantics", () => {
  const safe = sanitizeEmailRichHtml(
    '<ul class="sway-rich-checklist"><li><span class="sway-rich-task-box">☐</span> First task</li></ul>' +
    '<p style="color:rgb(1, 2, 3);background-color:rgb(255, 242, 168)">Highlighted</p>'
  );
  assert.match(safe, /class="sway-rich-checklist"/);
  assert.match(safe, /class="sway-rich-task-box"/);
  assert.match(safe, /color:#010203/);
  assert.match(safe, /background-color:#fff2a8/);
  assert.match(richHtmlToPlainText(safe), /☐ First task/);
});

test("rejects unsafe hyperlink protocols and retains safe HTTPS links", () => {
  const safe = sanitizeEmailRichHtml(
    '<p><a href="javascript:alert(1)">unsafe</a> <a href="https://example.com/path">safe</a></p>'
  );
  assert.doesNotMatch(safe, /javascript:/i);
  assert.match(safe, /href="https:\/\/example\.com\/path"/);
});

test("converts formatted email content into readable plain text for CRM history", () => {
  assert.equal(
    richHtmlToPlainText("<p>First <strong>point</strong></p><ul><li>One</li><li>Two</li></ul>"),
    "First point\n• One\n• Two"
  );
});

test("uses the official Swayphics logo in sent emails and dashboard previews", () => {
  assert.match(
    sendEmailSource,
    /const SWAYPHICS_LOGO_URL =\s*"https:\/\/swayphics\.co\.za\/swayphics-logo-320\.webp"/,
  );
  assert.match(sendEmailSource, /src="cid:\$\{SWAYPHICS_LOGO_CID\}"/);
  assert.match(sendEmailSource, /url: SWAYPHICS_LOGO_URL/);
  assert.match(sendEmailSource, /path: SWAYPHICS_LOGO_URL/);
  assert.match(sendEmailSource, /filename: "swayphics-logo-320\.webp"/);
  assert.match(sendEmailSource, /content_id: SWAYPHICS_LOGO_CID/);
  assert.match(sendEmailSource, /content_type: "image\/webp"/);
  assert.doesNotMatch(sendEmailSource, /insights\.swayphics\.co\.za|swayphics-insights-logo/);
});;

test("removes the decorative blue line from the top of outgoing emails", () => {
  assert.doesNotMatch(sendEmailSource, /height:5px;background:#0152F4/);
  assert.doesNotMatch(sendEmailSource, /border-bottom:1px solid #E7ECF4/);
  assert.match(sendEmailSource, /sway-email-content/);
});
