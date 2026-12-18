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
