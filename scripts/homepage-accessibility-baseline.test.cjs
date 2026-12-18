"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const homepage = fs.readFileSync(path.join(root, "index.html"), "utf8");
const artDirection = fs.readFileSync(path.join(root, "homepage-art-direction.css"), "utf8");

function channel(hex) {
  const value = Number.parseInt(hex, 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const value = hex.replace("#", "");
  assert.match(value, /^[0-9a-f]{6}$/i, "expected a six-digit hex colour");
  const r = channel(value.slice(0, 2));
  const g = channel(value.slice(2, 4));
  const b = channel(value.slice(4, 6));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("Selected Work carousel has an accessible named group", () => {
  assert.match(
    homepage,
    /<div class="scene"\s+role="group"\s+aria-label="Swayphics selected work carousel">/
  );
});

test("Selected Work hint is not faded below WCAG AA contrast", () => {
  const muted = artDirection.match(/--home-muted:\s*(#[0-9a-f]{6})/i)?.[1];
  const soft = artDirection.match(/--home-soft:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(muted && soft, "homepage foreground and surface tokens must be explicit hex colours");

  const hintRule = artDirection.match(/\.selected-work-hint\s*\{([^}]+)\}/);
  assert.ok(hintRule, "Selected Work hint rule must exist");
  assert.match(hintRule[1], /opacity:\s*1\s*!important/i, "hint must render at full opacity");

  const ratio = contrastRatio(muted, soft);
  assert.ok(ratio >= 4.5, `Selected Work hint contrast ${ratio.toFixed(2)}:1 must meet WCAG AA 4.5:1`);
});


const motionStyles = fs.readFileSync(path.join(root, "swayphics-motion.css"), "utf8");
const testimonial = fs.readFileSync(path.join(root, "testimonial/index.html"), "utf8");
const serviceRoot = path.join(root, "services");

test("Motion-pending content remains visible while its position transition runs", () => {
  const pending = motionStyles.match(/\.sway-motion-item\.sway-motion-pending\s*\{([^}]+)\}/);
  assert.ok(pending, "motion-pending rule must exist");
  assert.match(pending[1], /opacity:\s*1\s*;/);
  assert.match(pending[1], /filter:\s*none\s*;/);
  assert.doesNotMatch(pending[1], /opacity:\s*0\s*;/);
  assert.doesNotMatch(pending[1], /blur\(/);
});

test("All published service pages expose the shared navigation and skip link", () => {
  const serviceDirectories = fs.readdirSync(serviceRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);
  assert.equal(serviceDirectories.length, 16, "the current published service directory inventory must be reviewed when it changes");

  for (const directory of serviceDirectories) {
    const htmlPath = path.join(serviceRoot, directory, "index.html");
    assert.ok(fs.existsSync(htmlPath), directory + " must have an index page");
    const html = fs.readFileSync(htmlPath, "utf8");

    assert.match(html, /<a class="sp-skip-link" href="#main-content">Skip to main content<\/a>/);
    assert.match(html, /<header class="sp-header">[\s\S]*?<nav class="sp-nav" aria-label="Main navigation">/);
    assert.match(html, /<a href="\/index\.html">Home<\/a>/);
    assert.match(html, /<a href="\/services\/" aria-current="location">Services<\/a>/);
    assert.match(html, /<button class="sp-mobile-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="sp-mobile-navigation">/);
    assert.match(html, /<nav class="sp-mobile-menu" id="sp-mobile-navigation" aria-label="Mobile navigation">/);
    assert.match(html, /<main id="main-content">/);
    assert.doesNotMatch(html, /sp-back-link-bar|sp-back-link/, directory + " must not retain the retired back-link-only bar");
  }
});

test("Testimonial star rating labels meet WCAG AA normal-text contrast", () => {
  const rule = testimonial.match(/\.rating-options label\s*\{([^}]+)\}/);
  assert.ok(rule, "testimonial star label rule must exist");
  const colour = rule[1].match(/color:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(colour, "testimonial star labels must use an explicit text colour");
  const ratio = contrastRatio(colour, "#ffffff");
  assert.ok(ratio >= 4.5, `Testimonial rating contrast ${ratio.toFixed(2)}:1 must meet WCAG AA 4.5:1`);
});
