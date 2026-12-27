const assert = require("node:assert/strict");
const { createDocx, createXlsx } = require("../admin-dashboard/client-onboarding-ooxml.js");

function readStoredZip(blob) {
  return blob.arrayBuffer().then(function (buffer) {
    const bytes = new Uint8Array(buffer);
    const view = new DataView(buffer);
    assert.equal(view.getUint32(0, true), 0x04034b50, "ZIP local file header must be present.");
    const entries = {};
    let offset = 0;
    while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
      const method = view.getUint16(offset + 8, true);
      assert.equal(method, 0, "OOXML package uses the ZIP store method.");
      const compressedSize = view.getUint32(offset + 18, true);
      const nameLength = view.getUint16(offset + 26, true);
      const extraLength = view.getUint16(offset + 28, true);
      const nameStart = offset + 30;
      const name = new TextDecoder().decode(bytes.slice(nameStart, nameStart + nameLength));
      const dataStart = nameStart + nameLength + extraLength;
      entries[name] = new TextDecoder().decode(bytes.slice(dataStart, dataStart + compressedSize));
      offset = dataStart + compressedSize;
    }
    assert.ok(view.getUint32(offset, true) === 0x02014b50, "ZIP central directory must follow local entries.");
    return entries;
  });
}

(async function () {
  const docx = createDocx([
    ["Swayphics", "EMPOWERING THROUGH DESIGN"],
    ["Client", "Example & Co"],
    ["Business details", "Line one\nLine two"]
  ]);
  assert.equal(docx.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const docxFiles = await readStoredZip(docx);
  assert.ok(docxFiles["[Content_Types].xml"].includes("wordprocessingml.document.main+xml"));
  assert.ok(docxFiles["_rels/.rels"].includes("word/document.xml"));
  assert.ok(docxFiles["word/document.xml"].includes("Example &amp; Co"));
  assert.ok(docxFiles["word/document.xml"].includes("Line one\nLine two"));

  const xlsx = createXlsx([["Field", "Value"], ["Business", "Example & Co"], ["Website", "https://example.com"]], "Onboarding");
  assert.equal(xlsx.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const xlsxFiles = await readStoredZip(xlsx);
  assert.ok(xlsxFiles["[Content_Types].xml"].includes("spreadsheetml.sheet.main+xml"));
  assert.ok(xlsxFiles["xl/workbook.xml"].includes('name="Onboarding"'));
  assert.ok(xlsxFiles["xl/worksheets/sheet1.xml"].includes("Example &amp; Co"));
  assert.ok(xlsxFiles["xl/worksheets/sheet1.xml"].includes("https://example.com"));
  console.log("Native client onboarding DOCX/XLSX package tests passed.");
})().catch(function (error) {
  console.error(error);
  process.exitCode = 1;
});
