"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

(async () => {
    const root = path.resolve(__dirname, "..");
    const worker = fs.readFileSync(
        path.join(root, "supabase/functions/inspect-business-assessment/index.ts"),
        "utf8"
    );
    const searxngSettings = fs.readFileSync(
        path.join(root, "scripts/bof-open-source-provider-poc/searxng/settings.yml"),
        "utf8"
    );
    const { buildInspectionSearchQueries } = await import(
        "../supabase/functions/_shared/business-assessment-inspection-queries.mjs"
    );
    const { SEARCH_ENGINE_ALLOWLIST } = await import(
        "../supabase/functions/_shared/business-assessment-open-source-provider.mjs"
    );

    const queries = buildInspectionSearchQueries({
        businessName: "Synthetic Example Studio",
        location: "Example City",
        respondentEmail: "respondent-private@example.test",
        respondentPhone: "+27 82 000 0000",
        assessmentAnswers: {
            budget: "PRIVATE_BUDGET_MARKER",
            businessProblem: "PRIVATE_ANSWER_MARKER"
        },
        contactRequest: "PRIVATE_CONTACT_REQUEST_MARKER"
    });

    assert.deepEqual(queries, {
        website: "Synthetic Example Studio Example City official website",
        googleBusinessProfile: "Synthetic Example Studio Example City Google Maps business profile",
        socialProfile: "Synthetic Example Studio Example City official business social profile"
    });

    assert.match(searxngSettings, /use_default_settings:\s*\n\s+engines:\s*\n\s+keep_only:\s*\n\s+- duckduckgo/,
        "SearXNG must load only the provisional DuckDuckGo engine");
    assert.match(searxngSettings, /method:\s*POST/,
        "SearXNG must be configured for POST search requests");
    assert.match(searxngSettings, /url:\s*valkey:\/\/valkey:6379\/0/,
        "The SearXNG request limiter must use the private Valkey service");

    assert.deepEqual(SEARCH_ENGINE_ALLOWLIST, ["duckduckgo"],
        "Only the provisional approved external engine may receive BOF search terms");

    const serialisedQueries = JSON.stringify(queries);
    for (const privateMarker of [
        "respondent-private@example.test",
        "+27 82 000 0000",
        "PRIVATE_BUDGET_MARKER",
        "PRIVATE_ANSWER_MARKER",
        "PRIVATE_CONTACT_REQUEST_MARKER"
    ]) {
        assert.equal(serialisedQueries.includes(privateMarker), false,
            "Outbound search queries must not include respondent contact data or assessment answers");
    }

    assert.match(worker, /buildInspectionSearchQueries\(\{ businessName, location \}\)/,
        "The inspection worker must use the privacy-scoped query builder");
    assert.match(worker, /provider\.search\(\s*searchQueries\.website/);
    assert.match(worker, /provider\.search\(\s*searchQueries\.googleBusinessProfile/);
    assert.match(worker, /provider\.search\(\s*searchQueries\.socialProfile/);

    console.log("Business Opportunity Finder outbound search privacy tests passed.");
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
