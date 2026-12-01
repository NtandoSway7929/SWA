"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const guardPath = path.join(root, "admin-dashboard", "admin-session-guard.js");
const dashboardPath = path.join(root, "admin-dashboard", "index.html");
const assessmentsPath = path.join(root, "admin-dashboard", "business-assessments.html");
const guardSource = fs.readFileSync(guardPath, "utf8");
const dashboardHtml = fs.readFileSync(dashboardPath, "utf8");
const assessmentsHtml = fs.readFileSync(assessmentsPath, "utf8");

new Function(guardSource);

assert.ok(
    dashboardHtml.indexOf('src="admin-session-guard.js') >= 0 &&
    dashboardHtml.indexOf('src="admin-session-guard.js') <
        dashboardHtml.indexOf("swayphics_admin_access_token"),
    "The dashboard must install the cross-tab guard before it reads the session token"
);
assert.ok(
    assessmentsHtml.indexOf('src="admin-session-guard.js') >= 0 &&
    assessmentsHtml.indexOf('src="admin-session-guard.js') <
        assessmentsHtml.indexOf('src="business-assessments.js'),
    "The standalone assessment page must install the guard before its authenticated module"
);

function createGuardHarness() {
    const listeners = {};
    const redirects = [];
    const removedSessionKeys = [];
    const localStorage = {};
    const sessionStorage = {
        removeItem(key) { removedSessionKeys.push(key); }
    };
    const document = {
        documentElement: {
            attributes: {},
            setAttribute(key, value) { this.attributes[key] = value; }
        }
    };
    const window = {
        localStorage,
        sessionStorage,
        location: { replace(pathname) { redirects.push(pathname); } },
        addEventListener(name, handler) { listeners[name] = handler; }
    };

    vm.runInNewContext(guardSource, { window, document });
    return { listeners, redirects, removedSessionKeys, localStorage };
}

{
    const harness = createGuardHarness();
    const onStorage = harness.listeners.storage;
    onStorage({
        key: "swayphics_admin_theme",
        newValue: null,
        storageArea: harness.localStorage
    });
    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "old-token",
        newValue: "rotated-token",
        storageArea: harness.localStorage
    });
    assert.deepEqual(harness.redirects, [],
        "Unrelated storage changes and token refreshes must not force sign-out");
}

{
    const harness = createGuardHarness();
    const onStorage = harness.listeners.storage;
    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "old-access",
        newValue: null,
        storageArea: harness.localStorage
    });
    onStorage({
        key: "swayphics_admin_refresh_token",
        oldValue: "old-refresh",
        newValue: null,
        storageArea: harness.localStorage
    });
    assert.deepEqual(harness.redirects, ["../admin/"],
        "Removing either auth token in another tab must trigger one sign-in redirect");
    assert.deepEqual(harness.removedSessionKeys, [
        "swayphics_admin_welcome_pending",
        "swayphics_admin_welcome_seen_user"
    ], "The tab-local welcome markers must be cleared on cross-tab sign-out");
}

{
    const harness = createGuardHarness();
    harness.listeners.storage({
        key: "swayphics_admin_access_token",
        oldValue: "old-access",
        newValue: null,
        storageArea: {}
    });
    assert.deepEqual(harness.redirects, [],
        "A non-localStorage event must not invalidate the admin session");
}

{
    const harness = createGuardHarness();
    harness.listeners.storage({
        key: null,
        oldValue: null,
        newValue: null,
        storageArea: harness.localStorage
    });
    assert.deepEqual(harness.redirects, ["../admin/"],
        "Clearing localStorage in another tab must invalidate the current admin tab");
}

console.log("Admin cross-tab session revocation tests passed.");
