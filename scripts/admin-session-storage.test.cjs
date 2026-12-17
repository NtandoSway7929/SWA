"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
function collect(dir, out = []) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    const relative = path.posix.join(dir, name);
    const absolute = path.join(root, relative);
    if (fs.statSync(absolute).isDirectory()) collect(relative, out);
    else if (/\.(?:html|js)$/.test(name)) out.push(relative);
  }
  return out;
}

test("admin authentication tokens are never read or written through persistent localStorage", () => {
  const files = ["admin/index.html", ...collect("admin-dashboard")];
  const offenders = [];
  const tokenKeys = /(?:swayphics_admin_(?:access|refresh)_token|ACCESS_KEY|REFRESH_KEY|ACCESS_TOKEN_KEY|ACCESS|REFRESH)/;
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    for (const [index, line] of source.split(/\r?\n/).entries()) {
      if (/sessionStorage\.(?:getItem|setItem|removeItem)\s*\(\s*\d+/.test(line)) {
        offenders.push(file + ":" + (index + 1) + ": numeric sessionStorage key " + line.trim());
      }
      if (/localStorage\.(?:getItem|setItem)\s*\(/.test(line) && tokenKeys.test(line)) {
        offenders.push(file + ":" + (index + 1) + ": " + line.trim());
      }
      if (/localStorage\.(?:getItem|setItem|removeItem)\s*\(\s*(?:ACCESS_KEY|REFRESH_KEY|ACCESS_TOKEN_KEY|ACCESS|REFRESH)/.test(line)) {
        offenders.push(file + ":" + (index + 1) + ": " + line.trim());
      }
    }
  }
  assert.deepEqual(offenders, [], "auth tokens must use sessionStorage, not persistent localStorage.");
});

test("login and dashboard share per-tab sessionStorage and clear older persistent credentials", () => {
  const login = fs.readFileSync(path.join(root, "admin/index.html"), "utf8");
  const dashboard = fs.readFileSync(path.join(root, "admin-dashboard/index.html"), "utf8");
  for (const key of ["swayphics_admin_access_token", "swayphics_admin_refresh_token"]) {
    assert.match(login, new RegExp("sessionStorage\\.setItem\\([\\s\\S]{0,100}?" + key));
    assert.match(dashboard, new RegExp("sessionStorage\\.getItem\\([\\s\\S]{0,100}?" + key));
    assert.match(dashboard, new RegExp("sessionStorage\\.setItem\\([\\s\\S]{0,100}?" + key));
    assert.match(dashboard, new RegExp('localStorage\\.removeItem\\("' + key + '"\\)'));
  }
});

test("welcome and browser regression tests authenticate with sessionStorage", () => {
  const welcome = fs.readFileSync(path.join(root, "scripts/admin-welcome-auth.test.cjs"), "utf8");
  const browser = fs.readFileSync(path.join(root, "scripts/innerme-chat-browser-smoke.cjs"), "utf8");
  assert.match(welcome, /sessionStorage/);
  assert.match(browser, /sessionStorage\.setItem\(["']swayphics_admin_access_token/);
  assert.doesNotMatch(browser, /localStorage\.setItem\(["']swayphics_admin_access_token/);
});
