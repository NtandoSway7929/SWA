const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "services/website-design/index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "service-pages.css"), "utf8");

test("Website Design preloads a desktop and a mobile-specific hero image", () => {
  const desktop = '<link rel="preload" as="image" href="https://images.unsplash.com/photo-1782898669123-34d615cdc94b?auto=format&amp;fit=crop&amp;w=2200&amp;q=85" fetchpriority="high" media="(min-width: 701px)">';
  const mobile = '<link rel="preload" as="image" href="https://images.unsplash.com/photo-1782898669123-34d615cdc94b?auto=format&amp;fit=crop&amp;w=1000&amp;q=80" fetchpriority="high" media="(max-width: 700px)">';
  assert.ok(html.includes(desktop));
  assert.ok(html.includes(mobile));
  assert.ok(html.indexOf(desktop) < html.indexOf(mobile));
});

test("Website Design selects the smaller hero image only on mobile", () => {
  assert.ok(html.includes("--sp-service-hero-image-mobile: url('https://images.unsplash.com/photo-1782898669123-34d615cdc94b?auto=format&amp;fit=crop&amp;w=1000&amp;q=80')"));
  assert.ok(html.includes('href="../../service-pages.css?v=20261214-service-page-next-step-background-v11&rev=10"'));
  assert.match(css, /@media\s*\(max-width:\s*700px\)\s*\{[^}]*body\.sp-website-page \.sp-service-image-hero::before\s*\{[^}]*background-image:\s*var\(--sp-service-hero-image-mobile,\s*var\(--sp-service-hero-image\)\)\s*!important;/s);
  assert.match(css, /body\.sp-website-page \.sp-service-image-hero::before\s*\{[^}]*background-image:/s);
});

test("Website Design hero remains eagerly discovered at high priority", () => {
  assert.match(html, /<section class="sp-service-image-hero"[^>]*style=/);
  assert.match(html, /fetchpriority="high"/);
  assert.doesNotMatch(html, /class="sp-service-image-hero"[^>]*loading="lazy"/);
});
