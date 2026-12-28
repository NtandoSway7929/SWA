const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const css = fs.readFileSync(path.join(root, "service-pages.css"), "utf8");
const pages = [
  "services/ai-customer-replies/index.html",
  "services/apparel-design/index.html",
  "services/booking-systems/index.html",
  "services/brand-identity/index.html",
  "services/business-card-design/index.html",
  "services/company-registration/index.html",
  "services/digital-business-card/index.html",
  "services/flyer-design/index.html",
  "services/google-business-profile/index.html",
  "services/letterhead-design/index.html",
  "services/packaging-design/index.html",
  "services/poster-design/index.html",
  "services/professional-email-setup/index.html",
  "services/review-collection/index.html",
  "services/website-design/index.html",
  "services/website-maintenance/index.html"
];
const cacheKey = "20261214-service-page-next-step-background-v11";
const contrastStart = css.lastIndexOf("SERVICE PAGE BUTTON CONTRAST V3");
assert.notEqual(contrastStart, -1, "the final CTA contrast rules must exist");
const contrast = css.slice(contrastStart);

function luminance(hex) {
  const channels = hex.match(/[0-9a-f]{2}/gi).map(value => parseInt(value, 16) / 255);
  const linear = channels.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("all 16 service pages load the current motion and service stylesheets", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    const motionIndex = html.indexOf("swayphics-motion.css");
    const serviceIndex = html.indexOf("service-pages.css");
    assert.notEqual(motionIndex, -1, relativePath + " must load motion CSS");
    assert.notEqual(serviceIndex, -1, relativePath + " must load service CSS");
    assert.ok(serviceIndex > motionIndex, relativePath + " must load service CSS after motion CSS");
    assert.ok(html.includes("service-pages.css?v=" + cacheKey), relativePath + " must use the current service stylesheet cache key");
    assert.match(html, /<body[^>]*class=["'][^"']*\bsp-page\b/i, relativePath + " must retain the shared service-page body class");
  }
});

test("service pages contain no desktop or mobile navigation bar", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.doesNotMatch(html, /<nav\b/i, relativePath + " must not render a navigation element");
    assert.doesNotMatch(html, /aria-label=["']Main navigation["']/i, relativePath + " must not retain navigation landmark metadata");
    assert.doesNotMatch(html, /\b(?:sp-header|sp-nav-links|sp-mobile-navigation|sp-mobile-menu|sp-mobile-toggle|nav-links|mobile-navigation|mobile-menu|mobile-menu-toggle)\b/, relativePath + " must not retain desktop or mobile navigation markup");
  }
})

test("all 16 service pages place a homepage back link at the top-left before the hero", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    const bodyIndex = html.indexOf("<body");
    const mainIndex = html.indexOf("<main>", bodyIndex);
    const linkIndex = html.indexOf('<a class="sp-back-link" href="../../index.html">Back to Swayphics</a>');
    assert.ok(bodyIndex >= 0 && linkIndex > bodyIndex && linkIndex < mainIndex, relativePath + " must place the homepage back link above the main service content");
    assert.equal((html.match(/class="sp-back-link"/g) || []).length, 1, relativePath + " must have exactly one homepage back link");
  }
  for (const selector of [
    "body.sp-page .sp-back-link-bar",
    "body.sp-page .sp-back-link",
    "body.sp-page .sp-back-link:hover",
    "body.sp-page .sp-back-link:focus-visible",
    "color: #0031C5 !important;",
    "outline: 2px solid #0152F4;"
  ]) assert.ok(css.includes(selector), "missing accessible homepage back-link styling: " + selector);
  assert.ok(contrastRatio("#0031C5", "#FFFFFF") >= 4.5, "back-link text must meet WCAG AA on white");
});
;

test("all 16 service pages use the image hero and compact service actions", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class="sp-service-image-hero"/, relativePath + " must retain the image-led hero");
    assert.match(html, /class="sp-service-actions"/, relativePath + " must retain the compact enquiry and pricing strip");
    assert.doesNotMatch(html, /<section class="sp-hero">/, relativePath + " must not render the redundant secondary hero");
    assert.match(html, /class=["'][^"']*\bsp-bottom-cta\b/, relativePath + " must retain its bottom enquiry section");
    assert.match(html, /class=["'][^"']*\bsp-footer\b/, relativePath + " must retain its legal footer");
  }
});

test("signature gradient treatment and custom-page spacing corrections are present", () => {
  for (const selector of [
    "body.sp-page .sp-hero",
    "body.sp-page .sp-bottom-cta",
    "body.sp-page .sp-footer",
    "body.sp-website-page .sp-hero",
    "body.sp-website-page .sp-package-price strong"
  ]) assert.ok(css.includes(selector), "missing service-page treatment: " + selector);
  assert.ok(css.includes("--sp-signature-gradient"));
  assert.ok(css.includes("linear-gradient(100deg, #002096 0%, #0031C5 52%, #0152F4 100%)"));
});


test("service hero supporting copy uses dark text on the pale hero surface", () => {
  assert.match(css, /body\.sp-page \.sp-hero-copy\s*\{[^}]*color:\s*#4F5B68\s*!important;[^}]*-webkit-text-fill-color:\s*#4F5B68\s*!important;/s);
  assert.ok(contrastRatio("#4F5B68", "#FFFFFF") >= 4.5, "hero supporting copy must meet WCAG AA on white");
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class=["'][^"']*\bsp-page\b/, relativePath + " must receive the shared hero-copy correction");
  }
});

test("filled blue CTAs force white text in every interaction state", () => {
  for (const token of [
    "background-color: #0152F4 !important;",
    "color: #FFFFFF !important;",
    "-webkit-text-fill-color: #FFFFFF !important;",
    "opacity: 1 !important;",
  ]) assert.ok(contrast.includes(token), "missing primary CTA rule: " + token);
  assert.ok(contrast.includes(":link,"));
  assert.ok(contrast.includes(":visited,"));
  assert.ok(contrast.includes(":focus-visible,"));
  assert.ok(contrast.includes(":active"));
});

test("light and outline CTAs retain readable text/background combinations", () => {
  assert.ok(contrast.includes("background-color: #FFFFFF !important;"));
  assert.ok(contrast.includes("color: #0152F4 !important;"));
  assert.ok(contrast.includes("color: #343A40 !important;"));
  assert.ok(contrast.includes("background-color: #343A40 !important;"));
  assert.ok(contrastRatio("#FFFFFF", "#0152F4") >= 4.5, "white text on blue must meet WCAG AA");
  assert.ok(contrastRatio("#0152F4", "#FFFFFF") >= 4.5, "primary blue text on white must meet WCAG AA");
  assert.ok(contrastRatio("#343A40", "#FFFFFF") >= 4.5, "charcoal text on white must meet WCAG AA");
  assert.ok(contrastRatio("#FFFFFF", "#343A40") >= 4.5, "white text on charcoal hover must meet WCAG AA");
});

test("website-design page retains its package CTAs and separate e-commerce offer", () => {
  const html = fs.readFileSync(path.join(root, "services/website-design/index.html"), "utf8");
  assert.match(html, /class=["']sp-package-action["']/);
  assert.match(html, /class=["']sp-ecommerce-offer["']/);
  assert.match(html, /Packages from R1,950/);
  assert.match(html, /<h3>Essentials<\/h3>/);
  assert.match(html, /<h3>Essentials Plus<\/h3>/);
  assert.match(html, /Up to three standard mobile-responsive pages/);
  assert.match(html, /Up to 600 words of conversion-focused copywriting/);
  assert.match(html, /Two consolidated revision rounds/);
  assert.match(html, /R2,950 is the total once-off package price/);
  assert.match(html, /class=["']sp-button sp-button--outline["'] href="#what-you-get">View deliverables/);
  assert.ok(html.includes('class="sp-button sp-button--light" href="../../?service=Website%20Design#contact">Start a Website Enquiry'));
  assert.ok(css.includes("body.sp-website-page .sp-package-price strong"));
});


test("website-design page includes an accessible package comparison table", () => {
  const html = fs.readFileSync(path.join(root, "services/website-design/index.html"), "utf8");
  const comparisonCss = fs.readFileSync(path.join(root, "website-package-comparison.css"), "utf8");
  assert.match(html, /website-package-comparison\.css\?v=20261228-1/);
  assert.match(html, /class="sp-package-comparison__scroll" role="region"[^>]*tabindex="0"/);
  assert.match(html, /<table class="sp-package-comparison__table">/);
  assert.match(html, /<caption class="sp-package-comparison__visually-hidden">/);
  const packages = ["essentials", "essentials-plus", "launch-page", "essential-business", "professional-business", "advanced-business", "ecommerce"];
  for (const packageName of packages) assert.match(html, new RegExp('data-package="' + packageName + '"'));
  assert.equal((html.match(/data-package="/g) || []).length, 7, "the table must compare six standard packages and the separate e-commerce offer");
  for (const content of [
    "R1,950", "R2,950", "R4,500", "R8,500", "R13,500", "From R20,000", "From R19,500",
    "up to 600 words of conversion-focused copywriting",
    "Three consolidated revision rounds",
    "one supported payment gateway"
  ]) assert.ok(html.toLowerCase().includes(content.toLowerCase()), "comparison is missing: " + content);
  for (const selector of [
    "body.sp-website-page .sp-package-comparison__scroll",
    "body.sp-website-page .sp-package-comparison__table",
    "body.sp-website-page .sp-package-comparison__table th",
    "body.sp-website-page .sp-package-comparison__table td",
    ":focus-visible",
    "@media (max-width: 700px)"
  ]) assert.ok(comparisonCss.includes(selector), "missing comparison-table styling: " + selector);
});

test("all service pages use the shared editorial deliverable layout", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.doesNotMatch(html, /sp-card-grid|sp-card-number/, relativePath + " must not use the retired deliverable-card grid");
    assert.doesNotMatch(html, /class=["'][^"']*\bsp-card\b/, relativePath + " must not use the retired generic card component");
    assert.doesNotMatch(html, /sp-website-section-head/, relativePath + " must use the shared section-heading component");
    assert.ok(html.includes("class=\"sp-section-head\""), relativePath + " must use the shared section-heading treatment");
  }
});

test("all generic pricing panels use the light editorial surface", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    if (html.includes('class="sp-pricing')) {
      const pricingIndex = html.indexOf('class="sp-pricing');
      const sectionStart = html.lastIndexOf("<section", pricingIndex);
      const sectionEnd = html.indexOf("</section>", pricingIndex) + "</section>".length;
      const pricingSection = html.slice(sectionStart, sectionEnd);
      assert.ok(sectionStart >= 0 && sectionEnd > sectionStart, relativePath + " must contain its pricing section");
      assert.match(pricingSection, /sp-section--soft/, relativePath + " pricing must use the light editorial surface");
      assert.doesNotMatch(pricingSection, /sp-section--navy/, relativePath + " pricing must not use the dark process surface");
    }
  }
});

test("shared editorial components have responsive styling", () => {
  for (const selector of [
    "body.sp-page .sp-delivery-list",
    "body.sp-page .sp-delivery-row",
    "body.sp-page .sp-process",
    "body.sp-page .sp-pricing-principle",
    "body.sp-page .sp-section--soft .sp-pricing",
    "@media(max-width:700px)"
  ]) assert.ok(css.includes(selector), "missing shared editorial rule: " + selector);
});

test("every service page follows the GBP editorial structure for deliverables and process", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class=["'][^"']*\bsp-delivery-list\b/, relativePath + " must use shared deliverables rows");
    assert.match(html, /class=["'][^"']*\bsp-process\b/, relativePath + " must use shared process layout");
    assert.match(html, /class=["'][^"']*\bsp-faq\b/, relativePath + " must retain shared FAQ");
    assert.match(html, /class=["'][^"']*\bsp-related\b/, relativePath + " must retain related-service links");
  }
});
test("FAQ and related-service components use flat editorial rows rather than boxed cards", () => {
  for (const selector of [
    "body.sp-page .sp-faq details{margin:0;border:0;border-bottom:",
    "body.sp-page .sp-related a{min-height:0;display:flex",
    "body.sp-page .sp-package-row--featured{padding:30px 0;background:transparent!important"
  ]) assert.ok(css.includes(selector), "missing editorial card refinement: " + selector);
});
test("flyer and poster pages use the same deliverables and process structure as GBP", () => {
  for (const relativePath of ["services/flyer-design/index.html", "services/poster-design/index.html"]) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class="sp-delivery-list"/);
    assert.match(html, /class="sp-process"/);
    assert.equal((html.match(/class="sp-delivery-row"/g) || []).length, 4);
    assert.equal((html.match(/class="sp-step"/g) || []).length, 4);
  }
});

test("service-page copy no longer uses the shared generic process template", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.doesNotMatch(html, /How the work moves forward/);
    assert.doesNotMatch(html, /We clarify the outcome and gather the information needed to begin\./);
    assert.doesNotMatch(html, /We agree deliverables, responsibilities and any external costs\./);
    assert.doesNotMatch(html, /Tell us what you need and what you want the service to achieve\./);
    assert.match(html, /service-pages\.css\?v=20261214-service-page-next-step-background-v11/);
  }
});
test("the image banner replaces the former illustrative secondary hero", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class="sp-service-image-hero"/, relativePath + " must use the service image banner");
    assert.doesNotMatch(html, /class="sp-art(?:\\s|["'])/, relativePath + " must not retain the duplicate illustrative hero artwork");
  }
  for (const selector of [
    "body.sp-page .sp-service-image-hero",
    "body.sp-page .sp-service-image-hero::before",
    "body.sp-page .sp-service-image-hero::after",
    "body.sp-page .sp-service-image-hero__title",
    "body.sp-page .sp-service-image-hero__credit",
    "background-clip: text",
    "filter: grayscale(1) saturate(.18)"
  ]) assert.ok(css.includes(selector), "missing image hero styling: " + selector);
});


test("the image hero is the only page introduction on every service page", () => {
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.doesNotMatch(html, /class="sp-breadcrumb"/, relativePath + " must not show the old breadcrumb row");
    const hero = html.match(/<section class="sp-service-image-hero"[\s\S]*?<\/section>/i);
    assert.ok(hero, relativePath + " must contain the image hero");
    assert.match(hero[0], /<h1\b[^>]*class="sp-service-image-hero__title"/i, relativePath + " must place its single H1 inside the image hero");
    const pageWithoutHero = html.replace(hero[0], "");
    assert.doesNotMatch(pageWithoutHero, /<h1\b/i, relativePath + " must not show a second H1 outside the image hero");
    assert.doesNotMatch(html, /class="sp-hero-copy"/, relativePath + " must not show the old introductory paragraph");
    assert.match(html, /class="sp-service-image-hero__title"/, relativePath + " must show the service name in the image hero");
  }
});


test("all 16 service pages have a unique photo-backed title hero with photographer credit", () => {
  const photoUrls = [];
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class="sp-service-image-hero"/, relativePath + " must have the image-led service hero");
    assert.match(html, /class="sp-service-image-hero__title"/, relativePath + " must centre the service name");
    assert.match(html, /class="sp-service-image-hero__credit"/, relativePath + " must credit the photograph");
    const match = html.match(/--sp-service-hero-image:\s*url\('([^']+)'\)/);
    assert.ok(match, relativePath + " must declare its own hero photo");
    photoUrls.push(match[1]);
  }
  assert.equal(new Set(photoUrls).size, 16, "each service page must use a distinct photograph");
  for (const selector of [
    "body.sp-page .sp-service-image-hero",
    "body.sp-page .sp-service-image-hero::before",
    "body.sp-page .sp-service-image-hero::after",
    "body.sp-page .sp-service-image-hero__title",
    "body.sp-page .sp-service-image-hero__credit",
    "background-clip: text",
    "filter: grayscale(1) saturate(.18)"
  ]) assert.ok(css.includes(selector), "missing image hero styling: " + selector);
});


test("shared service price-note amount and supporting copy use readable separated styles", () => {
  const priceNoteStart = css.lastIndexOf("PRICE NOTE CONTRAST V1");
  assert.notEqual(priceNoteStart, -1, "the final price-note contrast correction must exist");
  const priceStyles = css.slice(priceNoteStart);
  for (const token of [
    "body.sp-page .sp-service-actions .sp-price-note {",
    "flex-direction: column !important;",
    "gap: 6px !important;",
    "body.sp-page .sp-service-actions .sp-price-note strong {",
    "-webkit-text-fill-color: #002096 !important;",
    "body.sp-page .sp-service-actions .sp-price-note span {",
    "-webkit-text-fill-color: #364152 !important;",
    "font-size: .875rem !important;",
    "text-align: left !important;"
  ]) assert.ok(priceStyles.includes(token), "missing price-note correction: " + token);
  assert.ok(contrastRatio("#364152", "#F8FAFE") >= 4.5, "supporting price copy must meet WCAG AA on the pale action strip");
  assert.ok(contrastRatio("#002096", "#F8FAFE") >= 4.5, "price amount must meet WCAG AA on the pale action strip");
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /class="sp-price-note"/, relativePath + " must retain its price-note markup");
    assert.match(html, /service-pages\.css\?v=20261214-service-page-next-step-background-v11/, relativePath + " must load the corrected stylesheet");
  }
});


test("service pages have no decorative divider lines or link underlines", () => {
  const removalStart = css.lastIndexOf("SERVICE PAGE DECORATIVE LINE REMOVAL V1");
  assert.notEqual(removalStart, -1, "the shared decorative-line removal rules must exist");
  const removal = css.slice(removalStart);
  for (const token of [
    "body.sp-page .sp-delivery-list,",
    "body.sp-page .sp-delivery-row,",
    "body.sp-page .sp-process > .sp-step,",
    "body.sp-page .sp-faq details,",
    "body.sp-page .sp-related a,",
    "body.sp-page .sp-package-row,",
    "body.sp-page .sp-service-actions,",
    "body.sp-page .sp-bottom-cta,",
    "border-top: 0 !important;",
    "border-bottom: 0 !important;",
    "text-decoration-line: none !important;"
  ]) assert.ok(removal.includes(token), "missing decorative line removal rule: " + token);
  assert.ok(removal.includes("body.sp-page a:focus-visible"), "links retain a focus-visible selector");
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    assert.match(html, /service-pages\.css\?v=20261214-service-page-next-step-background-v11/, relativePath + " must load the no-divider stylesheet");
  }
});


function extractCssUrl(source, marker) {
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) return null;
  const urlStart = source.indexOf("url('", markerIndex);
  const urlEnd = source.indexOf("')", urlStart + 5);
  if (urlStart < 0 || urlEnd < 0) return null;
  return source.slice(urlStart + 5, urlEnd);
}

test("all 16 service pages use distinct full-section next-step backgrounds without photo credits", () => {
  const nextStepImages = [];
  for (const relativePath of pages) {
    const html = fs.readFileSync(path.join(root, relativePath), "utf8");
    const hero = extractCssUrl(html, "--sp-service-hero-image:");
    const start = html.indexOf('<section class="sp-bottom-cta sp-bottom-cta--image"');
    const end = html.indexOf("</section>", start) + "</section>".length;
    const cta = html.slice(start, end);
    const deferredNextStep = cta.match(/data-sp-next-image="([^"]+)"/i);
    const nextStep = extractCssUrl(cta, "--sp-next-image:") || (deferredNextStep ? deferredNextStep[1] : null);
    assert.ok(hero, relativePath + " must declare its hero photograph");
    assert.ok(nextStep, relativePath + " must declare a full-section CTA background photograph");
    assert.notEqual(nextStep, hero, relativePath + " must use a different photograph in the next-step section");
    assert.ok(cta.includes("sp-bottom-cta__copy"), relativePath + " must retain the CTA copy");
    assert.doesNotMatch(cta, /<img|<figure|Photo by|sp-bottom-cta__credit/, relativePath + " must not render a side image or photo credit");
    nextStepImages.push(nextStep);
  }
  assert.equal(new Set(nextStepImages).size, 16, "every service page must use a distinct next-step background photograph");
  const imageStyles = css.slice(css.lastIndexOf("SERVICE PAGE NEXT-STEP IMAGE V6"));
  assert.notEqual(css.lastIndexOf("SERVICE PAGE NEXT-STEP IMAGE V6"), -1, "direct section background styles must exist");
  for (const token of [
    "body.sp-page .sp-bottom-cta--image {",
    "background-image:",
    "var(--sp-next-image)",
    "background-size: cover, cover",
    "background-position: center, center",
    "body.sp-page .sp-bottom-cta--image::before,",
    "content: none !important;",
    "display: none !important;",
    "body.sp-page .sp-bottom-cta--image > .sp-bottom-cta__copy",
    "color: #364152"
  ]) {
    assert.ok(imageStyles.includes(token), "next-step background styles must include: " + token);
  }
  assert.ok(!imageStyles.includes("background-image: var(--sp-next-image)"), "photo must be applied directly to the section, not a pseudo-element");
  assert.ok(!imageStyles.includes("z-index: -2"), "next-step photo must not depend on a negative stacking layer");
  assert.ok(!imageStyles.includes("grid-template-columns"), "next-step content must not use a side-by-side image layout");

});
