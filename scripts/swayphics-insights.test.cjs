const assert = require("node:assert/strict");
const fs = require("node:fs");

const homepage = fs.readFileSync("index.html", "utf8");
const page = fs.readFileSync("insights/index.html", "utf8");
const styles = fs.readFileSync("insights/insights.css", "utf8");
const template = fs.readFileSync(".github/templates/insights-article-template.html", "utf8");
const sitemap = fs.readFileSync("sitemap.xml", "utf8");

const editorialFiles = [
  ".github/templates/insights-article-template.html",
  "insights/index.html",
  "insights/insights.css",
  "insights/website-checklist-for-small-business/index.html",
  "insights/why-branding-is-more-than-a-logo/index.html",
  "insights/google-business-profile-local-visibility/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html",
  "scripts/swayphics-insights.test.cjs",
  ".github/workflows/validate-site.yml",
  "sitemap.xml"
];
const prohibitedEditorialCharacters = /\u2014|[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F\u2B00-\u2BFF]|\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;
for (const path of editorialFiles) {
  assert.doesNotMatch(fs.readFileSync(path, "utf8"), prohibitedEditorialCharacters, `Editorial code must not contain em dashes or emoji: ${path}`);
}

assert.ok(homepage.split('href="/insights/"').length - 1 >= 3, "Homepage desktop navigation, mobile navigation and footer should link to Insights.");
assert.ok(page.includes("<title>Swayphics Insights | Clearer thinking for the business"), "Insights page needs a descriptive title.");
assert.ok(page.includes('rel="canonical" href="https://swayphics.co.za/insights/'), "Insights page needs a canonical URL.");
assert.ok(page.includes("<h1 id=\"page-title\">Clearer thinking for the business you're building.</h1>"), "Insights page needs one clear primary heading.");
assert.ok(page.includes('aria-label="Main navigation"'), "Insights navigation must have an accessible name.");
assert.ok(page.includes('aria-expanded="false"'), "Mobile navigation must expose its expanded state.");
for (const category of ["Brand and identity", "Websites and digital presence", "Search visibility", "Customer experience"]) {
  assert.ok(page.includes(category), `Missing Insights category: ${category}`);
}
assert.ok(styles.includes("prefers-reduced-motion:reduce"), "Reduced-motion preferences must be respected.");
assert.ok(styles.includes(":focus-visible"), "Keyboard focus styles must be present.");
assert.ok(template.includes('name="robots" content="noindex,nofollow"'), "Unpublished article template must remain out of search indexes.");
assert.ok(template.includes("Sources &amp; further reading"), "Article template must include an editorial sources section.");
assert.ok(sitemap.includes("https://swayphics.co.za/insights/"), "Insights route must be listed in the sitemap.");


const articles = [
  ["insights/website-checklist-for-small-business/index.html", "Does your business website make it easy for customers to choose you?"],
  ["insights/why-branding-is-more-than-a-logo/index.html", "Your business needs more than a logo. It needs a recognisable identity."],
  ["insights/google-business-profile-local-visibility/index.html", "Is your business easy to find on Google? Start with your Business Profile."],
  ["insights/how-to-ask-customers-for-google-reviews/index.html", "How to ask customers for Google reviews without making it awkward."]
];
for (const [path, title] of articles) {
  const article = fs.readFileSync(path, "utf8");
  assert.ok(article.includes(`<title>${title} | Swayphics Insights</title>`), `Missing article title: ${path}`);
  assert.ok(article.includes('rel="canonical"'), `Missing canonical URL: ${path}`);
  assert.ok(article.includes('"@type":"Article"'), `Missing Article structured data: ${path}`);
  assert.ok(article.includes("Sources &amp; further reading"), `Missing source section: ${path}`);
  assert.ok(article.includes('name="robots" content="index,follow"'), `Article should be indexable: ${path}`);
  assert.ok(article.includes('href="/insights/"'), `Article should link back to Insights: ${path}`);
  assert.ok(article.includes("swayphics-insights-logo.webp"), "Article should use the Insights logo: " + path);
  assert.ok(sitemap.includes(path.replace("/index.html", "/").replace("insights/", "https://swayphics.co.za/insights/")), `Article missing from sitemap: ${path}`);
}
assert.ok(page.includes('href="/insights/website-checklist-for-small-business/"'), "Insights index should link to the website article.");
assert.ok(page.includes('href="/insights/why-branding-is-more-than-a-logo/"'), "Insights index should link to the branding article.");
assert.ok(page.includes('href="/insights/google-business-profile-local-visibility/"'), "Insights index should link to the Google Business Profile article.");
assert.ok(page.includes('href="/insights/how-to-ask-customers-for-google-reviews/"'), "Insights index should link to the reviews article.");
assert.ok(!page.includes("The first guides are being prepared."), "Published articles should replace the empty-library message.");

for (const path of [
  "insights/website-checklist-for-small-business/index.html",
  "insights/why-branding-is-more-than-a-logo/index.html",
  "insights/google-business-profile-local-visibility/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html"
]) {
  const article = fs.readFileSync(path, "utf8");
  assert.ok(article.includes('class="article-related"'), `Article should encourage further reading: ${path}`);
  assert.ok(article.includes('class="editorial-note"'), `Article should contain a restrained in-reading Swayphics perspective: ${path}`);
  assert.ok(!article.includes('class="article-cta"'), `Editorial pages must not contain a service-sales block: ${path}`);
  assert.ok(!article.includes('/services/'), `Editorial articles must not contain direct service links: ${path}`);
}
assert.ok(!page.includes("Work with Swayphics"), "Insights navigation must not use a sales CTA.");
assert.ok(!page.includes("/#contact"), "Insights landing page must not route readers into a sales contact funnel.");
assert.ok(styles.includes('--insights-reading:"Newsreader"'), "Insights needs a reading-first type system distinct from the homepage.");
assert.ok(!styles.includes("Raleway") && !styles.includes("Plus Jakarta Sans"), "Insights must not reuse the homepage font pairing.");
assert.ok(/\.article-feature-image img\s*\{[^}]*height:\s*auto/s.test(styles), "Article feature images must retain their natural height.");
assert.ok(!styles.includes("max-height:580px"), "Desktop article images must not be cropped by a forced maximum height.");
assert.ok(styles.includes("linear-gradient(90deg,#8c52ff 0%,#5ce1e6 100%)"), "Insights must preserve its approved gradient accent.");



console.log("Swayphics Insights resource-centre checks passed.");


// Editorial image coverage: each resource and article must have relevant, accessible photography.
const imageCases = [
  ["website-checklist-for-small-business", "business owner viewing a business website"],
  ["why-branding-is-more-than-a-logo", "business stationery"],
  ["google-business-profile-local-visibility", "smartphone to view a local business"],
  ["how-to-ask-customers-for-google-reviews", "smartphone displaying a Google search screen"]
];
for (const [slug, altFragment] of imageCases) {
  const article = fs.readFileSync("insights/" + slug + "/index.html", "utf8");
  assert.match(article, /class="article-feature-image"/, slug + " has a feature image");
  assert.match(article, new RegExp(altFragment, "i"), slug + " has descriptive image alternative text");
  assert.match(article, /Photo via Unsplash/, slug + " credits its image source");
  assert.match(article, /"image":"https:\/\/images\.unsplash\.com\//, slug + " declares its article image");
}
const insightsIndex = fs.readFileSync("insights/index.html", "utf8");
for (const [slug] of imageCases) assert.match(insightsIndex, new RegExp("/insights/" + slug + "/"));


const communityJs = fs.readFileSync("insights/community.js", "utf8");
const communityCss = fs.readFileSync("insights/community.css", "utf8");
const communityMigration = fs.readFileSync("supabase/migrations/20261210080000_insights_community.sql", "utf8");
for (const [path, slug] of articles.map(([path]) => [path, path.split("/")[1]])) {
  const article = fs.readFileSync(path, "utf8");
  assert.ok(article.includes('class="insights-community"'), "Article needs a reader community section: " + path);
  assert.ok(article.includes('data-article-slug="' + slug + '"'), "Article community must use its canonical slug: " + path);
  assert.ok(article.includes('/insights/community.css'), "Article must load community styles: " + path);
  assert.ok(article.includes('/insights/community.js'), "Article must load community interactions: " + path);
  assert.ok(article.includes('@supabase/supabase-js@2.50.0'), "Article must load the pinned Supabase client: " + path);
}
for (const feature of ["signInWithOtp", "insights_article_reviews", "insights_comments", "insights_comment_likes", "parent_id", "insights_comment_reports", "is_swayphics_admin"]) {
  assert.ok(communityJs.includes(feature), "Community client is missing feature contract: " + feature);
}
for (const feature of ["insights_profiles", "insights_article_reviews", "insights_comments", "insights_comment_likes", "insights_comment_reports", "enable row level security", "Members like other published comments once", "auth.uid()"]) {
  assert.ok(communityMigration.toLowerCase().includes(feature.toLowerCase()), "Community migration is missing security/data contract: " + feature);
}
assert.ok(communityMigration.includes("interval '10 minutes'"), "Comment posting must have a server-side rate limit.");
assert.ok(communityMigration.includes("parent_id is not null"), "Replies must be validated against top-level comments.");
assert.ok(communityCss.includes(".community-replies"), "Community replies need a distinct threaded presentation.");
assert.ok(communityCss.includes(".community-action-button"), "Community actions need visible interaction styling.");
assert.ok(!communityJs.includes("service_role"), "The public community client must not expose a service-role key.");
