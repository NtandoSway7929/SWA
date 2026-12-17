"use strict";

const { createHash } = require("node:crypto");

const SUPABASE_UMD_URL =
  "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.min.js";
const TEST_ORIGINS = [
  "https://swayphics.co.za",
  "https://insights.swayphics.co.za",
  "https://admin.swayphics.co.za"
];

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
    console.log(JSON.stringify({
      url: response.url,
      requestedOrigin: origin,
      status: response.status,
      contentType,
      accessControlAllowOrigin: allowOrigin,
      bytes: bytes.length,
      integrity: `sha384-${digest}`
    }));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
