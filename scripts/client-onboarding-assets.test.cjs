const assert = require("node:assert/strict");
const fs = require("node:fs");
const portal = fs.readFileSync("client-portal/index.html", "utf8");
const upload = fs.readFileSync("supabase/functions/upload-client-onboarding-assets/index.ts", "utf8");
const admin = fs.readFileSync("supabase/functions/admin-client-onboarding-assets/index.ts", "utf8");
const adminUi = fs.readFileSync("admin-dashboard/admin-onboarding-assets.js", "utf8");
const clientDocumentsEdge = fs.readFileSync("supabase/functions/client-portal-documents/index.ts", "utf8");

assert.match(portal, /functions\/v1\/upload-client-onboarding-assets/);
assert.match(portal, /"apikey":\s*SUPABASE_PUBLISHABLE_KEY/);
assert.match(portal, /"Authorization":\s*"Bearer "\s*\+\s*SUPABASE_PUBLISHABLE_KEY/);
assert.match(upload, /client_onboarding_assets/);
assert.match(upload, /uploadedPaths/);
assert.match(upload, /portal\.assets_uploaded/);
assert.match(upload, /MAX_BATCH_BYTES/);
assert.match(admin, /auth\.getUser\(jwt\)/);
assert.match(admin, /admin_users/);
assert.match(admin, /createSignedUrl/);
const safeDownloadHelper = admin.match(/function safeDownloadName\(value: unknown\) {[\s\S]*?\n}/);
assert.ok(safeDownloadHelper, "signed asset downloads must use a filename normaliser");
const safeDownloadName = new Function(
  safeDownloadHelper[0].replace("value: unknown", "value") +
  "\nreturn safeDownloadName;"
)();
const cleanedDownloadName = safeDownloadName("../bank\r\nproof\".pdf");
assert.equal(cleanedDownloadName.includes("/"), false);
assert.equal(cleanedDownloadName.includes("\r"), false);
assert.equal(cleanedDownloadName.includes("\n"), false);
assert.equal(cleanedDownloadName.startsWith("."), false);
assert.match(cleanedDownloadName, /^[a-zA-Z0-9._ -]+$/);
assert.match(admin, /download: safeDownloadName\(asset\.original_name\)/);
assert.match(adminUi, /Review business assets/);
assert.match(adminUi, /Preview/);
assert.match(adminUi, /Download/);
assert.match(adminUi, /data-file-action="preview"/);
assert.match(adminUi, /URL.createObjectURL/);
assert.doesNotMatch(adminUi, /target="_blank"/);
assert.doesNotMatch(adminUi, /window\.location\.href/);
const signatureHelper = upload.match(/export function onboardingAssetMatchesMime[\s\S]*?\n}/);
assert.ok(signatureHelper, "server must expose the uploaded-file signature validator");
const executableSignatureHelper = signatureHelper[0]
  .replace("export function", "function")
  .replace("type: string", "type")
  .replace("bytes: Uint8Array", "bytes")
  .replace("signature: number[]", "signature");
const matchesMime = new Function(executableSignatureHelper + "\nreturn onboardingAssetMatchesMime;")();

const ascii = value => new TextEncoder().encode(value);
assert.equal(matchesMime("application/pdf", ascii("%PDF-1.7 test")), true);
assert.equal(matchesMime("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0x00])), true);
assert.equal(matchesMime("image/png", new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])), true);
assert.equal(matchesMime("image/gif", ascii("GIF89a")), true);
assert.equal(matchesMime("image/webp", ascii("RIFFxxxxWEBP")), true);
assert.equal(matchesMime("application/zip", new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
assert.equal(matchesMime("application/x-zip-compressed", new Uint8Array([0x50, 0x4b, 0x05, 0x06])), true);
assert.equal(matchesMime("application/vnd.openxmlformats-officedocument.wordprocessingml.document", new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
assert.equal(matchesMime("application/msword", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), true);
assert.equal(matchesMime("application/pdf", ascii("<html><svg>")), false);
assert.equal(matchesMime("image/png", ascii("<svg onload=alert(1)>")), false);
assert.equal(matchesMime("image/svg+xml", ascii("<svg></svg>")), false);
assert.equal(upload.includes('"image/svg+xml"'), false);
assert.match(upload, /MAX_MULTIPART_OVERHEAD_BYTES/);
assert.match(upload, /await reader\.read\(\)/);
assert.match(upload, /total > MAX_BATCH_BYTES \+ MAX_MULTIPART_OVERHEAD_BYTES/);
assert.match(upload, /await bounded\.formData\(\)/);
assert.doesNotMatch(upload, /const form = await req\.formData\(\)/);
assert.match(upload, /onboardingAssetMatchesMime\(type, signature\)/);
assert.match(upload, /contentType: type/);
assert.equal(portal.includes("image/svg+xml"), false);

const categorySource = clientDocumentsEdge.match(/function documentCategory\(mimeType: unknown, _fileName: unknown\) {[\s\S]*?\n}/);
assert.ok(categorySource, "client document Edge Function must define its preview category policy");
const documentCategory = new Function(
  categorySource[0].replace("mimeType: unknown", "mimeType").replace("_fileName: unknown", "_fileName") +
  "\nreturn documentCategory;"
)();
assert.equal(documentCategory("application/pdf", "invoice.pdf"), "pdf");
assert.equal(documentCategory("image/png", "design.png"), "image");
assert.equal(documentCategory("image/svg+xml", "vector.svg"), "other");
assert.equal(documentCategory("text/html", "disguised.pdf"), "other");
assert.equal(documentCategory(null, "disguised.pdf"), "other");

const portalCategorySource = portal.match(/function portalDocumentCategory\(mimeType,fileName\)\s*{[\s\S]*?\n}/);
assert.ok(portalCategorySource, "client portal must define its own matching preview policy");
const portalCategory = new Function(portalCategorySource[0] + "\nreturn portalDocumentCategory;")();
assert.equal(portalCategory("application/pdf", "invoice.pdf"), "pdf");
assert.equal(portalCategory("image/jpeg", "photo.jpg"), "image");
assert.equal(portalCategory("image/svg+xml", "vector.svg"), "other");
assert.equal(portalCategory("text/html", "disguised.pdf"), "other");
assert.equal(portalCategory(null, "disguised.pdf"), "other");

const previewHelpersStart = adminUi.indexOf("const RASTER_PREVIEW_MIMES");
const previewHelpersEnd = adminUi.indexOf("  async function handleStoredFileAction", previewHelpersStart);
assert.ok(previewHelpersStart >= 0 && previewHelpersEnd > previewHelpersStart);
const previewHelpers = new Function(
  adminUi.slice(previewHelpersStart, previewHelpersEnd) +
  "\nreturn { RASTER_PREVIEW_MIMES, isPreviewableMime, previewBlobMatchesMime };"
)();
assert.equal(previewHelpers.isPreviewableMime("image/svg+xml"), false);
assert.equal(previewHelpers.isPreviewableMime("image/png"), true);
assert.equal(previewHelpers.isPreviewableMime("application/pdf"), true);
assert.ok(adminUi.includes('/storage/v1/object/sign/swayphics-client-files/'));
assert.ok(adminUi.includes("parsed.username"));
assert.ok(adminUi.includes("parsed.password"));
assert.ok(adminUi.includes("parsed.hash"));
assert.ok(adminUi.includes("blobMime === mime"));


assert.match(adminUi, /sway-client360-modal/);
assert.match(adminUi, /sway-client360-assets/);
assert.match(adminUi, /data-client360/);
assert.match(adminUi, /data-notification-entity-id/);

(async function verifyStoredPreviewContent() {
  const { previewBlobMatchesMime } = previewHelpers;
  assert.equal(await previewBlobMatchesMime(new Blob([ascii("%PDF-1.7")], { type: "application/pdf" }), "application/pdf"), true);
  assert.equal(await previewBlobMatchesMime(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }), "image/jpeg"), true);
  assert.equal(await previewBlobMatchesMime(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }), "image/png"), true);
  assert.equal(await previewBlobMatchesMime(new Blob([ascii("<svg onload=alert(1)>")], { type: "image/svg+xml" }), "image/svg+xml"), false);
  assert.equal(await previewBlobMatchesMime(new Blob([ascii("<html>")], { type: "application/pdf" }), "application/pdf"), false);
  console.log("Client onboarding upload and preview security checks passed.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
