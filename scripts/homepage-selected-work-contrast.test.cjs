const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const home = fs.readFileSync(path.join(root, "index.html"), "utf8");
const artDirection = fs.readFileSync(path.join(root, "homepage-art-direction.css"), "utf8");

function luminance(hex) {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map(index => parseInt(value.slice(index, index + 2), 16) / 255);
  const linear = channels.map(channel => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(foreground, background) {
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("homepage selected-work hint retains readable muted text at full opacity", () => {
  assert.ok(home.includes('/homepage-art-direction.css?v=20261218-selected-work-hint-contrast-1'));
  assert.match(artDirection, /--home-muted:\s*#536078\s*;/i);
  assert.match(artDirection, /--home-soft:\s*#f4f6f9\s*;/i);

  const hintRule = artDirection.match(/\.selected-work-hint\s*\{([^}]*)\}/);
  assert.ok(hintRule, "the homepage selected-work hint style must exist");
  assert.match(hintRule[1], /opacity:\s*1\s*!important\s*;/i);
  assert.match(artDirection, /\.selected-work-intro\s*,\s*\n\.selected-work-hint\s*,\s*\n\.about-content p\s*\{[^}]*color:\s*var\(--home-muted\)\s*!important\s*;/i);

  const ratio = contrastRatio("#536078", "#f4f6f9");
  assert.ok(ratio >= 4.5, "selected-work hint must meet WCAG AA; measured " + ratio.toFixed(2) + ":1");
});
