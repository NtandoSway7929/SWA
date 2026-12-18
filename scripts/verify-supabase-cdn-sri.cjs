"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SUPABASE_UMD_URL =
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js";
const TEST_ORIGINS = [
  "https://swayphics.co.za",
  "https://insights.swayphics.co.za",
  "https://admin.swayphics.co.za"
];
const EXPECTED_INTEGRITY =
  "sha384-V+KTTH5qFQ2FKXkwDJbJkd5KhuoOBeWMCGwL6IS/ahG129RyLqS6OGJVfo2DPCyJ";
const HTML_FILES = [
  "admin-dashboard/index.html",
  "insights/business-briefing/cash-flow-growth/index.html",
  "insights/google-business-profile-local-visibility/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html",
  "insights/website-checklist-for-small-business/index.html",
  "insights/why-branding-is-more-than-a-logo/index.html"
];

function verifyHtmlIntegrity(expectedIntegrity) {
  for (const relativePath of HTML_FILES) {
    const source = fs.readFileSync(path.resolve(__dirname, "..", relativePath), "utf8");
    const scripts = (source.match(/<script[^>]*>/gi) || [])
      .filter((tag) => tag.includes("supabase-js"));

    if (scripts.length !== 1) {
      throw new Error(`${relativePath}: expected exactly one Supabase browser SDK script`);
    }
    const tag = scripts[0];
    if (!tag.includes(`src="${SUPABASE_UMD_URL}"`)) {
      throw new Error(`${relativePath}: Supabase script URL differs from the verified asset`);
    }
    if (!tag.includes(`integrity="${expectedIntegrity}"`)) {
      throw new Error(`${relativePath}: Supabase SRI digest does not match the fetched bytes`);
    }
    if (!tag.includes('crossorigin="anonymous"')) {
      throw new Error(`${relativePath}: SRI script is missing crossorigin="anonymous"`);
    }
  }
}

async function main() {
  let referenceBytes;

  for (const origin of TEST_ORIGINS) {
    const response = await fetch(SUPABASE_UMD_URL, {
      cache: "no-store",
      redirect: "follow",
      headers: { Origin: origin }
    });

    if (!response.ok) {
      throw new Error(`Supabase UMD fetch failed for ${origin}: HTTP ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "";
    if (!/(?:javascript|ecmascript)/i.test(contentType)) {
      throw new Error(`Unexpected Supabase UMD content type: ${contentType || "(missing)"}`);
    }

    const allowOrigin = response.headers.get("access-control-allow-origin");
    if (allowOrigin !== "*" && allowOrigin !== origin) {
      throw new Error(
        `CDN CORS check failed for ${origin}: Access-Control-Allow-Origin=${allowOrigin || "(missing)"}`
      );
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error("Supabase UMD response was empty.");

    if (referenceBytes && !referenceBytes.equals(bytes)) {
      throw new Error("Supabase UMD bytes differed between origin checks.");
    }
    referenceBytes = bytes;

    const digest = createHash("sha384").update(bytes).digest("base64");
    const integrity = `sha384-${digest}`;
    if (integrity !== EXPECTED_INTEGRITY) {
      throw new Error("Fetched Supabase UMD bytes no longer match the committed SRI digest.");
    }

    console.log(JSON.stringify({
      url: response.url,
      requestedOrigin: origin,
      status: response.status,
      contentType,
      accessControlAllowOrigin: allowOrigin,
      bytes: bytes.length,
      integrity
    }));
  }

  verifyHtmlIntegrity(EXPECTED_INTEGRITY);
  console.log("Supabase CDN bytes, CORS headers and all six HTML SRI declarations verified.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
