"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const guardPath = path.join(root, "admin-dashboard", "admin-session-guard.js");
const dashboardPath = path.join(root, "admin-dashboard", "index.html");
const guardSource = fs.readFileSync(guardPath, "utf8");
const dashboardHtml = fs.readFileSync(dashboardPath, "utf8");

new Function(guardSource);

test("dashboard loads the cross-tab guard before reading admin tokens", () => {
    const guardScriptAt = dashboardHtml.indexOf('src="admin-session-guard.js');
    const accessTokenAt = dashboardHtml.indexOf('"swayphics_admin_access_token"');

    assert.ok(guardScriptAt >= 0, "the dashboard must load the session guard");
    assert.ok(
        accessTokenAt > guardScriptAt,
        "the session guard must load before authenticated dashboard code reads tokens"
    );
});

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
        removeItem(key) {
            removedSessionKeys.push(key);
        }
    };

    const window = {
        localStorage,
        sessionStorage,
        location: {
            replace(pathname) {
                redirects.push(pathname);
            },
            reload() {
                reloads.push(true);
            }
        },
        addEventListener(name, handler) {
            listeners[name] = handler;
        }
    };

    vm.runInNewContext(guardSource, { window });

    return { listeners, redirects, reloads, removedSessionKeys, localStorage };
}

test("unrelated storage changes and unchanged token pairs do not interrupt the dashboard", () => {
    const harness = createGuardHarness({ access: "access-1", refresh: "refresh-1" });
    const onStorage = harness.listeners.storage;

    onStorage({
        key: "swayphics_admin_theme",
        newValue: "dark",
        storageArea: harness.localStorage
    });
    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "access-1",
        newValue: "access-1",
        storageArea: harness.localStorage
    });

    assert.deepEqual(harness.redirects, []);
    assert.deepEqual(harness.reloads, []);
});

test("a token-pair rotation in another tab reloads once for session re-verification", () => {
    const harness = createGuardHarness({ access: "access-old", refresh: "refresh-old" });
    const onStorage = harness.listeners.storage;

    harness.localStorage.apply("swayphics_admin_access_token", "access-new");
    harness.localStorage.apply("swayphics_admin_refresh_token", "refresh-new");

    onStorage({
        key: "swayphics_admin_access_token",
        oldValue: "access-old",
        newValue: "access-new",
        storageArea: harness.localStorage
    });
    onStorage({
        key: "swayphics_admin_refresh_token",
        oldValue: "refresh-old",
        newValue: "refresh-new",
        storageArea: harness.localStorage
    });

    assert.deepEqual(harness.reloads, [true]);
    assert.deepEqual(harness.redirects, []);
});

test("removing the token pair in another tab redirects and clears tab-local markers", () => {
    const harness = createGuardHarness({ access: "access-old", refresh: "refresh-old" });
    const onStorage = harness.listeners.storage;

    // Real sign-out removes both keys synchronously before queued storage events run.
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

    assert.deepEqual(harness.redirects, ["../admin/"]);
    assert.deepEqual(harness.reloads, []);
    assert.deepEqual(harness.removedSessionKeys, [
        "swayphics_admin_welcome_pending",
        "swayphics_admin_welcome_seen_user"
    ]);
});

test("clearing localStorage in another tab invalidates the current session", () => {
    const harness = createGuardHarness({ access: "access-1", refresh: "refresh-1" });

    harness.localStorage.apply(null, null);
    harness.listeners.storage({
        key: null,
        oldValue: null,
        newValue: null,
        storageArea: harness.localStorage
    });

    assert.deepEqual(harness.redirects, ["../admin/"]);
    assert.deepEqual(harness.reloads, []);
});

test("storage events from other storage areas are ignored", () => {
    const harness = createGuardHarness({ access: "access-1", refresh: "refresh-1" });

    harness.listeners.storage({
        key: "swayphics_admin_access_token",
        oldValue: "access-1",
        newValue: null,
        storageArea: {}
    });

    assert.deepEqual(harness.redirects, []);
    assert.deepEqual(harness.reloads, []);
});

console.log("Admin cross-tab session guard regression tests passed.");
