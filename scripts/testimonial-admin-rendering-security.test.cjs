"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const dashboard = fs.readFileSync(path.join(root, "admin-dashboard/index.html"), "utf8");

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.className = "";
    this.textContent = "";
    this.type = "";
  }
  appendChild(child) { this.children.push(child); return child; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name)
      ? this.attributes[name] : null;
  }
}

function findByClass(rootNode, className) {
  if (rootNode && String(rootNode.className || "").split(/\s+/).includes(className)) return rootNode;
  for (const child of (rootNode && rootNode.children) || []) {
    const match = findByClass(child, className);
    if (match) return match;
  }
  return null;
}

function allByClass(rootNode, className, matches = []) {
  if (rootNode && String(rootNode.className || "").split(/\s+/).includes(className)) matches.push(rootNode);
  for (const child of (rootNode && rootNode.children) || []) allByClass(child, className, matches);
  return matches;
}

const rendererStart = dashboard.indexOf("    function adminTestimonialText(");
const loaderStart = dashboard.indexOf("    async function loadAdminTestimonials()", rendererStart);
assert.ok(rendererStart >= 0, "safe testimonial renderer helpers must exist");
assert.ok(loaderStart > rendererStart, "testimonial loader must follow renderer helpers");
const rendererSource = dashboard.slice(rendererStart, loaderStart);
assert.doesNotMatch(rendererSource, /\.innerHTML\b/, "testimonial card rendering must not use HTML string sinks");

const sandbox = {
  document: { createElement: (tagName) => new FakeElement(tagName) },
  URL,
  console: { warn() {} }
};
vm.runInNewContext(rendererSource, sandbox, { filename: "admin-testimonial-renderer.test-context.js" });
const buildCard = sandbox.buildAdminTestimonialCard;

test("testimonial text is rendered as inert text, not interpreted HTML", () => {
  const maliciousName = '<img src=x onerror="globalThis.compromised=true">';
  const maliciousBusiness = '<svg onload="globalThis.compromised=true">';
  const maliciousRole = '</span><script>globalThis.compromised=true</script>';
  const maliciousQuote = '<script>globalThis.compromised=true</script>';
  const card = buildCard({
    id: "5cf0d7ce-c1ea-4478-8383-9abe4c729828",
    name: maliciousName,
    business: maliciousBusiness,
    role: maliciousRole,
    quote: maliciousQuote,
    rating: 5,
    image_url: "javascript:globalThis.compromised=true",
    approved: false
  });

  assert.ok(card);
  assert.equal(findByClass(card, "testimonial-admin-name").textContent, maliciousName);
  assert.equal(findByClass(card, "testimonial-admin-meta").children[0].textContent, maliciousBusiness);
  assert.equal(findByClass(card, "testimonial-admin-meta").children[1].textContent, "· " + maliciousRole);
  assert.equal(findByClass(card, "testimonial-admin-quote").textContent, "“" + maliciousQuote + "”");
  assert.equal(findByClass(card, "testimonial-admin-avatar").children.length, 0);
  assert.equal(sandbox.compromised, undefined);
  assert.equal(allByClass(card, "testimonial-admin-action").length, 3);
});

test("only absolute HTTPS image URLs without embedded credentials are rendered", () => {
  const card = buildCard({
    id: "5cf0d7ce-c1ea-4478-8383-9abe4c729828",
    name: "Example Client",
    business: "Example Business",
    quote: "A genuine testimonial.",
    rating: 4,
    image_url: "https://cdn.example.test/client.png",
    approved: true
  });
  const avatar = findByClass(card, "testimonial-admin-avatar");
  assert.equal(avatar.children.length, 1);
  assert.equal(avatar.children[0].src, "https://cdn.example.test/client.png");
  assert.equal(avatar.children[0].alt, "Example Client");
  assert.equal(avatar.children[0].referrerPolicy, "no-referrer");
  assert.equal(findByClass(card, "testimonial-admin-status").textContent, "Approved");

  for (const imageUrl of [
    "javascript:alert(1)",
    "data:image/svg+xml,<svg onload=alert(1)>",
    "http://cdn.example.test/client.png",
    "https://user:password@cdn.example.test/client.png",
    "not a URL"
  ]) {
    const invalidCard = buildCard({
      id: "5cf0d7ce-c1ea-4478-8383-9abe4c729828",
      name: "Example Client",
      image_url: imageUrl
    });
    assert.equal(findByClass(invalidCard, "testimonial-admin-avatar").children.length, 0);
  }
});

test("invalid testimonial IDs are not placed into delegated action selectors", () => {
  for (const id of [
    "",
    "not-a-uuid",
    '123" onmouseover="alert(1)',
    "5cf0d7ce-c1ea-4478-8383-9abe4c72982"
  ]) {
    assert.equal(buildCard({ id, name: "Example" }), null);
  }
});

test("testimonial text fields are length-bounded before display", () => {
  const longText = "x".repeat(3000);
  const card = buildCard({
    id: "5cf0d7ce-c1ea-4478-8383-9abe4c729828",
    name: longText,
    quote: longText
  });
  assert.equal(findByClass(card, "testimonial-admin-name").textContent.length, 160);
  assert.equal(findByClass(card, "testimonial-admin-quote").textContent.length, 2002);
});

test("testimonial loader inserts DOM nodes and does not interpolate testimonial fields", () => {
  const start = dashboard.indexOf("    async function loadAdminTestimonials()");
  const end = dashboard.indexOf("\n\n\nloadAdminPortfolio();", start);
  assert.ok(start >= 0 && end > start, "testimonial loader block must exist");
  const loader = dashboard.slice(start, end);
  assert.match(loader, /buildAdminTestimonialCard\(testimonial\)/);
  assert.match(loader, /testimonialsList\.replaceChildren\(testimonialFragment\)/);
  assert.doesNotMatch(loader, /testimonialsList\.innerHTML\s*=\s*testimonials\.map/);
  assert.doesNotMatch(loader, /\$\{error\.message\}/);
  assert.match(loader, /errorState\.textContent\s*=/);
});

test("testimonial action metadata is assigned through DOM properties", () => {
  const card = buildCard({
    id: "5cf0d7ce-c1ea-4478-8383-9abe4c729828",
    name: "Example"
  });
  const buttons = allByClass(card, "testimonial-admin-action");
  assert.deepEqual(buttons.map((button) => button.dataset.testimonialAction), ["edit", "toggle-approval", "delete"]);
  assert.ok(buttons.every((button) => button.dataset.testimonialId === "5cf0d7ce-c1ea-4478-8383-9abe4c729828"));
  assert.ok(buttons.every((button) => button.type === "button"));
});
