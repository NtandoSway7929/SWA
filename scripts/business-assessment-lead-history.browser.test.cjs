"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const HISTORY_SCRIPT = path.resolve(__dirname, "../admin-dashboard/business-assessment-lead-history.js");
const STAGING_URL = "https://swayphics-phase4-staging-preview-swayphics.vercel.app/__bof_phase5_browser_test";

async function run() {
    const browser = await chromium.launch({ headless: true });
    try {
        const page = await browser.newPage();
        const requests = [];
        await page.route("**/*", async route => {
            const url = route.request().url();
            if (url.startsWith(STAGING_URL)) {
                await route.fulfill({
                    status: 200,
                    contentType: "text/html",
                    body: "<!doctype html><html><body><main id='fixture'></main></body></html>"
                });
                return;
            }
            if (url.includes("isolated-staging.supabase.co/auth/v1/user")) {
                requests.push(url);
                await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "qa-admin-user" }) });
                return;
            }
            if (url.includes("isolated-staging.supabase.co/rest/v1/rpc/is_swayphics_admin")) {
                requests.push(url);
                await route.fulfill({ status: 200, contentType: "application/json", body: "true" });
                return;
            }
            if (url.includes("isolated-staging.supabase.co/rest/v1/business_assessments")) {
                requests.push(url);
                await route.fulfill({
                    status: 200,
                    contentType: "application/json",
                    body: JSON.stringify([{
                        id: "assessment-qa-1",
                        assessment_version: "bof-v2",
                        status: "converted",
                        business_name: "Synthetic QA Studio",
                        submitted_at: "2026-12-09T10:00:00.000Z",
                        contact_requested: true,
                        report: {
                            title: "Synthetic QA report",
                            industry: { label: "Beauty" },
                            website_status: "Needs improvement",
                            priority: { label: "Bookings" },
                            findings: [{ title: "Booking journey is unclear", evidence_classification: "self_reported" }]
                        }
                    }])
                });
                return;
            }
            await route.continue();
        });

        await page.goto(STAGING_URL);
        await page.evaluate(() => {
            window.SWAYPHICS_SUPABASE_CONFIG = {
                url: "https://isolated-staging.supabase.co",
                publishableKey: "sb_publishable_valid_test_key"
            };
            window.localStorage.setItem("swayphics_admin_access_token", "synthetic-access-token");
            window.swayphicsAdminSessionReady = Promise.resolve(true);
        });
        const adminCheckRequest = page.waitForRequest(request =>
            request.url().includes("/rest/v1/rpc/is_swayphics_admin")
        );
        await page.addScriptTag({ path: HISTORY_SCRIPT });

        await page.evaluate(() => {
            const modal = document.createElement("section");
            modal.className = "sway-lead-profile-modal";
            modal.innerHTML = "<div class='sway-lead-profile-body'><section class='sway-lead-profile-section'><p>03 · PIPELINE</p></section></div>";
            document.body.appendChild(modal);
            const trigger = document.createElement("button");
            trigger.className = "sway-lead-card-open";
            trigger.dataset.id = "synthetic-lead-1";
            document.body.appendChild(trigger);
        });

        await adminCheckRequest;
        await page.locator(".sway-lead-card-open").click();
        await page.evaluate(() => document.body.appendChild(document.createElement("div")));

        await page.waitForSelector(".bfa-lead-history-card");
        assert.equal(await page.locator(".bfa-lead-history-title").textContent(), "Synthetic QA report");
        assert.equal(await page.locator(".bfa-lead-history-finding-class").textContent(), "SELF-REPORTED");
        assert.equal(await page.locator(".bfa-lead-history-contact-state").textContent(), "Respondent requested contact");
        assert.equal(
            await page.locator(".bfa-lead-history-link").getAttribute("href"),
            "business-assessments.html?assessment=assessment-qa-1"
        );
        assert.ok(requests.some(url => url.includes("lead_id=eq.synthetic-lead-1")),
            "History must query by the exact lead id");
        assert.ok(requests.some(url => url.includes("/rpc/is_swayphics_admin")),
            "The browser module must independently verify administrator access");
        assert.ok(!requests.some(url => /service_role|submission_key|contact_name|phone|email/i.test(url)),
            "The history module must not request privileged keys or respondent contact data");


        // A signed-in user who fails the independent administrator RPC must not
        // trigger any linked-assessment query or receive the history panel.
        const deniedPage = await browser.newPage();
        const deniedRequests = [];
        await deniedPage.route("**/*", async route => {
            const url = route.request().url();
            if (url.startsWith(STAGING_URL)) {
                await route.fulfill({
                    status: 200,
                    contentType: "text/html",
                    body: "<!doctype html><html><body></body></html>"
                });
                return;
            }
            if (url.includes("isolated-staging.supabase.co/auth/v1/user")) {
                deniedRequests.push(url);
                await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "qa-non-admin-user" }) });
                return;
            }
            if (url.includes("isolated-staging.supabase.co/rest/v1/rpc/is_swayphics_admin")) {
                deniedRequests.push(url);
                await route.fulfill({ status: 200, contentType: "application/json", body: "false" });
                return;
            }
            if (url.includes("isolated-staging.supabase.co/rest/v1/business_assessments")) {
                deniedRequests.push(url);
                await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
                return;
            }
            await route.continue();
        });
        await deniedPage.goto(STAGING_URL);
        await deniedPage.evaluate(() => {
            window.SWAYPHICS_SUPABASE_CONFIG = {
                url: "https://isolated-staging.supabase.co",
                publishableKey: "sb_publishable_valid_test_key"
            };
            window.localStorage.setItem("swayphics_admin_access_token", "synthetic-non-admin-token");
            window.swayphicsAdminSessionReady = Promise.resolve(true);
        });
        const deniedAdminCheck = deniedPage.waitForResponse(response =>
            response.url().includes("/rest/v1/rpc/is_swayphics_admin")
        );
        await deniedPage.addScriptTag({ path: HISTORY_SCRIPT });
        await deniedAdminCheck;
        // Allow the resolved false result to propagate through verifyAdminSession.
        await deniedPage.waitForTimeout(50);
        await deniedPage.locator("body").evaluate(body => {
            const trigger = document.createElement("button");
            trigger.className = "sway-lead-card-open";
            trigger.dataset.id = "synthetic-lead-non-admin";
            body.appendChild(trigger);
            trigger.click();

            const modal = document.createElement("section");
            modal.className = "sway-lead-profile-modal";
            modal.innerHTML = "<div class='sway-lead-profile-body'></div>";
            body.appendChild(modal);
        });
        await deniedPage.waitForTimeout(100);
        assert.ok(
            deniedRequests.some(url => url.includes("/rpc/is_swayphics_admin")),
            "The signed-in non-admin path must perform the administrator check"
        );
        assert.ok(
            !deniedRequests.some(url => url.includes("/rest/v1/business_assessments")),
            "A signed-in non-admin must not query linked assessments"
        );
        assert.equal(
            await deniedPage.locator(".bfa-lead-history").count(),
            0,
            "A signed-in non-admin must not receive the linked-assessment history panel"
        );
        await deniedPage.close();

        console.log("Phase 5 browser test passed: admin history rendering and signed-in non-admin denial.");
    } finally {
        await browser.close();
    }
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
