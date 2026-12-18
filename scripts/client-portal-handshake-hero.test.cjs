"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const portalPath = path.join(root, "client-portal", "index.html");
const imagePath = path.join(root, "client-portal", "handshake-hero.webp");
const portal = fs.readFileSync(portalPath, "utf8");
const heroStyles = fs.readFileSync(path.join(root, "client-portal", "handshake-hero.css"), "utf8");

test("welcome heading remains client-specific and HTML-escaped", () => {
  assert.ok(
    portal.includes("Welcome, '+esc(c.contact_name||c.business_name||\"Client\")+'.</h1>"),
    "Welcome heading must continue using the client's contact or business name."
  );
});

test("welcome hero links its isolated stylesheet and uses the service-page image treatment", () => {
  assert.ok(portal.includes('href="./handshake-hero.css?v=20261218-handshake-hero-1"'));
  assert.match(heroStyles, /#overview-section \.portal-hero\{[\s\S]*?isolation:isolate/);
  assert.match(heroStyles, /#overview-section \.portal-hero::before\{[\s\S]*?background-image:url\("\.\/handshake-hero\.webp"\)/);
  assert.match(heroStyles, /background-size:cover/);
  assert.match(heroStyles, /filter:grayscale\(1\) saturate\(\.18\)/);
  assert.match(heroStyles, /opacity:\.36/);
  assert.match(heroStyles, /#overview-section \.portal-hero::after\{[\s\S]*?linear-gradient\(to right,#F5F8FD/);
  assert.match(heroStyles, /linear-gradient\(120deg,rgba\(0,32,150,\.07\) 0%,rgba\(1,82,244,\.08\) 54%,rgba\(119,193,252,\.17\) 100%\)/);
});

test("welcome hero preserves readable content layering and responsive image placement", () => {
  assert.match(heroStyles, /#overview-section \.portal-hero>\*\{[\s\S]*?z-index:1/);
  assert.match(heroStyles, /@media\(max-width:760px\)\{[\s\S]*?#overview-section \.portal-hero::before\{[\s\S]*?background-position:72% center/);
  assert.match(heroStyles, /@media\(max-width:430px\)\{[\s\S]*?#overview-section \.portal-hero\{/);
});

test("handshake hero asset is a valid WebP file", () => {
  const bytes = fs.readFileSync(imagePath);
  assert.ok(bytes.length > 1000, "Hero image should not be an empty placeholder.");
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
});
