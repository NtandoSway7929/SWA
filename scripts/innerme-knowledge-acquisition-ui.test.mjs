import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("../admin-dashboard/innerme-knowledge-intelligence.js", import.meta.url),
  "utf8",
);

test("knowledge drafting remains hidden while the provider privacy gate is closed", () => {
  assert.match(
    source,
    /const KNOWLEDGE_DRAFTING_PROVIDER_ENABLED = false;/,
    "UI must remain fail-closed while provider privacy review is pending",
  );

  const start = source.indexOf("function renderAcquisitionQueue(items)");
  const end = source.indexOf("async function saveAcquisitionSource", start);
  assert(start >= 0 && end > start, "acquisition queue renderer must exist");
  const renderer = source.slice(start, end);

  assert.match(
    renderer,
    /KNOWLEDGE_DRAFTING_PROVIDER_ENABLED\s*\?/,
    "draft action must be conditional on the privacy gate",
  );
  assert.match(
    renderer,
    /KNOWLEDGE_DRAFTING_PAUSED_MESSAGE/,
    "verified sources must explain that drafting is paused",
  );
  const pausedBranchStart = renderer.indexOf(": '<p class=\"sway-ai-ki-good\">Source verified and saved.");
  const pausedBranchEnd = renderer.indexOf(";", pausedBranchStart);
  assert(pausedBranchStart >= 0 && pausedBranchEnd > pausedBranchStart, "closed-gate rendering branch must exist");
  const pausedBranch = renderer.slice(pausedBranchStart, pausedBranchEnd);
  assert.doesNotMatch(
    pausedBranch,
    /data-sway-ai-ki-acq-draft/,
    "closed-gate queue must not expose an active draft-generation button",
  );
});

test("saving a verified source does not call the disabled draft endpoint or leave the queue stale", () => {
  const start = source.indexOf("async function saveAcquisitionSource");
  const end = source.indexOf("async function generateAcquisitionDraft", start);
  assert(start >= 0 && end > start, "source-save handler must exist");
  const saveHandler = source.slice(start, end);

  const gate = saveHandler.indexOf("if(KNOWLEDGE_DRAFTING_PROVIDER_ENABLED)");
  const draftRequest = saveHandler.indexOf("action:\"generate_knowledge_draft\"");
  const queueReload = saveHandler.indexOf("const container=form.closest");
  assert(gate >= 0, "draft request must be inside the explicit privacy gate");
  assert(draftRequest > gate, "draft request must occur only after the closed-gate branch");
  assert(queueReload > gate, "queue refresh must run after source verification regardless of drafting availability");

  assert.match(
    saveHandler,
    /Source verified\.\s*"\s*\+\s*KNOWLEDGE_DRAFTING_PAUSED_MESSAGE/,
    "saved source must receive a success message explaining that drafting is paused",
  );
  assert.match(
    saveHandler,
    /container\.innerHTML=renderAcquisitionQueue\(items\)/,
    "the acquisition queue must refresh after source verification",
  );
});

test("manual draft handler fails closed before making a provider request", () => {
  const start = source.indexOf("async function generateAcquisitionDraft");
  const end = source.indexOf("async function verifyIndexAndPublish", start);
  assert(start >= 0 && end > start, "manual draft handler must exist");
  const handler = source.slice(start, end);
  const guard = handler.indexOf("if(!KNOWLEDGE_DRAFTING_PROVIDER_ENABLED)");
  const request = handler.indexOf("fetch(SUPABASE_URL+\"/functions/v1/swayphics-ai\"");
  assert(guard >= 0 && request > guard, "privacy gate must precede the provider endpoint request");
  assert.match(handler, /window\.alert\(KNOWLEDGE_DRAFTING_PAUSED_MESSAGE\)/);
});
