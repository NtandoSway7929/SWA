"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");
const portal = read("client-portal/index.html");
const documents = read("supabase/functions/client-portal-documents/index.ts");
const upload = read("supabase/functions/upload-client-onboarding-assets/index.ts");
const bankTransfer = read("supabase/functions/bank-transfer/index.ts");
const migration = read("supabase/migrations/20261219090000_client_portal_action_rate_limits.sql");
const workspace = read("admin-dashboard/admin-workspace.js");
const workflow = read(".github/workflows/validate-client-portal-documents.yml");
const migrationIntegration = read("scripts/client-portal-rate-limit-migration.integration.sql");

test("portal token is removed from the address bar after same-tab session storage", () => {
  assert.match(portal, /<meta name="referrer" content="no-referrer">/);
  assert.match(portal, /sessionStorage\.setItem\(tokenStorageKey,urlToken\)/);
  assert.match(portal, /const tokenStorageKey=isProspectPortal\?"swayphics_prospect_portal_token":"swayphics_portal_token"/);
  assert.match(portal, /params\.delete\("token"\)/);
  assert.match(portal, /window\.history\.replaceState\(window\.history\.state,"",cleanUrl(?:\.toString\(\))?\)/);
});

test("portal token is scrubbed from the URL even when sessionStorage is unavailable", () => {
  const start = portal.indexOf('const params=new URLSearchParams(window.location.search);');
  const end = portal.indexOf('let portalDocuments=[];', start);
  assert.ok(start >= 0 && end > start, "portal token bootstrap must be present");
  const bootstrap = portal.slice(start, end);
  assert.doesNotMatch(bootstrap, /portalTokenStored/);

  const windowRef = {
    location: {
      search: "?token=private-portal-token",
      href: "https://clients.swayphics.co.za/?token=private-portal-token"
    },
    history: {
      state: { existing: true },
      replaceState(_state, _title, url) {
        windowRef.location.href = String(url);
      }
    }
  };
  const context = {
    window: windowRef,
    URL,
    URLSearchParams,
    sessionStorage: {
      setItem() {
        throw new Error("Storage is unavailable.");
      },
      getItem() {
        return null;
      }
    }
  };

  vm.runInNewContext(bootstrap + "\nthis.capturedPortalToken = token;", context);
  assert.equal(context.capturedPortalToken, "private-portal-token");
  assert.equal(windowRef.location.href, "https://clients.swayphics.co.za/");
});

test("portal capability tokens can be bootstrapped from fragments without sending them in HTTP URLs", () => {
  const start = portal.indexOf('const params=new URLSearchParams(window.location.search);');
  const end = portal.indexOf('let portalDocuments=[];', start);
  const bootstrap = portal.slice(start, end);
  const windowRef = {
    location: {
      search: "",
      hash: "#token=private-fragment-token",
      href: "https://clients.swayphics.co.za/#token=private-fragment-token"
    },
    history: {
      state: null,
      replaceState(_state, _title, url) { windowRef.location.href = String(url); }
    }
  };
  const context = {
    window: windowRef,
    URL,
    URLSearchParams,
    sessionStorage: { setItem() { throw new Error("Storage is unavailable."); }, getItem() { return null; } }
  };
  vm.runInNewContext(bootstrap + "\nthis.capturedPortalToken = token;", context);
  assert.equal(context.capturedPortalToken, "private-fragment-token");
  assert.equal(windowRef.location.href, "https://clients.swayphics.co.za/");
});

test("document endpoint bounds JSON request size before parsing", () => {
  assert.match(documents, /class RequestBodyTooLargeError/);
  assert.match(documents, /readLimitedJsonBody\(req, 16 \* 1024\)/);
  assert.match(documents, /json\(\{ ok: false, error: "The request body is too large\." \}, 413\)/);
  assert.doesNotMatch(documents, /await req\.json\(\)/);
});

test("document list, signed URL and invoice PDF actions use atomic token-scoped rate limits", () => {
  assert.match(documents, /consume_client_portal_action_rate_limit/);
  assert.match(documents, /documents-list/);
  assert.match(documents, /document-url/);
  assert.match(documents, /invoice-pdf/);
  assert.match(documents, /},\s*429,\s*\{\s*"Retry-After"/);
  assert.match(documents, /Retry-After/);
});

test("document endpoint applies action limits before writing token activity", () => {
  const resolverStart = documents.indexOf("async function resolvePortalToken");
  const resolverEnd = documents.indexOf(String.fromCharCode(10) + "}", resolverStart);
  assert.ok(resolverStart >= 0 && resolverEnd > resolverStart, "portal token resolver must be present");
  assert.doesNotMatch(documents.slice(resolverStart, resolverEnd), /last_used_at/);

  const handler = documents.slice(documents.indexOf("async function handleRequest(req: Request)"));
  const limitIndex = handler.indexOf("consumePortalActionRateLimit(");
  const activityIndex = handler.indexOf("markPortalTokenUsed(admin, portalToken)");
  assert.ok(limitIndex >= 0 && activityIndex > limitIndex,
    "token activity must only be written after the action rate limit passes");
});

test("multipart upload body is bounded before formData parsing", () => {
  assert.match(portal, /Maximum 15 MB per file and 32 MB per upload batch/);
  assert.match(upload, /MAX_BATCH_BYTES = 32 \* 1024 \* 1024/);
  assert.match(upload, /MAX_REQUEST_BODY_BYTES = MAX_BATCH_BYTES \+ 256 \* 1024/);
  assert.match(upload, /readBoundedRequestBody\(req, MAX_REQUEST_BODY_BYTES\)/);
  assert.match(upload, /new Uint8Array\(formBody\)\.set\(requestBody\)/);
  assert.match(upload, /formHeaders\.delete\("content-length"\)/);
  assert.match(upload, /new Request\(req\.url, \{[\s\S]*?headers: formHeaders,[\s\S]*?body: formBody/);
  assert.match(upload, /json\(\{ ok: false, error: "The upload request exceeds the 32 MB batch limit\." \}, 413\)/);
});

test("upload endpoint rate-limits each valid portal token and verifies file signatures", () => {
  assert.match(upload, /consume_client_portal_action_rate_limit/);
  assert.match(upload, /p_action: "upload-assets"/);
  assert.match(upload, /p_limit: 3/);
  assert.match(upload, /hasAllowedFileSignature/);
  assert.doesNotMatch(portal, /image\/svg\+xml/);
  assert.match(upload, /image\/jpeg/);
  assert.match(upload, /application\/pdf/);
  assert.doesNotMatch(upload, /image\/svg\+xml/);
});

test("admin document uploads match the private bucket size and MIME allowlist", () => {
  assert.match(workspace, /15 \* 1024 \* 1024/);
  assert.match(workspace, /Files must be 15 MB or smaller/);
  assert.match(workspace, /const allowedTypes = new Set/);
  assert.doesNotMatch(workspace, /image\/svg\+xml/);
});

test("the shared private bucket and onboarding upload endpoint reject active SVG files", () => {
  assert.doesNotMatch(migration, /image\/svg\+xml/i);
  assert.doesNotMatch(upload, /image\/svg\+xml/i);
});

test("EFT bank-transfer JSON actions enforce a 16 KB body limit", () => {
  assert.match(bankTransfer, /readLimitedJsonBody\(req, 16 \* 1024\)/);
  assert.doesNotMatch(bankTransfer, /await req\.json\(\)/);
});

test("EFT proof uploads authenticate and rate-limit before multipart parsing", () => {
  assert.match(bankTransfer, /x-client-portal-token/);
  assert.match(bankTransfer, /p_action: "bank-transfer-proof"/);
  assert.match(bankTransfer, /p_limit: 3/);
  assert.doesNotMatch(bankTransfer, /form\.get\("token"\)/);

  const handler = bankTransfer.slice(bankTransfer.indexOf("export function createBankTransferHandler"));
  const tokenIndex = handler.indexOf('req.headers.get("x-client-portal-token")');
  const resolveIndex = handler.indexOf("await deps.resolvePortal(admin, token)");
  const limitIndex = handler.indexOf("consumeBankTransferProofRateLimit(");
  const activityIndex = handler.indexOf("markPortalTokenUsed(admin, portal)");
  const bodyIndex = handler.indexOf("readLimitedMultipart(req)");
  assert.ok(tokenIndex >= 0 && resolveIndex > tokenIndex);
  assert.ok(limitIndex > resolveIndex && activityIndex > limitIndex);
  assert.ok(bodyIndex > activityIndex,
    "EFT proof body must not be read until its portal token has passed the rate limit");
});

test("migration grants the atomic limiter only the required service_role privileges", () => {
  assert.match(migration, /create table if not exists public\.client_portal_action_rate_limits/i);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /revoke all on table public\.client_portal_action_rate_limits\s+from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, update, delete\s+on table public\.client_portal_action_rate_limits\s+to service_role/i);
  assert.match(migration, /on conflict \(token_hash, action, window_started_at\)/i);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /set search_path = ''/i);
  assert.doesNotMatch(migration, /security definer/i);
  assert.match(migration, /grant execute on function public\.consume_client_portal_action_rate_limit[\s\S]*to service_role/i);
  assert.match(migration, /file_size_limit = 15728640/i);
  assert.match(migration, /allowed_mime_types = array/i);
  assert.doesNotMatch(migration, /grant execute on function public\.consume_client_portal_action_rate_limit[\s\S]*to anon/i);
});

test("portal migration is exercised against disposable PostgreSQL in CI", () => {
  assert.match(workflow, /image: postgres:17/);
  assert.match(workflow, /psql "\$DATABASE_URL"[\s\S]*-f supabase\/migrations\/20261219090000_client_portal_action_rate_limits\.sql/);
  assert.match(workflow, /client-portal-rate-limit-migration\.integration\.sql/);
  assert.match(migrationIntegration, /has_table_privilege/);
  assert.match(migrationIntegration, /has_function_privilege/);
  assert.match(migrationIntegration, /Fourth rate-limit call should be rejected/);
});

test("portal security checks are executed in CI", () => {
  assert.match(workflow, /client-portal-security-hardening\.test\.cjs/);
  assert.match(workflow, /deno check --no-lock supabase\/functions\/upload-client-onboarding-assets\/index\.ts/);
  assert.match(workflow, /20261219090000_client_portal_action_rate_limits\.sql/);
});

test("onboarding uploads authenticate and rate-limit before buffering multipart bodies", () => {
  const handler = upload.slice(upload.indexOf("async function handleRequest(req: Request)"));
  assert.ok(handler.indexOf('req.headers.get("x-client-portal-token")') < handler.indexOf("await tokenClient(token)"));
  const limiterIndex = handler.indexOf("consume_client_portal_action_rate_limit");
  const activityIndex = handler.indexOf('update({ last_used_at: new Date().toISOString() })');
  const bodyIndex = handler.indexOf("readBoundedRequestBody(req, MAX_REQUEST_BODY_BYTES)");
  assert.ok(handler.indexOf("await tokenClient(token)") < limiterIndex);
  assert.ok(limiterIndex >= 0 && activityIndex > limiterIndex,
    "upload token activity must only be written after the token-based rate limit passes");
  assert.ok(activityIndex < bodyIndex,
    "upload token activity may be written only after throttling and before body parsing");
  assert.doesNotMatch(upload, /get_client_portal/,
    "upload authentication must not invoke the full client portal data RPC");
  assert.match(upload, /Access-Control-Allow-Headers/);
  const onboardingStart = portal.indexOf('const formData=new FormData();files.forEach(function(file){formData.append("files"');
  const onboardingEnd = portal.indexOf('const result=await response.json()', onboardingStart);
  assert.ok(onboardingStart >= 0 && onboardingEnd > onboardingStart);
  const onboardingUpload = portal.slice(onboardingStart, onboardingEnd);
  assert.doesNotMatch(onboardingUpload, /formData\.append\("token",\s*token\)/);
  assert.match(onboardingUpload, /x-client-portal-token/);
  assert.match(portal, /headers\["x-client-portal-token"\]=token/);
  assert.doesNotMatch(portal, /formData\.append\("token",token\)/);
});

test("authenticated portal navigation provides an explicit sign-out control", () => {
  assert.match(portal, /class="portal-signout" data-portal-sign-out/);
  assert.match(portal, /aria-label="Sign out of your Swayphics client portal"/);
  assert.match(portal, /document\.addEventListener\("click"/);
  assert.match(portal, /target\.closest\("\[data-portal-sign-out\]"/);
  assert.match(portal, /portal-signout:focus-visible/);
  assert.ok(portal.includes("@media(max-width:430px){.portal-nav{gap:8px}.portal-logo{width:100px}.portal-nav-right{gap:5px}"), "narrow-screen navigation spacing must keep sign-out visible");
  assert.match(portal, /let portalSessionGeneration=0;/);
  assert.match(portal, /const sessionGeneration=portalSessionGeneration,requestToken=token/);
  assert.match(portal, /sessionGeneration!==portalSessionGeneration\|\|requestToken!==token/);
});

test("signing out clears the tab token, cached documents and URL token", () => {
  const start = portal.indexOf("function renderPortalSignedOut(){");
  const end = portal.indexOf('document.addEventListener("click"', start);
  assert.ok(start >= 0 && end > start, "portal sign-out helpers must exist");
  const source = portal.slice(start, end);
  const context = {
    app: { className: "", innerHTML: "" },
    token: "synthetic-portal-token",
    tokenStorageKey: "swayphics_portal_token",
    portalDocuments: [{ id: "synthetic-document" }],
    portalSessionGeneration: 0,
    sessionStorage: {
      removed: null,
      removeItem(key) { this.removed = key; }
    },
    window: {
      location: { href: "https://clients.swayphics.co.za/?token=synthetic-portal-token" },
      history: {
        state: null,
        replaceState(_state, _title, url) { context.window.location.href = String(url); }
      }
    },
    URL
  };
  vm.runInNewContext(source + "\nthis.runSignOut=signOutPortal;", context);
  context.runSignOut();
  assert.equal(context.token, "");
  assert.equal(context.portalSessionGeneration, 1);
  assert.deepEqual(Array.from(context.portalDocuments), []);
  assert.equal(context.sessionStorage.removed, "swayphics_portal_token");
  assert.equal(context.window.location.href, "https://clients.swayphics.co.za/");
  assert.match(context.app.innerHTML, /You have signed out/);
  assert.match(context.app.innerHTML, /does not revoke your private portal link/);
  assert.equal(context.app.innerHTML.includes("style="), false, "signed-out content must not add inline styles to the CSP inventory");
});

test("prospect portal sign-out clears the separate prospect tab token", () => {
  const start = portal.indexOf("function renderPortalSignedOut(){");
  const end = portal.indexOf('document.addEventListener("click"', start);
  assert.ok(start >= 0 && end > start, "portal sign-out helpers must exist");
  const source = portal.slice(start, end);
  const context = {
    app: { className: "", innerHTML: "" },
    token: "synthetic-prospect-token",
    tokenStorageKey: "swayphics_prospect_portal_token",
    portalDocuments: [],
    portalSessionGeneration: 0,
    sessionStorage: { removed: null, removeItem(key) { this.removed = key; } },
    window: {
      location: { href: "https://swayphics.co.za/client-portal/?mode=prospect&token=synthetic-prospect-token" },
      history: { state: null, replaceState(_state, _title, url) { context.window.location.href = String(url); } }
    },
    URL
  };
  vm.runInNewContext(source + "\\nthis.runSignOut=signOutPortal;", context);
  context.runSignOut();
  assert.equal(context.token, "");
  assert.equal(context.sessionStorage.removed, "swayphics_prospect_portal_token");
  assert.equal(context.window.location.href, "https://swayphics.co.za/client-portal/?mode=prospect");
});
});

