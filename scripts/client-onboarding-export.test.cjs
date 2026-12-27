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
assert.ok(modal.includes('application/msword'), "Word-compatible document export must be generated.");
assert.ok(modal.includes('application/vnd.ms-excel'), "Excel-compatible workbook export must be generated.");
assert.ok(modal.includes('printWindow.print()'), "PDF export must use the browser's print-to-PDF workflow.");
assert.ok(modal.includes('!row ?') && modal.includes('No onboarding submission exists yet'), "Exports must be unavailable when no onboarding record exists.");
assert.ok(styles.includes(".sway-onboarding-export-actions"), "Export controls must have responsive styling.");
assert.ok(modal.includes('Confidential client information'), "Exports must carry a confidentiality notice.");
assert.ok(modal.includes('logActivity("client.onboarding.export." + format, "clients", clientId)'), "Each completed export action must be recorded in the admin activity log.");

console.log("Client onboarding export contract tests passed.");
