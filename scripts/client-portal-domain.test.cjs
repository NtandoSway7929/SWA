"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "cloudflare/workers/client-portal-domain/worker.mjs"), "utf8");
async function loadWorker(fetchImpl) {
  const context = { URL, Request, Response, Headers, fetch: fetchImpl };
  vm.runInNewContext(source.replace("export default", "this.worker ="), context);
  return context.worker;
}
test("portal root maps to the existing page and never forwards token or browser credentials to GitHub Pages", async () => {
  let upstream;
  const worker = await loadWorker(async request => {
    upstream = request;
    return new Response("<html>portal</html>", { headers: { "Content-Type": "text/html; charset=utf-8" } });
  });
  const response = await worker.fetch(new Request("https://clients.swayphics.co.za/?token=synthetic-private-token&payment_attempt=synthetic-attempt", {
    headers: { cookie: "session=private", authorization: "Bearer synthetic", referer: "https://evil.example/" }
  }));
  assert.equal(response.status, 200);
  assert.equal(new URL(upstream.url).pathname, "/client-portal/index.html");
  assert.equal(new URL(upstream.url).search, "");
  for (const header of ["cookie", "authorization", "referer", "origin"]) assert.equal(upstream.headers.has(header), false);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.match(response.headers.get("strict-transport-security"), /max-age=2592000/);
  assert.equal(response.headers.get("x-robots-tag"), "noindex, nofollow, noarchive");
});
test("portal assets retain their existing origin paths and receive security headers", async () => {
  let pathSeen = "";
  const worker = await loadWorker(async request => {
    pathSeen = new URL(request.url).pathname;
    return new Response("asset", { headers: { "Content-Type": "text/css" } });
  });
  const response = await worker.fetch(new Request("https://clients.swayphics.co.za/client-portal/portal-gradient.css?v=1"));
  assert.equal(response.status, 200);
  assert.equal(pathSeen, "/client-portal/portal-gradient.css");
  assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});
test("footer stylesheet is explicitly allowed and fetched from the GitHub Pages origin", async () => {
  let pathSeen = "";
  const worker = await loadWorker(async request => {
    pathSeen = new URL(request.url).pathname;
    return new Response(".portal-footer{display:block}", { headers: { "Content-Type": "text/css; charset=utf-8" } });
  });
  const response = await worker.fetch(new Request("https://clients.swayphics.co.za/client-portal/footer.css?v=20261230-footer-1"));
  assert.equal(response.status, 200);
  assert.equal(pathSeen, "/client-portal/footer.css");
  assert.equal(response.headers.get("content-type"), "text/css; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "public, max-age=3600");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});
test("old path on the new hostname redirects to the canonical root and preserves query state", async () => {
  const worker = await loadWorker(async () => { throw new Error("must not fetch"); });
  const response = await worker.fetch(new Request("https://clients.swayphics.co.za/client-portal/?token=synthetic-token"));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/?token=synthetic-token");
  assert.match(response.headers.get("cache-control"), /no-store/);
});
test("unrecognised paths, methods and hostnames are rejected without origin access", async () => {
  let calls = 0;
  const worker = await loadWorker(async () => { calls += 1; return new Response("unexpected"); });
  assert.equal((await worker.fetch(new Request("https://clients.swayphics.co.za/admin-dashboard/"))).status, 404);
  const post = await worker.fetch(new Request("https://clients.swayphics.co.za/", { method: "POST" }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.equal((await worker.fetch(new Request("https://swayphics.co.za/"))).status, 404);
  assert.equal(calls, 0);
});
test("portal HTML declares the base path required by the existing relative asset references", () => {
  const portal = fs.readFileSync(path.join(root, "client-portal/index.html"), "utf8");
  assert.match(portal, /<base href="\/">/);
});
