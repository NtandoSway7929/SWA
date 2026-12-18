"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const EXCLUDED_DIRECTORIES = new Set([".git", ".github", "node_modules", ".agents", "tests"]);
const HTML_EXTENSIONS = new Set([".html", ".htm"]);
const INLINE_EVENT_NAMES = [
  "onabort", "onauxclick", "onbeforeinput", "onblur", "oncancel",
  "oncanplay", "oncanplaythrough", "onchange", "onclick", "onclose",
  "oncontextmenu", "oncopy", "oncuechange", "oncut", "ondblclick",
  "ondrag", "ondragend", "ondragenter", "ondragleave", "ondragover",
  "ondragstart", "ondrop", "ondurationchange", "onemptied", "onended",
  "onerror", "onfocus", "onformdata", "oninput", "oninvalid", "onkeydown",
  "onkeypress", "onkeyup", "onload", "onloadeddata", "onloadedmetadata",
  "onloadstart", "onmousedown", "onmouseenter", "onmouseleave",
  "onmousemove", "onmouseout", "onmouseover", "onmouseup", "onpaste",
  "onpause", "onplay", "onplaying", "onprogress", "onratechange",
  "onreset", "onresize", "onscroll", "onsecuritypolicyviolation",
  "onseeked", "onseeking", "onselect", "onshow", "onstalled", "onsubmit",
  "onsuspend", "ontimeupdate", "ontoggle", "onvolumechange", "onwaiting",
  "onwheel"
];

function walkHtmlFiles(directory = ROOT, relative = "") {
  const output = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && EXCLUDED_DIRECTORIES.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const rel = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) {
      output.push(...walkHtmlFiles(absolute, rel));
    } else if (entry.isFile() && HTML_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      output.push(rel);
    }
  }
  return output.sort();
}

function parseAttributes(raw) {
  const attributes = new Map();
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match;
  while ((match = pattern.exec(raw))) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    attributes.set(name, value);
  }
  return attributes;
}

function hostOf(value) {
  try {
    return new URL(value).host;
  } catch (_) {
    return "";
  }
}

function countQuotedStyleAttributes(source) {
  return [...source.matchAll(/\s+style\s*=\s*(?:"[^"]*"|'[^']*')/gi)].length;
}

function resolveLocalScriptPath(relativePath, sourceUrl, root = ROOT) {
  try {
    const origin = "https://swayphics.co.za";
    const pagePath = relativePath.replace(/\\/g, "/");
    const pageUrl = new URL(pagePath, origin + "/");
    const scriptUrl = new URL(sourceUrl, pageUrl);

    if (
      scriptUrl.protocol !== "https:" ||
      (scriptUrl.origin !== origin && scriptUrl.origin !== "https://www.swayphics.co.za")
    ) {
      return null;
    }

    if (!/\.(?:m?js)$/i.test(scriptUrl.pathname)) return null;

    const decodedPath = decodeURIComponent(scriptUrl.pathname);
    const absolutePath = path.resolve(root, "." + decodedPath);
    const relativeToRoot = path.relative(path.resolve(root), absolutePath);

    if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) return null;
    if (!fs.existsSync(absolutePath) || !fs.statSync(absolutePath).isFile()) return null;

    return absolutePath;
  } catch (_) {
    return null;
  }
}

function findQuotedEventAttributes(source) {
  const names = INLINE_EVENT_NAMES.join("|");
  const pattern = new RegExp(
    "\\s+(" + names + ")\\s*=\\s*(?:\"[^\"]*\"|'[^']*')",
    "gi"
  );
  return [...source.matchAll(pattern)].map((match) => ({
    name: match[1].toLowerCase(),
    offset: match.index
  }));
}

function scanHtml(relativePath, source, root = ROOT) {
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const scripts = [];
  const externalScriptUrls = [];
  const missingSri = [];
  const localScriptPaths = new Set();
  let inlineScriptBytes = 0;

  for (const match of source.matchAll(scriptPattern)) {
    const attributes = parseAttributes(match[1]);
    const body = match[2] || "";
    const src = attributes.get("src") || "";
    if (src) {
      scripts.push({ src, integrity: attributes.has("integrity") });
      const localScriptPath = resolveLocalScriptPath(relativePath, src, root);
      if (localScriptPath) localScriptPaths.add(localScriptPath);

      if (/^https?:\/\//i.test(src)) {
        externalScriptUrls.push(src);
        if (!attributes.has("integrity")) missingSri.push(src);
      }
    } else if (body.trim() && !/application\/ld\+json/i.test(match[1])) {
      const hash = crypto.createHash("sha256").update(body, "utf8").digest("base64");
      const bytes = Buffer.byteLength(body, "utf8");
      inlineScriptBytes += bytes;
      scripts.push({ inline: true, bytes, sha256: "sha256-" + hash });
    }
  }

  const stylePattern = /<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi;
  const inlineStyles = [];
  let inlineStyleBytes = 0;

  for (const match of source.matchAll(stylePattern)) {
    const body = match[2] || "";
    if (!body.trim()) continue;

    const hash = crypto.createHash("sha256").update(body, "utf8").digest("base64");
    const bytes = Buffer.byteLength(body, "utf8");
    inlineStyleBytes += bytes;
    inlineStyles.push({ bytes, sha256: "sha256-" + hash });
  }

  const externalScriptStyleAttributeCount = [...localScriptPaths].reduce(
    (total, scriptPath) =>
      total + countQuotedStyleAttributes(fs.readFileSync(scriptPath, "utf8")),
    0
  );

  const resourceUrls = [];
  const resourceTagPattern = /<(?:script|link|img|iframe|source|video|audio)\b([^>]*)>/gi;
  for (const match of source.matchAll(resourceTagPattern)) {
    const attributes = parseAttributes(match[1]);
    const candidate = attributes.get("src") || attributes.get("href") || "";
    if (/^https?:\/\//i.test(candidate)) resourceUrls.push(candidate);
  }

  const dynamicScriptUrls = [];
  const dynamicImportPattern = /\bimport\s*\(\s*["'](https?:\/\/[^"']+)["']\s*\)/g;
  const scriptAssignmentPattern = /\b(?:script|s)\.src\s*=\s*["'](https?:\/\/[^"']+)["']/g;
  for (const match of source.matchAll(dynamicImportPattern)) dynamicScriptUrls.push(match[1]);
  for (const match of source.matchAll(scriptAssignmentPattern)) dynamicScriptUrls.push(match[1]);

  return {
    path: relativePath,
    scriptElementCount: scripts.length,
    inlineScriptCount: scripts.filter((item) => item.inline).length,
    inlineScriptBytes,
    inlineScriptHashes: scripts.filter((item) => item.sha256).map((item) => item.sha256),
    externalScriptUrls,
    externalScriptHosts: [...new Set(externalScriptUrls.map(hostOf).filter(Boolean))].sort(),
    externalScriptsMissingSri: [...new Set(missingSri)].sort(),
    dynamicScriptUrls: [...new Set(dynamicScriptUrls)].sort(),
    remoteResourceHosts: [...new Set(resourceUrls.map(hostOf).filter(Boolean))].sort(),
    inlineEventHandlerAttributes: findQuotedEventAttributes(source),
    inlineStyleBlockCount: inlineStyles.length,
    inlineStyleBytes,
    inlineStyleHashes: inlineStyles.map((item) => item.sha256),
    inlineStyleAttributeCount: countQuotedStyleAttributes(source) + externalScriptStyleAttributeCount,
    externalScriptStyleAttributeCount
  };
}

function buildInventory(root = ROOT) {
  const files = walkHtmlFiles(root);
  const pages = files.map((relative) =>
    scanHtml(relative, fs.readFileSync(path.join(root, relative), "utf8"), root)
  );
  return {
    generatedAt: new Date().toISOString(),
    scope: "production HTML files; source-level inventory only, not a runtime network trace",
    pageCount: pages.length,
    pagesWithInlineScripts: pages.filter((page) => page.inlineScriptCount > 0).length,
    pagesWithInlineEventHandlers: pages.filter((page) => page.inlineEventHandlerAttributes.length > 0).length,
    totalInlineScriptBytes: pages.reduce((sum, page) => sum + page.inlineScriptBytes, 0),
    pagesWithInlineStyleBlocks: pages.filter((page) => page.inlineStyleBlockCount > 0).length,
    pagesWithInlineStyleAttributes: pages.filter((page) => page.inlineStyleAttributeCount > 0).length,
    totalInlineStyleBytes: pages.reduce((sum, page) => sum + page.inlineStyleBytes, 0),
    totalInlineStyleAttributes: pages.reduce((sum, page) => sum + page.inlineStyleAttributeCount, 0),
    totalExternalScriptStyleAttributes: pages.reduce((sum, page) => sum + page.externalScriptStyleAttributeCount, 0),
    inlineStyleHashes: [...new Set(pages.flatMap((page) => page.inlineStyleHashes))].sort(),
    externalScriptHosts: [...new Set(pages.flatMap((page) => page.externalScriptHosts))].sort(),
    externalScriptsMissingSri: [...new Set(pages.flatMap((page) => page.externalScriptsMissingSri))].sort(),
    pages
  };
}

if (require.main === module) {
  const inventory = buildInventory();
  const json = JSON.stringify(inventory, null, 2);
  if (process.argv.includes("--json")) {
    process.stdout.write(json + "\n");
  } else {
    process.stdout.write(
      "Scanned " + inventory.pageCount + " production HTML pages.\n" +
      "Pages with inline scripts: " + inventory.pagesWithInlineScripts + "\n" +
      "Pages with inline event handlers: " + inventory.pagesWithInlineEventHandlers + "\n" +
      "Total inline script bytes: " + inventory.totalInlineScriptBytes + "\n" +
      "Pages with inline style blocks: " + inventory.pagesWithInlineStyleBlocks + "\n" +
      "Total inline style bytes: " + inventory.totalInlineStyleBytes + "\n" +
      "Pages with inline style attributes: " + inventory.pagesWithInlineStyleAttributes + "\n" +
      "Total inline style attributes: " + inventory.totalInlineStyleAttributes + "\n" +
      "External-script-generated style attributes: " + inventory.totalExternalScriptStyleAttributes + "\n" +
      "Unique inline style hashes: " + inventory.inlineStyleHashes.length + "\n" +
      "External script hosts: " + inventory.externalScriptHosts.join(", ") + "\n" +
      "External scripts missing SRI: " + inventory.externalScriptsMissingSri.length + "\n" +
      (inventory.externalScriptsMissingSri.length
        ? "  - " + inventory.externalScriptsMissingSri.join("\n  - ") + "\n"
        : "") +
      "Pages with inline event handlers:\n" +
      (inventory.pages.filter((page) => page.inlineEventHandlerAttributes.length > 0)
        .map((page) => "  - " + page.path + ": " +
          page.inlineEventHandlerAttributes.map((item) => item.name).join(", "))
        .join("\n") || "  - none") + "\n" +
      "Inline CSP details by page:\n" +
      inventory.pages
        .filter((page) => page.inlineScriptCount > 0 || page.inlineStyleBlockCount > 0 || page.inlineStyleAttributeCount > 0)
        .map((page) => [
          "  - " + page.path,
          "scripts=" + page.inlineScriptCount + " (" + page.inlineScriptBytes + " bytes)",
          "styles=" + page.inlineStyleBlockCount + " (" + page.inlineStyleBytes + " bytes)",
          "styleAttributes=" + page.inlineStyleAttributeCount,
          "eventHandlers=" + page.inlineEventHandlerAttributes.length,
          "scriptHashes=" + (page.inlineScriptHashes.join(" ") || "none"),
          "styleHashes=" + (page.inlineStyleHashes.join(" ") || "none")
        ].join("; "))
        .join("\n") + "\n"
    );
  }
}

module.exports = { buildInventory, findQuotedEventAttributes, scanHtml, walkHtmlFiles };
