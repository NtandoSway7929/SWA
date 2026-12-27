const assert = require("node:assert/strict");
const fs = require("node:fs");
const source = fs.readFileSync("admin-dashboard/admin-workspace.js", "utf8");
const styles = fs.readFileSync("admin-dashboard/admin-workspace.css", "utf8");

const start = source.indexOf("function openClientOnboarding(clientId)");
assert.notEqual(start, -1, "Client onboarding modal must remain available.");
const end = source.indexOf("\n    function clientHealth(", start);
assert.notEqual(end, -1, "Client onboarding modal boundary must remain detectable.");
const modal = source.slice(start, end);

for (const format of ["pdf", "word", "excel"]) {
  assert.ok(modal.includes('exportButton("' + format + '"'), format + " export action must be available.");
}
assert.ok(modal.includes('data-export-onboarding'), "Export controls must use a delegated, explicit action.");
assert.ok(modal.includes('Object.keys(row)'), "Exports must include the complete saved onboarding record, not only the summary fields.");
assert.ok(modal.includes('state.clientOnboardingAssets.filter'), "Exports must include the client's uploaded asset records.");
assert.ok(modal.includes('expiresIn: 600'), "Attachment links must be short-lived.");
assert.ok(modal.includes("createDocx") && modal.includes(".docx"), "Native Word DOCX export must be generated.");
assert.ok(modal.includes("createXlsx") && modal.includes(".xlsx"), "Native Excel XLSX export must be generated.");
assert.ok(modal.includes('printWindow.print()'), "PDF export must use the browser's print-to-PDF workflow.");
assert.ok(modal.includes('!row ?') && modal.includes('No onboarding submission exists yet'), "Exports must be unavailable when no onboarding record exists.");
assert.ok(styles.includes(".sway-onboarding-export-actions"), "Export controls must have responsive styling.");
assert.ok(modal.includes('Confidential client information'), "Exports must carry a confidentiality notice.");
assert.ok(modal.includes('logActivity("client.onboarding.export." + format, "clients", clientId)'), "Each completed export action must be recorded in the admin activity log.");

const bulkStart = source.indexOf("async function exportSelectedClientOnboarding(button)");
assert.notEqual(bulkStart, -1, "Bulk onboarding export handler must exist.");
const bulkEnd = source.indexOf("function renderClients()", bulkStart);
assert.notEqual(bulkEnd, -1, "Bulk onboarding export handler boundary must be detectable.");
const bulk = source.slice(bulkStart, bulkEnd);
assert.ok(bulk.includes("[data-client-onboarding-select]:checked"), "Bulk export must include only explicitly selected clients.");
assert.ok(bulk.includes("state.clientOnboarding.find"), "Bulk export must read saved onboarding submissions.");
assert.ok(bulk.includes("state.clientOnboardingAssets.filter"), "Bulk export must include uploaded asset records.");
assert.ok(bulk.includes("expiresIn: 600"), "Bulk export attachment links must be short-lived.");
assert.ok(bulk.includes('logActivity("client.onboarding.export.bulk-excel", "clients", entry.id)'), "Bulk export must record each exported client in the activity log.");
assert.ok(bulk.includes("swayphics-client-onboarding-bulk-export.xlsx") && bulk.includes("createXlsx"), "Bulk export must produce one native combined workbook.");
assert.ok(source.includes("data-client-onboarding-bulk-export"), "Client workspace must expose the bulk export control.");
assert.ok(source.includes("data-client-onboarding-select"), "Client cards must expose explicit onboarding selection.");
assert.ok(source.includes("downloadBlobExport"), "Office exports must download binary package blobs.");
assert.ok(source.includes("SwayClientOnboardingOoxml"), "Admin dashboard must use the isolated native Office package generator.");

console.log("Client onboarding export contract tests passed.");
