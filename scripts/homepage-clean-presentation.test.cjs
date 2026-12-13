const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");
const motionCss = fs.readFileSync(path.join(root, "swayphics-motion.css"), "utf8");

test("the homepage has no first-load splash or animated loading-logo overlay", () => {
  for (const removed of [
    "sway-intro",
    "first-load logo reveal",
    "sway-public-loading-ui",
    "sway-public-loading-observer",
    "sway-loading-button"
  ]) {
    assert.equal(home.includes(removed), false, "homepage must not include " + removed);
  }
  assert.ok(home.includes('class="hero-video"'), "normal hero video must remain");
});

test("decorative glowing dots and icon glyphs are removed from the homepage", () => {
  for (const removed of [
    "innerme-orb",
    "innerme-note-dot",
    "innerme-typing span",
    "innerme-typing-bounce",
    "✓",
    "★",
    "😀",
    "✨",
    "💫",
    "🌟"
  ]) {
    assert.equal(home.includes(removed), false, "homepage must not include " + removed);
  }
  assert.equal(motionCss.includes(".sway-journey-proofline span::before"), false);
  assert.equal(/innerme/i.test(home), false, "public homepage must not expose InnerMe before launch");
  assert.ok(home.includes('const ratingText = rating + "/5";'));
  assert.equal(home.includes('class="form-status-icon"'), false);
  assert.equal(home.includes("Enquiry Sent ✓"), false);
});

test("the homepage publishes the revised launch bundle prices and defined scope", () => {
  const starterStart = home.indexOf("<!-- STARTER -->");
  const launchStart = home.indexOf("<!-- LAUNCH PACKAGE -->");
  const growthStart = home.indexOf("<!-- GROWTH / PREMIUM ANCHOR -->");
  const individualStart = home.indexOf("<!-- INDIVIDUAL SERVICES -->");

  assert.ok(starterStart >= 0 && launchStart > starterStart);
  assert.ok(growthStart > launchStart && individualStart > growthStart);

  const starterCard = home.slice(starterStart, launchStart);
  const launchCard = home.slice(launchStart, growthStart);
  const growthCard = home.slice(growthStart, individualStart);

  assert.ok(starterCard.includes('<div class="package-price">R3,499</div>'));
  assert.ok(launchCard.includes('<div class="package-price">R9,499</div>'));
  assert.ok(growthCard.includes("<span>R</span>15,499"));
  assert.ok(launchCard.includes("Launch Page website (one page, up to six sections)"));
  assert.ok(growthCard.includes("1 month Basic Website Care"));
  assert.equal(home.includes("All package prices are once-off."), false);
  assert.equal(home.includes("Additional pages, features, integrations"), false);
});

test("the homepage contains no em-dash characters", () => {
  assert.equal(home.includes("—"), false);
});

test("text feedback and accessible ratings remain after icon removal", () => {
  assert.ok(home.includes("Your enquiry has been received"));
  const accessibleRating = "aria-label=" + '"' + "$" + "{rating} out of 5 rating" + '"' ;
  assert.ok(home.includes(accessibleRating));
  assert.ok(home.includes(".form-status.success"));
});
