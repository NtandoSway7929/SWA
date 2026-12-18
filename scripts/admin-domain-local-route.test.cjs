"use strict";

const assert = require("node:assert/strict");
const pathModule = require("node:path");
const test = require("node:test");
const { resolveAdminFile } = require("./admin-domain-local-route.cjs");

const root = pathModule.resolve(__dirname, "..");

test("admin sign-in and dashboard routes resolve to the checked-out branch", () => {
  assert.equal(
    resolveAdminFile("/admin/", root),
    pathModule.join(root, "admin", "index.html")
  );
  assert.equal(
    resolveAdminFile("/admin-dashboard/", root),
    pathModule.join(root, "admin-dashboard", "index.html")
  );
  assert.equal(
    resolveAdminFile("/admin-dashboard/admin-workspace.js", root),
    pathModule.join(root, "admin-dashboard", "admin-workspace.js")
  );
});

test("only the admin Worker public root assets are served from the repository root", () => {
  assert.equal(resolveAdminFile("/FIST.webp", root), pathModule.join(root, "FIST.webp"));
  assert.equal(resolveAdminFile("/swayphics-logo.png", root), pathModule.join(root, "swayphics-logo.png"));
  assert.equal(resolveAdminFile("/client-portal/index.html", root), null);
  assert.equal(resolveAdminFile("/index.html", root), null);
});

test("local admin route rejects path traversal outside the dashboard directory", () => {
  assert.equal(resolveAdminFile("/admin-dashboard/../index.html", root), null);
  assert.equal(resolveAdminFile("/admin-dashboard/%2e%2e/index.html", root), null);
  assert.equal(resolveAdminFile("/admin-dashboard/../../scripts/admin-domain-local-route.cjs", root), null);
});

test("invalid percent encoding is rejected", () => {
  assert.equal(resolveAdminFile("/admin-dashboard/%E0%A4%A", root), null);
});

test("local Worker emulation redirects the hostname root to the sign-in page", async () => {
  const { serveAdminDomainRequest } = require("./admin-domain-local-route.cjs");
  let response;
  const route = {
    request: () => ({
      url: () => "https://admin.swayphics.co.za/?next=dashboard",
      method: () => "GET"
    }),
    fulfill: async value => { response = value; }
  };

  await serveAdminDomainRequest(route, root);
  assert.equal(response.status, 302);
  assert.equal(response.headers.Location, "/admin/?next=dashboard");
  assert.equal(response.headers["Cache-Control"], "no-store");
});

test("local Worker emulation serves dashboard assets from the checked-out repository", async () => {
  const { serveAdminDomainRequest } = require("./admin-domain-local-route.cjs");
  let response;
  const route = {
    request: () => ({
      url: () => "https://admin.swayphics.co.za/admin-dashboard/admin-workspace.js?v=test",
      method: () => "GET"
    }),
    fulfill: async value => { response = value; }
  };

  await serveAdminDomainRequest(route, root);
  assert.equal(response.status, 200);
  assert.equal(
    response.path,
    pathModule.join(root, "admin-dashboard", "admin-workspace.js")
  );
  assert.equal(response.headers["Referrer-Policy"], "no-referrer");
  assert.equal(response.headers["X-Content-Type-Options"], "nosniff");
});

test("local Worker emulation rejects non-read-only requests and disallowed routes", async () => {
  const { serveAdminDomainRequest } = require("./admin-domain-local-route.cjs");
  let response;
  const makeRoute = (url, method) => ({
    request: () => ({ url: () => url, method: () => method }),
    fulfill: async value => { response = value; }
  });

  await serveAdminDomainRequest(
    makeRoute("https://admin.swayphics.co.za/admin-dashboard/", "POST"),
    root
  );
  assert.equal(response.status, 405);
  assert.equal(response.headers.Allow, "GET, HEAD");

  await serveAdminDomainRequest(
    makeRoute("https://admin.swayphics.co.za/client-portal/", "GET"),
    root
  );
  assert.equal(response.status, 404);
});
