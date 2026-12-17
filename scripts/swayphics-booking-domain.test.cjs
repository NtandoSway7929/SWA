"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

const page = read("book/index.html");
const home = read("index.html");
const sitemap = read("sitemap.xml");
const api = read("supabase/functions/swayphics-bookings/index.ts");
const workerSource = read("cloudflare/workers/booking-domain/worker.mjs");
const workerModuleUrl = pathToFileURL(
  path.join(root, "cloudflare/workers/booking-domain/worker.mjs")
).href;

test("booking page advertises the dedicated canonical hostname and local worker asset path", () => {
  assert.match(page, /<link rel="canonical" href="https:\/\/booking\.swayphics\.co\.za\/">/);
  assert.match(page, /<script src="\/booking\.js" defer><\/script>/);
  assert.doesNotMatch(page, /<link rel="canonical" href="https:\/\/swayphics\.co\.za\/book\//);
});

test("booking page sends company navigation and policy links to the main website", () => {
  assert.match(page, /href="https:\/\/swayphics\.co\.za\/" aria-label="Swayphics home"/);
  assert.match(page, /href="https:\/\/swayphics\.co\.za\/privacy-policy\//);
  assert.match(page, /href="https:\/\/swayphics\.co\.za\/terms-and-conditions\//);
  assert.doesNotMatch(page, /href="\/(?:privacy-policy|terms-and-conditions)\//);
});

test("main website booking entry point uses the dedicated booking hostname", () => {
  assert.match(home, /href="https:\/\/booking\.swayphics\.co\.za\/"/);
  if (home.includes('class="appointment-booking-link"')) {
    assert.match(home, /aria-label="Book an online appointment with Swayphics"/);
    assert.match(home, /Book an online appointment/);
  } else {
    assert.match(home, /Book a Consultation/);
  }
  assert.doesNotMatch(home, /href="\/book\//);
});

test("main website sitemap no longer declares the booking page under the old host", () => {
  assert.doesNotMatch(sitemap, /https:\/\/swayphics\.co\.za\/book\//);
});

test("booking API allows the dedicated booking origin without a wildcard", () => {
  assert.match(api, /"https:\/\/booking\.swayphics\.co\.za"/);
  assert.match(api, /const ALLOWED_ORIGINS = new Set\(\[/);
  assert.doesNotMatch(api, /Access-Control-Allow-Origin["']?\s*:\s*["']\*["']/);
});

test("Cloudflare Worker maps the subdomain root and booking script to the existing Pages files", async () => {
  const { default: worker } = await import(workerModuleUrl);
  const originalFetch = global.fetch;
  const requests = [];

  global.fetch = async (input, init) => {
    requests.push({ url: String(input), method: init.method });
    return new Response("proxied", { status: 200 });
  };

  try {
    const rootResponse = await worker.fetch(
      new Request("https://booking.swayphics.co.za/?source=homepage")
    );
    assert.equal(rootResponse.status, 200);
    assert.equal(requests[0].url, "https://swayphics.co.za/book/?source=homepage");

    const scriptResponse = await worker.fetch(
      new Request("https://booking.swayphics.co.za/booking.js")
    );
    assert.equal(scriptResponse.status, 200);
    assert.equal(requests[1].url, "https://swayphics.co.za/book/booking.js");
  } finally {
    global.fetch = originalFetch;
  }
});

test("Cloudflare Worker passes root-relative assets through to the main website", async () => {
  const { default: worker } = await import(workerModuleUrl);
  const originalFetch = global.fetch;
  let upstreamUrl = "";

  global.fetch = async (input) => {
    upstreamUrl = String(input);
    return new Response("asset", { status: 200 });
  };

  try {
    const response = await worker.fetch(
      new Request("https://booking.swayphics.co.za/FIST.webp?v=20260926")
    );
    assert.equal(response.status, 200);
    assert.equal(upstreamUrl, "https://swayphics.co.za/FIST.webp?v=20260926");
  } finally {
    global.fetch = originalFetch;
  }
});

test("Cloudflare Worker rejects unrelated hosts and non-read-only methods", async () => {
  const { default: worker } = await import(workerModuleUrl);
  const originalFetch = global.fetch;
  let called = false;

  global.fetch = async () => {
    called = true;
    return new Response("unexpected", { status: 200 });
  };

  try {
    const wrongHost = await worker.fetch(new Request("https://swayphics.co.za/"));
    assert.equal(wrongHost.status, 404);

    const post = await worker.fetch(
      new Request("https://booking.swayphics.co.za/", { method: "POST" })
    );
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("allow"), "GET, HEAD");
    assert.equal(called, false);
  } finally {
    global.fetch = originalFetch;
  }
});

test("Worker routing configuration is restricted to the booking hostname", () => {
  const config = read("cloudflare/workers/booking-domain/wrangler.toml");
  assert.match(workerSource, /BOOKING_HOST = "booking\.swayphics\.co\.za"/);
  assert.match(config, /pattern = "booking\.swayphics\.co\.za\/\*"/);
  assert.doesNotMatch(config, /swayphics\.co\.za\/book/);
});
