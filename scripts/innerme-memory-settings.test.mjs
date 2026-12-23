import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildInnerMeMemoryInvokeOptions,
  buildInnerMeMemoryRequest,
  getInnerMeMemoryViewModel,
  INNERME_MEMORY_FUNCTION_REGION,
  normalizeInnerMeMemoryEntry,
  normalizeMemoryPagePath
} from "../innerme/memory/memory-settings.mjs";

test("memory state requests carry the versioned website memory-management context", () => {
  assert.deepEqual(buildInnerMeMemoryRequest("innerme_memory_state", {
    surface: "website",
    path: "/innerme/memory/?from=footer#settings"
  }), {
    action: "innerme_memory_state",
    context: {
      version: 1,
      surface: "website",
      task: "memory_management",
      page: { type: "other", path: "/innerme/memory/" },
      resource: null
    }
  });
});

test("member memory invoke options pin requests to the database region", () => {
  const body = buildInnerMeMemoryRequest("innerme_memory_state", {
    surface: "website",
    path: "/innerme/memory/"
  });
  const options = buildInnerMeMemoryInvokeOptions(body);

  assert.equal(INNERME_MEMORY_FUNCTION_REGION, "eu-west-1");
  assert.deepEqual(options, {
    body,
    headers: { "x-region": "eu-west-1" }
  });
  assert.throws(() => buildInnerMeMemoryInvokeOptions({ action: "public_chat" }), TypeError);
});

test("the member context can be reused by supported ecosystem surfaces", () => {
  for (const surface of ["website", "insights", "booking"]) {
    const request = buildInnerMeMemoryRequest("innerme_memory_state", {
      surface,
      path: "/account/memory"
    });
    assert.equal(request.context.surface, surface);
    assert.equal(request.context.task, "memory_management");
  }
});

test("revocation requests require an explicit confirmation flag", () => {
  const unconfirmed = buildInnerMeMemoryRequest("innerme_memory_revoke_and_delete", {
    surface: "website",
    path: "/innerme/memory/"
  });
  assert.equal(unconfirmed.explicit_user_confirmation, false);

  const confirmed = buildInnerMeMemoryRequest("innerme_memory_revoke_and_delete", {
    surface: "website",
    path: "/innerme/memory/",
    explicitUserConfirmation: true
  });
  assert.equal(confirmed.explicit_user_confirmation, true);
});

test("request builder rejects unsupported actions, admin surface and unsafe paths", () => {
  assert.throws(() => buildInnerMeMemoryRequest("public_chat"), TypeError);
  assert.throws(() => buildInnerMeMemoryRequest("innerme_memory_state", {
    surface: "admin",
    path: "/innerme/memory/"
  }), TypeError);
  assert.throws(() => normalizeMemoryPagePath("https://evil.example/path"), TypeError);
  assert.throws(() => normalizeMemoryPagePath("//evil.example/path"), TypeError);
  assert.throws(() => normalizeMemoryPagePath("/safe/" + String.fromCharCode(0) + "path"), TypeError);
  assert.throws(() => normalizeMemoryPagePath("/safe" + String.fromCharCode(92) + "path"), TypeError);
});

test("default view model remains session-only when no approved memory state exists", () => {
  assert.deepEqual(getInnerMeMemoryViewModel(null), {
    enabled: false,
    mode: "session_only",
    activeEntryCount: 0,
    consent: null,
    consentStatus: "none",
    canRevokeAndDelete: false
  });
});

test("view model enables revocation when consent or saved entries exist", () => {
  const model = getInnerMeMemoryViewModel({
    persistent_memory: { enabled: false, mode: "session_only" },
    consent: { status: "granted", expires_at: "2026-12-31T00:00:00.000Z" },
    active_entry_count: 2
  });
  assert.equal(model.enabled, false);
  assert.equal(model.canRevokeAndDelete, true);
  assert.equal(model.activeEntryCount, 2);
});

test("a revoked or expired consent record alone does not keep the delete action active", () => {
  const model = getInnerMeMemoryViewModel({
    persistent_memory: { enabled: false, mode: "session_only" },
    consent: { status: "revoked" },
    active_entry_count: 0
  });
  assert.equal(model.canRevokeAndDelete, false);
});

test("memory entries are normalised only from the structured backend fields", () => {
  assert.deepEqual(normalizeInnerMeMemoryEntry({
    entry_id: "entry-1",
    category: "response_preference",
    memory_key: "communication_style",
    memory_value: "concise",
    source_surface: "insights",
    created_at: "2026-12-17T20:00:00.000Z",
    expires_at: "2027-01-17T20:00:00.000Z"
  }), {
    id: "entry-1",
    category: "response_preference",
    categoryLabel: "Response preference",
    key: "communication_style",
    label: "Communication style",
    value: "concise",
    sourceSurface: "insights",
    createdAt: "2026-12-17T20:00:00.000Z",
    expiresAt: "2027-01-17T20:00:00.000Z"
  });
  assert.deepEqual(normalizeInnerMeMemoryEntry({
    entry_id: "entry-2",
    category: "business_context",
    memory_key: "business_industry",
    memory_value: "creative_media",
    source_surface: "website"
  }), {
    id: "entry-2",
    category: "business_context",
    categoryLabel: "Business context",
    key: "business_industry",
    label: "Business industry",
    value: "Creative and media",
    sourceSurface: "website",
    createdAt: null,
    expiresAt: null
  });
  assert.equal(normalizeInnerMeMemoryEntry({
    category: "conversation",
    memory_key: "transcript",
    memory_value: "raw conversation"
  }), null);
});


const memoryPageHtml = readFileSync(new URL("../innerme/memory/index.html", import.meta.url), "utf8");
const memoryPageCss = readFileSync(new URL("../innerme/memory/memory-settings.css", import.meta.url), "utf8");
const memoryPageScript = readFileSync(new URL("../innerme/memory/memory-settings.mjs", import.meta.url), "utf8");

function readCssVariable(name) {
  const match = memoryPageCss.match(new RegExp(`--${name}:\\s*(#[\\da-fA-F]{6})`));
  assert.ok(match, `Expected CSS variable --${name} to exist as a six-digit hex colour`);
  return match[1];
}

function channelLuminance(hex) {
  const channel = Number.parseInt(hex, 16) / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function relativeLuminance(hexColour) {
  const channels = hexColour.slice(1).match(/.{2}/g).map(channelLuminance);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(foreground, background) {
  const values = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("memory settings page provides keyboard skip navigation and named async regions", () => {
  assert.match(memoryPageHtml, /class="im-skip-link" href="#main-content"/);
  assert.match(memoryPageHtml, /<main[^>]*id="main-content"[^>]*tabindex="-1"/);
  assert.match(memoryPageHtml, /data-auth-root aria-busy="true"/);
  assert.match(memoryPageHtml, /<p class="im-visually-hidden" data-announcement role="status" aria-live="polite" aria-atomic="true"><\/p>/);
  assert.match(memoryPageHtml, /id="im-auth-title" tabindex="-1"/);
  assert.match(memoryPageHtml, /id="im-memory-content" data-memory-content role="region" aria-label="InnerMe memory settings" aria-busy="true" tabindex="-1"/);
  assert.match(memoryPageHtml, /role="status" aria-live="polite"/);
  assert.match(memoryPageHtml, /memory-settings\.css\?v=20261218-phase1-memory-ui-3/);
  assert.match(memoryPageHtml, /memory-settings\.mjs\?v=20261218-phase1-memory-ui-3/);
  assert.match(memoryPageCss, /\.im-skip-link:focus-visible\s*\{/);
  assert.match(memoryPageCss, /main:focus,/);
  assert.match(memoryPageCss, /\.im-visually-hidden\s*\{/);
  assert.match(memoryPageScript, /function announce\(message\)/);
  assert.match(memoryPageScript, /function setMemoryLoading\(message\)/);
  assert.match(memoryPageScript, /if \(isSessionTransition\) authTitle\.focus\(\)/);
  assert.match(memoryPageScript, /if \(isSessionTransition\) memoryContent\.focus\(\)/);
  assert.match(memoryPageScript, /memoryContent\.focus\(\)/);
  assert.match(memoryPageScript, /memoryContent\.setAttribute\("aria-busy", "false"\)/);
});

test("locked memory state never requests entry contents", () => {
  const stateRead = memoryPageScript.indexOf('const snapshot = await invokeMemoryAction("innerme_memory_state")');
  const enabledGuard = memoryPageScript.indexOf(
    "if (snapshot.persistent_memory && snapshot.persistent_memory.enabled === true)",
    stateRead
  );
  const entryRead = memoryPageScript.indexOf(
    'const readResult = await invokeMemoryAction("innerme_memory_read_entries")',
    enabledGuard
  );
  assert.ok(stateRead >= 0, "Expected the page to request memory status");
  assert.ok(enabledGuard > stateRead, "Expected entry loading to be gated by server-enabled state");
  assert.ok(entryRead > enabledGuard, "Expected entry content retrieval inside the enabled-state branch");
});

test("destructive memory action requires browser confirmation and an explicit gateway flag", () => {
  assert.match(memoryPageScript, /window\.confirm\("Delete all saved InnerMe memory and revoke consent for this account\?/);
  assert.match(memoryPageScript, /if \(!confirmed \|\| state\.busy\) return;/);
  assert.match(memoryPageScript, /explicit_user_confirmation: true/);
});

test("sign-out button is restored and failures are announced", () => {
  const start = memoryPageScript.indexOf('signOutButton.addEventListener("click"');
  const end = memoryPageScript.indexOf("\n  }", start);
  assert.ok(start >= 0, "Expected sign-out control handler");
  assert.ok(end > start, "Expected sign-out handler closure");
  const handler = memoryPageScript.slice(start, end);
  assert.match(handler, /catch/);
  assert.match(handler, /finally/);
  assert.match(handler, /signOutButton\.disabled = false/);
  assert.match(handler, /setFeedback\("We couldn't sign you out\. Please try again\.", true\)/);
});

test("every static aria-labelledby reference resolves to an element id", () => {
  const ids = new Set(
    [...memoryPageHtml.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]),
  );
  const labelledBy = [...memoryPageHtml.matchAll(/\baria-labelledby="([^"]+)"/g)];
  assert.ok(labelledBy.length > 0, "Expected named semantic sections");
  for (const reference of labelledBy) {
    for (const id of reference[1].split(/\s+/)) {
      assert.ok(ids.has(id), `aria-labelledby references missing id "${id}"`);
    }
  }
  assert.match(memoryPageHtml, /data-memory-panel aria-label="Signed-in InnerMe memory settings"/);
});

test("memory settings text and controls meet WCAG AA normal-text contrast", () => {
  const white = "#FFFFFF";
  const surface = readCssVariable("im-surface");
  const page = readCssVariable("im-page");
  const soft = readCssVariable("im-soft");
  const checks = [
    ["main text on page", readCssVariable("im-ink"), page],
    ["muted text on page", readCssVariable("im-muted"), page],
    ["muted text on white panels", readCssVariable("im-muted"), surface],
    ["muted text on soft panels", readCssVariable("im-muted"), soft],
    ["navigation links on white", readCssVariable("im-blue-dark"), surface],
    ["primary button labels", white, readCssVariable("im-blue")],
    ["danger button labels", white, readCssVariable("im-danger")],
    ["footer labels", white, "#102044"],
    ["input placeholder", "#64748B", surface],
    ["keyboard focus indicator", readCssVariable("im-focus"), surface]
  ];

  for (const [label, foreground, background] of checks) {
    const ratio = contrastRatio(foreground, background);
    assert.ok(ratio >= 4.5, `${label} contrast is ${ratio.toFixed(2)}:1; expected at least 4.5:1`);
  }
});
