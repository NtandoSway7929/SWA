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

function createGuardHarness(initialTokens) {
    const listeners = {};
    const redirects = [];
    const reloads = [];
    const removedSessionKeys = [];
    const storageValues = {
        swayphics_admin_access_token: initialTokens.access,
        swayphics_admin_refresh_token: initialTokens.refresh
    };
    const localStorage = {
        getItem(key) {
            return Object.prototype.hasOwnProperty.call(storageValues, key)
                ? storageValues[key]
                : null;
        },
        apply(key, value) {
            if (key === null) {
                Object.keys(storageValues).forEach((storedKey) => {
                    storageValues[storedKey] = null;
                });
            } else {
                storageValues[key] = value;
            }
        }
    };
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
        location: {
            replace(pathname) { redirects.push(pathname); },
            reload() { reloads.push(true); }
        },
        addEventListener(name, handler) { listeners[name] = handler; }
    };

    vm.runInNewContext(guardSource, { window, document });
    return { listeners, redirects, reloads, removedSessionKeys, localStorage };
}

{
    const harness = createGuardHarness({ access: "access-1", refresh: "refresh-1" });
    const onStorage = harness.listeners.storage;
    onStorage({
        key: "swayphics_admin_theme",
        newValue: null,
        storageArea: harness.localStorage
    });
    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "access-1",
        newValue: "access-1",
        storageArea: harness.localStorage
    });
    assert.deepEqual(harness.redirects, [],
        "Unrelated preference changes must not force sign-out");
    assert.deepEqual(harness.reloads, [],
        "A token event with an unchanged stored pair must not reload");
}

{
    const harness = createGuardHarness({ access: "access-old", refresh: "refresh-old" });
    const onStorage = harness.listeners.storage;

    harness.localStorage.apply("swayphics_admin_access_token", "access-new");
    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "access-old",
        newValue: "access-new",
        storageArea: harness.localStorage
    });

    harness.localStorage.apply("swayphics_admin_refresh_token", "refresh-new");
    onStorage({
        key: "swayphics_admin_refresh_token",
        oldValue: "refresh-old",
        newValue: "refresh-new",
        storageArea: harness.localStorage
    });

    assert.deepEqual(harness.reloads, [true],
        "A token-pair rotation in another tab must reload once to re-verify the new session");
    assert.deepEqual(harness.redirects, [],
        "A valid rotated token pair must not be sent to the login page");
}

{
    const harness = createGuardHarness({ access: "access-old", refresh: "refresh-old" });
    const onStorage = harness.listeners.storage;

    // The real sign-out path removes both localStorage keys synchronously;
    // other tabs receive the queued storage events after both values are absent.
    harness.localStorage.apply("swayphics_admin_access_token", null);
    harness.localStorage.apply("swayphics_admin_refresh_token", null);
    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "access-old",
        newValue: null,
        storageArea: harness.localStorage
    });
    onStorage({
        key: "swayphics_admin_refresh_token",
        oldValue: "refresh-old",
        newValue: null,
        storageArea: harness.localStorage
    });

    assert.deepEqual(harness.redirects, ["../admin/"],
        "Removing the token pair in another tab must invalidate the current tab once");
    assert.deepEqual(harness.reloads, [],
        "A revoked token pair must not be reloaded into the admin workspace");
    assert.deepEqual(harness.removedSessionKeys, [
        "swayphics_admin_welcome_pending",
        "swayphics_admin_welcome_seen_user"
    ], "The tab-local welcome markers must be cleared on cross-tab sign-out");
}

{
    const harness = createGuardHarness({ access: "access-1", refresh: "refresh-1" });
    harness.listeners.storage({
        key: "swayphics_admin_access_token",
        oldValue: "access-1",
        newValue: null,
        storageArea: {}
    });
    assert.deepEqual(harness.redirects, [],
        "A non-localStorage event must not invalidate the admin session");
}

{
    const harness = createGuardHarness({ access: "access-1", refresh: "refresh-1" });
    harness.localStorage.apply(null, null);
    harness.listeners.storage({
        key: null,
        oldValue: null,
        newValue: null,
        storageArea: harness.localStorage
    });
    assert.deepEqual(harness.redirects, ["../admin/"],
        "Clearing localStorage in another tab must invalidate the current admin tab");
}

{
    const harness = createGuardHarness({ access: null, refresh: null });
    harness.localStorage.apply("swayphics_admin_access_token", "access-new");
    harness.localStorage.apply("swayphics_admin_refresh_token", "refresh-new");
    harness.listeners.storage({
        key: "swayphics_admin_access_token",
        oldValue: null,
        newValue: "access-new",
        storageArea: harness.localStorage
    });
    assert.deepEqual(harness.reloads, [true],
        "A login in another tab must reload an admin page to verify the new session");
}

console.log("Admin cross-tab session revocation tests passed.");
