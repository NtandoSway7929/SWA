const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");
const heroVideoScript = fs.readFileSync(path.join(root, "homepage-hero-video.js"), "utf8");
const publicExperience = fs.readFileSync(path.join(root, "homepage-public-experience.js"), "utf8");
const motionCss = fs.readFileSync(path.join(root, "swayphics-motion.css"), "utf8");
const websiteDesign = fs.readFileSync(path.join(root, "services/website-design/index.html"), "utf8");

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
  assert.ok(publicExperience.includes('const ratingText = rating + "/5";'));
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
  assert.ok(publicExperience.includes("Your enquiry has been received"));
  const accessibleRating = "aria-label=" + '"' + "$" + "{rating} out of 5 rating" + '"' ;
  assert.ok(publicExperience.includes(accessibleRating));
  const foundationCss = fs.readFileSync(path.join(root, "homepage-foundation.css"), "utf8");
  const sectionsCss = fs.readFileSync(path.join(root, "homepage-sections.css"), "utf8");
  assert.ok(home.includes(".form-status.success") || foundationCss.includes(".form-status.success") || sectionsCss.includes(".form-status.success"));
});


test("homepage portfolio videos load only near the viewport", () => {
  const builderStart = publicExperience.indexOf("function buildSelectedWorkCard(project, index)");
  const bindingStart = publicExperience.indexOf("function bindSelectedWorkCards()");
  const rotationStart = publicExperience.indexOf("SELECTED WORK 3D ROTATION ENGINE", bindingStart);

  assert.ok(builderStart >= 0 && bindingStart > builderStart && rotationStart > bindingStart);

  const builder = publicExperience.slice(builderStart, bindingStart);
  const bindings = publicExperience.slice(bindingStart, rotationStart);

  assert.ok(builder.includes('data-src="${mediaURL}"'));
  assert.equal(builder.includes('\n                src="${mediaURL}"'), false);
  assert.ok(builder.includes('preload="none"'));
  assert.equal(builder.includes("autoplay"), false);

  assert.ok(bindings.includes('new IntersectionObserver('));
  assert.ok(bindings.includes('rootMargin: "0px 0px 160px 0px"'));
  assert.ok(bindings.includes('card.dataset.sourceLoaded === "true"'));
  assert.ok(bindings.includes('card.dataset.inViewport'));
  assert.ok(bindings.includes('reducedMotion.matches'));
});

test("homepage selected-work portfolio images load lazily at low priority", () => {
  const builderStart = publicExperience.indexOf("function buildSelectedWorkCard(project, index)");
  const bindingStart = publicExperience.indexOf("function bindSelectedWorkCards()");
  assert.ok(builderStart >= 0 && bindingStart > builderStart);

  const builder = publicExperience.slice(builderStart, bindingStart);
  assert.ok(builder.includes('loading="lazy"'));
  assert.ok(builder.includes('decoding="async"'));
  assert.ok(builder.includes('fetchpriority="low"'));
  assert.ok(builder.includes('src="${mediaURL}"'));
});

test("the contact background video is deferred and respects reduced motion", () => {
  const contactElement = home.indexOf('id="contact-section-background-video"');
  const markupStart = home.lastIndexOf("<video", contactElement);
  const markupEnd = home.indexOf("</video>", markupStart);
  const functionStart = publicExperience.indexOf("function setupContactFormBackgroundVideo()");
  const functionEnd = publicExperience.indexOf("/* Load testimonials */", functionStart);

  assert.ok(markupStart >= 0 && markupEnd > markupStart);
  assert.ok(functionStart >= 0 && functionEnd > functionStart);

  const markup = home.slice(markupStart, markupEnd);
  const loader = publicExperience.slice(functionStart, functionEnd);

  assert.ok(markup.includes('preload="none"'));
  assert.equal(/\bautoplay\b/.test(markup), false);
  assert.ok(loader.includes('rootMargin: "180px 0px"'));
  assert.ok(loader.includes('"(prefers-reduced-motion: reduce)"'));
  assert.ok(loader.includes('!isNearViewport'));
  assert.ok(loader.includes('video.dataset.sourceUrl = preferredURL'));
});


test("small-screen homepage keeps the responsive still hero instead of loading decorative video", () => {
  const loaderStart = heroVideoScript.indexOf("const startHeroVideo = () => {");
  const loaderEnd = heroVideoScript.indexOf("const loadVideo = () => {", loaderStart);
  assert.ok(loaderStart >= 0 && loaderEnd > loaderStart);

  const loaderGuard = heroVideoScript.slice(loaderStart, loaderEnd);
  assert.ok(loaderGuard.includes('window.matchMedia("(prefers-reduced-motion: reduce)").matches'));
  assert.ok(loaderGuard.includes('window.matchMedia("(max-width: 700px)").matches'));
  assert.ok(loaderGuard.includes("if (prefersReducedMotion || isSmallScreen)"));
  assert.ok(home.includes('class="hero-image-final"'));
  assert.ok(home.includes('fetchpriority="high"'));
  assert.ok(home.includes('data-src="hero-video.mp4"'));
  assert.ok(home.includes('<script src="/homepage-hero-video.js?v=20261218-csp-hero-1"></script>'));
  assert.equal(home.includes("Defer the decorative hero video; small screens keep the responsive still image."), false);
});

test("Website Design desktop and mobile hero background images are preloaded at high priority", () => {
  assert.ok(websiteDesign.includes(
    '<link rel="preload" as="image" href="https://images.unsplash.com/photo-1782898669123-34d615cdc94b?auto=format&amp;fit=crop&amp;w=2200&amp;q=85" fetchpriority="high" media="(min-width: 701px)">'
  ), "desktop hero image should remain preloaded at high priority");
  assert.ok(websiteDesign.includes(
    '<link rel="preload" as="image" href="https://images.unsplash.com/photo-1782898669123-34d615cdc94b?auto=format&amp;fit=crop&amp;w=1000&amp;q=80" fetchpriority="high" media="(max-width: 700px)">'
  ), "mobile hero image should be preloaded at high priority");
  assert.ok(websiteDesign.includes("--sp-service-hero-image: url("));
  assert.ok(websiteDesign.includes("--sp-service-hero-image-mobile: url("));
});

test("homepage foundation stylesheets preserve the original two-style cascade boundaries", () => {
  const fontsStylesheet = home.indexOf('<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Raleway:wght@500;600;700;800&display=swap" rel="stylesheet">');
  const foundationStylesheet = home.indexOf('<link rel="stylesheet" href="/homepage-foundation.css?v=20261218-csp-foundation-2">');
  const sectionsStylesheet = home.indexOf('<link rel="stylesheet" href="/homepage-sections.css?v=20261218-csp-sections-1">');
  const laterHomepageOverrides = home.indexOf('<style id="sway-public-announcements">');

  assert.ok(fontsStylesheet >= 0, "Google Fonts stylesheet must remain");
  assert.ok(foundationStylesheet > fontsStylesheet, "foundation stylesheet must follow Google Fonts");
  assert.ok(sectionsStylesheet > foundationStylesheet, "second extracted stylesheet must follow the first");
  assert.ok(laterHomepageOverrides > sectionsStylesheet, "later homepage overrides must retain their original order");
  assert.equal([...home.matchAll(/<style\b[^>]*>/gi)].length, 16, "only the two largest foundation blocks should be externalised");

  const foundationCss = fs.readFileSync(path.join(root, "homepage-foundation.css"), "utf8");
  const sectionsCss = fs.readFileSync(path.join(root, "homepage-sections.css"), "utf8");
  assert.ok(foundationCss.includes(".nav-links a.active"), "foundation navigation styles must be retained");
  assert.ok(sectionsCss.includes(".mobile-menu"), "second stylesheet must retain mobile menu styles");
  assert.ok(sectionsCss.includes(".why-swayphics"), "second stylesheet must retain homepage section styles");
  assert.equal(/<\/?style\b/i.test(foundationCss + sectionsCss), false, "external files must contain CSS only");
});
