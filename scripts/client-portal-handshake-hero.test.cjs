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

test("welcome hero links its current isolated stylesheet and loads the service heading font", () => {
  assert.ok(portal.includes('href="./handshake-hero.css?v=20261218-handshake-hero-2"'));
  assert.ok(portal.includes("family=Raleway:wght@500;600;700;800"));
});

test("welcome hero uses a full-bleed service-page banner without a rounded card frame", () => {
  assert.match(heroStyles, /#overview-section \.portal-hero\{[\s\S]*?isolation:isolate/);
  assert.match(heroStyles, /display:grid;[\s\S]*?place-items:center/);
  assert.match(heroStyles, /width:100vw;[\s\S]*?margin-left:calc\(50% - 50vw\)/);
  assert.match(heroStyles, /html,body\\{overflow-x:clip\\}/);
  assert.match(heroStyles, /overflow:visible/);
  assert.match(heroStyles, /border:0/);
  assert.doesNotMatch(heroStyles, /border-radius\s*:/);
  assert.match(heroStyles, /#overview-section \.portal-hero::before\{[\s\S]*?width:100vw/);
  assert.match(heroStyles, /background-image:url\("\.\/handshake-hero\.webp"\)/);
  assert.match(heroStyles, /background-size:cover/);
  assert.match(heroStyles, /filter:grayscale\(1\) saturate\(\.18\)/);
  assert.match(heroStyles, /#overview-section \.portal-hero::after\{[\s\S]*?linear-gradient\(to right,#F5F8FD/);
  assert.match(heroStyles, /linear-gradient\(120deg,rgba\(0,32,150,\.07\) 0%,rgba\(1,82,244,\.08\) 54%,rgba\(119,193,252,\.17\) 100%\)/);
});

test("welcome typography and alignment follow the service-page hero", () => {
  assert.match(heroStyles, /font-family:"Raleway",sans-serif/);
  assert.match(heroStyles, /font-size:clamp\(2\.35rem,5\.6vw,4\.7rem\)/);
  assert.match(heroStyles, /text-align:center/);
  assert.match(heroStyles, /#overview-section \.portal-hero-actions\{\s*justify-content:center/);
  assert.match(heroStyles, /#overview-section \.portal-hero>\*\{[\s\S]*?z-index:1/);
});

test("full-bleed welcome hero uses the matching mobile service-page proportions", () => {
  assert.match(heroStyles, /@media\(max-width:700px\)\{[\s\S]*?min-height:218px/);
  assert.match(heroStyles, /font-size:clamp\(2rem,10vw,3\.15rem\)/);
  assert.match(heroStyles, /background-position:center/);
});

test("handshake hero asset is a valid WebP file", () => {
  const bytes = fs.readFileSync(imagePath);
  assert.ok(bytes.length > 1000, "Hero image should not be an empty placeholder.");
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
});
