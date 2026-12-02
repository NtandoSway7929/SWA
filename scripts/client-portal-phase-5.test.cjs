"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const root = path.resolve(__dirname, "..");
const portal = fs.readFileSync(path.join(root, "client-portal", "index.html"), "utf8");
const edge = fs.readFileSync(path.join(root, "supabase", "functions", "client-portal-documents", "index.ts"), "utf8");
const uploadEdge = fs.readFileSync(path.join(root, "supabase", "functions", "upload-client-onboarding-assets", "index.ts"), "utf8");
const config = fs.readFileSync(path.join(root, "supabase", "config.toml"), "utf8");
const dashboardSql = fs.readFileSync(path.join(root, "supabase", "swayphics-dashboard-upgrades.sql"), "utf8");
const workspace = fs.readFileSync(path.join(root, "admin-dashboard", "admin-workspace.js"), "utf8");

const edgeHelperStart = edge.indexOf("function isClientOwnedStoragePath(");
const edgeHelperEnd = edge.indexOf("\nfunction safeDownloadName(", edgeHelperStart);
assert.ok(edgeHelperStart >= 0 && edgeHelperEnd > edgeHelperStart, "Document ownership helpers must exist.");
const edgeContext = {};
const edgeHelperSource = edge.slice(edgeHelperStart, edgeHelperEnd)
  .replace(/: unknown/g, "")
  .replace(/: string/g, "");
vm.runInNewContext(
  edgeHelperSource +
    "\nthis.isClientOwnedStoragePath=isClientOwnedStoragePath;" +
    "\nthis.isInvoiceAvailableToClient=isInvoiceAvailableToClient;" +
    "\nthis.documentCategory=documentCategory;",
  edgeContext
);

const portalHelperStart = portal.indexOf("function portalDocumentCategory(");
const portalHelperEnd = portal.indexOf("\nfunction onboardingValue(", portalHelperStart);
assert.ok(portalHelperStart >= 0 && portalHelperEnd > portalHelperStart, "Portal document rendering helpers must exist.");
const previewHelperStart = portal.indexOf("async function portalPreviewBlobMatchesMime(blob,mimeType){");
const previewHelperEnd = portal.indexOf("\nasync function openPortalDocumentPreview", previewHelperStart);
assert.ok(previewHelperStart >= 0 && previewHelperEnd > previewHelperStart, "Client portal preview byte validator must exist.");
const previewContext = { TextDecoder };
vm.runInNewContext(
  portal.slice(previewHelperStart, previewHelperEnd) +
    "\nthis.portalPreviewBlobMatchesMime=portalPreviewBlobMatchesMime;",
  previewContext
);

const portalContext = {
  esc: value => String(value == null ? "" : value)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;"),
  date: value => value ? String(value).slice(0, 10) : "—"
};
vm.runInNewContext(
  portal.slice(portalHelperStart, portalHelperEnd) +
    "\nthis.portalDocumentCategory=portalDocumentCategory;" +
    "\nthis.formatPortalFileSize=formatPortalFileSize;" +
    "\nthis.filterPortalDocuments=filterPortalDocuments;" +
    "\nthis.renderPortalDocumentList=renderPortalDocumentList;",
  portalContext
);

test("stored file paths must be confined to the exact client folder from the verified portal token", () => {
  const clientId = "11111111-1111-4111-8111-111111111111";
  const otherClientId = "22222222-2222-4222-8222-222222222222";
  assert.equal(edgeContext.isClientOwnedStoragePath(clientId + "/design-final.pdf", clientId), true);
  assert.equal(edgeContext.isClientOwnedStoragePath(otherClientId + "/design-final.pdf", clientId), false);
  assert.equal(edgeContext.isClientOwnedStoragePath(clientId + "/../other/design.pdf", clientId), false);
  assert.equal(edgeContext.isClientOwnedStoragePath(clientId + "/folder/design.pdf", clientId), false);
  assert.equal(edgeContext.isClientOwnedStoragePath("/" + clientId + "/design.pdf", clientId), false);
  assert.equal(edgeContext.isClientOwnedStoragePath(clientId + "/design\\\\final.pdf", clientId), false);
  assert.equal(edgeContext.isClientOwnedStoragePath(clientId + "/design.pdf/", clientId), false);
});

test("only issued invoices can be downloaded by a client", () => {
  for (const status of ["sent", "partially paid", "paid", "overdue"]) {
    assert.equal(edgeContext.isInvoiceAvailableToClient(status), true, status + " invoices should be available.");
  }
  for (const status of ["draft", "cancelled", "unknown", null, ""]) {
    assert.equal(edgeContext.isInvoiceAvailableToClient(status), false, String(status) + " invoices must not be available.");
  }
});

test("file categories distinguish PDF, image and ordinary documents", () => {
  assert.equal(edgeContext.documentCategory("application/pdf", "invoice.pdf"), "pdf");
  assert.equal(edgeContext.documentCategory("image/webp", "approved-design.webp"), "image");
  assert.equal(edgeContext.documentCategory("image/svg+xml", "vector.svg"), "other");
  assert.equal(edgeContext.documentCategory(null, "preview.pdf"), "other");
  assert.equal(edgeContext.documentCategory("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "brief.docx"), "other");
  assert.equal(portalContext.portalDocumentCategory(null, "preview.pdf"), "other");
  assert.equal(portalContext.portalDocumentCategory("image/svg+xml", "vector.svg"), "other");
  assert.equal(portalContext.portalDocumentCategory("image/png", "asset.png"), "image");
  assert.equal(portalContext.portalDocumentCategory("image/gif", "asset.gif"), "image");
});

test("client portal preview requires the response MIME and file signature to agree", async () => {
  const check = previewContext.portalPreviewBlobMatchesMime;
  assert.equal(await check(new Blob(["%PDF-1.7 document"], { type: "application/pdf" }), "application/pdf"), true);
  assert.equal(await check(new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }), "image/jpeg"), true);
  assert.equal(await check(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }), "image/png"), true);
  assert.equal(await check(new Blob(["GIF89a"], { type: "image/gif" }), "image/gif"), true);
  assert.equal(await check(new Blob(["RIFFxxxxWEBP"], { type: "image/webp" }), "image/webp"), true);
  assert.equal(await check(new Blob(["<html>"], { type: "application/pdf" }), "application/pdf"), false);
  assert.equal(await check(new Blob(["<svg onload=alert(1)>"], { type: "image/svg+xml" }), "image/svg+xml"), false);
  assert.equal(await check(new Blob(["%PDF-1.7"], { type: "text/plain" }), "application/pdf"), false,
    "A valid PDF signature with a non-PDF response MIME must still be rejected.");
});

test("document filters display all, project-linked, PDF and image files without mutating source data", () => {
  const rows = [
    { id: "one", file_name: "design.pdf", mime_type: "application/pdf", project_name: "Website" },
    { id: "two", file_name: "logo.webp", mime_type: "image/webp", project_name: "Brand identity" },
    { id: "three", file_name: "brief.docx", mime_type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", project_name: "General files" }
  ];
  const ids = filter => JSON.parse(JSON.stringify(portalContext.filterPortalDocuments(rows, filter).map(item => item.id)));
  assert.deepEqual(ids("all"), ["one", "two", "three"]);
  assert.deepEqual(ids("project"), ["one", "two"]);
  assert.deepEqual(ids("pdf"), ["one"]);
  assert.deepEqual(ids("images"), ["two"]);
  assert.equal(rows.length, 3);
});

test("document formatting handles byte sizes and escapes uploaded filenames in rendered cards", () => {
  assert.equal(portalContext.formatPortalFileSize(512), "512 B");
  assert.match(portalContext.formatPortalFileSize(2048), /KB/);
  assert.match(portalContext.formatPortalFileSize(2 * 1024 * 1024), /MB/);
  const markup = portalContext.renderPortalDocumentList([{
    id: "file-1",
    file_name: "<script>alert(1)</script>.pdf",
    mime_type: "application/pdf",
    size_bytes: 4096,
    created_at: "2026-11-08T10:00:00Z",
    project_name: "Website"
  }], "all");
  assert.doesNotMatch(markup, /<script>alert/);
  assert.match(markup, /&lt;script&gt;/);
  assert.match(markup, /data-document-action="preview"/);
  assert.match(markup, /data-document-action="download"/);
});

test("the document Edge Function verifies the private portal token before every action", () => {
  assert.match(edge, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(edge, /from\("client_portal_tokens"\)/);
  assert.match(edge, /\.eq\("token_hash", tokenHash\)/);
  assert.match(edge, /data\.active !== true/);
  assert.match(edge, /data\.expires_at/);
  assert.match(edge, /if \(!portalToken\)/);
  assert.match(edge, /SIGNED_URL_TTL_SECONDS = 300/);
});

test("document metadata and signed URL creation are scoped to the verified client and exact file record", () => {
  assert.match(edge, /from\("client_documents"\)[\s\S]*?\.eq\("client_id", clientId\)/);
  assert.match(edge, /\.eq\("id", documentId\)[\s\S]*?\.eq\("client_id", clientId\)/);
  assert.match(edge, /isClientOwnedStoragePath\(row\.storage_path, clientId\)/);
  assert.match(edge, /createSignedUrl\(row\.storage_path, SIGNED_URL_TTL_SECONDS/);
  assert.doesNotMatch(edge, /body\?\.storage_path/);
  assert.doesNotMatch(portal, /storage_path/);
  assert.doesNotMatch(portal, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("client invoice PDFs are scoped to the same client and exclude drafts and cancelled invoices", () => {
  assert.match(edge, /from\("invoices"\)[\s\S]*?\.eq\("id", invoiceId\)[\s\S]*?\.eq\("client_id", clientId\)/);
  assert.match(edge, /isInvoiceAvailableToClient\(invoice\.status\)/);
  assert.match(edge, /from\("invoice_items"\)/);
  assert.match(edge, /from\("invoice_settings"\)/);
  assert.match(edge, /"Content-Type": "application\/pdf"/);
  assert.match(portal, /Download invoice PDF/);
  assert.match(portal, /action:"invoice-pdf"/);
});

test("the browser validates signed URL origin and bucket path before preview or download", () => {
  assert.match(portal, /function validatedPortalSignedUrl/);
  assert.match(portal, /parsed\.origin!==base\.origin/);
  assert.match(portal, /storage\/v1\/object\/sign\/swayphics-client-files/);
  assert.match(portal, /referrerpolicy="no-referrer"/);
  assert.match(portal, /responseMime!==mime/);
  assert.match(portal, /portalPreviewBlobMatchesMime\(blob,mime\)/);
  assert.match(portal, /URL\.createObjectURL\(blob\)/);
  assert.match(portal, /URL\.revokeObjectURL\(objectUrl\)/);
  assert.match(portal, /await openPortalDocumentPreview\(item,result\.signed_url\)/);
});

test("the client portal exposes a Documents section and the admin workspace retains the existing uploader", () => {
  assert.match(portal, /href="#documents-section"/);
  assert.match(portal, /id="documents-section"/);
  assert.match(portal, /data-document-filter="project"/);
  assert.match(portal, /data-document-filter="pdf"/);
  assert.match(portal, /data-document-filter="images"/);
  assert.match(workspace, /async function uploadClientDocument/);
  assert.match(workspace, /rest\/v1\/client_documents/);
});

test("the Edge Function is configured for application-level portal-token authentication", () => {
  assert.match(config, /\[functions\.client-portal-documents\]\s*verify_jwt = false/);
  assert.match(edge, /ALLOWED_ORIGIN = "https:\/\/swayphics\.co\.za"/);
});


test("business asset uploads use the same database-side portal token validation as portal access", () => {
  assert.match(uploadEdge, /portalClient\.rpc\("get_client_portal",\s*\{\s*p_token:\s*token\s*\}\)/);
  assert.match(uploadEdge, /SUPABASE_ANON_KEY.*SUPABASE_PUBLISHABLE_KEY/);
  assert.match(uploadEdge, /data\?\.ok === true \? data\.client\?\.id : null/);
  assert.match(uploadEdge, /if \(error \|\| !clientId\) return null/);
  assert.match(uploadEdge, /auth\.clientId/);
  assert.doesNotMatch(uploadEdge, /crypto\.subtle\.digest/);
  assert.doesNotMatch(uploadEdge, /auth\.token\.client_id/);
});

test("administrator client-document uploads enforce MIME allow-list, byte signatures, size bounds and safe metadata", async () => {
  const helperStart = workspace.indexOf("    const CLIENT_DOCUMENT_ALLOWED_MIMES = new Set([");
  const helperEnd = workspace.indexOf("\n    async function uploadClientDocument", helperStart);
  assert.ok(helperStart >= 0 && helperEnd > helperStart, "Admin upload validation helpers must exist.");
  const helperContext = { Uint8Array };
  vm.runInNewContext(
    workspace.slice(helperStart, helperEnd) +
      "\nthis.safeClientDocumentName=safeClientDocumentName;" +
      "\nthis.CLIENT_DOCUMENT_ALLOWED_MIMES=CLIENT_DOCUMENT_ALLOWED_MIMES;" +
      "\nthis.clientDocumentMatchesMime=clientDocumentMatchesMime;",
    helperContext
  );
  assert.deepEqual(Array.from(helperContext.CLIENT_DOCUMENT_ALLOWED_MIMES), [
    "application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"
  ]);
  const check = helperContext.clientDocumentMatchesMime;
  assert.equal(helperContext.safeClientDocumentName("../proof\\r\\n\\\".pdf"), "proof---.pdf");
  assert.equal(await check(new Blob(["%PDF-1.7 document"], { type: "application/pdf" }), "application/pdf"), true);
  assert.equal(await check(new Blob([new Uint8Array([255,216,255])], { type: "image/jpeg" }), "image/jpeg"), true);
  assert.equal(await check(new Blob([new Uint8Array([137,80,78,71,13,10,26,10])], { type: "image/png" }), "image/png"), true);
  assert.equal(await check(new Blob(["GIF89a"], { type: "image/gif" }), "image/gif"), true);
  assert.equal(await check(new Blob(["RIFFxxxxWEBP"], { type: "image/webp" }), "image/webp"), true);
  assert.equal(await check(new Blob(["<html>"], { type: "application/pdf" }), "application/pdf"), false);
  assert.equal(await check(new Blob(["<svg onload=alert(1)>"], { type: "image/svg+xml" }), "image/svg+xml"), false);
  assert.match(workspace, /Files must be larger than 0 bytes and 20 MB or smaller/);
  assert.match(workspace, /The selected client is not valid/);
  assert.match(workspace, /The selected project is not valid/);
  assert.match(workspace, /The selected project does not belong to this client/);
  assert.ok(workspace.includes("project.client_id === clientId"));
  assert.ok(workspace.includes('projectSelectOptions(clientSelectControl.value, "")'));
  assert.match(dashboardSql, /enforce_client_document_ownership/);
  assert.match(dashboardSql, /Project does not belong to the selected client/);
  assert.match(dashboardSql, /Invalid client document storage path/);
  assert.match(dashboardSql, /security definer/);
  assert.match(workspace, /"Content-Type": mime/);
  assert.match(workspace, /mime_type: mime/);
  assert.match(workspace, /file_name:\s*originalName/);
  assert.match(workspace, /accept="\.pdf,\.jpg,\.jpeg,\.png,\.gif,\.webp/);
});

test("the private client-file bucket enforces server-side MIME and upload-size restrictions", () => {
  assert.match(dashboardSql, /file_size_limit, allowed_mime_types/);
  assert.match(dashboardSql, /file_size_limit = excluded\.file_size_limit/);
  assert.match(dashboardSql, /allowed_mime_types = excluded\.allowed_mime_types/);
  assert.match(dashboardSql, /20971520/);
  assert.match(dashboardSql, /application\/pdf/);
  assert.match(dashboardSql, /image\/jpeg/);
  assert.match(dashboardSql, /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/);
  assert.match(dashboardSql, /and public\.is_swayphics_admin\(\)/);
  assert.match(dashboardSql, /bucket_id = 'swayphics-client-files'/);
});
