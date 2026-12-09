const assert = require("node:assert/strict");
const fs = require("node:fs");

const homepage = fs.readFileSync("index.html", "utf8");
const page = fs.readFileSync("insights/index.html", "utf8");
const styles = fs.readFileSync("insights/insights.css", "utf8");
const template = fs.readFileSync(".github/templates/insights-article-template.html", "utf8");
const sitemap = fs.readFileSync("sitemap.xml", "utf8");

assert.match(homepage, /<a href="\/insights\/">Insights<\/a>/, "Homepage desktop navigation should link to Insights.");
assert.match(homepage, /<a href="\/insights\/">Insights<\/a>/, "Homepage should expose the Insights route.");
assert.match(page, /<title>Swayphics Insights \| Practical knowledge/, "Insights page needs a descriptive title.");
assert.match(page, /rel="canonical" href="https:\/\/swayphics\.co\.za\/insights\//, "Insights page needs a canonical URL.");
assert.match(page, /<h1 id="page-title">Practical knowledge\./, "Insights page needs one clear primary heading.");
assert.match(page, /aria-label="Main navigation"/, "Insights navigation must have an accessible name.");
assert.match(page, /aria-expanded="false"/, "Mobile navigation must expose its expanded state.");
assert.match(page, /Branding &amp; identity/, "Branding category should be present.");
assert.match(page, /Websites &amp; digital presence/, "Website category should be present.");
assert.match(page, /Customer experience &amp; operations/, "Operations category should be present.");
assert.match(page, /Visibility &amp; growth/, "Visibility category should be present.");
assert.match(styles, /prefers-reduced-motion: reduce/, "Reduced-motion preferences must be respected.");
assert.match(styles, /:focus-visible/, "Keyboard focus styles must be present.");
assert.match(template, /name="robots" content="noindex,nofollow"/, "Unpublished article template must remain out of search indexes.");
assert.match(template, /Sources &amp; further reading/, "Article template must include an editorial sources section.");
assert.match(sitemap, /https:\/\/swayphics\.co\.za\/insights\//, "Insights route must be listed in the sitemap.");

console.log("Swayphics Insights resource-centre checks passed.");
