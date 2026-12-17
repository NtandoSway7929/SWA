import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../supabase/functions/swayphics-ai/index.ts", import.meta.url),
  "utf8",
);

const handlerStart = source.indexOf('if (action === "propose_execution_actions")');
const handlerEnd = source.indexOf('if (action === "execute_innerme_action")', handlerStart);
assert(handlerStart >= 0 && handlerEnd > handlerStart, "controlled action proposal handler must exist");
const handler = source.slice(handlerStart, handlerEnd);

const promptStart = handler.indexOf("const prompt = [");
const promptEndMarker = '].join("\\n\\n");';
const promptEnd = handler.indexOf(promptEndMarker, promptStart);
assert(promptStart >= 0 && promptEnd > promptStart, "controlled action provider prompt must exist");
const prompt = handler.slice(promptStart, promptEnd + promptEndMarker.length);

test("controlled-action provider prompt uses only aliased provider projections", () => {
  assert.match(
    handler,
    /buildInnerMeSafeActionPlanningPayload\(\{\s*plan,\s*steps:\s*stepRows,\s*workspace,\s*knowledge:\s*innermeKnowledgeMatches,\s*\}\)/,
    "handler must build its provider projection through the allowlisted alias builder",
  );
  for (const field of [
    "providerActionPlanningPayload.plan",
    "providerActionPlanningPayload.steps",
    "providerActionPlanningPayload.workspace",
    "providerActionPlanningPayload.knowledge",
    "providerContacts",
  ]) {
    assert(prompt.includes(field), "provider prompt must use " + field);
  }
  for (const unsafe of [
    "JSON.stringify(contacts",
    "JSON.stringify(workspace",
    "JSON.stringify(plan)",
    "JSON.stringify(stepRows)",
    "actionPlanningRecordIdMap",
    "actionPlanningSourceRefToAlias",
    "recipient_email",
    "contact.email",
  ]) {
    assert(!prompt.includes(unsafe), "provider prompt must not contain " + unsafe);
  }
  assert.match(
    handler,
    /const providerContacts = contacts\.map[\s\S]*?actionPlanningSourceRefToAlias\[item\.type \+ ":" \+ item\.id\]/,
    "provider contact directory must substitute aliases for internal contact IDs",
  );
});

test("controlled-action model aliases are resolved to authoritative IDs before validation and persistence", () => {
  assert.match(
    handler,
    /const resolveActionPlanningRecordId = \(type: string, alias: string\) =>\s*actionPlanningRecordIdMap\[type \+ ":" \+ alias\] \|\| ""/,
    "server must own the alias-to-ID resolver",
  );
  for (const mapping of [
    'resolveActionPlanningRecordId("client", clientAlias)',
    'resolveActionPlanningRecordId("project", projectAlias)',
    'resolveActionPlanningRecordId("lead", leadAlias)',
  ]) {
    assert(handler.includes(mapping), "create_task alias must resolve through " + mapping);
  }
  assert.match(
    handler,
    /const contactAlias = String\(payload\?\.contact_id \|\| ""\)\.trim\(\);\s*const contactId = resolveActionPlanningRecordId\(contactType, contactAlias\);\s*const contact = contactId \? contactMap\.get\(contactType \+ ":" \+ contactId\) : null;/,
    "send_email must resolve the provider alias before loading the server-side contact",
  );
  assert.match(
    handler,
    /id: resolveActionPlanningRecordId\(type, alias\)/,
    "evidence aliases must resolve before database membership checks",
  );
  assert.match(
    handler,
    /recipient_email: String\(contact\.email \|\| ""\)\.trim\(\)\.toLowerCase\(\)/,
    "recipient email must come from the server-side contact record",
  );
});

test("alias minimisation does not weaken human approval or execution boundaries", () => {
  assert.match(handler, /requires_confirmation:\s*true/);
  assert.match(handler, /status:\s*"proposed"/);
  assert.match(handler, /approval_required:\s*true/);
  assert.match(handler, /execution_requires_explicit_confirmation:\s*true/);
  assert.match(handler, /from\("innerme_action_proposals"\)\s*\.insert\(proposal\)/);
});
