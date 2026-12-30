"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
    path.join(root, "supabase", "functions", "generate-invoice", "index.ts"),
    "utf8"
);

function extract(startMarker, endMarker, label) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0, label + " must exist");
    assert.ok(end > start, label + " must have a closing boundary");
    return source.slice(start, end);
}

const pdf = extract("async function buildPdf(", "\nfunction emailHtml(", "PDF invoice renderer");
const email = extract("function emailHtml(", "\nDeno.serve(", "invoice email renderer");
const portal = fs.readFileSync(
    path.join(root, "client-portal", "index.html"),
    "utf8"
);

assert.equal((source.match(/async function buildPdf\(/g) || []).length, 1);
assert.equal((source.match(/function emailHtml\(/g) || []).length, 1);

for (const label of [
    "INVOICE NUMBER",
    "ISSUE DATE",
    "PAYMENT DUE",
    "BILLED TO",
    "ISSUED BY",
    "SERVICE BREAKDOWN",
    "SERVICE / DESCRIPTION",
    "PROJECT NOTES",
    "PAYMENT INFORMATION",
    "TOTAL DUE",
    "TOTAL PAID"
]) {
    assert.ok(pdf.includes(label), "PDF must include the " + label + " hierarchy");
}

assert.doesNotMatch(pdf, /EMPOWERING THROUGH DESIGN/i, "PDF must not repeat the brand slogan");
assert.ok(pdf.includes("PAY ONLINE WITH PAYSTACK"), "PDF must include the Paystack payment section");
assert.ok(source.includes("url.searchParams.set(\"invoice_id\", invoiceId)"), "Generated payment URL must identify the exact invoice");
assert.ok(pdf.includes("PDFString.of(url)"), "PDF payment action must be a clickable URI link");
assert.ok(pdf.includes("startContinuation("), "PDF must paginate long invoices");
assert.ok(pdf.includes("pdfDoc.getPages()"), "PDF must add page numbering after pagination");
assert.ok(pdf.includes("wrapText("), "PDF must wrap long service descriptions and notes");
assert.ok(pdf.includes("invoice.amount_outstanding"), "PDF must use the outstanding balance when available");
assert.ok(pdf.includes("invoice.amount_paid"), "PDF must account for payments already received");
assert.ok(pdf.includes('drawSummaryRow("Paid to date"'), "PDF must show payments already received");
assert.ok(pdf.includes('invoice.status === "partially paid"'), "PDF must identify partially paid invoices");
assert.ok(pdf.includes('invoice.status === "overdue"'), "PDF must identify overdue balances");
assert.ok(pdf.includes("money(item.unit_price)"), "PDF must retain unit pricing");
assert.ok(pdf.includes("money(item.line_total)"), "PDF must retain line totals");

for (const label of [
    "Your invoice is ready.",
    "SERVICE BREAKDOWN",
    "INVOICE NUMBER",
    "PAYMENT DUE",
    "PROJECT NOTES",
    "BANKING DETAILS"
]) {
    assert.ok(email.includes(label), "Invoice email must include " + label);
}

assert.doesNotMatch(email, /EMPOWERING THROUGH DESIGN/i, "Invoice email must not include the brand slogan");
assert.ok(email.includes("paymentUrl"), "Invoice email must support an invoice-specific payment link");
assert.ok(email.includes("OPEN PAYSTACK PAYMENT"), "Invoice email must include the Paystack portal CTA");
assert.ok(email.includes("escapeHtml(item.description)"), "Email must safely render service descriptions");
assert.ok(email.includes("escapeHtml(invoice.notes)"), "Email must safely render invoice notes");
assert.ok(email.includes("invoice.amount_outstanding"), "Email must display the outstanding balance");
assert.ok(email.includes("invoice.amount_paid"), "Email must reflect payments already received");
assert.ok(email.includes("Paid to date"), "Email must show payments already received");
assert.equal(email.includes("attachments:"), false, "Attachment delivery must remain in the send handler, not the HTML template");

assert.ok(source.includes('.from("invoice_items")'), "Invoice item lookup must remain intact");
assert.ok(source.includes("pdf_base64:"), "PDF response contract must remain intact");
assert.ok(source.includes("filename:"), "Invoice PDF filename contract must remain intact");
assert.ok(source.includes("attachments: ["), "Invoice email must continue attaching the PDF");
assert.ok(source.includes('from("client_portal_tokens")'), "Invoice payment links must use the existing private portal-token system");
assert.ok(source.includes('crypto.subtle.digest('), "Only the portal token hash must be persisted");
assert.ok(source.includes('new URL("https://clients.swayphics.co.za/")'), "Payment links must open the canonical secure client portal");
assert.ok(portal.includes('params.get("invoice_id")'), "Client portal must read the invoice-specific payment route");
assert.ok(portal.includes('openFinancialModal("invoice",targetInvoice,null)'), "Client portal must open the linked invoice payment modal");
assert.ok(portal.includes('searchParams.delete("invoice_id")'), "Client portal must remove the invoice route from the browser address bar");

console.log("Premium invoice PDF and email design contracts passed.");
