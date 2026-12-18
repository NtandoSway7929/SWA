"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  buildInventory,
  findQuotedEventAttributes,
  scanHtml,
  walkHtmlFiles
} = require("./csp-source-inventory.cjs");

test("source scan recognises quoted HTML event attributes, not on-prefixed identifiers", () => {
  const source = [
    '<button onclick="window.location.reload()">Try again</button>',
    '<div onerror=\'report()\'></div>',
    'const onlineUnavailable = true;',
    'const onAnimationEnd = function () {};',
    'element.onclick = handler;',
    'element.addEventListener("click", handler);'
  ].join("\\n");

  const events = findQuotedEventAttributes(source);
  assert.deepEqual(events.map((item) => item.name), ["onclick", "onerror"]);
});

test("repository metadata templates are excluded from the production HTML inventory", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swayphics-csp-inventory-"));

  try {
    fs.mkdirSync(path.join(root, ".github", "templates"), { recursive: true });
    fs.writeFileSync(path.join(root, ".github", "templates", "article.html"), "<p>template</p>");
    fs.writeFileSync(path.join(root, "index.html"), "<main>public page</main>");

    assert.deepEqual(walkHtmlFiles(root), ["index.html"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("inline script inventory produces deterministic CSP SHA-256 hashes", () => {
  const html = '<script>window.example = true;</script>';
  const page = scanHtml("sample.html", html);
  assert.equal(page.scriptElementCount, 1);
  assert.equal(page.inlineScriptCount, 1);
  assert.equal(page.inlineScriptBytes, Buffer.byteLength("window.example = true;", "utf8"));
  assert.match(page.inlineScriptHashes[0], /^sha256-[A-Za-z0-9+/]+=*$/);
});

test("remote script inventory distinguishes scripts without SRI", () => {
  const html = [
    '<script src="https://cdn.example.test/library.js"></script>',
    '<script src="https://cdn.example.test/secured.js" integrity="sha384-abc" crossorigin="anonymous"></script>',
    '<link rel="preconnect" href="https://fonts.example.test">'
  ].join("");
  const page = scanHtml("sample.html", html);
  assert.deepEqual(page.externalScriptsMissingSri, [
    "https://cdn.example.test/library.js"
  ]);
  assert.deepEqual(page.externalScriptHosts, ["cdn.example.test"]);
  assert.deepEqual(page.remoteResourceHosts, ["cdn.example.test", "fonts.example.test"]);
});

test("inline style blocks are counted and produce deterministic CSP SHA-256 hashes", () => {
  const css = "body { color: red; }";
  const html = "<style>" + css + "</style>";
  const page = scanHtml("sample.html", html);
  const expected = "sha256-" + crypto.createHash("sha256").update(css, "utf8").digest("base64");

  assert.equal(page.inlineStyleBlockCount, 1);
  assert.equal(page.inlineStyleBytes, Buffer.byteLength(css, "utf8"));
  assert.deepEqual(page.inlineStyleHashes, [expected]);
});

test("inline style attributes are counted separately from inline style blocks", () => {
  const html = [
    '<div style="color: red"></div>',
    "<p style='display: none'></p>",
    "<style>body { margin: 0; }</style>"
  ].join("");
  const page = scanHtml("sample.html", html);

  assert.equal(page.inlineStyleBlockCount, 1);
  assert.equal(page.inlineStyleAttributeCount, 2);
});

test("quoted style attributes inside referenced same-origin JavaScript assets remain in the CSP inventory", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swayphics-csp-script-style-"));

  try {
    fs.writeFileSync(
      path.join(root, "index.html"),
      '<div style="color: red"></div><script src="/runtime.js?v=1"></script>'
    );
    fs.writeFileSync(
      path.join(root, "runtime.js"),
      'const cardMarkup = \'<article style="grid-area: 1 / 1;"></article>\';'
    );

    const page = scanHtml(
      "index.html",
      fs.readFileSync(path.join(root, "index.html"), "utf8"),
      root
    );

    assert.equal(page.inlineStyleAttributeCount, 2);
    assert.equal(page.externalScriptStyleAttributeCount, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("production portal legacy inline handler inventory remains bounded during remediation", () => {
  const root = path.resolve(__dirname, "..");
  const source = fs.readFileSync(path.join(root, "client-portal/index.html"), "utf8");
  const events = findQuotedEventAttributes(source);
  assert.ok(events.length <= 1, "the portal should have at most the single legacy retry handler");
  if (events.length === 1) assert.equal(events[0].name, "onclick");
});

test("a static inline event handler is counted while ordinary JS identifiers are ignored", () => {
  const page = scanHtml("sample.html", [
    '<script>const onlineUnavailable = true; const onAnimationEnd = null;</script>',
    '<button onclick="window.location.reload()">Try again</button>'
  ].join(""));
  assert.equal(page.inlineEventHandlerAttributes.length, 1);
  assert.equal(page.inlineEventHandlerAttributes[0].name, "onclick");
});

test("checked-in CSP hash manifest matches the current production HTML source tree", () => {
  const root = path.resolve(__dirname, "..");
  const manifestPath = path.join(root, "docs/security/p2-04-inline-csp-hash-manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const inventory = buildInventory(root);
  const materialPages = inventory.pages
    .filter((page) => page.inlineScriptCount > 0 || page.inlineStyleBlockCount > 0 || page.inlineStyleAttributeCount > 0)
    .map((page) => ({
      path: page.path,
      inlineScriptCount: page.inlineScriptCount,
      inlineScriptBytes: page.inlineScriptBytes,
      inlineScriptHashes: page.inlineScriptHashes,
      inlineStyleBlockCount: page.inlineStyleBlockCount,
      inlineStyleBytes: page.inlineStyleBytes,
      inlineStyleHashes: page.inlineStyleHashes,
      inlineStyleAttributeCount: page.inlineStyleAttributeCount,
      externalScriptStyleAttributeCount: page.externalScriptStyleAttributeCount,
      inlineEventHandlerCount: page.inlineEventHandlerAttributes.length
    }));

  const homepage = inventory.pages.find((page) => page.path === "index.html");
  const adminDashboard = inventory.pages.find((page) => page.path === "admin-dashboard/index.html");
  const bankReconciliation = inventory.pages.find((page) => page.path === "admin-dashboard/bank-reconciliation.html");

  assert.equal(homepage.externalScriptStyleAttributeCount, 4);
  assert.equal(adminDashboard.externalScriptStyleAttributeCount, 63);
  assert.equal(bankReconciliation.externalScriptStyleAttributeCount, 1);
  assert.equal(inventory.totalExternalScriptStyleAttributes, 68);
  assert.equal(inventory.totalInlineStyleAttributes, 123);
  assert.equal(inventory.pagesWithInlineStyleAttributes, 23);

  assert.equal(manifest.scope.repositoryHtmlFilesScanned, inventory.pageCount);
  assert.deepEqual(manifest.pages, materialPages);
  assert.equal(manifest.totals.pagesWithInlineMaterial, materialPages.length);
  assert.equal(manifest.totals.pagesWithInlineScripts, inventory.pages.filter((page) => page.inlineScriptCount > 0).length);
  assert.equal(manifest.totals.inlineScriptElements, materialPages.reduce((sum, page) => sum + page.inlineScriptCount, 0));
  assert.equal(manifest.totals.inlineScriptBytes, inventory.totalInlineScriptBytes);
  assert.equal(manifest.totals.inlineStyleBlocks, materialPages.reduce((sum, page) => sum + page.inlineStyleBlockCount, 0));
  assert.equal(manifest.totals.inlineStyleBytes, inventory.totalInlineStyleBytes);
  assert.equal(manifest.totals.inlineStyleAttributes, inventory.totalInlineStyleAttributes);
  assert.equal(manifest.totals.externalScriptStyleAttributes, inventory.totalExternalScriptStyleAttributes);
  assert.equal(manifest.totals.quotedInlineEventHandlers, inventory.pages.reduce((sum, page) => sum + page.inlineEventHandlerAttributes.length, 0));
});
