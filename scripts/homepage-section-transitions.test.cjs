const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "homepage-section-transitions.css"), "utf8");

test("homepage loads the cohesive section transition stylesheet last", () => {
    const feedbackLink = '<link rel="stylesheet" href="/public-feedback.css?v=20261221-feedback-swayphics-blue-2">';
    const transitionLink = '<link rel="stylesheet" href="/homepage-section-transitions.css?v=20261223-cohesive-fades-1">';

    assert.ok(html.includes(feedbackLink), "the established final public stylesheet should remain linked");
    assert.ok(html.includes(transitionLink), "the transition layer should be linked");
    assert.ok(
        html.indexOf(transitionLink) > html.indexOf(feedbackLink),
        "the transition layer should load after existing homepage styles"
    );
});

test("each alternating public section has one accessible top-edge fade marker", () => {
    const requiredMarkers = [
        "section-edge-fade--services",
        "section-edge-fade--testimonials",
        "section-edge-fade--selected",
        "section-edge-fade--about",
        "section-edge-fade--insights"
    ];

    for (const marker of requiredMarkers) {
        const matches = html.match(new RegExp(marker, "g")) || [];
        assert.equal(matches.length, 1, `${marker} should appear exactly once`);
        const markerIndex = html.indexOf(marker);
        const markerMarkup = html.slice(Math.max(0, markerIndex - 80), markerIndex + marker.length + 80);
        assert.match(markerMarkup, /aria-hidden="true"/, `${marker} must remain decorative to assistive technology`);
    }
});

test("section fades sit behind section content and use the previous surface colour", () => {
    assert.match(css, /isolation:\s*isolate/);
    assert.match(css, /z-index:\s*-1 !important/);
    assert.match(css, /--edge-from:\s*#F4F6F8/);
    assert.match(css, /--edge-from:\s*#F4F6F9/);
    assert.match(css, /--edge-from:\s*#FFFFFF/);
    assert.match(css, /color-mix\(in srgb, var\(--edge-from/);
});

test("light-to-blue and blue-to-light transitions remain enabled", () => {
    assert.match(css, /body main > \.about-to-cta-transition/);
    assert.match(css, /display:\s*block !important/);
    assert.match(css, /margin:\s*0 0 calc\(-1 \* var\(--contact-transition-height\)\)/);
    assert.match(css, /body main > \.sway-newsletter-promo::before/);
    assert.match(css, /body > \.site-footer::before/);
    assert.match(css, /body > \.site-footer\s*\{[\s\S]*?border-top:\s*0 !important/);
});

test("transition styling remains responsive without adding motion", () => {
    assert.match(css, /@media \(max-width:\s*700px\)/);
    assert.doesNotMatch(css, /\banimation\s*:/i);
    assert.doesNotMatch(css, /\btransition\s*:/i);
});
