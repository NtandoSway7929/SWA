const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "services/website-design/index.html"), "utf8");
const sharedScript = fs.readFileSync(path.join(root, "service-pages.js"), "utf8");

test("Website Design keeps the hero image preloaded at high priority", () => {
  const imageUrl = "https://images.unsplash.com/photo-1782898669123-34d615cdc94b?auto=format&amp;fit=crop&amp;w=2200&amp;q=85";
  assert.ok(html.includes('<link rel="preload" as="image" href="' + imageUrl + '" fetchpriority="high">'));
  assert.ok(html.includes("--sp-service-hero-image: url('" + imageUrl + "')"));
});

test("Website Design CTA background is not requested from initial inline CSS", () => {
  const cta = html.match(/<section class="sp-bottom-cta sp-bottom-cta--image"([^>]*)>/);
  assert.ok(cta, "Website Design next-step CTA must exist");
  assert.match(cta[1], /data-sp-next-image="https:\/\/images\.unsplash\.com\//);
  assert.doesNotMatch(cta[1], /--sp-next-image\s*:/);
  assert.ok(html.includes("service-pages.js?v=20261218-lazy-service-cta-image-1"));
});

test("shared service script loads CTA backgrounds near the viewport with a safe fallback", () => {
  assert.ok(sharedScript.includes('document.querySelectorAll("[data-sp-next-image]")'));
  assert.ok(sharedScript.includes('new IntersectionObserver('));
  assert.ok(sharedScript.includes('rootMargin: "600px 0px"'));
  assert.ok(sharedScript.includes('observer.unobserve(entry.target)'));
  assert.ok(sharedScript.includes('section.removeAttribute("data-sp-next-image")'));
  assert.ok(sharedScript.includes('parsed.hostname !== "images.unsplash.com"'));
  assert.ok(sharedScript.includes('deferredBackgrounds.forEach(loadDeferredBackground)'));
});
