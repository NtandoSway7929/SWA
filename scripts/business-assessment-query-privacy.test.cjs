"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const worker = fs.readFileSync(
    path.join(root, "supabase/functions/inspect-business-assessment/index.ts"),
    "utf8"
);

const hardDisable = "const RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED = false;";
const gate = "if (!OPEN_SOURCE_PROVIDER_APPROVED) {";
const blockedResponse = "respondent_data_provider_processing_disabled";
const providerConstruction = "inspectionProvider = createInspectionProvider();";
const providerSearch = "provider.search(";
const providerFetch = "provider.fetch(";

assert.ok(worker.includes(hardDisable),
    "External processing of assessment data must remain hard-disabled");
assert.ok(worker.includes(blockedResponse),
    "The inspection endpoint must return an explicit disabled response");
assert.ok(worker.includes("Assessment details, respondent contact data and submitted URLs are not sent to external search or page-fetch providers."),
    "The disabled response must disclose the data boundary");

const gatePosition = worker.indexOf(gate);
const providerConstructionPosition = worker.indexOf(providerConstruction);
const providerSearchPosition = worker.indexOf(providerSearch);
const providerFetchPosition = worker.indexOf(providerFetch);

assert.ok(gatePosition >= 0, "The request handler must enforce the provider approval gate");
assert.ok(providerConstructionPosition > gatePosition,
    "The hard-disabled request path must return before constructing an external provider");
assert.ok(providerSearchPosition > worker.indexOf("async function discoverCandidates"),
    "Search calls must remain inside the worker path protected by the approval gate");
assert.ok(providerFetchPosition > worker.indexOf("async function discoverCandidates"),
    "Page-fetch calls must remain inside the worker path protected by the approval gate");
assert.ok(worker.indexOf("return jsonResponse({", gatePosition) < providerConstructionPosition,
    "The disabled request path must return before provider construction");

console.log("Business Opportunity Finder external-provider egress guard tests passed.");
