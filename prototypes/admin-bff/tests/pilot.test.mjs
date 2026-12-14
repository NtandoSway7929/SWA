import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";

const client = await readFile(new URL("../pilot.js", import.meta.url), "utf8");
const page = await readFile(new URL("../pilot.html", import.meta.url), "utf8");

test("isolated BOF pilot uses only the same-origin BFF session and BOF routes", () => {
  assert.match(client, /credentials:\s*"same-origin"/);
  assert.match(client, /cache:\s*"no-store"/);
  assert.match(client, /\/api\/admin\/session\/login/);
  assert.match(client, /\/api\/admin\/session/);
  assert.match(client, /\/api\/admin\/session\/logout/);
  assert.match(client, /\/api\/admin\/bof\/assessments/);
  assert.match(client, /\/linked-enquiry/);
  assert.match(client, /\/evidence/);
  assert.match(client, /\/privacy-requests/);
  assert.match(client, /retentionEvents/);
  assert.match(client, /Privacy audit events/);
  assert.match(client, /Record privacy request/);
  assert.match(client, /manualEvidenceWorkflow/);
  assert.match(client, /inspection_consent_version/);
  assert.match(client, /evidence-withdrawals/);
  assert.match(client, /Save manual evidence/);
  assert.match(client, /A verified consent withdrawal is recorded/);
  assert.match(client, /evidenceHistoryWorkflow/);
  assert.match(client, /evidence-retention-hold/);
  assert.match(client, /Set retention hold/);
  assert.match(client, /Release retention hold/);
  assert.match(client, /basisEntries.length > 10/);
  assert.match(client, /conversionWorkflow/);
  assert.match(client, /action: "preview"/);
  assert.match(client, /action: "link_existing"/);
  assert.match(client, /action: "create_new"/);
  assert.match(client, /confirmedMatchIds: reviewedIds/);
  assert.match(client, /confirmCreateNew: true/);
  assert.match(client, /Record identity verification/);
  assert.match(client, /Update request status/);
  assert.match(client, /method: "PATCH"/);
  assert.match(client, /reason\.minLength = 20/);
  assert.doesNotMatch(client, /localStorage|sessionStorage|SUPABASE_URL|SUPABASE_PUBLISHABLE_KEY|Bearer\s+/i);
  assert.match(client, /will not fall back to browser-stored tokens/i);
  assert.match(page, /noindex,nofollow,noarchive/);
  assert.match(page, /pilot\.js/);
});

test("assessment content is inserted as text, not interpreted as markup", () => {
  assert.match(client, /textContent\s*=/);
  assert.match(client, /JSON\.stringify\(value, null, 2\)/);
  assert.doesNotMatch(client, /innerHTML|insertAdjacentHTML/);
});
