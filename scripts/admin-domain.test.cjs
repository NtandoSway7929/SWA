"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const workerUrl = pathToFileURL(
  path.join(root, "cloudflare/workers/admin-domain/worker.mjs")
).href;

test("admin host root opens the existing sign-in page", async () => {
  const { default: worker } = await import(workerUrl);
  const response = await worker.fetch(
    new Request("https://admin.swayphics.co.za/?next=dashboard")
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/admin/?next=dashboard");
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
});

test("the Worker proxies the login and dashboard from the existing GitHub Pages origin", async () => {
  const { default: worker } = await import(workerUrl);
  const originalFetch = global.fetch;
  const requests = [];

  global.fetch = async (request) => {
    requests.push(request);
    return new Response("<html>private admin</html>", {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  };

  try {
    for (const path of ["/admin/", "/admin-dashboard/", "/admin-dashboard/bank-reconciliation.html"]) {
      const response = await worker.fetch(
        new Request("https://admin.swayphics.co.za" + path)
      );
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.match(response.headers.get("x-robots-tag"), /noindex/);
    }

    assert.equal(requests[0].url, "https://swayphics.co.za/admin/");
    assert.equal(requests[1].url, "https://swayphics.co.za/admin-dashboard/");
    assert.equal(requests[2].url, "https://swayphics.co.za/admin-dashboard/bank-reconciliation.html");
  } finally {
    global.fetch = originalFetch;
  }
});

test("the Worker removes cookies and browser authorization before proxying admin pages", async () => {
  const { default: worker } = await import(workerUrl);
  const originalFetch = global.fetch;
  let forwarded;

  global.fetch = async (request) => {
    forwarded = request;
    return new Response("ok");
  };

  try {
    await worker.fetch(new Request("https://admin.swayphics.co.za/admin/", {
      headers: {
        Cookie: "session=must-not-forward",
        Authorization: "Bearer must-not-forward",
      },
    }));
    assert.equal(forwarded.headers.has("cookie"), false);
    assert.equal(forwarded.headers.has("authorization"), false);
  } finally {
    global.fetch = originalFetch;
  }
});

test("only the named root-level assets used by the admin shell are proxied", async () => {
  const { default: worker } = await import(workerUrl);
  const originalFetch = global.fetch;
  const requests = [];

  global.fetch = async (request) => {
    requests.push(request.url);
    return new Response("asset", { status: 200 });
  };

  try {
    for (const asset of [
      "/FIST.webp",
      "/swayphics-logo.png",
      "/background%20branded%20wallpaper.webp",
      "/swayphics-motion.css",
      "/swayphics-motion.js",
    ]) {
      const response = await worker.fetch(
        new Request("https://admin.swayphics.co.za" + asset)
      );
      assert.equal(response.status, 200);
    }
    assert.deepEqual(requests, [
      "https://swayphics.co.za/FIST.webp",
      "https://swayphics.co.za/swayphics-logo.png",
      "https://swayphics.co.za/background%20branded%20wallpaper.webp",
      "https://swayphics.co.za/swayphics-motion.css",
      "https://swayphics.co.za/swayphics-motion.js",
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

test("the Sentry tunnel is the only write-capable proxy path and preserves Origin", async () => {
  const { default: worker } = await import(workerUrl);
  const originalFetch = global.fetch;
  let forwarded;

  global.fetch = async (request) => {
    forwarded = request;
    return new Response(null, { status: 200 });
  };

  try {
    const response = await worker.fetch(new Request(
      "https://admin.swayphics.co.za/18gn2xp",
      {
        method: "POST",
        headers: {
          Origin: "https://admin.swayphics.co.za",
          "Content-Type": "application/x-sentry-envelope",
        },
        body: '{"dsn":"test"}',
      }
    ));
    assert.equal(response.status, 200);
    assert.equal(forwarded.url, "https://swayphics.co.za/18gn2xp");
    assert.equal(forwarded.headers.get("origin"), "https://admin.swayphics.co.za");

    const preflight = await worker.fetch(new Request(
      "https://admin.swayphics.co.za/18gn2xp",
      { method: "OPTIONS" }
    ));
    assert.equal(preflight.status, 200);
  } finally {
    global.fetch = originalFetch;
  }
});

test("unrelated paths, hosts and write methods are rejected", async () => {
  const { default: worker } = await import(workerUrl);
  const originalFetch = global.fetch;
  let upstreamCalls = 0;

  global.fetch = async () => {
    upstreamCalls += 1;
    return new Response("unexpected");
  };

  try {
    assert.equal((await worker.fetch(new Request("https://admin.swayphics.co.za/"))).status, 302);
    assert.equal((await worker.fetch(new Request("https://admin.swayphics.co.za/client-portal/"))).status, 404);
    assert.equal((await worker.fetch(new Request("https://admin.swayphics.co.za/admin-dashboard/", { method: "POST" }))).status, 405);
    assert.equal((await worker.fetch(new Request("https://swayphics.co.za/admin/"))).status, 404);
    assert.equal(upstreamCalls, 0);
  } finally {
    global.fetch = originalFetch;
  }
});

test("legacy main-domain entry points redirect to the dedicated admin host", () => {
  const paths = [
    "admin/index.html",
    "admin-dashboard/index.html",
    "admin-dashboard/bank-reconciliation.html",
  ];
  for (const path of paths) {
    const html = read(path);
    assert.match(html, /admin\.swayphics\.co\.za/);
    assert.match(html, /window\.location\.replace/);
  }
});

test("the admin login and dashboard link the public brand to the main website", () => {
  assert.match(read("admin/index.html"), /href="https:\/\/swayphics\.co\.za\/" aria-label="Swayphics home"/);
  assert.match(read("admin-dashboard/index.html"), /href="https:\/\/swayphics\.co\.za\/"\s+class="admin-brand"/);
});

test("Sentry accepts the admin subdomain as an approved tunnel origin", () => {
  assert.match(
    read("sentry-tunnel/src/index.js"),
    /"https:\/\/admin\.swayphics\.co\.za"/
  );
});

test("Worker deployment config is restricted to the admin subdomain", () => {
  const config = read("cloudflare/workers/admin-domain/wrangler.toml");
  assert.match(config, /pattern = "admin\.swayphics\.co\.za\/\*"/);
  assert.doesNotMatch(config, /pattern = "swayphics\.co\.za\/\*"/);
});
