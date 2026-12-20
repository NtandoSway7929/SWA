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

test("welcome banner matches the full-width service-page hero structure", () => {
  assert.ok(portal.includes('href="/client-portal/handshake-hero.css?v=20261218-handshake-hero-6"'));
  assert.ok(portal.includes("family=Raleway:wght@500;600;700;800"));
  const bannerStart = portal.indexOf('<section class="portal-hero" aria-label="Welcome to your Swayphics client portal">');
  const bannerEnd = portal.indexOf("</section>", bannerStart);
  const supportStart = portal.indexOf('<div class="portal-hero-support">', bannerStart);
  assert.ok(bannerStart >= 0 && bannerEnd > bannerStart && supportStart > bannerEnd,
    "Supporting copy and actions must follow, not sit inside, the image banner.");
  assert.match(heroStyles, /width:100vw/);
  assert.match(heroStyles, /margin-left:calc\(50% - 50vw\)/);
  assert.match(heroStyles, /border-radius:0!important/);
  assert.match(heroStyles, /box-shadow:none!important/);
  assert.match(heroStyles, /max-width:none!important/);
  assert.ok(heroStyles.includes("#overview-section>.portal-hero{"));
  assert.match(heroStyles, /border-bottom:0!important/);
  assert.match(heroStyles, /#overview-section>\.portal-hero\{[\s\S]*?background:transparent/);
  assert.match(heroStyles, /#overview-section>\.portal-hero::before\{[\s\S]*?-webkit-mask-image:linear-gradient\(to bottom,#000 0%,#000 58%,rgba\(0,0,0,0\) 100%\)[\s\S]*?mask-image:/);
  assert.match(heroStyles, /#overview-section>\.portal-hero::after\{[\s\S]*?-webkit-mask-image:linear-gradient\(to bottom,#000 0%,#000 58%,rgba\(0,0,0,0\) 100%\)[\s\S]*?mask-image:/);
  assert.match(heroStyles, /font-family:'Raleway',sans-serif/);
  assert.match(heroStyles, /background:linear-gradient\(100deg,#002096 0%,#0031C5 48%,#2C91FC 100%\)/);
  assert.match(heroStyles, /-webkit-text-fill-color:transparent/);
  assert.match(heroStyles, /#overview-section>\.portal-hero h1\{[\s\S]*?background-image:linear-gradient\(100deg,#002096 0%,#0031C5 48%,#2C91FC 100%\)!important;[\s\S]*?-webkit-background-clip:text!important;[\s\S]*?background-clip:text!important;[\s\S]*?-webkit-text-fill-color:transparent!important;/);
  const inlineStyles = portal.slice(0, portal.indexOf("</style>"));
  assert.match(inlineStyles, /\.portal-hero h1,[\s\S]*?color:var\(--charcoal-deep\)/,
    "The final external hero rule must explicitly protect the welcome gradient from the inline charcoal default.");
  assert.match(heroStyles, /font-size:clamp\(2\.35rem,5\.6vw,4\.7rem\)/);
  assert.match(heroStyles, /text-align:center/);
});

test("handshake photograph and overlays use the same treatment as service pages", () => {
  assert.match(heroStyles, /background-image:url\("\.\/handshake-hero\.webp"\)/);
  assert.match(heroStyles, /background-size:cover/);
  assert.match(heroStyles, /filter:grayscale\(1\) saturate\(\.18\)/);
  assert.match(heroStyles, /opacity:\.68/);
  assert.match(heroStyles, /opacity:\.62/);
  assert.match(heroStyles, /linear-gradient\(105deg,rgba\(255,255,255,\.42\) 0%,rgba\(255,255,255,\.36\) 48%,rgba\(255,255,255,\.44\) 100%\)/);
  assert.match(heroStyles, /linear-gradient\(to right,#F5F8FD/);
  assert.match(heroStyles, /linear-gradient\(120deg,rgba\(0,32,150,\.07\) 0%,rgba\(1,82,244,\.08\) 54%,rgba\(119,193,252,\.17\) 100%\)/);
});

test("supporting copy and actions sit below the banner and remain responsive", () => {
  assert.match(portal, /<div class="portal-hero-support"><p>Your private Swayphics workspace/);
  assert.match(heroStyles, /#overview-section \.portal-hero-support\{[\s\S]*?justify-content:space-between/);
  assert.match(heroStyles, /@media\(max-width:700px\)\{[\s\S]*?#overview-section \.portal-hero-support\{[\s\S]*?flex-direction:column/);
  assert.match(heroStyles, /#overview-section \.portal-hero-support \.portal-hero-actions \.portal-button\{[\s\S]*?width:100%/);
  assert.doesNotMatch(heroStyles, /border-radius:(?:18|22)px/);
});

test("handshake hero asset is a valid WebP file", () => {
  const bytes = fs.readFileSync(imagePath);
  assert.ok(bytes.length > 1000, "Hero image should not be an empty placeholder.");
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
});
