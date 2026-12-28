"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { serveAdminDomainRequest } = require("./admin-domain-local-route.cjs");

const BASE_URL = "http://127.0.0.1:4173/admin-dashboard/index.html";
const SUPABASE_ORIGIN = "https://sqifhribgsqfaxgtobsa.supabase.co";
const TEST_USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_TEST_USER_ID = "22222222-2222-4222-8222-222222222222";
const SETTINGS_SCRIPT = fs.readFileSync(
  path.resolve("admin-dashboard/admin-settings-expanded.js"),
  "utf8"
);
const DASHBOARD_HTML = fs.readFileSync(
  path.resolve("admin-dashboard/index.html"),
  "utf8"
);
const SETTINGS_TEST = fs.readFileSync(
  path.resolve("scripts/admin-settings-expanded.test.cjs"),
  "utf8"
);
assert.match(DASHBOARD_HTML, /admin-settings-expanded\.js\?v=20261222-calendar-reconciliation-p2-1/);
assert.ok(SETTINGS_TEST.includes(String.raw`admin-settings-expanded\.js\?v=20261222-calendar-reconciliation-p2-1`));
assert.match(SETTINGS_SCRIPT, /var sessionReady = window\.swayphicsAdminSessionReady/);
assert.match(SETTINGS_SCRIPT, /var sessionVerified = await sessionReady/);
assert.match(SETTINGS_SCRIPT, /window\.swayphicsVerifiedAdminUserId/);
assert.match(SETTINGS_SCRIPT, /return window\.swayphicsRefreshAdminSession\(true\)/);
assert.doesNotMatch(SETTINGS_SCRIPT, /auth\/v1\/token\?grant_type=refresh_token/);

const ARTIFACT_DIR = path.resolve("artifacts/admin-table-controls-dashboard");
fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

const leads = [
  {
    id: "lead-alpha", business_name: "Alpha Studio", contact_name: "Sam Dube",
    email: '=HYPERLINK("https://example.invalid","Open")', phone: "0000000000",
    service_interest: "Website", status: "new", source: "Referral",
    estimated_value: 1500, next_follow_up: "2026-11-03", assigned_to: TEST_USER_ID,
    created_at: "2026-10-01T12:00:00Z",
    business_assessment: "The public website is missing a clear service enquiry path.",
    research_findings: "The contact route is difficult to find and the service offer is not explained.",
    swayphics_solution: "Build a focused website with a prominent enquiry flow.",
    recommended_services: "Website design and development; booking or enquiry flow",
    research_sources: "https://alpha.example.invalid",
    notes: "Synthetic internal note for the isolated browser test."
  },
  {
    id: "lead-contact-toggle", business_name: "Contact Toggle Fixture", contact_name: "Test Contact",
    email: "contact-toggle@example.invalid", phone: "0000000003",
    service_interest: "Website", status: "new", source: "Synthetic Test",
    estimated_value: 1200, next_follow_up: "2026-10-28", assigned_to: OTHER_TEST_USER_ID,
    contacted_manually: false, created_at: "2026-10-04T12:00:00Z"
  },
  {
    id: "lead-zulu", business_name: "Zulu Market", contact_name: "Lee Mokoena",
    email: "lee@example.invalid", phone: "0000000001", service_interest: "Branding",
    status: "new", source: "Website", estimated_value: 4500,
    email_consent_required: true, email_consent_status: "not_requested",
    next_follow_up: "2026-10-25", assigned_to: null, created_at: "2026-10-02T12:00:00Z",
    updated_at: new Date().toISOString()
  },
  {
    id: "lead-bravo", business_name: "Bravo Cafe", contact_name: "Ana Ndlovu",
    email: "ana@example.invalid", phone: "0000000002", service_interest: "Logo",
    status: "follow-up", source: "Instagram", estimated_value: 900,
    next_follow_up: "2026-10-24", assigned_to: OTHER_TEST_USER_ID, created_at: "2026-10-03T12:00:00Z"
  }
];

const campaignTenderEvidence = [
  {
    id: "tender-evidence-ui-test-1", prospect_id: "prospect-ui-test-1",
    tender_record_id: "TND-UI-001", source_prospect_id: "SWP-UI-001",
    company_name: "Tender Workspace Test Holdings",
    tender_reference: "TEST/PROC/001", procuring_institution: "Synthetic Municipality",
    tender_description: "Synthetic construction and infrastructure panel record.",
    award_value: "Not disclosed", award_date: "2025/2026",
    procurement_role: "Panel Appointee", company_award_count: 1,
    evidence_url: "https://example.invalid/tender-evidence"
  },
  {
    id: "tender-evidence-ui-test-2", prospect_id: "prospect-ui-test-1",
    tender_record_id: "TND-UI-002", source_prospect_id: "SWP-UI-001",
    company_name: "Tender Workspace Test Holdings",
    tender_reference: "TEST/PROC/002", procuring_institution: "Synthetic Department",
    tender_description: "Synthetic tender award fixture; test only.",
    award_value: "R250,000.00", award_date: "2025-10-01",
    procurement_role: "Confirmed Awardee", company_award_count: 1,
    evidence_url: "https://example.invalid/award-evidence"
  }
];

const campaignProspects = [
  {
    id: "prospect-ui-test-1", campaign_id: "campaign-ui-test",
    source_prospect_id: "SWP-UI-001", business_name: "Tender Workspace Test Holdings",
    business_category: "Emerging Holding Company", industry: "Construction & Civil Engineering",
    province: "Gauteng", city: "Pretoria", website_url: null,
    original_score: 85, original_priority: "HIGH", score_breakdown: "Synthetic score breakdown",
    website_status: "No website found", website_issues: "No official website located in synthetic test data.",
    email: "prospect@example.invalid", additional_email: null, phone: "0100000000",
    whatsapp: null, physical_address: null, linkedin_url: null, facebook_url: null,
    tender_participation_evidence: "Synthetic award register fixture.",
    tender_award_history: "One synthetic award; test data only.",
    tender_reference: "TEST/001", procuring_entity: "Synthetic Municipality",
    tender_award_value: "Not disclosed", verified_award_count: 1,
    tender_dependence_evidence: "Revenue dependence unconfirmed.",
    digital_opportunity: "Corporate website and capability profile.",
    recommended_services: "Website design and development",
    source_urls: "https://example.invalid/source",
    audit_status: "Synthetic audit fixture",
    audit_notes: "Synthetic audit notes.",
    audit_evidence_urls: "https://example.invalid/audit",
    audit_outreach_disposition: "Research only",
    contact_verification_status: "Synthetic test record",
    qualification_status: "research_required", stage: "research_required",
    email_consent_status: "not_requested", do_not_contact: false
  },
  {
    id: "prospect-ui-test-2", campaign_id: "campaign-ui-test",
    source_prospect_id: "SWP-UI-002", business_name: "Second Tender Test Group",
    business_category: "Diversified Business Group", industry: "Facilities Management",
    province: "Limpopo", city: "Polokwane", website_url: "https://example.invalid",
    website_status: "Needs review", website_issues: "Synthetic website review required.",
    email: null, phone: null, tender_participation_evidence: "Bidder only.",
    tender_award_history: "No award confirmed.", tender_reference: "TEST/002",
    procuring_entity: "Synthetic Municipality", source_urls: "https://example.invalid/second",
    audit_status: "Not independently reviewed", audit_notes: "Synthetic record.",
    audit_evidence_urls: null, audit_outreach_disposition: "Hold",
    contact_verification_status: "Unverified", qualification_status: "research_required",
    stage: "research_required", email_consent_status: "not_requested", do_not_contact: false
  }
];

const tasks = [
  {
    id: "task-low", title: "Prepare proposal", description: "Draft a website proposal",
    status: "todo", priority: "low", due_date: dateOffset(2),
    assigned_to: OTHER_TEST_USER_ID, client_id: null, created_at: "2026-10-01T12:00:00Z"
  },
  {
    id: "task-urgent", title: "Confirm scope", description: "Confirm project scope",
    status: "todo", priority: "urgent", due_date: dateOffset(-1),
    assigned_to: TEST_USER_ID, client_id: null, created_at: "2026-10-02T12:00:00Z"
  },
  {
    id: "task-done", title: "Send invoice", description: "Prepare invoice draft",
    status: "completed", priority: "high", due_date: dateOffset(0),
    assigned_to: null, client_id: null, created_at: "2026-10-03T12:00:00Z"
  }
];

const followups = [
  {
    id: "follow-later", lead_id: "lead-alpha", client_id: null, channel: "Email",
    status: "pending", scheduled_for: dateOffset(2), assigned_to: OTHER_TEST_USER_ID,
    note: "Send follow-up"
  },
  {
    id: "follow-sooner", lead_id: "lead-bravo", client_id: null, channel: "WhatsApp",
    status: "pending", scheduled_for: dateOffset(-1), assigned_to: TEST_USER_ID,
    note: "Check interest"
  },
  {
    id: "follow-done", lead_id: "lead-zulu", client_id: null, channel: "Email",
    status: "completed", scheduled_for: dateOffset(-2), assigned_to: null,
    note: "Already contacted"
  }
];

const communications = [
  {
    id: "communication-ui-test",
    lead_id: "lead-alpha",
    client_id: null,
    channel: "Email",
    direction: "inbound",
    subject: "Synthetic website enquiry",
    message: "Please send more information.",
    contacted_at: "2026-11-05T09:00:00Z",
    created_by: TEST_USER_ID
  }
];

const emailMessages = [
  {
    id: "email-inbound-ui-test",
    direction: "inbound",
    mailbox: "info@swayphics.co.za",
    thread_id: "thread-ui-test",
    message_id: "<inbound-ui-test@example.invalid>",
    imap_uid: 42,
    source_key: "imap:INBOX:42",
    from_name: "Synthetic Sender",
    from_email: "sender@example.invalid",
    to_email: "info@swayphics.co.za",
    subject: "Synthetic inbox enquiry",
    text_body: "This is a synthetic email used only in the isolated browser test.",
    is_read: false,
    received_at: "2026-11-05T10:00:00Z",
    created_at: "2026-11-05T10:00:00Z"
  },
  {
    id: "email-outbound-ui-test",
    direction: "outbound",
    mailbox: "info@swayphics.co.za",
    thread_id: "thread-ui-test",
    message_id: "<outbound-ui-test@example.invalid>",
    imap_uid: null,
    source_key: "outbound:send-email:ui-test",
    from_name: "Swayphics",
    from_email: "info@swayphics.co.za",
    to_email: "sender@example.invalid",
    subject: "Re: Synthetic inbox enquiry",
    text_body: "A synthetic reply copy.",
    is_read: true,
    received_at: "2026-11-05T10:01:00Z",
    created_at: "2026-11-05T10:01:00Z"
  }
];

function dateOffset(days) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts
    .filter(part => part.type !== "literal")
    .map(part => [part.type, Number(part.value)]));
  const value = new Date(Date.UTC(
    values.year,
    values.month - 1,
    values.day + Number(days || 0)
  ));
  return value.getUTCFullYear() + "-" +
    String(value.getUTCMonth() + 1).padStart(2, "0") + "-" +
    String(value.getUTCDate()).padStart(2, "0");
}

const todayTimestamp = new Date().toISOString();

const clients = [
  { id: "client-alpha", business_name: "Alpha Client", contact_name: "Alex", email: "billing@alpha.example", status: "active", created_at: todayTimestamp },
  { id: "client-bravo", business_name: "Bravo Cafe", contact_name: "Ana", email: "accounts@bravo.example", status: "active", created_at: todayTimestamp },
  { id: "client-zulu", business_name: "Zulu Market", contact_name: "Lee", email: "finance@zulu.example", status: "active", created_at: todayTimestamp },
  {
    id: "44444444-4444-4444-8444-444444444444",
    business_name: "Notification Target Client",
    contact_name: "Notification Test Contact",
    email: "notification-target@example.invalid",
    status: "active",
    created_at: todayTimestamp
  }
];

const adminNotifications = [
  {
    id: "55555555-5555-4555-8555-555555555555",
    recipient_id: TEST_USER_ID,
    actor_id: null,
    type: "info",
    event_type: "client.status_update",
    title: "Synthetic notification target",
    message: "Open Notification Target Client",
    entity_type: "client",
    entity_id: "44444444-4444-4444-8444-444444444444",
    view: "clients",
    dedupe_key: "ui-test-client-notification",
    is_read: false,
    read_at: null,
    created_at: todayTimestamp
  }
];

const invoices = [
  {
    id: "invoice-draft", invoice_number: "INV-CI-100", client_id: "client-alpha",
    status: "draft", total: 650, amount_paid: 0, amount_outstanding: 650,
    issue_date: dateOffset(0), due_date: dateOffset(7), archived: false,
    email: "billing@alpha.example", email_status: "draft", created_at: todayTimestamp
  },
  {
    id: "invoice-sent", invoice_number: "INV-CI-200", client_id: "client-zulu",
    status: "sent", total: 1500, amount_paid: 0, amount_outstanding: 1500,
    issue_date: dateOffset(0), due_date: dateOffset(21), archived: false,
    email: "finance@zulu.example", email_status: "sent", created_at: todayTimestamp
  },
  {
    id: "invoice-paid", invoice_number: "INV-CI-300", client_id: "client-bravo",
    status: "paid", total: 900, amount_paid: 900, amount_outstanding: 0,
    issue_date: dateOffset(0), due_date: dateOffset(14), archived: false,
    email: "accounts@bravo.example", email_status: "sent", created_at: todayTimestamp
  },
  {
    id: "invoice-archived", invoice_number: "INV-CI-ARCH", client_id: "client-alpha",
    status: "paid", total: 500, amount_paid: 500, amount_outstanding: 0,
    issue_date: dateOffset(-30), due_date: dateOffset(-4), archived: true,
    email: "billing@alpha.example", email_status: "sent", created_at: dateOffset(-30) + "T12:00:00Z"
  }
];

const metrics = {
  apiReads: 0,
  apiMutationsBlocked: [],
  mockedStartupCalls: [],
  mockedReadOnlyFunctionCalls: [],
  mockedTableActionWrites: [],
  localAdminHostRequests: [],
  unexpectedExternalRequests: [],
  pageErrors: [],
  consoleErrors: []
};

const defaultServiceNames = [
  "Logo", "Flyer / Poster", "Letterhead", "Company Registration",
  "Business Identity Kit", "Packaging", "Apparel", "Business Card",
  "Social Media Management", "Google Business Profile Setup",
  "Professional Email Setup", "Appointment / Booking Setup", "Website Design"
];

const mockActivityLog = [];

let releaseConsentLookupGate;
let signalConsentLookupStarted;
let consentLookupWasHeld = false;
const consentLookupStarted = new Promise(resolve => {
  signalConsentLookupStarted = resolve;
});
const consentLookupGate = new Promise(resolve => {
  releaseConsentLookupGate = resolve;
});

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return {
    status,
    contentType: "application/json; charset=utf-8",
    headers: {
      "Access-Control-Allow-Origin": "http://127.0.0.1:4173",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "apikey,authorization,content-type,prefer,x-client-info",
      "Access-Control-Max-Age": "600",
      ...extraHeaders
    },
    body: JSON.stringify(body)
  };
}

function testToken() {
  const base64url = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  return base64url({ alg: "HS256", typ: "JWT" }) + "." +
    base64url({
      sub: TEST_USER_ID, email: "admin-ui-test@example.invalid",
      role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600
    }) + ".isolated-test-signature";
}

function dataFor(url) {
  if (url.pathname === "/auth/v1/user") {
    return { id: TEST_USER_ID, email: "admin-ui-test@example.invalid", role: "authenticated" };
  }
  if (url.pathname === "/rest/v1/lead_campaigns") {
    return [{ id: "campaign-ui-test", campaign_key: "tender-corporate-groups-2026",
      name: "Tender & Corporate Groups", status: "active" }];
  }
  if (url.pathname === "/rest/v1/lead_campaign_prospects") return campaignProspects;
  if (url.pathname === "/rest/v1/lead_campaign_tender_evidence") return campaignTenderEvidence;
  if (url.pathname === "/rest/v1/admin_users") {
    return [
      {
        user_id: TEST_USER_ID, full_name: "Isolated Dashboard Test",
        email: "admin-ui-test@example.invalid", role: "owner", active: true,
        created_at: "2026-01-01T00:00:00Z"
      },
      {
        user_id: OTHER_TEST_USER_ID, full_name: "Other Test Admin",
        email: "other-admin-ui-test@example.invalid", role: "admin", active: true,
        created_at: "2026-01-02T00:00:00Z"
      },
      {
        user_id: "33333333-3333-4333-8333-333333333333", full_name: "Inactive Test Admin",
        email: "inactive-admin-ui-test@example.invalid", role: "admin", active: false,
        created_at: "2026-01-03T00:00:00Z"
      }
    ];
  }
  if (url.pathname === "/rest/v1/leads") {
    // Match PostgREST filtering used by the lead-email consent module.
    // Unfiltered fixture rows can incorrectly take ordinary leads through the consent path.
    if (url.searchParams.get("email_consent_required") === "eq.true") {
      return leads.filter(item => item.email_consent_required === true);
    }
    return leads;
  }
  if (url.pathname === "/rest/v1/tasks") return tasks;
  if (url.pathname === "/rest/v1/follow_ups") return followups;
  if (url.pathname === "/rest/v1/clients") return clients;
  if (url.pathname === "/rest/v1/client_projects") return [];
  if (url.pathname === "/rest/v1/quotes") return [];
  if (url.pathname === "/rest/v1/payments") return [];
  if (url.pathname === "/rest/v1/website_enquiries") return [];
  if (url.pathname === "/rest/v1/activity_log") return mockActivityLog;
  if (url.pathname === "/rest/v1/site_announcements") return [];
  if (url.pathname === "/rest/v1/invoices") return invoices;
  if (url.pathname === "/rest/v1/services") {
    // Supply the dashboard's existing catalogue so startup does not try to
    // create default services against any real backend.
    return defaultServiceNames.map((name, index) => ({
      id: "service-ui-test-" + (index + 1), name, active: true,
      category: "Synthetic test data", pricing_type: "fixed",
      default_price: 0, minimum_price: 0, maximum_price: 0,
      price_label: "Test only", recurring_interval: "none"
    }));
  }
  if (url.pathname === "/rest/v1/invoice_settings") return [];
  if (url.pathname === "/rest/v1/client_portal_requests") return [];
  if (url.pathname === "/rest/v1/lead_proposals") return [];
  if (url.pathname === "/rest/v1/client_documents") return [];
  if (url.pathname === "/rest/v1/communication_logs") return communications;
  if (url.pathname === "/rest/v1/email_messages") return emailMessages;
  if (url.pathname === "/rest/v1/lead_stage_history") return [];
  if (url.pathname === "/rest/v1/client_portal_tokens") return [];
  if (url.pathname === "/rest/v1/admin_notifications") return adminNotifications;
  if (url.pathname.startsWith("/rest/v1/")) return [];
  if (url.pathname.startsWith("/functions/v1/")) return { ok: true, items: [] };
  if (url.pathname.startsWith("/storage/v1/")) return [];
  if (url.pathname.startsWith("/auth/v1/")) return {};
  return {};
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1365, height: 1000 },
    acceptDownloads: true
  });

  await context.addInitScript(({ token }) => {
    localStorage.setItem("swayphics_admin_access_token", token);
    localStorage.setItem("swayphics_admin_current_view", "overview");
    localStorage.setItem("swayphics_admin_theme", "light");
    localStorage.removeItem("swayphics_admin_workspace_snapshot_" + "11111111-1111-4111-8111-111111111111");
  }, { token: testToken() });

  // Route all requests before they can leave the test browser. Only the local
  // static branch and the explicit Supabase mock below are allowed to respond.
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();

    // The production login page redirects to the admin subdomain. Emulate
    // that Worker locally; never send this synthetic session to Cloudflare.
    if (url.hostname === "admin.swayphics.co.za") {
      return serveAdminDomainRequest(
        route,
        path.resolve(__dirname, ".."),
        requestInfo => metrics.localAdminHostRequests.push(requestInfo)
      );
    }

    if (url.origin === "http://127.0.0.1:4173") {
      return route.continue();
    }

    if (url.origin !== SUPABASE_ORIGIN) {
      // The admin shell references these static providers for fonts and the
      // optional Supabase browser bundle. Block them rather than fetching.
      const knownStaticOrigins = new Set([
        "https://fonts.googleapis.com",
        "https://fonts.gstatic.com",
        "https://cdn.jsdelivr.net"
      ]);
      if (!knownStaticOrigins.has(url.origin)) {
        metrics.unexpectedExternalRequests.push({ method, url: request.url() });
      }
      return route.abort();
    }

    if (method === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "http://127.0.0.1:4173",
          "Access-Control-Allow-Methods": "GET, HEAD, POST, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "apikey,authorization,content-type,prefer,x-client-info",
          "Access-Control-Max-Age": "600"
        },
        body: ""
      });
    }

    if (method !== "GET" && method !== "HEAD") {
      if (method === "PATCH" && url.pathname === "/rest/v1/admin_notifications") {
        const filter = String(url.searchParams.get("id") || "");
        const id = filter.startsWith("eq.") ? decodeURIComponent(filter.slice(3)) : "";
        const body = JSON.parse(request.postData() || "{}");
        const record = adminNotifications.find(item => String(item.id) === id);
        if (record && body.is_read === true) {
          Object.assign(record, body);
          metrics.mockedTableActionWrites.push({
            method, path: url.pathname, id, is_read: record.is_read
          });
          return route.fulfill({
            status: 204,
            headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" },
            body: ""
          });
        }
      }

      // Permanent lead deletions are applied to in-memory test records only.
      // The browser cannot send these requests to a hosted Supabase project.
      if (method === "DELETE" && url.pathname === "/rest/v1/leads") {
        const filter = String(url.searchParams.get("id") || "");
        const id = filter.startsWith("eq.") ? decodeURIComponent(filter.slice(3)) : "";
        const index = leads.findIndex(item => String(item.id) === id);
        if (index >= 0) {
          const deleted = leads.splice(index, 1)[0];
          metrics.mockedTableActionWrites.push({ method, path: url.pathname, id });
          return route.fulfill(jsonResponse([deleted]));
        }
        return route.fulfill(jsonResponse([]));
      }

      // Other safe bulk-delete tables use the same per-record return=representation contract.
      const bulkDeleteTables = {
        "/rest/v1/tasks": tasks,
        "/rest/v1/follow_ups": followups,
        "/rest/v1/communication_logs": communications
      };
      if (method === "DELETE" && Object.prototype.hasOwnProperty.call(bulkDeleteTables, url.pathname)) {
        const filter = String(url.searchParams.get("id") || "");
        const id = filter.startsWith("eq.") ? decodeURIComponent(filter.slice(3)) : "";
        const records = bulkDeleteTables[url.pathname];
        const index = records.findIndex(item => String(item.id) === id);
        if (index >= 0) {
          const deleted = records.splice(index, 1)[0];
          metrics.mockedTableActionWrites.push({ method, path: url.pathname, id });
          return route.fulfill(jsonResponse([deleted]));
        }
        return route.fulfill(jsonResponse([]));
      }

      if (method === "POST" && url.pathname === "/functions/v1/sync-email-inbox") {
        metrics.mockedStartupCalls.push({ method, path: url.pathname });
        return route.fulfill(jsonResponse({ success: true, synced: 0, unread: 0 }));
      }

      // Client 360 retrieves onboarding uploads through a POST-based read
      // endpoint. Stub it separately from mutation tracking so this real
      // read operation never reaches Supabase during the synthetic browser run.
      if (method === "POST" && url.pathname === "/functions/v1/admin-client-onboarding-assets") {
        const payload = JSON.parse(request.postData() || "{}");
        metrics.mockedReadOnlyFunctionCalls.push({
          method,
          path: url.pathname,
          client_id: String(payload.client_id || ""),
          limit: Number(payload.limit || 0)
        });
        return route.fulfill(jsonResponse({ ok: true, files: [] }));
      }

      if (method === "POST" && url.pathname === "/functions/v1/delete-email-messages") {
        const payload = JSON.parse(request.postData() || "{}");
        const requestedIds = Array.isArray(payload.message_ids) ? payload.message_ids.map(String) : [];
        const removed = emailMessages.filter(item => requestedIds.includes(String(item.id)));
        for (let index = emailMessages.length - 1; index >= 0; index -= 1) {
          if (requestedIds.includes(String(emailMessages[index].id))) emailMessages.splice(index, 1);
        }
        metrics.mockedTableActionWrites.push({
          method, path: url.pathname, ids: requestedIds.slice()
        });
        return route.fulfill(jsonResponse({
          success: true,
          deleted_ids: removed.map(item => String(item.id)),
          mailbox_messages_removed: removed.filter(item => item.direction === "inbound").length,
          dashboard_records_removed: removed.length
        }));
      }

      if (method === "PATCH" && url.pathname === "/rest/v1/email_messages") {
        const threadFilter = String(url.searchParams.get("thread_id") || "");
        const threadId = threadFilter.startsWith("eq.") ? decodeURIComponent(threadFilter.slice(3)) : "";
        const directionFilter = String(url.searchParams.get("direction") || "");
        const body = JSON.parse(request.postData() || "{}");
        const changed = emailMessages.filter(item =>
          String(item.thread_id) === threadId &&
          (!directionFilter || item.direction === directionFilter.slice(3))
        );
        if (threadId && typeof body.is_read === "boolean" && changed.length) {
          changed.forEach(item => Object.assign(item, body));
          metrics.mockedTableActionWrites.push({
            method, path: url.pathname, thread_id: threadId,
            is_read: body.is_read, updated_ids: changed.map(item => String(item.id))
          });
          return route.fulfill({
            status: 204,
            headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" },
            body: ""
          });
        }
      }

      // Completion requests are applied to in-memory test arrays only.
      // Playwright intercepts them before a request can leave this browser.
      if (method === "PATCH" && url.pathname === "/rest/v1/tasks") {
        const filter = String(url.searchParams.get("id") || "");
        const id = filter.startsWith("eq.") ? filter.slice(3) : "";
        const body = JSON.parse(request.postData() || "{}");
        const record = tasks.find(item => String(item.id) === id);
        if (record && body.status === "completed") {
          Object.assign(record, body);
          metrics.mockedTableActionWrites.push({ method, path: url.pathname, id, status: body.status });
          return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" }, body: "" });
        }
      }
      if (method === "PATCH" && url.pathname === "/rest/v1/follow_ups") {
        const filter = String(url.searchParams.get("id") || "");
        const id = filter.startsWith("eq.") ? filter.slice(3) : "";
        const body = JSON.parse(request.postData() || "{}");
        const record = followups.find(item => String(item.id) === id);
        if (record && body.status === "completed") {
          Object.assign(record, body);
          metrics.mockedTableActionWrites.push({ method, path: url.pathname, id, status: body.status });
          return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" }, body: "" });
        }
      }
      if (method === "PATCH" && url.pathname === "/rest/v1/leads") {
        const filter = String(url.searchParams.get("id") || "");
        const id = filter.startsWith("eq.") ? filter.slice(3) : "";
        const body = JSON.parse(request.postData() || "{}");
        const record = leads.find(item => String(item.id) === id);
        if (record && (body.status === "contacted" || Object.prototype.hasOwnProperty.call(body, "last_contacted_at"))) {
          Object.assign(record, body);
          metrics.mockedTableActionWrites.push({ method, path: url.pathname, id, status: body.status, fields: Object.keys(body) });
          return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" }, body: "" });
        }
      }
      if (method === "POST" && url.pathname === "/rest/v1/rpc/begin_swayphics_lead_consent_request") {
        const body = JSON.parse(request.postData() || "{}");
        const record = leads.find(item => String(item.id) === String(body.p_lead_id));
        if (record && record.email_consent_required === true && record.email_consent_status === "not_requested") {
          record.email_consent_status = "sending";
          record.email_consent_channel = null;
          if (record.status === "new") record.status = "contacted";
          metrics.mockedTableActionWrites.push({
            method,
            path: url.pathname,
            id: record.id,
            status: record.status,
            email_consent_status: record.email_consent_status
          });
          return route.fulfill(jsonResponse({
            success: true,
            lead_id: record.id,
            email_consent_status: record.email_consent_status,
            lead_status: record.status,
            awaiting_channel_selection: true
          }));
        }
      }
      if (method === "POST" && url.pathname === "/rest/v1/rpc/set_swayphics_lead_manual_contact") {
        const body = JSON.parse(request.postData() || "{}");
        const record = leads.find(item => String(item.id) === String(body.p_lead_id));
        if (record) {
          record.contacted_manually = body.p_contacted === true;
          metrics.mockedTableActionWrites.push({
            method,
            path: url.pathname,
            id: record.id,
            contacted_manually: record.contacted_manually
          });
          return route.fulfill(jsonResponse([record]));
        }
      }

      if (method === "POST" && url.pathname === "/rest/v1/activity_log") {
        const body = JSON.parse(request.postData() || "{}");
        mockActivityLog.push(Object.assign({ id: "activity-ui-test-" + (mockActivityLog.length + 1) }, body));
        metrics.mockedTableActionWrites.push({ method, path: url.pathname, entity_type: body.entity_type, entity_id: body.entity_id });
        return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" }, body: "" });
      }

      // These dashboard startup routines normally make a POST call.
      // Intercept and stub them before the request can reach Supabase. They
      // are not part of table-control interactions and must never touch data
      // in this isolated browser run.
      if (method === "POST" && url.pathname === "/rest/v1/rpc/generate_admin_due_notifications") {
        metrics.mockedStartupCalls.push({ method, path: url.pathname });
        return route.fulfill({
          status: 204,
          headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" },
          body: ""
        });
      }
      if (method === "POST" && url.pathname === "/rest/v1/rpc/process_swayphics_stale_leads") {
        metrics.mockedStartupCalls.push({ method, path: url.pathname });
        return route.fulfill(jsonResponse(0));
      }
      if (method === "POST" && url.pathname === "/rest/v1/rpc/get_swayphics_automation_status") {
        metrics.mockedStartupCalls.push({ method, path: url.pathname });
        return route.fulfill(jsonResponse([]));
      }
      if (method === "POST" && url.pathname === "/rest/v1/rpc/get_swayphics_automation_run_history") {
        metrics.mockedStartupCalls.push({ method, path: url.pathname });
        return route.fulfill(jsonResponse([{
          run_id: 1,
          job_name: "swayphics-stale-lead-followups",
          started_at: "2026-11-08T06:30:00Z",
          finished_at: "2026-11-08T06:30:00.050Z",
          duration_ms: 50,
          run_status: "succeeded",
          result_summary: "Completed successfully."
        }]));
      }
      if (method === "POST" && url.pathname === "/rest/v1/services") {
        metrics.mockedStartupCalls.push({ method, path: url.pathname });
        return route.fulfill({
          status: 204,
          headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" },
          body: ""
        });
      }
      metrics.apiMutationsBlocked.push({ method, path: url.pathname });
      return route.fulfill(jsonResponse({ error: "Read-only dashboard browser test: unexpected mutations are disabled." }, 405));
    }

    if (
      method === "GET" &&
      url.pathname === "/rest/v1/leads" &&
      url.searchParams.get("email_consent_required") === "eq.true"
    ) {
      // Hold the consent lookup until the synthetic Email click has been
      // intercepted, so this test exercises the real startup race.
      consentLookupWasHeld = true;
      signalConsentLookupStarted();
      await consentLookupGate;
    }

    metrics.apiReads += 1;
    return route.fulfill(jsonResponse(dataFor(url)));
  });

  const page = await context.newPage();
  page.on("pageerror", error => metrics.pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") metrics.consoleErrors.push(message.text());
  });

  try {
    await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.locator("#sway-admin-workspace .sway-workspace-shell").waitFor({ timeout: 30000 });
    await page.locator("#sway-workspace-main").waitFor({ timeout: 30000 });
    const initialHero = page.locator("#sway-workspace-main .sway-overview-hero");
    await initialHero.waitFor({ state: "visible", timeout: 20000 });
    assert.ok((await initialHero.locator("#sway-overview-hero-title").innerText()).includes("Isolated Dashboard Test"),
      "the Overview hero should greet the authenticated synthetic test user");
    assert.equal(await initialHero.locator(".sway-overview-hero-metric").count(), 4,
      "the Overview hero should render all four existing operational metrics");
    assert.equal(await initialHero.locator('[data-quick="task"]').count(), 1,
      "the hero should expose the existing quick-create task action");
    assert.equal(await initialHero.locator('[data-quick="lead"]').count(), 1,
      "the hero should expose the existing quick-create lead action");

    // Exercise the real notification click handler against a synthetic UUID
    // target. Both the notification read update and all data reads stay inside
    // the in-memory Playwright route above; no hosted Supabase request is made.
    await page.locator("#sway-notification-toggle").click();
    const notificationAction = page.locator(
      '#sway-notification-list [data-notification-open][data-notification-key="55555555-5555-4555-8555-555555555555"]'
    );
    await notificationAction.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(
      await notificationAction.getAttribute("data-notification-entity-id"),
      "44444444-4444-4444-8444-444444444444",
      "the notification row should retain the exact stored client ID"
    );
    await notificationAction.click();
    const clientDetails = page.locator("#sway-client360-modal");
    await clientDetails.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(
      (await clientDetails.locator("#sway-client360-title").innerText()).trim(),
      "Notification Target Client",
      "opening the notification should show the exact client referenced by entity_id"
    );
    assert.equal(adminNotifications[0].is_read, true,
      "opening the notification should mark only the selected persistent notification read");
    assert.ok(metrics.mockedTableActionWrites.some(item =>
      item.method === "PATCH" &&
      item.path === "/rest/v1/admin_notifications" &&
      item.id === "55555555-5555-4555-8555-555555555555" &&
      item.is_read === true
    ), "the selected notification read update must be intercepted by the in-memory mock");
    await clientDetails.locator("[data-close-client360]").last().click();
    await clientDetails.waitFor({ state: "detached", timeout: 5000 });

    // The Clients view now uses cards while retaining the Client 360 entry point.
    const clientCards = page.locator("#sway-workspace-main .sway-record-card");
    assert.equal(await clientCards.count(), clients.length,
      "the Clients page should render one responsive card per client");
    const alphaClientCard = clientCards.filter({ hasText: "Alpha Client" });
    assert.equal(await alphaClientCard.locator('.sway-record-card-open[data-client360="client-alpha"]').count(), 1,
      "each client card should expose its Client 360 action");
    assert.equal(await alphaClientCard.locator('[data-archive-client="client-alpha"]').count(), 1,
      "the card's Actions menu should preserve client archiving");
    assert.equal(await alphaClientCard.locator('[data-new-project-client="client-alpha"]').count(), 1,
      "the card's Actions menu should preserve project creation");
    await alphaClientCard.locator('.sway-record-card-open[data-client360="client-alpha"]').click();
    const alphaClientDetails = page.locator("#sway-client360-modal");
    await alphaClientDetails.waitFor({ state: "visible", timeout: 5000 });
    assert.equal((await alphaClientDetails.locator("#sway-client360-title").innerText()).trim(), "Alpha Client",
      "opening a client card should open the correct Client 360 profile");

    async function assertClient360FitsViewport(label) {
      const layout = await alphaClientDetails.evaluate(modal => {
        const card = modal.querySelector(".sway-client360-card");
        const backdrop = modal.querySelector(".sway-client360-backdrop");
        const rect = card.getBoundingClientRect();
        const backdropStyle = getComputedStyle(backdrop);
        const cardStyle = getComputedStyle(card);
        return {
          parentTag: modal.parentElement.tagName,
          clientId: modal.getAttribute("data-client-id"),
          viewportWidth: document.documentElement.clientWidth,
          viewportHeight: document.documentElement.clientHeight,
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          overflowY: cardStyle.overflowY,
          backdropColor: backdropStyle.backgroundColor,
          backdropFilter: backdropStyle.backdropFilter,
          cardFilter: cardStyle.backdropFilter
        };
      });
      assert.equal(layout.parentTag, "BODY",
        label + ": Client 360 must be mounted outside dashboard containers that can crop fixed overlays");
      assert.equal(layout.clientId, "client-alpha",
        label + ": Client 360 must retain its client identity for the onboarding-assets observer");
      assert.ok(layout.left >= -1 && layout.top >= -1 &&
        layout.right <= layout.viewportWidth + 1 && layout.bottom <= layout.viewportHeight + 1,
        label + ": the Client 360 card must remain completely inside the visible viewport");
      assert.equal(layout.overflowY, "auto",
        label + ": long Client 360 content must scroll inside the card");
      assert.equal(layout.backdropColor, "rgba(0, 0, 0, 0)",
        label + ": the overlay must not darken the dashboard background");
      assert.equal(layout.backdropFilter, "none",
        label + ": the overlay must not blur the dashboard background");
      assert.equal(layout.cardFilter, "none",
        label + ": the card must not apply a backdrop blur");
    }

    await assertClient360FitsViewport("desktop");
    // Resize the same open dialog at each mobile breakpoint. This verifies
    // responsive reflow without repeating onboarding-asset reads or changing
    // the client record under test.
    for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
      await page.setViewportSize(viewport);
      await assertClient360FitsViewport("mobile " + viewport.width + "px");
    }
    await page.setViewportSize({ width: 1365, height: 1000 });
    await alphaClientDetails.locator("[data-close-client360]").last().click();
    await alphaClientDetails.waitFor({ state: "detached", timeout: 5000 });

    async function navigate(view, group) {
      const toggle = page.locator('[data-nav-group-toggle="' + group + '"]').first();
      if (await toggle.count()) {
        await toggle.waitFor({ state: "visible", timeout: 10000 });
        if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      }
      const button = page.locator('[data-view="' + view + '"]').first();
      await button.waitFor({ state: "visible", timeout: 15000 });
      await button.click();
      assert.equal(
        await page.locator(".sway-sidebar-nav-menu-layer [data-nav-menu]:visible").count(),
        0,
        "selecting a destination must close the top-navigation expanded navigation group so it cannot cover page controls"
      );
      await page.locator('[data-admin-table-search-input="' + view + '"]').waitFor({
        state: "visible", timeout: 20000
      });
      await page.locator('[data-admin-table-row="' + view + '"]').first().waitFor({ timeout: 10000 });
    }

    // Exercise Insights against the synthetic lead and stage-history records.
    const overviewNavToggle = page.locator('[data-nav-group-toggle="overview"]').first();
    if ((await overviewNavToggle.getAttribute("aria-expanded")) !== "true") await overviewNavToggle.click();
    await page.locator('[data-view="insights"]').first().click();
    const insightsMain = page.locator("#sway-workspace-main");
    await insightsMain.getByText("Lead conversion analytics", { exact: true }).waitFor({ state: "visible", timeout: 15000 });
    const conversionHeaders = (await insightsMain.locator(".sway-lead-conversion-panel th").allTextContents())
      .map(value => value.replace(/\\s+/g, " ").trim().toLowerCase());
    assert.ok(conversionHeaders.includes("leads ever entering stage"), "Insights should show historical lead-stage movement.");
    assert.ok(conversionHeaders.includes("currently here"), "Insights should show current lead counts by stage.");

    const settingsNavigation = page.locator('[data-view="settings"]').first();
    await settingsNavigation.waitFor({ state: "visible", timeout: 15000 });
    await settingsNavigation.click();
    const runFollowupScan = page.locator('#sway-settings-expanded [data-action="run-stale-lead-automation"]');
    await runFollowupScan.waitFor({ state: "visible", timeout: 20000 });
    const staleLeadScanPath = "/rest/v1/rpc/process_swayphics_stale_leads";
    if (!metrics.mockedStartupCalls.some(item => item.path === staleLeadScanPath)) {
      await page.waitForResponse(response => {
        try { return new URL(response.url()).pathname === staleLeadScanPath; }
        catch (error) { return false; }
      }, { timeout: 10000 });
    }
    const followupScanCallsBefore = metrics.mockedStartupCalls.filter(item =>
      item.path === "/rest/v1/rpc/process_swayphics_stale_leads"
    ).length;

    const cancelScanDialog = page.waitForEvent("dialog");
    const triggerCancelledScan = runFollowupScan.evaluate(button => button.click());
    const cancelledScan = await cancelScanDialog;
    assert.match(cancelledScan.message(), /No email or WhatsApp messages will be sent/i,
      "the on-demand scan confirmation must disclose that it does not send messages");
    await cancelledScan.dismiss();
    await triggerCancelledScan;
    assert.equal(metrics.mockedStartupCalls.filter(item =>
      item.path === "/rest/v1/rpc/process_swayphics_stale_leads"
    ).length, followupScanCallsBefore,
      "cancelling the follow-up scan must not invoke the automation RPC");

    const acceptScanDialog = page.waitForEvent("dialog");
    const triggerAcceptedScan = runFollowupScan.evaluate(button => button.click());
    const acceptedScan = await acceptScanDialog;
    await acceptedScan.accept();
    await triggerAcceptedScan;
    await page.waitForFunction(() =>
      (document.querySelector("[data-sales-automation-status]")?.textContent || "")
        .includes("Scan complete. 0 pending follow-ups created.")
    );
    assert.equal(metrics.mockedStartupCalls.filter(item =>
      item.path === "/rest/v1/rpc/process_swayphics_stale_leads"
    ).length, followupScanCallsBefore + 1,
      "confirming the follow-up scan must invoke the existing authenticated RPC exactly once");

    await navigate("leads", "crm");

    // Exercise the dedicated Tender & Corporate Groups tab using only
    // synthetic prospect records and the in-memory Supabase route.
    const campaignMountDiagnostics = await page.evaluate(() => {
      const root = document.querySelector("#sway-workspace-main");
      const heading = root && root.querySelector(".sway-workspace-heading-copy h1, .sway-workspace-heading-copy h2");
      const tabs = document.getElementById("sway-tender-campaign-tabs");
      return {
        moduleLoaded: !!window.swayphicsTenderCampaignLoaded,
        rootFound: !!root,
        headingText: heading ? heading.textContent.trim() : null,
        headingParent: heading && heading.parentElement ? heading.parentElement.outerHTML.slice(0, 900) : null,
        rootDirectChildren: root ? Array.from(root.children).map(node => ({
          tag: node.tagName, className: node.className, id: node.id
        })) : [],
        tabsPresent: !!tabs,
        tabsConnected: !!(tabs && tabs.isConnected),
        panelPresent: !!document.getElementById("sway-tender-campaign-panel"),
        scriptLoaded: Array.from(document.scripts).some(node => node.src.includes("tender-corporate-groups.js"))
      };
    });
    const tenderTab = page.locator('[data-sway-tender-mode="campaign"]');
    await tenderTab.waitFor({ state: "visible", timeout: 10000 }).catch(async error => {
      throw new Error("Campaign tab did not mount: " + JSON.stringify(campaignMountDiagnostics) +
        "; page errors: " + JSON.stringify(metrics.pageErrors) + "; console errors: " +
        JSON.stringify(metrics.consoleErrors) + "; cause: " + error.message);
    });
    assert.ok((await tenderTab.innerText()).includes("Tender & Corporate Groups"),
      "the dedicated campaign tab should appear inside Leads");
    await tenderTab.click();
    assert.equal(
      (await page.locator("#sway-workspace-main .sway-workspace-heading-copy h1, .sway-workspace-heading-copy h2").innerText()).trim(),
      "Leads",
      "the existing Leads heading should remain visible when the campaign tab is active"
    );
    const tenderPanel = page.locator("#sway-tender-campaign-panel");
    await tenderPanel.waitFor({ state: "visible", timeout: 10000 });
    await tenderPanel.locator(".sway-tender-table tbody tr").first().waitFor({ state: "visible", timeout: 10000 });
    assert.equal(await tenderPanel.locator(".sway-tender-table tbody tr").count(), 2,
      "the campaign workspace should load and display the two synthetic prospect records");
    assert.ok((await tenderPanel.innerText()).includes("Tender Workspace Test Holdings"),
      "the campaign table should render the company name from its campaign prospect record");
    assert.ok((await tenderPanel.innerText()).includes("Email marketing remains locked until permission is recorded."),
      "the campaign should clearly disclose that marketing outreach is permission-gated");
    await tenderPanel.locator('[data-sway-tender-open="prospect-ui-test-1"]').click();
    const prospectDetail = tenderPanel.locator(".sway-tender-detail");
    await prospectDetail.waitFor({ state: "visible", timeout: 5000 });
    assert.ok((await prospectDetail.innerText()).includes("Synthetic Municipality"),
      "the prospect profile should show the recorded procuring institution");
    assert.ok((await prospectDetail.innerText()).includes("Original workbook qualification score"),
      "the prospect profile should explain the original workbook score");
    assert.ok((await prospectDetail.innerText()).includes("85/100"),
      "the prospect profile should show the original workbook qualification score");
    assert.equal(await prospectDetail.locator(".sway-tender-evidence-record").count(), 2,
      "the prospect profile should list all linked individual tender records");
    assert.ok((await prospectDetail.innerText()).includes("Confirmed Awardee"),
      "individual tender evidence should preserve the procurement role");
    assert.equal(
      await prospectDetail.locator(".sway-tender-evidence-record a").first().getAttribute("href"),
      "https://example.invalid/tender-evidence",
      "the tender record should expose its evidence source link"
    );
    assert.equal(
      await prospectDetail.locator(".sway-tender-source-list a").first().getAttribute("href"),
      "https://example.invalid/source",
      "the prospect profile should expose the recorded research evidence URL"
    );
    assert.ok((await prospectDetail.innerText()).includes("not requested"),
      "the prospect profile should show that marketing consent has not been requested");
    await tenderPanel.locator('[data-sway-tender-search]').fill("Second Tender Test Group");
    assert.equal(await tenderPanel.locator(".sway-tender-table tbody tr").count(), 1,
      "campaign search should filter prospects by business name");
    assert.ok((await tenderPanel.innerText()).includes("Second Tender Test Group"),
      "filtered campaign results should show the matching prospect");
    await page.locator('[data-sway-tender-mode="standard"]').click();
    const standardLeadView = page.locator("#sway-workspace-main");
    await standardLeadView.locator('[data-admin-table-row="leads"]').first().waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await standardLeadView.locator('[data-admin-table-row="leads"]').count(), 4,
      "switching back to Standard Leads should restore all existing CRM lead records");

    const leadView = page.locator("#sway-workspace-main");
    const leadRows = leadView.locator('[data-admin-table-row="leads"]');
    assert.equal(await leadRows.count(), 4, "the actual Leads view should render all synthetic lead records");

    const alphaValueCell = leadRows.filter({ hasText: "Alpha Studio" }).locator(".sway-lead-card-value");
    assert.equal(await alphaValueCell.count(), 1,
      "each lead should render its estimated value in a dedicated amount cell");
    assert.equal(await alphaValueCell.evaluate(el => getComputedStyle(el).whiteSpace), "nowrap",
      "grouped ZAR lead values must stay on one line instead of splitting the final zero onto another line");
    assert.ok(parseFloat(await alphaValueCell.evaluate(el => getComputedStyle(el).minWidth)) >= 100,
      "the lead amount cell must reserve enough width for a grouped currency value");

    // Exercise the exact lead-card Email action at a mobile viewport. The
    // composer must open without forcing focus or moving the viewport.
    await page.setViewportSize({ width: 390, height: 844 });
    const zuluLeadCard = leadRows.filter({ hasText: "Zulu Market" });
    const cardEmailAction = zuluLeadCard.locator('[data-lead-email-id="lead-zulu"]');
    assert.equal(await cardEmailAction.count(), 1,
      "a lead card with an email address should expose its direct Email action");
    await cardEmailAction.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForFunction(() => {
      const button = document.querySelector('[data-lead-email-id="lead-zulu"]');
      return Boolean(button && typeof button.onclick === "function");
    }, null, { timeout: 5000 });
    const emailHandlerState = await cardEmailAction.evaluate(button => ({
      connected: button.isConnected,
      disabled: button.disabled,
      handlerBound: typeof button.onclick === "function",
      leadId: button.dataset.leadEmailId
    }));
    await consentLookupStarted;
    assert.equal(consentLookupWasHeld, true,
      "the consent module should still be waiting for its cohort lookup before this click");

    const emailComposer = page.locator(".sway-email-composer");
    await cardEmailAction.click();
    assert.equal(await emailComposer.count(), 0,
      "the composer should wait until the consent check has completed");
    releaseConsentLookupGate();
    await emailComposer.waitFor({ state: "visible", timeout: 5000 });
    const consentUiState = await cardEmailAction.evaluate(button => ({
      label: button.textContent.trim(),
      chip: button.parentElement.querySelector(".sway-lead-consent-chip")?.textContent.trim() || ""
    }));
    assert.deepEqual(consentUiState, {
      label: "Awaiting consent",
      chip: "Awaiting consent"
    }, "starting the one-time consent request should immediately replace the action and status with Awaiting consent");
    assert.equal(leads.find(item => item.id === "lead-zulu").status, "contacted",
      "starting the consent workflow should move a New lead to Contacted");
    assert.ok(metrics.mockedTableActionWrites.some(item =>
      item.path === "/rest/v1/rpc/begin_swayphics_lead_consent_request" &&
      item.id === "lead-zulu" && item.status === "contacted"
    ), "the dashboard should start consent through the guarded database RPC");
    // Let MutationObserver callbacks settle. A repeated annotation mutation
    // previously created an endless callback loop and locked the browser tab.
    await page.waitForTimeout(150);
    assert.equal(await emailComposer.isVisible(), true,
      "the page should remain responsive after the consent-required composer opens");
    const composerCard = emailComposer.locator(".sway-email-composer-card");
    const composerBounds = await composerCard.boundingBox();
    assert.ok(composerBounds && composerBounds.y >= 0 && composerBounds.y + composerBounds.height <= 844,
      "the email composer should fit within the mobile viewport");
    assert.equal(await emailComposer.locator("#sway-email-message").count(), 1,
      "the mobile email composer should render its message field");
    assert.equal(await emailComposer.evaluate(el => el.contains(document.activeElement)), false,
      "opening the lead-card Email action must not autofocus a field or open the mobile keyboard");
    await emailComposer.locator("button[data-close-email-composer]").first().click();
    await emailComposer.waitFor({ state: "detached", timeout: 5000 });
    await page.setViewportSize({ width: 1365, height: 1000 });

    const alphaLeadCard = leadRows.filter({ hasText: "Alpha Studio" });
    assert.equal(await alphaLeadCard.locator(".sway-lead-card-open").count(), 1,
      "each lead card should expose one primary full-details action");
    await alphaLeadCard.locator(".sway-lead-card-open").click();
    const leadProfile = page.locator(".sway-lead-profile-modal");
    await leadProfile.waitFor({ state: "visible", timeout: 5000 });
    assert.equal((await leadProfile.locator(".sway-modal-header h3").innerText()).trim(), "Alpha Studio",
      "opening the lead card should show the selected lead profile, not the editor");
    for (const content of [
      "Sam Dube", '=HYPERLINK("https://example.invalid","Open")',
      "The public website is missing a clear service enquiry path.",
      "The contact route is difficult to find and the service offer is not explained.",
      "Build a focused website with a prominent enquiry flow.",
      "Website design and development; booking or enquiry flow",
      "Synthetic internal note for the isolated browser test.",
      "Synthetic website enquiry", "Send follow-up"
    ]) {
      assert.ok((await leadProfile.innerText()).includes(content),
        "the full lead profile should display " + content);
    }
    assert.equal(await leadProfile.locator("#sway-field-business_name").count(), 0,
      "opening a lead card should be read-only and must not open editable inputs");
    assert.equal(await leadProfile.locator('[data-lead-profile-action="edit"]').count(), 2,
      "the profile should expose Edit lead actions without making the profile itself editable");

    await leadProfile.locator('[data-lead-profile-action="edit"]').first().click();
    await leadProfile.waitFor({ state: "detached", timeout: 5000 });
    const leadEditorModal = page.locator(".sway-modal");
    await leadEditorModal.waitFor({ state: "visible", timeout: 5000 });
    assert.equal((await leadEditorModal.locator(".sway-modal-header h3").innerText()).trim(), "Edit Lead",
      "the profile's Edit lead action should open the existing editor");
    for (const field of [
      "business_name", "contact_name", "email", "phone", "service_interest",
      "business_assessment", "research_findings", "swayphics_solution",
      "recommended_services", "research_sources", "notes"
    ]) {
      assert.equal(await leadEditorModal.locator("#sway-field-" + field).count(), 1,
        "the lead editor should continue exposing " + field);
    }
    await leadEditorModal.locator(".sway-modal-close").click();
    await leadEditorModal.waitFor({ state: "detached", timeout: 5000 });

    const contactToggleLeadRow = leadRows.filter({ hasText: "Contact Toggle Fixture" });
    await contactToggleLeadRow.locator(".sway-lead-actions-menu > summary").click();
    // Lead action menus are portalled to document.body to escape table clipping,
    // so locate this unique fixture action globally rather than under its source row.
    const contactToggle = page.locator('[data-toggle-lead-contacted="lead-contact-toggle"]');
    await contactToggle.waitFor({ state: "visible", timeout: 5000 });
    assert.equal((await contactToggle.textContent()).trim(), "Mark as contacted",
      "the lead Actions expanded navigation group should offer a manual contacted mark when no outbound log exists");
    await contactToggle.click();
    await page.waitForFunction(() => {
      const button = document.querySelector('[data-toggle-lead-contacted="lead-contact-toggle"]');
      return button && button.textContent.trim() === "Undo contacted mark";
    });
    assert.equal(leads.find(item => item.id === "lead-contact-toggle").contacted_manually, true,
      "marking a lead as contacted should update only the in-memory mocked lead");

    await leadView.locator('[data-admin-table-search-input="leads"]').fill("lee@example.invalid");
    const visibleLeadRows = leadView.locator('[data-admin-table-row="leads"]:visible');
    assert.equal(await visibleLeadRows.count(), 1,
      "the actual dashboard should show only one lead after email search");
    assert.equal(await visibleLeadRows.filter({ hasText: "Zulu Market" }).count(), 1,
      "the actual dashboard should search lead emails");
    assert.equal(await visibleLeadRows.filter({ hasText: "Alpha Studio" }).count(), 0,
      "the actual dashboard should hide non-matching lead rows");

    await leadView.locator('[data-admin-table-search-input="leads"]').fill("");
    await leadView.locator('[data-admin-table-filter="leads"]').selectOption("new");
    assert.equal(await leadRows.filter({ visible: true }).count(), 2,
      "the actual dashboard should filter leads by status while retaining follow-up-stage leads separately");
    await leadView.locator('[data-admin-table-filter="leads"]').selectOption("all");
    const leadAssigneeFilter = leadView.locator('[data-admin-table-assignee-filter="leads"]');
    await leadAssigneeFilter.selectOption("me");
    assert.equal(await leadRows.filter({ visible: true }).count(), 1);
    assert.ok((await leadRows.filter({ visible: true }).first().innerText()).includes("Alpha Studio"));
    await leadAssigneeFilter.selectOption("unassigned");
    assert.equal(await leadRows.filter({ visible: true }).count(), 1);
    assert.ok((await leadRows.filter({ visible: true }).first().innerText()).includes("Zulu Market"));
    await leadAssigneeFilter.selectOption("user:" + OTHER_TEST_USER_ID);
    assert.equal(await leadRows.filter({ visible: true }).count(), 2);
    assert.equal(await leadAssigneeFilter.locator('option[value="user:33333333-3333-4333-8333-333333333333"]').count(), 0);
    await leadAssigneeFilter.selectOption("all");
    await leadView.locator('[data-admin-table-sort="leads"]').selectOption("business_asc");
    assert.ok((await leadRows.first().innerText()).includes("Alpha Studio"),
      "the actual dashboard should sort lead rows by business name");

    await leadView.locator('[data-admin-table-filter="leads"]').selectOption("new");
    await leadView.locator('[data-admin-table-search-input="leads"]').fill("alpha");
    assert.equal(await leadRows.filter({ visible: true }).count(), 1,
      "combined search and status filters should narrow the list before reset");
    const resetFilters = leadView.locator('[data-admin-table-reset-filters="leads"]');
    assert.equal(await resetFilters.isEnabled(), true,
      "the reset action should become enabled when a search or status filter is active");
    await resetFilters.click();
    assert.equal(await leadView.locator('[data-admin-table-search-input="leads"]').inputValue(), "",
      "reset should clear the text search");
    assert.equal(await leadView.locator('[data-admin-table-filter="leads"]').inputValue(), "all",
      "reset should restore All statuses");
    assert.equal(await leadRows.filter({ visible: true }).count(), 4,
      "reset should restore all active leads");
    assert.equal(await leadView.locator('[data-admin-table-sort="leads"]').inputValue(), "business_asc",
      "reset should preserve the selected sort order");
    assert.equal(await resetFilters.isEnabled(), false,
      "reset should disable itself when no search or status filter remains");

    await leadView.locator('[data-admin-table-search-input="leads"]').fill("alpha");
    await leadView.locator('[data-admin-table-select-all="leads"]').check();
    assert.ok((await leadView.locator('[data-admin-table-selected-count="leads"]').innerText()).includes("1 selected"),
      "select-all should select only currently visible rows");

    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      leadView.locator('[data-admin-table-bulk-action="export"]').click()
    ]);
    const csvPath = await csvDownload.path();
    assert.ok(csvPath, "selected lead export should create a file");
    const csv = fs.readFileSync(csvPath, "utf8");
    assert.ok(csv.includes('"\'=HYPERLINK(""https://example.invalid"",""Open"")"'),
      "CSV export should neutralise formula-like values in the actual dashboard flow");

    await leadView.locator('[data-admin-table-clear-selection="leads"]').click();
    assert.equal(await leadView.locator('[data-admin-table-bulk-toolbar="leads"]').isVisible(), false,
      "clear selection should hide the bulk toolbar");
    await leadView.locator('[data-admin-table-search-input="leads"]').fill("");
    // Allow the dashboard's initial visual intro to finish before saving screenshots.
    await page.waitForTimeout(11000);
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "dashboard-leads-desktop.png"), fullPage: true });

    await navigate("followups", "crm");
    const followupRows = page.locator('#sway-workspace-main [data-admin-table-row="followups"]');
    const followupDateFilter = page.locator('[data-admin-table-date-filter="followups"]');
    const followupAssigneeFilter = page.locator('[data-admin-table-assignee-filter="followups"]');
    assert.equal(await followupRows.count(), 3, "the actual Follow-ups view should render synthetic follow-ups");
    await followupAssigneeFilter.selectOption("me");
    assert.equal(await followupRows.filter({ visible: true }).count(), 1);
    assert.ok((await followupRows.filter({ visible: true }).first().innerText()).includes("Bravo Cafe"));
    await followupAssigneeFilter.selectOption("unassigned");
    assert.equal(await followupRows.filter({ visible: true }).count(), 1);
    await followupAssigneeFilter.selectOption("user:" + OTHER_TEST_USER_ID);
    assert.equal(await followupRows.filter({ visible: true }).count(), 1);
    assert.ok((await followupRows.filter({ visible: true }).first().innerText()).includes("Alpha Studio"));
    await followupAssigneeFilter.selectOption("all");
    await followupDateFilter.selectOption("overdue");
    assert.equal(await followupRows.filter({ visible: true }).count(), 1,
      "the Follow-ups date filter should isolate the overdue pending follow-up");
    assert.ok((await followupRows.filter({ visible: true }).first().innerText()).includes("Bravo Cafe"),
      "the overdue follow-up should retain its linked contact");
    await followupDateFilter.selectOption("today");
    assert.equal(await followupRows.filter({ visible: true }).count(), 0,
      "the Follow-ups today filter should not show overdue or future records");
    await followupDateFilter.selectOption("upcoming");
    assert.equal(await followupRows.filter({ visible: true }).count(), 1,
      "the Follow-ups upcoming filter should show the future pending follow-up");
    assert.ok((await followupRows.filter({ visible: true }).first().innerText()).includes("Alpha Studio"),
      "the upcoming follow-up should retain its linked contact");
    await followupDateFilter.selectOption("all");
    await page.locator('[data-admin-table-filter="followups"]').selectOption("pending");
    assert.equal(await followupRows.filter({ visible: true }).count(), 2,
      "the actual Follow-ups view should combine date and status filtering");

    await navigate("tasks", "delivery");
    const taskRows = page.locator('#sway-workspace-main [data-admin-table-row="tasks"]');
    const taskDateFilter = page.locator('[data-admin-table-date-filter="tasks"]');
    const taskAssigneeFilter = page.locator('[data-admin-table-assignee-filter="tasks"]');
    assert.equal(await taskRows.count(), 3, "the actual Tasks view should render synthetic tasks");
    await taskAssigneeFilter.selectOption("me");
    assert.equal(await taskRows.filter({ visible: true }).count(), 1);
    assert.ok((await taskRows.filter({ visible: true }).first().innerText()).includes("Confirm scope"));
    await taskAssigneeFilter.selectOption("unassigned");
    assert.equal(await taskRows.filter({ visible: true }).count(), 1);
    await taskAssigneeFilter.selectOption("user:" + OTHER_TEST_USER_ID);
    assert.equal(await taskRows.filter({ visible: true }).count(), 1);
    assert.ok((await taskRows.filter({ visible: true }).first().innerText()).includes("Prepare proposal"));
    await taskAssigneeFilter.selectOption("all");
    await taskDateFilter.selectOption("overdue");
    assert.equal(await taskRows.filter({ visible: true }).count(), 1,
      "the Tasks date filter should isolate the overdue active task");
    assert.ok((await taskRows.filter({ visible: true }).first().innerText()).includes("Confirm scope"),
      "the overdue task should retain its correct title");
    await taskDateFilter.selectOption("today");
    assert.equal(await taskRows.filter({ visible: true }).count(), 0,
      "completed tasks should not appear in the active due-today bucket");
    await taskDateFilter.selectOption("upcoming");
    assert.equal(await taskRows.filter({ visible: true }).count(), 1,
      "the Tasks upcoming filter should show the future active task");
    assert.ok((await taskRows.filter({ visible: true }).first().innerText()).includes("Prepare proposal"),
      "the upcoming task should retain its correct title");
    await taskDateFilter.selectOption("all");
    await page.locator('[data-admin-table-sort="tasks"]').selectOption("priority_desc");
    assert.ok((await taskRows.first().innerText()).includes("Confirm scope"),
      "the actual Tasks view should sort urgent priority first");
    await page.locator('[data-admin-table-filter="tasks"]').selectOption("todo");
    assert.equal(await taskRows.filter({ visible: true }).count(), 2,
      "the actual Tasks view should filter pending tasks");
    await taskDateFilter.selectOption("upcoming");
    assert.equal(await taskRows.filter({ visible: true }).count(), 1,
      "the date filter should combine with the task status filter");
    const taskResetFilters = page.locator('[data-admin-table-reset-filters="tasks"]');
    assert.equal(await taskResetFilters.isEnabled(), true,
      "the date filter should enable the task filter-reset action");
    await taskResetFilters.click();
    assert.equal(await page.locator('[data-admin-table-filter="tasks"]').inputValue(), "all",
      "clear filters should restore all task statuses");
    assert.equal(await taskDateFilter.inputValue(), "all",
      "clear filters should restore all task dates");
    assert.equal(await taskRows.filter({ visible: true }).count(), 3,
      "clear filters should restore all task records");
    assert.equal(await page.locator('[data-admin-table-sort="tasks"]').inputValue(), "priority_desc",
      "clear filters should preserve the task sort order");
    await page.locator('[data-admin-table-filter="tasks"]').selectOption("todo");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "dashboard-tasks-desktop.png"), fullPage: true });

    // Phase 3: invoice table controls must affect rows only, not billing totals.
    await navigate("invoices", "billing");
    const invoiceRows = page.locator('#sway-workspace-main [data-admin-table-row="invoices"]');
    assert.equal(await invoiceRows.count(), 3,
      "the active invoice table should exclude archived synthetic invoices");

    const invoiceStats = page.locator("#sway-workspace-main .sway-workspace-grid .sway-stat-card");
    const invoiceStatsBefore = await invoiceStats.allInnerTexts();
    assert.equal(invoiceStatsBefore.length, 4, "the invoice summary should keep its four full-set KPI cards");

    await page.locator('[data-admin-table-filter="invoices"]').selectOption("sent");
    assert.equal(await invoiceRows.filter({ visible: true }).count(), 1,
      "invoice status filter should show only sent active invoices");
    assert.ok((await invoiceRows.filter({ visible: true }).first().innerText()).includes("INV-CI-200"),
      "invoice status filter should return the sent synthetic invoice");

    await page.locator('[data-admin-table-filter="invoices"]').selectOption("all");
    await page.locator('[data-admin-table-search-input="invoices"]').fill("INV-CI-200");
    assert.equal(await invoiceRows.filter({ visible: true }).count(), 1,
      "invoice search should match invoice numbers");
    assert.ok((await invoiceRows.filter({ visible: true }).first().innerText()).includes("Zulu Market"),
      "invoice search should retain the matching client detail");

    await page.locator('[data-admin-table-search-input="invoices"]').fill("Zulu Market");
    assert.equal(await invoiceRows.filter({ visible: true }).count(), 1,
      "invoice search should also match client names");
    assert.ok((await invoiceRows.filter({ visible: true }).first().innerText()).includes("INV-CI-200"),
      "client-name search should return the linked invoice");

    await page.locator('[data-admin-table-search-input="invoices"]').fill("");
    await page.locator('[data-admin-table-sort="invoices"]').selectOption("invoice_due_asc");
    assert.ok((await invoiceRows.filter({ visible: true }).first().innerText()).includes("INV-CI-100"),
      "invoice due-date sorting should put the soonest active invoice first");
    await page.locator('[data-admin-table-sort="invoices"]').selectOption("invoice_total_desc");
    assert.ok((await invoiceRows.filter({ visible: true }).first().innerText()).includes("INV-CI-200"),
      "invoice total sorting should put the largest invoice first");

    const invoiceStatsAfterFiltering = await invoiceStats.allInnerTexts();
    assert.deepEqual(invoiceStatsAfterFiltering, invoiceStatsBefore,
      "invoice filtering and sorting must not recalculate the billing KPI cards from filtered rows");
    await page.screenshot({ path: path.join(ARTIFACT_DIR, "dashboard-invoices-desktop.png"), fullPage: true });

    await page.locator('[data-invoice-filter="archived"]').click();
    assert.equal(await invoiceRows.count(), 1,
      "the existing archive toggle should switch the table to archived invoices only");
    const archivedInvoiceText = await invoiceRows.first().innerText();
    assert.ok(archivedInvoiceText.includes("INV-CI-ARCH"),
      "the archive mode should show the archived invoice");
    assert.ok(/archived/i.test(archivedInvoiceText) && /paid/i.test(archivedInvoiceText),
      "archived rows should retain both archive status and original invoice status");
    await page.locator('[data-admin-table-filter="invoices"]').selectOption("paid");
    assert.equal(await invoiceRows.filter({ visible: true }).count(), 1,
      "archived mode should still filter by the invoice's original status");

    await page.locator('[data-invoice-filter="archived"]').click();
    assert.equal(await invoiceRows.count(), 3,
      "toggling back should restore the active invoice set");
    assert.equal(await page.locator('[data-admin-table-filter="invoices"]').inputValue(), "all",
      "switching archive modes should clear a stale status filter");
    assert.deepEqual(await invoiceStats.allInnerTexts(), invoiceStatsBefore,
      "restoring active mode should preserve the original active billing totals");

    // Return to Tasks after invoice assertions; the taskRows locator resolves against the current view.
    await navigate("tasks", "delivery");

    // Cancelling the confirmation must not mutate either mock records or write logs.
    const writeCountBeforeCancel = metrics.mockedTableActionWrites.length;
    await taskRows.filter({ hasText: "Confirm scope" })
      .locator('[data-admin-table-select="tasks"]').check();
    await page.locator('[data-admin-table-bulk-action="complete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    await page.locator(".sway-dialog [data-dialog-cancel]").click();
    await page.locator(".sway-dialog").waitFor({ state: "detached" });
    assert.equal(metrics.mockedTableActionWrites.length, writeCountBeforeCancel,
      "cancelled completion must not write to the mock API");
    assert.equal(tasks.find(item => item.id === "task-urgent").status, "todo",
      "cancelled completion must preserve the task status");

    // The positive confirmation path only updates the synthetic in-memory task.
    await page.locator('[data-admin-table-bulk-action="complete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      document.querySelectorAll('#sway-workspace-main [data-admin-table-row="tasks"]').length === 1
    );
    assert.equal(tasks.find(item => item.id === "task-urgent").status, "completed",
      "confirmed completion should update the in-memory task");
    assert.equal(metrics.mockedTableActionWrites.filter(item =>
      item.method === "PATCH" && item.path === "/rest/v1/tasks" && item.id === "task-urgent"
    ).length, 1, "the confirmed task patch should be intercepted once");
    assert.equal(
      await page.evaluate(() => document.activeElement.getAttribute("data-admin-table-search-input")),
      "tasks",
      "bulk task completion should restore keyboard focus to the current list's search field"
    );

    // Confirm a lead-linked follow-up and verify its linked lead update in memory.
    await navigate("followups", "crm");
    const completionFollowupRows = page.locator('#sway-workspace-main [data-admin-table-row="followups"]');
    await page.locator('[data-admin-table-filter="followups"]').selectOption("pending");
    assert.equal(await completionFollowupRows.filter({ visible: true }).count(), 2,
      "two pending follow-ups should remain before the completion test");
    await completionFollowupRows.filter({ hasText: "Bravo Cafe" })
      .locator('[data-admin-table-select="followups"]').check();
    await page.locator('[data-admin-table-bulk-action="complete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      document.querySelectorAll('#sway-workspace-main [data-admin-table-row="followups"]').length === 1
    );
    assert.equal(followups.find(item => item.id === "follow-sooner").status, "completed",
      "confirmed completion should update the in-memory follow-up");
    assert.equal(leads.find(item => item.id === "lead-bravo").status, "follow-up",
      "completing the task must preserve the linked lead's sales status");
    assert.equal(leads.find(item => item.id === "lead-bravo").next_follow_up, null,
      "the completed lead-level follow-up due date should be cleared");
    assert.ok(Number.isFinite(Date.parse(leads.find(item => item.id === "lead-bravo").last_contacted_at)),
      "the linked lead should record the time the follow-up was completed");
    const linkedLeadPatch = metrics.mockedTableActionWrites.find(item =>
      item.method === "PATCH" && item.path === "/rest/v1/leads" && item.id === "lead-bravo"
    );
    assert.ok(linkedLeadPatch, "the linked-lead patch should be intercepted by the mock");
    assert.ok(!linkedLeadPatch.fields.includes("status"),
      "follow-up completion must not send a sales-status update to the leads table");
    assert.equal(metrics.mockedTableActionWrites.filter(item =>
      item.method === "POST" && item.path === "/rest/v1/activity_log"
    ).length, 3, "the manual contacted mark and both confirmed bulk actions should log activity to the in-memory mock");
    assert.ok(mockActivityLog.some(item =>
      item.entity_type === "leads" && item.entity_id === "lead-contact-toggle" &&
      String(item.action || item.description || "").toLowerCase().includes("contacted")
    ), "the manual contacted mark should write a lead activity record to the in-memory mock");

    await navigate("leads", "crm");
    const updatedLeadRows = page.locator('#sway-workspace-main [data-admin-table-row="leads"]');
    await page.locator('[data-admin-table-filter="leads"]').selectOption("follow-up");
    assert.equal(await updatedLeadRows.count(), 1,
      "only the linked follow-up-stage lead should match the Follow-up filter");
    assert.ok((await updatedLeadRows.first().innerText()).includes("Bravo Cafe"),
      "the linked lead row should retain its follow-up status after task completion");

    await navigate("tasks", "delivery");
    await page.locator('[data-admin-table-filter="tasks"]').selectOption("all");
    assert.equal(await page.locator('#sway-workspace-main [data-admin-table-row="tasks"]').count(), 3,
      "all task records should remain available after mock completion");

    // Bulk lead deletion must ask once, preserve selection on cancellation,
    // and delete only the selected IDs after confirmation.
    await navigate("leads", "crm");
    await page.locator('[data-admin-table-filter="leads"]').selectOption("all");
    const deleteLeadRows = page.locator('#sway-workspace-main [data-admin-table-row="leads"]');
    const alphaDeleteRow = deleteLeadRows.filter({ hasText: "Alpha Studio" });
    const zuluDeleteRow = deleteLeadRows.filter({ hasText: "Zulu Market" });
    await alphaDeleteRow.locator('[data-admin-table-select="leads"]').check();
    await zuluDeleteRow.locator('[data-admin-table-select="leads"]').check();
    assert.equal((await page.locator('[data-admin-table-selected-count="leads"]').innerText()).trim(), "2 selected",
      "the bulk delete action should reflect the number of selected leads");

    const leadWritesBeforeDeleteCancel = metrics.mockedTableActionWrites.length;
    await page.locator('[data-admin-table-bulk-action="delete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    assert.match(await page.locator(".sway-dialog").innerText(), /Permanently delete 2 selected leads\?/,
      "bulk lead deletion should confirm the selected record count and permanent effect");
    await page.locator(".sway-dialog [data-dialog-cancel]").click();
    await page.locator(".sway-dialog").waitFor({ state: "detached" });
    assert.equal(metrics.mockedTableActionWrites.length, leadWritesBeforeDeleteCancel,
      "cancelling bulk lead deletion must not send any delete requests");
    assert.equal(leads.some(item => item.id === "lead-alpha"), true,
      "cancelling bulk lead deletion must preserve the selected lead records");
    assert.equal((await page.locator('[data-admin-table-selected-count="leads"]').innerText()).trim(), "2 selected",
      "cancelling bulk deletion must keep the selected leads checked");

    await page.locator('[data-admin-table-bulk-action="delete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      document.querySelectorAll('#sway-workspace-main [data-admin-table-row="leads"]').length === 2
    );
    assert.equal(leads.some(item => item.id === "lead-alpha" || item.id === "lead-zulu"), false,
      "confirmed bulk deletion should remove exactly the selected synthetic leads");
    assert.equal(metrics.mockedTableActionWrites.filter(item =>
      item.method === "DELETE" && item.path === "/rest/v1/leads" &&
      ["lead-alpha", "lead-zulu"].includes(item.id)
    ).length, 2, "the confirmed action should issue exactly one authenticated delete request per selected lead");
    assert.equal(mockActivityLog.filter(item =>
      item.entity_type === "leads" && ["lead-alpha", "lead-zulu"].includes(item.entity_id)
    ).length, 2, "each deleted lead should receive its own activity-log entry");
    assert.equal(await page.locator('[data-admin-table-bulk-toolbar="leads"]').isVisible(), false,
      "successfully deleted leads should be removed from selection and hide the bulk toolbar");
    assert.equal(
      await page.evaluate(() => document.activeElement.getAttribute("data-admin-table-search-input")),
      "leads",
      "successful bulk deletion should restore keyboard focus to the current list's search field"
    );

    // Tasks and follow-ups must expose the same confirmed bulk-delete behaviour.
    await navigate("tasks", "delivery");
    await page.locator('[data-admin-table-filter="tasks"]').selectOption("all");
    const taskDeleteRow = page.locator('#sway-workspace-main [data-admin-table-row="tasks"]').filter({ hasText: "Prepare proposal" });
    await taskDeleteRow.locator('[data-admin-table-select="tasks"]').check();
    await page.locator('[data-admin-table-bulk-action="delete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    assert.match(await page.locator(".sway-dialog").innerText(), /Permanently delete 1 selected task\?/);
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      !Array.from(document.querySelectorAll('#sway-workspace-main [data-admin-table-row="tasks"]'))
        .some(row => row.innerText.includes("Prepare proposal"))
    );
    assert.equal(tasks.some(item => item.id === "task-low"), false,
      "confirmed bulk task deletion should remove only the selected synthetic task");

    await navigate("followups", "crm");
    await page.locator('[data-admin-table-filter="followups"]').selectOption("all");
    const followupDeleteRow = page.locator('#sway-workspace-main [data-admin-table-row="followups"][data-admin-table-id="follow-later"]');
    await followupDeleteRow.locator('[data-admin-table-select="followups"]').check();
    await page.locator('[data-admin-table-bulk-action="delete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    assert.match(await page.locator(".sway-dialog").innerText(), /Permanently delete 1 selected follow-up\?/);
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      !document.querySelector('#sway-workspace-main [data-admin-table-row="followups"][data-admin-table-id="follow-later"]')
    );
    assert.equal(followups.some(item => item.id === "follow-later"), false,
      "confirmed bulk follow-up deletion should remove only the selected synthetic follow-up");

    // Communication log rows have their own selection column and safe bulk delete.
    await navigate("communications", "crm");
    const communicationFilter = page.locator('[data-admin-table-filter="communications"]');
    assert.equal(await communicationFilter.getAttribute("aria-label"), "Filter communications by direction",
      "the Communication Log filter should be announced as a direction filter");
    assert.equal((await communicationFilter.locator('option[value="all"]').innerText()).trim(), "All directions",
      "the Communication Log should use direction-specific filter wording");
    const communicationRows = page.locator('#sway-workspace-main [data-admin-table-row="communications"]');
    assert.equal(await communicationRows.count(), 1, "the Communication Log should render synthetic entries");
    await communicationRows.first().locator('[data-admin-table-select="communications"]').check();
    await page.locator('[data-admin-table-bulk-action="delete"]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    assert.match(await page.locator(".sway-dialog").innerText(), /Permanently delete 1 selected communication log entry\?/);
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      document.querySelectorAll('#sway-workspace-main [data-admin-table-row="communications"]').length === 0
    );
    assert.equal(communications.length, 0,
      "confirmed communication bulk deletion should remove only the selected synthetic log entry");

    // Verify the updated read action and focus restoration after the Inbox rerender.
    // The Inbox operates on whole conversations. Its separate endpoint is mocked
    // here so no real mailbox or production email message can be touched.
    const inboxNavToggle = page.locator('[data-nav-group-toggle="crm"]').first();
    if ((await inboxNavToggle.getAttribute("aria-expanded")) !== "true") await inboxNavToggle.click();
    await page.locator('[data-view="email"]').click();
    await page.locator('[data-email-thread="thread-ui-test"]').waitFor({ state: "visible", timeout: 20000 });
    const readToggle = page.locator('[data-email-thread-read-toggle="thread-ui-test"]');
    assert.equal(await readToggle.innerText(), "Mark read",
      "an unread conversation should offer a Mark read action");
    await readToggle.focus();
    try {
      await page.waitForFunction(() => {
        const button = document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]');
        return button && !button.disabled && document.activeElement === button;
      }, null, { timeout: 5000 });
    } catch (error) {
      const focusDiagnostic = await page.evaluate(() => {
        const button = document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]');
        const active = document.activeElement;
        const rect = button?.getBoundingClientRect();
        return {
          documentHasFocus: document.hasFocus(),
          activeElement: active?.outerHTML || "",
          target: button?.outerHTML || "",
          targetConnected: Boolean(button?.isConnected),
          targetDisabled: button?.disabled ?? null,
          targetTabIndex: button?.tabIndex ?? null,
          targetBounds: rect ? {
            x: Math.round(rect.x), y: Math.round(rect.y),
            width: Math.round(rect.width), height: Math.round(rect.height)
          } : null,
          targetDisplay: button ? getComputedStyle(button).display : null,
          targetVisibility: button ? getComputedStyle(button).visibility : null,
          focusWithinWorkspace: Boolean(active && document.querySelector("#sway-admin-workspace")?.contains(active)),
          readyState: document.readyState
        };
      });
      console.error("ADMIN_EMAIL_READ_FOCUS_DIAGNOSTIC=" + JSON.stringify(focusDiagnostic));
      throw error;
    }
    await readToggle.press("Enter");
    try {
      await page.waitForFunction(() =>
        document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]')?.textContent.trim() === "Mark unread"
      );
    } catch (error) {
      const readStateDebug = await page.evaluate(() => ({
        focusObserver: window.__swayInboxReadFocus || null,
        activeElement: document.activeElement?.outerHTML || "",
        readToggle: document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]')?.outerHTML || "",
        bulkReadRunning: document.querySelector("[data-email-bulk-read]")?.disabled ?? null
      }));
      console.error("Inbox read-state update diagnostic:", JSON.stringify(readStateDebug));
      throw error;
    }
    try {
      await page.waitForFunction(() =>
        document.activeElement?.getAttribute("data-email-thread-read-toggle") === "thread-ui-test"
      , null, { timeout: 5000 });
    } catch (error) {
      const focusDebug = await page.evaluate(() => ({
        activeElement: document.activeElement?.outerHTML || "",
        readActions: Array.from(document.querySelectorAll("[data-email-thread-read-toggle]")).map(button => ({
          html: button.outerHTML,
          connected: button.isConnected,
          disabled: button.disabled,
          rect: (() => {
            const value = button.getBoundingClientRect();
            return { x: value.x, y: value.y, width: value.width, height: value.height };
          })()
        })),
        workspaceView: document.querySelector("#sway-admin-workspace")?.getAttribute("data-current-view") || "",
        bulkReadRunning: document.querySelector("[data-email-bulk-read]")?.disabled ?? null,
        inboxFocus: window.__swayInboxReadFocus || null
      }));
      console.error("Inbox read action focus diagnostic:", JSON.stringify(focusDebug));
      throw error;
    }
    await page.waitForFunction(() =>
      window.__swayInboxReadFocus?.finalFocusSucceeded === true &&
      document.activeElement?.getAttribute("data-email-thread-read-toggle") === "thread-ui-test"
    , null, { timeout: 5000 });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute("data-email-thread-read-toggle") || ""),
      "thread-ui-test",
      "keyboard focus should remain on the updated conversation read-state action after the delayed legacy callback"
    );
    assert.equal(emailMessages.find(item => item.id === "email-inbound-ui-test").is_read, true,
      "Mark read should update every inbound message in the conversation in the mocked store");
    const unreadToggle = page.locator('[data-email-thread-read-toggle="thread-ui-test"]');
    assert.equal(await unreadToggle.innerText(), "Mark unread",
      "a read conversation should offer a Mark unread action");
    await unreadToggle.focus();
    await unreadToggle.press("Enter");
    await page.waitForFunction(() =>
      document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]')?.textContent.trim() === "Mark read" &&
      document.activeElement?.getAttribute("data-email-thread-read-toggle") === "thread-ui-test"
    );
    assert.equal(emailMessages.find(item => item.id === "email-inbound-ui-test").is_read, false,
      "Mark unread should restore the unread state in the mocked store");
    assert.equal(metrics.mockedTableActionWrites.filter(item =>
      item.method === "PATCH" && item.path === "/rest/v1/email_messages" &&
      item.thread_id === "thread-ui-test"
    ).length, 2, "both explicit read-state changes should be persisted through the existing email_messages endpoint");
    await page.locator('[data-email-thread-select="thread-ui-test"]').check();
    assert.equal(await page.locator('[data-email-selection-toolbar]').isVisible(), true,
      "selecting an inbox conversation should reveal its separate bulk-action toolbar");
    const markSelectedRead = page.locator('[data-email-bulk-read="true"]');
    const markSelectedUnread = page.locator('[data-email-bulk-read="false"]');
    assert.equal(await markSelectedRead.isEnabled(), true,
      "an unread selected conversation should enable Mark selected read");
    assert.equal(await markSelectedUnread.isEnabled(), false,
      "Mark selected unread should be disabled when every selected conversation is already unread");
    await markSelectedRead.click();
    await page.waitForFunction(() =>
      document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]')?.getAttribute("data-email-read-value") === "false" &&
      document.activeElement?.getAttribute("data-email-bulk-read") === "false"
    );
    assert.equal(emailMessages.find(item => item.id === "email-inbound-ui-test").is_read, true,
      "bulk Mark selected read should persist the inbound conversation's read state");
    assert.equal(await markSelectedRead.isDisabled(), true,
      "Mark selected read should become disabled when all selected conversations are read");
    assert.equal(await markSelectedUnread.isEnabled(), true,
      "Mark selected unread should become available after the selected conversation is read");
    await markSelectedUnread.click();
    await page.waitForFunction(() =>
      document.querySelector('[data-email-thread-read-toggle="thread-ui-test"]')?.getAttribute("data-email-read-value") === "true" &&
      document.activeElement?.getAttribute("data-email-bulk-read") === "true"
    );
    assert.equal(emailMessages.find(item => item.id === "email-inbound-ui-test").is_read, false,
      "bulk Mark selected unread should restore the inbound conversation's unread state");
    assert.equal(metrics.mockedTableActionWrites.filter(item =>
      item.method === "PATCH" && item.path === "/rest/v1/email_messages" &&
      item.thread_id === "thread-ui-test"
    ).length, 4, "both bulk actions should persist through the existing email_messages endpoint");
    await page.locator('[data-email-bulk-delete]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    const inboxDeleteConfirmation = await page.locator(".sway-dialog").innerText();
    assert.match(inboxDeleteConfirmation, /HOSTAFRICA mailbox/,
      "Inbox deletion must disclose that incoming messages are removed from the connected mailbox");
    assert.match(inboxDeleteConfirmation, /sent emails cannot be recalled/i,
      "Inbox deletion must distinguish outbound message copies from recalled sent mail");
    const emailMessagesBeforeCancel = emailMessages.length;
    const inboxWritesBeforeCancel = metrics.mockedTableActionWrites.filter(item =>
      item.path === "/functions/v1/delete-email-messages"
    ).length;
    await page.locator(".sway-dialog [data-dialog-cancel]").click();
    await page.locator(".sway-dialog").waitFor({ state: "detached" });
    assert.equal(emailMessages.length, emailMessagesBeforeCancel,
      "cancelling Inbox deletion must preserve the selected conversation messages");
    assert.equal(metrics.mockedTableActionWrites.filter(item =>
      item.path === "/functions/v1/delete-email-messages"
    ).length, inboxWritesBeforeCancel,
      "cancelling Inbox deletion must not call the mailbox deletion endpoint");
    assert.equal(await page.locator('[data-email-selection-toolbar]').isVisible(), true,
      "cancelling Inbox deletion must keep the selected conversation available for review");
    await page.locator('[data-email-bulk-delete]').click();
    await page.locator(".sway-dialog").waitFor({ state: "visible" });
    await page.locator(".sway-dialog [data-dialog-confirm]").click();
    await page.waitForFunction(() =>
      document.querySelectorAll('#sway-workspace-main [data-email-thread="thread-ui-test"]').length === 0
    );
    assert.equal(emailMessages.length, 0,
      "confirmed inbox conversation deletion should remove all messages in the selected synthetic thread");
    assert.ok(metrics.mockedTableActionWrites.some(item =>
      item.method === "POST" && item.path === "/functions/v1/delete-email-messages" &&
      item.ids.includes("email-inbound-ui-test") && item.ids.includes("email-outbound-ui-test")
    ), "Inbox deletion should call the dedicated server-side conversation deletion endpoint");


    // Verify the persistent desktop sidebar and the accessible off-canvas
    // drawer at tablet/mobile widths. The sidebar scrolls vertically; it is no
    // longer a horizontal top-navigation trigger row.
    for (const width of [1440, 1024, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      const sidebar = page.locator("#sway-admin-workspace .sway-sidebar-nav");
      const navScroll = page.locator("#sway-admin-workspace .sway-workspace-nav-scroll");
      const mobileToggle = page.locator(".admin-mobile-sidebar-toggle");
      await sidebar.waitFor({ state: "attached" });

      if (width <= 1180) {
        assert.equal(await mobileToggle.isVisible(), true,
          "the sidebar drawer toggle should be visible at " + width + "px");
        if (!(await sidebar.evaluate(el => el.classList.contains("mobile-open")))) {
          await mobileToggle.click();
        }
        await page.waitForFunction(() =>
          document.querySelector("#sway-admin-workspace .sway-sidebar-nav")?.classList.contains("mobile-open")
        , null, { timeout: 5000 });
        await page.waitForFunction(() => {
          const sidebar = document.querySelector("#sway-admin-workspace .sway-sidebar-nav");
          if (!sidebar) return false;
          const transform = getComputedStyle(sidebar).transform;
          return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)";
        }, null, { timeout: 5000 });
        const scrollMetrics = await navScroll.evaluate(el => {
          const bounds = el.getBoundingClientRect();
          const descendants = Array.from(el.querySelectorAll("*"))
            .filter(node => {
              const rect = node.getBoundingClientRect();
              const style = getComputedStyle(node);
              return rect.width > 0 && rect.height > 0 &&
                style.display !== "none" &&
                style.visibility !== "hidden";
            })
            .map(node => {
              const rect = node.getBoundingClientRect();
              return {
                right: rect.right,
                left: rect.left,
                label: (node.textContent || "").trim().slice(0, 40)
              };
            });
          return {
            clientWidth: el.clientWidth,
            scrollWidth: el.scrollWidth,
            overflowX: getComputedStyle(el).overflowX,
            overflowY: getComputedStyle(el).overflowY,
            left: Math.round(bounds.left),
            right: Math.round(bounds.right),
            maxChildRight: Math.round(Math.max(bounds.left, ...descendants.map(node => node.right))),
            minChildLeft: Math.round(Math.min(bounds.right, ...descendants.map(node => node.left)))
          };
        });
        assert.ok(
          scrollMetrics.maxChildRight <= scrollMetrics.right + 1 &&
          scrollMetrics.minChildLeft >= scrollMetrics.left - 1 &&
          ["auto", "scroll"].includes(scrollMetrics.overflowY) &&
          !["auto", "scroll"].includes(scrollMetrics.overflowX),
          "the mobile sidebar should keep its visible content within the drawer and scroll vertically at " + width + "px: " + JSON.stringify(scrollMetrics)
        );
      } else {
        assert.equal(await mobileToggle.isVisible(), false,
          "the mobile drawer toggle should be hidden at desktop width " + width + "px");
      }

      const navBounds = await sidebar.boundingBox();
      if (!navBounds || navBounds.x < 0 || navBounds.x + navBounds.width > width + 1) {
        const positioningDiagnostic = await page.evaluate(() => {
          const drawer = document.querySelector("#sway-admin-workspace .sway-sidebar-nav");
          const root = document.querySelector("#sway-admin-workspace");
          const describe = (element) => {
            if (!element) return null;
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName,
              id: element.id || null,
              className: typeof element.className === "string" ? element.className : null,
              rect: {
                x: Math.round(rect.x), y: Math.round(rect.y),
                width: Math.round(rect.width), height: Math.round(rect.height)
              },
              position: style.position, left: style.left, right: style.right,
              width: style.width, transform: style.transform,
              filter: style.filter, perspective: style.perspective,
              contain: style.contain, willChange: style.willChange,
              inlineStyle: element.getAttribute("style"),
              offsetParent: element.offsetParent?.tagName + (element.offsetParent?.id ? "#" + element.offsetParent.id : "") || null
            };
          };
          const ancestors = [];
          let current = drawer;
          while (current && ancestors.length < 12) {
            ancestors.push(describe(current));
            current = current.parentElement;
          }
          return {
            viewport: { width: innerWidth, height: innerHeight, clientWidth: document.documentElement.clientWidth },
            documentWidth: document.documentElement.scrollWidth,
            mobileBreakpointMatches: window.matchMedia("(max-width: 1180px)").matches,
            stylesheets: Array.from(document.styleSheets).map(sheet => sheet.href).filter(Boolean),
            root: describe(root),
            sidebar: describe(drawer),
            ancestors
          };
        });
        assert.fail("the sidebar should remain within the viewport at " + width + "px: " +
          JSON.stringify({ navBounds, positioningDiagnostic }));
      }

      const crmTrigger = page.locator('[data-nav-group-toggle="crm"]');
      if ((await crmTrigger.getAttribute("aria-expanded")) !== "true") {
        try {
          await crmTrigger.click();
        } catch (error) {
          const hitTest = await page.evaluate(() => {
            const root = document.querySelector("#sway-admin-workspace");
            const shell = root?.querySelector(".sway-workspace-shell");
            const backdrop = root?.querySelector(".sway-workspace-mobile-backdrop");
            const sidebar = root?.querySelector(".sway-workspace-sidebar");
            const navScroll = root?.querySelector(".sway-workspace-nav-scroll");
            const trigger = root?.querySelector('[data-nav-group-toggle="crm"]');
            const rect = trigger?.getBoundingClientRect();
            const x = rect ? rect.left + rect.width / 2 : 0;
            const y = rect ? rect.top + rect.height / 2 : 0;
            const describe = (element) => {
              if (!element) return null;
              const style = getComputedStyle(element);
              const bounds = element.getBoundingClientRect();
              return {
                tag: element.tagName,
                id: element.id || null,
                className: typeof element.className === "string" ? element.className : null,
                bounds: {
                  x: Math.round(bounds.x), y: Math.round(bounds.y),
                  width: Math.round(bounds.width), height: Math.round(bounds.height)
                },
                display: style.display,
                visibility: style.visibility,
                opacity: style.opacity,
                position: style.position,
                zIndex: style.zIndex,
                pointerEvents: style.pointerEvents,
                transform: style.transform
              };
            };
            const pseudo = (name) => {
              if (!root) return null;
              const style = getComputedStyle(root, name);
              return {
                content: style.content, display: style.display,
                position: style.position, zIndex: style.zIndex,
                pointerEvents: style.pointerEvents, inset: style.inset
              };
            };
            return {
              viewport: { width: innerWidth, height: innerHeight },
              point: { x: Math.round(x), y: Math.round(y) },
              hit: describe(document.elementFromPoint(x, y)),
              stack: document.elementsFromPoint(x, y).slice(0, 8).map(describe),
              root: describe(root), shell: describe(shell),
              backdrop: describe(backdrop), sidebar: describe(sidebar),
              navScroll: describe(navScroll), trigger: describe(trigger),
              rootBefore: pseudo("::before"), rootAfter: pseudo("::after"),
              stylesheet: Array.from(document.styleSheets).map(sheet => sheet.href).filter(Boolean)
            };
          });
          console.error("ADMIN_DRAWER_HIT_TEST_DIAGNOSTIC=" + JSON.stringify(hitTest));
          throw error;
        }
      }
      assert.equal(await crmTrigger.getAttribute("aria-expanded"), "true",
        "the CRM sidebar section should open at " + width + "px");
      const crmMenu = page.locator('[data-nav-menu="crm"]');
      await crmMenu.waitFor({ state: "visible" });
      const menuBounds = await crmMenu.boundingBox();
      assert.ok(menuBounds && menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= width + 1,
        "the CRM navigation group should remain within the viewport at " + width + "px: " + JSON.stringify(menuBounds));

      await page.locator('[data-view="leads"]').click();
      await page.waitForFunction(() =>
        document.querySelector("#sway-workspace-main .sway-workspace-heading-copy h1, .sway-workspace-heading-copy h2")?.textContent.trim() === "Leads"
      );
      assert.ok(await page.locator('[data-view="leads"]').count() === 1,
        "the existing Leads destination should remain available after sidebar navigation");

      // Mobile navigation intentionally closes the drawer after a destination
      // is selected. Reopen it before returning to Overview for the next checks.
      if (width <= 1180 && !(await sidebar.evaluate(el => el.classList.contains("mobile-open")))) {
        await mobileToggle.click();
        await page.waitForFunction(() =>
          document.querySelector("#sway-admin-workspace .sway-sidebar-nav")?.classList.contains("mobile-open")
        , null, { timeout: 5000 });
        await page.waitForFunction(() => {
          const drawer = document.querySelector("#sway-admin-workspace .sway-sidebar-nav");
          if (!drawer) return false;
          const transform = getComputedStyle(drawer).transform;
          return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)";
        }, null, { timeout: 5000 });
      }

      // Return to Overview at every target width and measure the actual hero,
      // metric grid and quick actions for clipping and horizontal overflow.
      const overviewToggle = page.locator('[data-nav-group-toggle="overview"]');
      await overviewToggle.waitFor({ state: "visible" });
      if ((await overviewToggle.getAttribute("aria-expanded")) !== "true") {
        await overviewToggle.click();
      }
      const overviewDestination = page.locator(
        '.sway-sidebar-nav [data-nav-menu="overview"] [data-view="overview"]'
      );
      await overviewDestination.waitFor({ state: "visible" });
      await overviewDestination.click();
      assert.equal(
        await page.locator('.sway-sidebar-nav [data-nav-menu]:not([hidden])').count(),
        1,
        "the active Overview section should remain expanded inline in the sidebar"
      );
      assert.equal(
        await overviewToggle.getAttribute("aria-expanded"),
        "true",
        "the active Overview navigation section should remain expanded"
      );
      const hero = page.locator("#sway-workspace-main .sway-overview-hero");
      await hero.waitFor({ state: "visible" });
      const heroMetrics = await hero.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const grid = el.querySelector(".sway-overview-hero-metrics");
        const gridStyle = getComputedStyle(grid);
        const actionButtons = Array.from(el.querySelectorAll(".sway-overview-primary-action, .sway-overview-secondary-action"));
        return {
          left: rect.left,
          right: rect.right,
          width: rect.width,
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          metricColumns: gridStyle.gridTemplateColumns.split(" ").length,
          actionsVisible: actionButtons.length === 2 && actionButtons.every(button => {
            const buttonRect = button.getBoundingClientRect();
            return buttonRect.width > 0 && buttonRect.left >= 0 && buttonRect.right <= window.innerWidth + 1;
          })
        };
      });
      assert.ok(heroMetrics.left >= 0 && heroMetrics.right <= width + 1,
        "the Overview hero should remain within the viewport at " + width + "px: " + JSON.stringify(heroMetrics));
      assert.ok(heroMetrics.scrollWidth <= heroMetrics.clientWidth + 1,
        "the Overview hero should not introduce horizontal overflow at " + width + "px: " + JSON.stringify(heroMetrics));
      assert.ok(heroMetrics.actionsVisible,
        "both Overview hero actions should remain visible at " + width + "px");
      if (width <= 760) {
        assert.equal(heroMetrics.metricColumns, 2,
          "hero metrics should form two columns on mobile at " + width + "px");
      }
    }

    // The Overview selection closes the mobile drawer. Reopen it before
    // navigating back to Tasks at the narrowest viewport.
    const narrowViewport = await page.evaluate(() => window.innerWidth);
    const narrowSidebar = page.locator("#sway-admin-workspace .sway-sidebar-nav");
    const narrowMobileToggle = page.locator(".admin-mobile-sidebar-toggle");
    if (narrowViewport <= 1180 && !(await narrowSidebar.evaluate(el => el.classList.contains("mobile-open")))) {
      await narrowMobileToggle.click();
      await page.waitForFunction(() =>
        document.querySelector("#sway-admin-workspace .sway-sidebar-nav")?.classList.contains("mobile-open")
      , null, { timeout: 5000 });
      await page.waitForFunction(() => {
        const drawer = document.querySelector("#sway-admin-workspace .sway-sidebar-nav");
        if (!drawer) return false;
        const transform = getComputedStyle(drawer).transform;
        return transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)";
      }, null, { timeout: 5000 });
    }

    // Verify that the existing table-control layout remains usable after navigation.
    await navigate("tasks", "delivery");
    const controls = page.locator('#sway-workspace-main .sway-admin-table-control-grid');
    await controls.waitFor({ state: "visible" });
    const bounds = await controls.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 392,
      "table controls should fit within the mobile viewport: " + JSON.stringify(bounds));
    const gridColumns = await controls.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    assert.equal(gridColumns, 1, "mobile table controls should stack in one column");


    assert.equal(metrics.apiMutationsBlocked.length, 0,
      "unexpected API writes should remain blocked: " + JSON.stringify(metrics.apiMutationsBlocked));
    assert.deepEqual(
      metrics.mockedReadOnlyFunctionCalls.map(item => item.client_id).sort(),
      ["44444444-4444-4444-8444-444444444444", "client-alpha"].sort(),
      "Client 360 onboarding-asset reads should be intercepted for the exact synthetic clients"
    );
    assert.ok(metrics.mockedReadOnlyFunctionCalls.every(item =>
      item.path === "/functions/v1/admin-client-onboarding-assets" && item.limit === 200
    ), "Client 360 onboarding-asset lookups should use the expected read-only endpoint contract");
    assert.ok(metrics.mockedTableActionWrites.length >= 15,
      "the in-memory mock should capture the expected lead, task, follow-up, communication and inbox delete operations");
    assert.ok(metrics.mockedTableActionWrites.some(item =>
      item.path === "/rest/v1/rpc/set_swayphics_lead_manual_contact" &&
      item.id === "lead-contact-toggle" && item.contacted_manually === true),
      "the contacted toggle should call the existing manual-contact RPC against synthetic lead data");
    assert.equal(tasks.find(item => item.id === "task-urgent").status, "completed");
    assert.equal(followups.find(item => item.id === "follow-sooner").status, "completed");
    assert.equal(leads.find(item => item.id === "lead-bravo").status, "follow-up");
    assert.equal(metrics.unexpectedExternalRequests.length, 0,
      "unexpected outbound requests were blocked: " + JSON.stringify(metrics.unexpectedExternalRequests));
    assert.equal(metrics.pageErrors.length, 0,
      "uncaught browser errors were observed: " + JSON.stringify(metrics.pageErrors));

    assert.ok(metrics.mockedStartupCalls.some(item => item.path === "/rest/v1/rpc/process_swayphics_stale_leads"),
      "dashboard startup must invoke the stale-lead automation against the isolated mock");

    const summary = {
      result: "PASS",
      actualDashboard: true,
      authentication: "mocked test admin identity; no live credentials",
      data: "synthetic records only",
      apiReadsMocked: metrics.apiReads,
      unexpectedApiWritesBlocked: metrics.apiMutationsBlocked.length,
      inMemoryActionWritesIntercepted: metrics.mockedTableActionWrites,
      startupCallsInterceptedBeforeNetwork: metrics.mockedStartupCalls,
      readOnlyFunctionCallsInterceptedBeforeNetwork: metrics.mockedReadOnlyFunctionCalls,
      localAdminHostRequestsRouted: metrics.localAdminHostRequests,
      externalRequestsBlocked: metrics.unexpectedExternalRequests.length,
      pageErrors: metrics.pageErrors.length,
      checks: [
        "admin session accepted by mocked auth endpoint",
        "in-app admin notification marks the selected item read and opens the exact UUID-linked Client 360 record",
        "actual Leads, Follow-ups, Tasks, Communication Log and Inbox views render synthetic records",
        "lead email search, status filter and business-name sort",
        "visible-row selection, clear selection and formula-safe CSV download",
        "cancelled bulk lead deletion makes no delete requests",
        "confirmed bulk lead, task, follow-up and communication deletion removes only selected IDs",
        "confirmed Inbox conversation deletion calls the dedicated mailbox deletion endpoint",
        "follow-up status filter and task priority sort/status filter",
        "cancelled task completion makes no in-memory updates",
        "confirmed task completion updates the synthetic task only",
        "confirmed follow-up completion records contact and preserves the linked synthetic lead's status",
        "activity log POSTs are intercepted by the in-memory mock",
        "mobile controls use a single-column layout and fit in viewport",
        "invoice search by invoice number and client",
        "invoice status filtering and due-date/total sorting",
        "archive toggle preserves separate active and archived sets",
        "invoice filters and sorting do not change KPI totals",
        "archived invoices retain their original status and can be filtered"
      ]
    };
    fs.writeFileSync(path.join(ARTIFACT_DIR, "dashboard-smoke-summary.json"), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
