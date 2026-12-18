"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");
const overview = fs.readFileSync(path.join(root, "services/index.html"), "utf8");
const styles = fs.readFileSync(path.join(root, "service-overview.css"), "utf8");
const sitemap = fs.readFileSync(path.join(root, "sitemap.xml"), "utf8");

const expectedServices = [
  ["Logo Design", "R1,800–R2,500", "/services/brand-identity/"],
  ["Brand Identity Starter", "R4,500–R6,500", "/services/brand-identity/"],
  ["Complete Brand Identity System", "R8,000–R15,000", "/services/brand-identity/"],
  ["Business Card Design", "R450–R650", "/services/business-card-design/"],
  ["Business Letterhead Design", "R350–R550", "/services/letterhead-design/"],
  ["Flyer Design", "R500–R850", "/services/flyer-design/"],
  ["Poster Design", "R650–R1,000", "/services/poster-design/"],
  ["Packaging Design", "From R1,500", "/services/packaging-design/"],
  ["Apparel Design", "R450–R900", "/services/apparel-design/"],
  ["Website Design", "From R4,500", "/services/website-design/"],
  ["Google Business Profile", "R900–R1,500", "/services/google-business-profile/"],
  ["Professional Email Setup", "R450–R850", "/services/professional-email-setup/"],
  ["Digital Business Card / Link-in-Bio", "R450–R850", "/services/digital-business-card/"],
  ["Company Registration Assistance", "R650–R950", "/services/company-registration/"],
  ["Appointment / Booking System", "R1,500–R3,000", "/services/booking-systems/"],
  ["AI Customer Reply Setup", "R2,500–R4,500", "/services/ai-customer-replies/"],
  ["Review Collection System", "R850–R1,500", "/services/review-collection/"],
  ["Website Maintenance", "Basic: R650–R1,000/mo", "/services/website-maintenance/"]
];

const categories = [
  ["branding-identity", 9],
  ["digital-presence", 4],
  ["business-systems", 4],
  ["ongoing-digital-support", 1]
];

test("homepage keeps the three packages and replaces the full service catalogue with four category entry points", () => {
  for (const price of ["R3,499", "R9,499", "15,499"]) {
    assert.ok(home.includes(price), "homepage must retain package price " + price);
  }

  assert.ok(home.includes('class="service-hub-preview"'));
  assert.ok(home.includes('href="/services/"'));
  for (const [id] of categories) {
    assert.ok(home.includes('href="/services/#' + id + '"'), "homepage must link to " + id);
  }

  assert.equal(home.includes('class="service-catalog"'), false);
  assert.equal(home.includes('class="service-row"'), false);
  assert.ok(home.includes('href="/service-overview.css?v=20261218-services-hub-1"'));
});

test("Services overview exposes all 18 catalogue offers with the existing prices and destinations", () => {
  assert.ok(overview.includes('<link rel="canonical" href="https://swayphics.co.za/services/">'));
  assert.equal((overview.match(/<article class="service-overview-card">/g) || []).length, 18);

  const cards = overview.match(/<article class="service-overview-card">[\s\S]*?<\/article>/g) || [];
  for (const [name, price, href] of expectedServices) {
    const card = cards.find(item => item.includes(name.replace(/&/g, "&amp;")));
    assert.ok(card, "missing service card: " + name);
    assert.ok(card.includes(price), "existing published price changed for " + name);
    assert.ok(card.includes('href="' + href + '"'), "service destination changed for " + name);
  }
});

test("Services overview preserves the four current service categories and their item counts", () => {
  for (const [id, count] of categories) {
    const start = overview.indexOf('id="' + id + '"');
    assert.ok(start >= 0, "missing category " + id);
    const end = overview.indexOf("</section>", start);
    assert.ok(end > start, "category section not closed: " + id);
    const section = overview.slice(start, end);
    assert.equal((section.match(/class="service-overview-card"/g) || []).length, count, "incorrect service count for " + id);
  }
});

test("Services overview retains navigation, cookie preferences and legal links", () => {
  assert.ok(overview.includes('aria-label="Main navigation"'));
  assert.ok(overview.includes('id="sp-mobile-navigation"'));
  assert.ok(overview.includes('aria-controls="sp-mobile-navigation"'));
  assert.ok(overview.includes('id="sway-cookie-banner"'));
  assert.ok(overview.includes('id="sway-cookie-accept"'));
  assert.ok(overview.includes('id="sway-cookie-reject"'));
  assert.ok(overview.includes('id="sway-cookie-preferences"'));
  for (const path of ["/privacy-policy/", "/cookie-policy/", "/terms-and-conditions/", "/paia-manual/"]) {
    assert.ok(overview.includes(path), "missing legal route " + path);
  }
  assert.ok(overview.includes('<script src="/service-pages.js"></script>'));
});

test("Services overview has responsive layouts and visible focus treatments", () => {
  assert.ok(styles.includes("@media (max-width:900px)"));
  assert.ok(styles.includes("@media (max-width:700px)"));
  assert.ok(styles.includes(":focus-visible"));
  assert.ok(styles.includes("color:#FFFFFF"));
  assert.ok(styles.includes("background:#002096"));
});

test("Services overview is discoverable from the XML sitemap", () => {
  assert.ok(sitemap.includes("<loc>https://swayphics.co.za/services/</loc>"));
});


test("CI installs a matching browser pair and passes both paths to axe-core", () => {
  const auditScript = fs.readFileSync(
    path.join(root, ".agents/skills/accessibility-engineering/scripts/audit-a11y.sh"),
    "utf8"
  );
  const validationWorkflow = fs.readFileSync(
    path.join(root, ".github/workflows/validate-site.yml"),
    "utf8"
  );

  assert.ok(validationWorkflow.includes("browser-driver-manager@2.0.1"));
  assert.ok(validationWorkflow.includes("CHROME_PATH=$CHROME_TEST_PATH"));
  assert.ok(validationWorkflow.includes("CHROMEDRIVER_PATH=$CHROMEDRIVER_TEST_PATH"));
  assert.ok(auditScript.includes("--chrome-path"));
  assert.ok(auditScript.includes("--chromedriver-path"));
  assert.ok(auditScript.includes('--chrome-options=no-sandbox,disable-setuid-sandbox,disable-dev-shm-usage'));
  assert.ok(auditScript.includes('"' + "$" + '{AXE_BROWSER_ARGS[@]}"'));
});
