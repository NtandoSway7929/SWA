"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ORIGIN = "http://127.0.0.1:4173";
const PUBLIC_SUPABASE_HOST = "rmulofpvoxsezydqvfoq.supabase.co";
const ADMIN_SUPABASE_HOST = "bof-test.supabase.co";
const TEST_ASSESSMENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEST_ADMIN_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ARTIFACT_DIR = path.resolve("artifacts/bof-browser");

fs.mkdirSync(ARTIFACT_DIR, { recursive: true });

function makeJwt(expirySeconds) {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({
        sub: TEST_ADMIN_ID,
        role: "authenticated",
        exp: expirySeconds
    })).toString("base64url");
    return header + "." + payload + ".test-signature";
}

function jsonResponse(route, payload, origin = ORIGIN, status = 200) {
    return route.fulfill({
        status,
        contentType: "application/json",
        headers: {
            "access-control-allow-origin": origin,
            "access-control-allow-methods": "GET, POST, OPTIONS",
            "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
            "access-control-max-age": "86400",
            "vary": "Origin"
        },
        body: JSON.stringify(payload)
    });
}

function assessmentFixture(id, name, status, contactRequested, priority) {
    return {
        id,
        assessment_version: "bof-2026-11-v1",
        status,
        business_name: name,
        industry: "beauty_personal_care",
        business_profile: {
            business_name: name,
            location: "Pretoria",
            public_presence: name.startsWith("<img")
                ? {
                    inspection_consent: true,
                    inspection_consent_version: "bof-public-presence-manual-v2"
                }
                : { inspection_consent: false }
        },
        responses: [],
        findings: [],
        report: {
            title: name.startsWith("<img")
                ? "<img src=x onerror=window.__bofAdminDetailXss=true>"
                : "Synthetic business assessment",
            business_name: name,
            industry: { label: "Beauty & personal care" },
            location: "Pretoria",
            priority: { label: priority },
            website_status: "Not established from synthetic answers",
            discovery_channels: ["Instagram"],
            contact_methods: ["WhatsApp"],
            current_starting_point: ["Synthetic test record"],
            findings: name.startsWith("<img") ? [{
                id: "synthetic-hostile-finding",
                title: "<svg onload=window.__bofAdminDetailXss=true>",
                explanation: "<img src=x onerror=window.__bofAdminDetailXss=true>",
                confidence_basis: "<script>window.__bofAdminDetailXss=true</script>"
            }] : [],
            recommendations: name.startsWith("<img") ? [{
                title: "<img src=x onerror=window.__bofAdminDetailXss=true>",
                recommended_action: "<svg onload=window.__bofAdminDetailXss=true>"
            }] : [],
            disclaimer: "Synthetic browser test data only."
        },
        contact_requested: contactRequested,
        contact_requested_at: contactRequested ? "2026-12-14T08:00:00.000Z" : null,
        lead_id: status === "converted" ? "cccccccc-cccc-4ccc-8ccc-cccccccccccc" : null,
        submitted_at: "2026-12-14T08:00:00.000Z",
        created_at: "2026-12-14T08:00:00.000Z",
        updated_at: "2026-12-14T08:00:00.000Z"
    };
}

function addNoExternalNetworkGuard(page) {
    const counters = {
        publicSubmissions: [],
        contactRequests: [],
        adminAssessmentReads: 0,
        adminRoleChecks: 0,
        unexpectedSupabaseRequests: [],
        nonLocalExternalRequests: []
    };
    let adminAllowed = true;

    page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());

        if (url.origin === ORIGIN) {
            await route.continue();
            return;
        }

        if (url.hostname === PUBLIC_SUPABASE_HOST) {
            if (request.method() === "OPTIONS") {
                await route.fulfill({
                    status: 204,
                    headers: {
                        "access-control-allow-origin": ORIGIN,
                        "access-control-allow-methods": "POST, OPTIONS",
                        "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
                        "access-control-max-age": "86400",
                        "vary": "Origin"
                    }
                });
                return;
            }

            if (url.pathname === "/functions/v1/submit-business-assessment" && request.method() === "POST") {
                const payload = request.postDataJSON();
                if (payload.action === "complete_assessment") {
                    counters.publicSubmissions.push(payload);
                    await jsonResponse(route, {
                        ok: true,
                        assessment_id: TEST_ASSESSMENT_ID,
                        report: {
                            title: "<img src=x onerror=window.__bofXss=true>",
                            business_name: "Synthetic Studio",
                            industry: { label: "Beauty & personal care" },
                            location: "Pretoria",
                            priority: { label: "Generate more relevant enquiries" },
                            website_status: "Not established from synthetic answers",
                            discovery_channels: ["Instagram"],
                            contact_methods: ["WhatsApp"],
                            current_starting_point: ["Synthetic answer; no independent checks performed."],
                            findings: [{
                                id: "synthetic-finding",
                                title: "<script>window.__bofXss=true</script>",
                                evidence_classification: "self_reported",
                                explanation: "A synthetic finding used to verify safe report rendering.",
                                business_implication: "A synthetic implication.",
                                next_action: "Review the synthetic customer journey."
                            }],
                            recommendations: [{
                                title: "Synthetic website recommendation",
                                href: "javascript:window.__bofXss=true",
                                recommended_action: "This is a test of the internal-route allowlist."
                            }],
                            disclaimer: "Synthetic data only. This is not a real business assessment."
                        }
                    });
                    return;
                }
                if (payload.action === "request_contact") {
                    counters.contactRequests.push(payload);
                    await jsonResponse(route, {
                        ok: true,
                        contact_requested: true,
                        enquiry_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
                    });
                    return;
                }
            }

            counters.unexpectedSupabaseRequests.push(request.url());
            await jsonResponse(route, { error: "Unexpected synthetic test request." }, ORIGIN, 404);
            return;
        }

        if (url.hostname === ADMIN_SUPABASE_HOST) {
            if (request.method() === "OPTIONS") {
                await route.fulfill({
                    status: 204,
                    headers: {
                        "access-control-allow-origin": ORIGIN,
                        "access-control-allow-methods": "GET, POST, OPTIONS",
                        "access-control-allow-headers": "apikey, authorization, content-type, x-client-info",
                        "access-control-max-age": "86400",
                        "vary": "Origin"
                    }
                });
                return;
            }

            if (url.pathname === "/auth/v1/user" && request.method() === "GET") {
                await jsonResponse(route, { id: TEST_ADMIN_ID, aud: "authenticated", role: "authenticated" });
                return;
            }

            if (url.pathname === "/rest/v1/rpc/is_swayphics_admin" && request.method() === "POST") {
                counters.adminRoleChecks += 1;
                await jsonResponse(route, adminAllowed);
                return;
            }

            if (url.pathname === "/rest/v1/website_enquiries" && request.method() === "GET") {
                const assessmentFilter = url.searchParams.get("assessment_id") || "";
                await jsonResponse(route, assessmentFilter === "eq.44444444-4444-4444-8444-444444444444" ? [{
                    id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
                    name: "<img src=x onerror=window.__bofAdminDetailXss=true>",
                    business_name: "Synthetic hostile contact",
                    email: "reviewer@example.test",
                    phone: "+27123456789",
                    service: "Synthetic review",
                    message: "<svg onload=window.__bofAdminDetailXss=true>",
                    status: "new",
                    created_at: "2026-12-14T08:00:00.000Z",
                    source: "business_opportunity_finder",
                    assessment_id: "44444444-4444-4444-8444-444444444444"
                }] : []);
                return;
            }

            if (url.pathname === "/rest/v1/business_assessment_manual_evidence_withdrawals" && request.method() === "GET") {
                await jsonResponse(route, []);
                return;
            }

            if (url.pathname === "/rest/v1/business_assessment_manual_evidence" && request.method() === "GET") {
                await jsonResponse(route, [{
                    id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
                    source_type: "website",
                    platform: null,
                    source_status: "reviewed",
                    source_url: "javascript:window.__bofAdminDetailXss=true",
                    source_title: "<img src=x onerror=window.__bofAdminDetailXss=true>",
                    observations: {},
                    evidence_notes: "<svg onload=window.__bofAdminDetailXss=true>",
                    identity_match_status: "not_checked",
                    identity_match_basis: [],
                    captured_by: "synthetic-admin",
                    observed_at: "2026-12-14T08:00:00.000Z",
                    created_at: "2026-12-14T08:00:00.000Z",
                    expires_at: "2027-03-14T08:00:00.000Z",
                    retention_hold_until: null,
                    retention_hold_reason: null,
                    retention_hold_set_at: null,
                    retention_hold_set_by: null,
                    supersedes_evidence_id: null,
                    correction_reason: null
                }]);
                return;
            }

            if (url.pathname === "/rest/v1/business_assessment_manual_evidence_retention_events" && request.method() === "GET") {
                await jsonResponse(route, []);
                return;
            }

            if (url.pathname === "/rest/v1/business_assessment_privacy_requests" && request.method() === "GET") {
                await jsonResponse(route, []);
                return;
            }

            if (url.pathname === "/rest/v1/business_assessments" && request.method() === "GET") {
                counters.adminAssessmentReads += 1;
                await jsonResponse(route, [
                    assessmentFixture("11111111-1111-4111-8111-111111111111", "Synthetic Alpha Studio", "completed", false, "Improve enquiries"),
                    assessmentFixture("22222222-2222-4222-8222-222222222222", "Synthetic Bravo Salon", "completed", true, "Improve bookings"),
                    assessmentFixture("33333333-3333-4333-8333-333333333333", "Synthetic Charlie Cafe", "converted", false, "Improve visibility"),
                    assessmentFixture("44444444-4444-4444-8444-444444444444", "<img src=x onerror=window.__bofAdminXss=true>", "completed", true, "Improve enquiries")
                ]);
                return;
            }

            counters.unexpectedSupabaseRequests.push(request.url());
            await jsonResponse(route, { error: "Unexpected synthetic admin request." }, ORIGIN, 404);
            return;
        }

        if (url.hostname.endsWith(".supabase.co")) {
            counters.unexpectedSupabaseRequests.push(request.url());
        } else {
            counters.nonLocalExternalRequests.push(request.url());
        }
        await route.abort();
    });

    return {
        counters,
        setAdminAllowed(value) { adminAllowed = value === true; }
    };
}

async function testPublicAssessment(browser) {
    const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const mock = addNoExternalNetworkGuard(page);

    try {
        await page.goto(ORIGIN + "/business-opportunity-finder/", { waitUntil: "networkidle" });
        await page.locator("[data-bof-start]").click();
        await page.locator('[data-select-option="beauty_personal_care"]').click();
        await page.locator("#bof-business-name").fill("Synthetic Studio");
        await page.locator("#bof-location").fill("Pretoria");
        await page.locator("#bof-continue").click();

        await page.locator('[data-select-option="instagram"]').click();
        await page.locator("#bof-continue").click();

        await page.locator('[data-select-option="whatsapp"]').click();
        await page.locator("#bof-continue").click();

        await page.locator('[data-select-option="missed_followups"]').click();
        await page.locator('[data-select-option="booking_admin"]').click();
        await page.locator("#bof-continue").click();

        await page.locator('[data-select-option="enquiries"]').click();
        assert.equal(await page.locator("#bof-public-presence").evaluate((node) => node.hidden), false);
        await page.locator("#bof-presence-website").fill("https://example.test/synthetic-business");
        await page.locator("#bof-inspection-consent").check();
        await page.locator("#bof-continue").click();

        await page.waitForFunction(() => {
            const report = document.querySelector("#bof-report");
            return report && report.hidden === false;
        });

        assert.equal(mock.counters.publicSubmissions.length, 1, "The five-step assessment should submit once.");
        const assessmentPayload = mock.counters.publicSubmissions[0];
        assert.equal(assessmentPayload.action, "complete_assessment");
        assert.equal(assessmentPayload.assessment_version, "bof-2026-11-v1");
        assert.equal(assessmentPayload.business_profile.business_name, "Synthetic Studio");
        assert.equal(assessmentPayload.business_profile.location, "Pretoria");
        assert.deepEqual(assessmentPayload.responses.map((item) => item.question_id), [
            "industry", "discovery", "contactMethods", "friction", "priority"
        ]);
        assert.equal(assessmentPayload.business_profile.public_presence.inspection_consent, true);
        assert.equal(
            assessmentPayload.business_profile.public_presence.inspection_consent_version,
            "bof-public-presence-manual-v2"
        );
        assert.equal(
            assessmentPayload.business_profile.public_presence.website_url,
            "https://example.test/synthetic-business"
        );

        assert.equal(await page.locator("#bof-report-content img").count(), 0, "Untrusted report fields must not create image elements.");
        assert.equal(await page.locator("#bof-report-content script").count(), 0, "Untrusted report fields must not create script elements.");
        assert.equal(await page.evaluate(() => window.__bofXss === true), false, "Report rendering must not execute synthetic HTML payloads.");

        const serviceLink = page.locator("#bof-report-content .bof-service-link").first();
        assert.equal(await serviceLink.getAttribute("href"), "../#services", "Unapproved service URLs must fall back to the internal services section.");
        await page.screenshot({ path: path.join(ARTIFACT_DIR, "public-report-desktop.png"), fullPage: true });

        await page.locator("#bof-open-contact").click();
        await page.locator('#bof-contact-form [name="name"]').fill("Synthetic Reviewer");
        await page.locator('#bof-contact-form [name="email"]').fill("reviewer@example.test");
        await page.locator("#bof-contact-submit").click();
        assert.match(
            await page.locator("#bof-contact-status").innerText(),
            /Please confirm that Swayphics may contact you\./,
            "A contact request must require its own separate consent."
        );

        await page.locator('#bof-contact-form [name="notice_accepted"]').check();
        await page.locator("#bof-contact-submit").click();
        await page.waitForFunction(() => document.querySelector("#bof-contact-submit")?.textContent === "Request received");

        assert.equal(mock.counters.contactRequests.length, 1, "The optional contact request should submit once after its own consent.");
        const contactPayload = mock.counters.contactRequests[0];
        assert.equal(contactPayload.action, "request_contact");
        assert.equal(contactPayload.assessment_id, TEST_ASSESSMENT_ID);
        assert.equal(contactPayload.contact_request.notice_accepted, true);
        assert.equal(contactPayload.contact_request.notice_version, "bof-contact-v1");
        assert.equal(contactPayload.contact_request.email, "reviewer@example.test");
        assert.equal(contactPayload.contact_request.name, "Synthetic Reviewer");
        assert.equal(contactPayload.contact_request.inspection_consent, undefined, "Manual-review consent must not be conflated with contact consent.");

        await page.setViewportSize({ width: 390, height: 844 });
        const mobileDiagnostics = await page.evaluate(() => {
            const root = document.documentElement;
            const body = document.body;
            const viewport = root.clientWidth;
            const nodes = [root, body, ...Array.from(body.querySelectorAll("*"))];
            const measurements = nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                const style = window.getComputedStyle(node);
                const before = window.getComputedStyle(node, "::before");
                const after = window.getComputedStyle(node, "::after");
                return {
                    tag: node.tagName.toLowerCase(),
                    id: node.id || "",
                    className: typeof node.className === "string" ? node.className : "",
                    text: (node.textContent || "").trim().slice(0, 90),
                    left: Math.round(rect.left),
                    right: Math.round(rect.right),
                    width: Math.round(rect.width),
                    clientWidth: node.clientWidth,
                    scrollWidth: node.scrollWidth,
                    overflowX: style.overflowX,
                    position: style.position,
                    minWidth: style.minWidth,
                    beforeContent: before.content,
                    afterContent: after.content
                };
            });
            const overflowing = measurements.filter((item) =>
                item.width > 0 && (item.right > viewport + 2 || item.left < -2 ||
                    item.scrollWidth > item.clientWidth + 2)
            ).sort((a, b) => Math.max(b.right, b.scrollWidth) - Math.max(a.right, a.scrollWidth)).slice(0, 40);
            return {
                viewport,
                rootClientWidth: root.clientWidth,
                rootScrollWidth: root.scrollWidth,
                bodyClientWidth: body.clientWidth,
                bodyScrollWidth: body.scrollWidth,
                bodyOffsetWidth: body.offsetWidth,
                overflowing
            };
        });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, "public-report-mobile.png"), fullPage: true });
        assert.ok(mobileDiagnostics.rootScrollWidth <= mobileDiagnostics.rootClientWidth + 2,
            "Public BOF mobile layout must not introduce horizontal overflow: " + JSON.stringify(mobileDiagnostics));

        assert.equal(mock.counters.unexpectedSupabaseRequests.length, 0,
            "The public BOF page made an unexpected Supabase request: " + mock.counters.unexpectedSupabaseRequests.join(", "));
        assert.equal(errors.length, 0, "Public BOF browser errors: " + errors.join(" | "));
        console.log("PASS: public BOF five-step assessment, manual-review consent payload, safe report rendering, internal recommendation links, separate contact consent, and desktop/mobile layout.");
    } finally {
        await page.close();
    }
}

async function testAdminPreviewIsolation(browser) {
    const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const mock = addNoExternalNetworkGuard(page);
    try {
        await page.goto(ORIGIN + "/admin-dashboard/business-assessments.html", { waitUntil: "networkidle" });
        await page.locator("#bfa-status").waitFor();
        assert.match(
            await page.locator("#bfa-status").innerText(),
            /no isolated Supabase backend configuration/i,
            "The admin page must fail closed on a preview origin without explicit isolated backend configuration."
        );
        assert.equal(await page.locator("#bfa-app").evaluate((node) => node.hidden), true);
        assert.equal(mock.counters.adminRoleChecks, 0);
        assert.equal(mock.counters.adminAssessmentReads, 0);
        assert.equal(mock.counters.unexpectedSupabaseRequests.length, 0);
    } finally {
        await page.close();
    }
}

function addSyntheticAdminConfig(page, allowed) {
    const now = Math.floor(Date.now() / 1000);
    const accessToken = makeJwt(now + 3600);
    page.addInitScript(({ access, refresh }) => {
        localStorage.setItem("swayphics_admin_access_token", access);
        localStorage.setItem("swayphics_admin_refresh_token", refresh);
        window.SWAYPHICS_SUPABASE_CONFIG = {
            url: "https://" + "bof-test.supabase.co",
            publishableKey: "sb_publishable_testkey_1234567890"
        };
    }, { access: accessToken, refresh: "synthetic-refresh-token" });
    const mock = addNoExternalNetworkGuard(page);
    mock.setAdminAllowed(allowed);
    return mock;
}

async function testAdminViewerAndRoleBoundary(browser) {
    const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const mock = addSyntheticAdminConfig(page, true);

    try {
        await page.goto(ORIGIN + "/admin-dashboard/business-assessments.html", { waitUntil: "networkidle" });
        await page.waitForFunction(() => document.querySelector("#bfa-app")?.hidden === false);
        assert.equal(mock.counters.adminRoleChecks, 1, "The admin route must verify the administrator predicate.");
        assert.equal(mock.counters.adminAssessmentReads, 1, "An authorised admin should load synthetic assessment rows.");
        assert.equal(await page.locator("#bfa-count").innerText(), "4 records");

        await page.locator("#bfa-search").fill("Synthetic Alpha");
        assert.equal(await page.locator(".bfa-record").count(), 1, "Assessment search should narrow to the matching synthetic record.");

        await page.locator("#bfa-search").fill("");
        await page.locator('[data-bfa-filter="contact_requested"]').click();
        assert.equal(await page.locator(".bfa-record").count(), 2, "Contact-requested filter should return only the two matching synthetic records.");
        assert.equal(await page.locator(".bfa-record").filter({ hasText: "Synthetic Bravo Salon" }).count(), 1);
        assert.equal(await page.locator(".bfa-record").filter({ hasText: "bofAdminXss" }).count(), 1);

        await page.locator('[data-bfa-filter="converted"]').click();
        assert.equal(await page.locator(".bfa-record").count(), 1, "Converted filter should return only the converted synthetic record.");
        assert.match(await page.locator(".bfa-record").first().innerText(), /Synthetic Charlie Cafe/);

        await page.locator('[data-bfa-filter="all"]').click();
        assert.equal(await page.locator(".bfa-record").count(), 4);
        assert.equal(await page.locator(".bfa-record img").count(), 0, "Synthetic business names must be inserted as text, not HTML.");
        assert.equal(await page.evaluate(() => window.__bofAdminXss === true), false, "Admin list rendering must not execute synthetic HTML payloads.");

        await page.locator('[data-assessment-id="44444444-4444-4444-8444-444444444444"]').click();
        await page.locator("#bfa-detail-content .bfa-contact-card").waitFor();
        await page.getByText("Manual public-presence review", { exact: true }).waitFor();
        assert.equal(await page.locator("#bfa-detail-content img, #bfa-detail-content svg, #bfa-detail-content script").count(), 0,
            "Untrusted report, contact and evidence fields must remain text in the admin detail view.");
        assert.equal(await page.locator('#bfa-detail-content a[href^="javascript:"]').count(), 0,
            "Untrusted evidence URLs must not become executable links.");
        assert.equal(await page.evaluate(() => window.__bofAdminDetailXss === true), false,
            "Admin detail rendering must not execute hostile report, contact or evidence fields.");

        await page.screenshot({ path: path.join(ARTIFACT_DIR, "admin-assessments-desktop.png"), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        const mobileWidths = await page.evaluate(() => ({
            viewport: document.documentElement.clientWidth,
            document: document.documentElement.scrollWidth
        }));
        assert.ok(mobileWidths.document <= mobileWidths.viewport + 2,
            "Admin assessment mobile layout must not introduce horizontal overflow: " + JSON.stringify(mobileWidths));
        await page.screenshot({ path: path.join(ARTIFACT_DIR, "admin-assessments-mobile.png"), fullPage: true });

        assert.equal(mock.counters.unexpectedSupabaseRequests.length, 0,
            "Admin viewer made an unexpected Supabase request: " + mock.counters.unexpectedSupabaseRequests.join(", "));
        assert.equal(errors.length, 0, "Admin viewer browser errors: " + errors.join(" | "));
        console.log("PASS: BOF admin authentication, assessment listing/search/filters, safe text rendering, and desktop/mobile layout.");
    } finally {
        await page.close();
    }

    const deniedPage = await browser.newPage({ viewport: { width: 1365, height: 900 } });
    const deniedErrors = [];
    deniedPage.on("pageerror", (error) => deniedErrors.push(error.message));
    const deniedMock = addSyntheticAdminConfig(deniedPage, false);
    try {
        await deniedPage.goto(ORIGIN + "/admin-dashboard/business-assessments.html", { waitUntil: "networkidle" });
        await deniedPage.waitForFunction(() => document.querySelector("#bfa-status")?.dataset.state === "error");
        assert.match(await deniedPage.locator("#bfa-status").innerText(), /does not have Swayphics administrator access/i);
        assert.equal(await deniedPage.locator("#bfa-app").evaluate((node) => node.hidden), true);
        assert.equal(deniedMock.counters.adminRoleChecks, 1);
        assert.equal(deniedMock.counters.adminAssessmentReads, 0, "A non-admin must not read assessment records.");
        assert.equal(deniedMock.counters.unexpectedSupabaseRequests.length, 0);
        assert.equal(deniedErrors.length, 0, "Non-admin browser errors: " + deniedErrors.join(" | "));
        console.log("PASS: BOF admin viewer denies non-admin access before reading assessment records.");
    } finally {
        await deniedPage.close();
    }
}

(async () => {
    const browser = await chromium.launch({ headless: true });
    try {
        await testPublicAssessment(browser);
        await testAdminPreviewIsolation(browser);
        await testAdminViewerAndRoleBoundary(browser);
        console.log("PASS: all BOF isolated browser scenarios completed using synthetic data and mocked Supabase HTTP responses.");
    } finally {
        await browser.close();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
