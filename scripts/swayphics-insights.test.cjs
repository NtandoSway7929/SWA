const assert = require("node:assert/strict");
const fs = require("node:fs");

const homepage = fs.readFileSync("index.html", "utf8");
const page = fs.readFileSync("insights/index.html", "utf8");
const styles = fs.readFileSync("insights/insights.css", "utf8");
const template = fs.readFileSync(".github/templates/insights-article-template.html", "utf8");
const sitemap = fs.readFileSync("sitemap.xml", "utf8");

assert.ok(homepage.split('href="/insights/"').length - 1 >= 3, "Homepage desktop navigation, mobile navigation and footer should link to Insights.");
assert.ok(page.includes("<title>Swayphics Insights | Practical knowledge."), "Insights page needs a descriptive title.");
assert.ok(page.includes('rel="canonical" href="https://swayphics.co.za/insights/'), "Insights page needs a canonical URL.");
assert.ok(page.includes('<h1 id="page-title">Practical knowledge.'), "Insights page needs one clear primary heading.");
assert.ok(page.includes('aria-label="Main navigation"'), "Insights navigation must have an accessible name.");
assert.ok(page.includes('aria-expanded="false"'), "Mobile navigation must expose its expanded state.");
for (const category of ["Branding &amp; identity", "Websites &amp; digital presence", "Customer experience &amp; operations", "Visibility &amp; growth"]) {
  assert.ok(page.includes(category), `Missing Insights category: ${category}`);
}
assert.ok(styles.includes("prefers-reduced-motion: reduce"), "Reduced-motion preferences must be respected.");
assert.ok(styles.includes(":focus-visible"), "Keyboard focus styles must be present.");
assert.ok(template.includes('name="robots" content="noindex,nofollow"'), "Unpublished article template must remain out of search indexes.");
assert.ok(template.includes("Sources &amp; further reading"), "Article template must include an editorial sources section.");
assert.ok(sitemap.includes("https://swayphics.co.za/insights/"), "Insights route must be listed in the sitemap.");

console.log("Swayphics Insights resource-centre checks passed.");
