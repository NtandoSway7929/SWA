const assert = require("node:assert/strict");
const fs = require("node:fs");

const homepage = fs.readFileSync("index.html", "utf8");
const page = fs.readFileSync("insights/index.html", "utf8");
const insightsCss = fs.readFileSync("insights/insights.css", "utf8");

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
  "insights/business-presence-check/index.html",
  "insights/analytics.js",
  "insights/experience.js",
  "insights/business-presence-check.js",
  "scripts/swayphics-insights-interactive.test.cjs",
  "scripts/swayphics-insights.test.cjs",
  ".github/workflows/validate-site.yml",
  "sitemap.xml"
];
const prohibitedEditorialCharacters = /\u2014|[\u2190-\u21FF\u27F0-\u27FF\u2900-\u297F\u2B00-\u2BFF]|\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/u;
for (const path of editorialFiles) {
  assert.doesNotMatch(fs.readFileSync(path, "utf8"), prohibitedEditorialCharacters, `Editorial code must not contain em dashes or emoji: ${path}`);
}

assert.ok(homepage.split('href="https://insights.swayphics.co.za/"').length - 1 >= 3, "Homepage desktop navigation, mobile navigation and footer should link to the standalone Insights subdomain.");
assert.ok(page.includes("<title>Swayphics Insights | Clearer thinking for the business"), "Insights page needs a descriptive title.");
assert.ok(page.includes('rel="canonical" href="https://swayphics.co.za/insights/'), "Insights page needs a canonical URL.");
assert.match(insightsCss, /@media\(min-width:861px\)\{\.featured-image\{max-width:480px;justify-self:center\}\}/, "The featured image must be constrained and centred on desktop.");
assert.ok(insightsCss.includes("@media(max-width:680px){") && insightsCss.includes(".featured-story{grid-template-columns:minmax(0,1fr);"), "The featured image must retain the single-column mobile layout.");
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
assert.doesNotMatch(sitemap, /https:\/\/swayphics\.co\.za\/insights\//, "The main-site sitemap must exclude the legacy Insights copy; the active publication has its own subdomain sitemap.");

const legacyInsightsPages = [
  "insights/index.html",
  "insights/business-presence-check/index.html",
  "insights/business-briefing/index.html",
  "insights/business-briefing/cash-flow-growth/index.html",
  "insights/executive-toolkit/index.html",
  "insights/executive-toolkit/cash-flow-forecast-template/index.html",
  "insights/executive-toolkit/customer-enquiry-framework/index.html",
  "insights/executive-toolkit/pricing-profitability-review/index.html",
  "insights/executive-toolkit/website-launch-checklist/index.html",
  "insights/expert-perspectives/index.html",
  "insights/website-checklist-for-small-business/index.html",
  "insights/why-branding-is-more-than-a-logo/index.html",
  "insights/google-business-profile-local-visibility/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html"
];
for (const legacyPath of legacyInsightsPages) {
  const legacyPage = fs.readFileSync(legacyPath, "utf8");
  assert.ok(
    legacyPage.includes('name="robots" content="noindex,follow"'),
    `Legacy main-domain Insights page must not compete with the active publication: ${legacyPath}`
  );
}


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
  assert.ok(article.includes('name="robots" content="noindex,follow"'), `Legacy main-domain article should be excluded from search indexing: ${path}`);
  assert.ok(article.includes('href="/insights/"'), `Article should link back to Insights: ${path}`);
  assert.ok(article.includes("swayphics-insights-logo.webp"), "Article should use the Insights logo: " + path);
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
  ["website-checklist-for-small-business", "laptop displaying low-fidelity website wireframes"],
  ["why-branding-is-more-than-a-logo", "business stationery"],
  ["google-business-profile-local-visibility", "smartphone to view a local business"],
  ["how-to-ask-customers-for-google-reviews", "barista speaking with a customer across a coffee shop counter"]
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

const articleHeroImageIds = articles.map(([path]) => {
  const article = fs.readFileSync(path, "utf8");
  const match = article.match(/<img[^>]+src="https:\/\/images\.unsplash\.com\/(photo-[^?]+)\?[^"]+"/);
  assert.ok(match, "Article must have a unique Unsplash feature image: " + path);
  return match[1];
});
assert.equal(new Set(articleHeroImageIds).size, articleHeroImageIds.length,
  "Every article must use a different hero photograph.");

const listingImageIds = [...insightsIndex.matchAll(/<img[^>]+src="https:\/\/images\.unsplash\.com\/(photo-[^?]+)\?[^"]+"/g)]
  .map(match => match[1]);
assert.equal(listingImageIds.length, 4, "Each of the four published articles must have a listing thumbnail.");
assert.equal(new Set(listingImageIds).size, listingImageIds.length,
  "Every article listing thumbnail must be a different photograph.");
for (const id of listingImageIds) {
  assert.ok(!articleHeroImageIds.includes(id),
    "Listing thumbnails must not reuse the full-size hero image inside an article.");
}
assert.equal(new Set([...listingImageIds, ...articleHeroImageIds]).size,
  listingImageIds.length + articleHeroImageIds.length,
  "All article thumbnails and hero images must be unique across the publication.");


const communityJs = fs.readFileSync("insights/community.js", "utf8");
const communityCss = fs.readFileSync("insights/community.css", "utf8");
const communityMigration = fs.readFileSync("supabase/migrations/20261210080000_insights_community.sql", "utf8");
for (const [path, slug] of articles.map(([path]) => [path, path.split("/")[1]])) {
  const article = fs.readFileSync(path, "utf8");
  assert.ok(article.includes('class="insights-community"'), "Article needs a reader community section: " + path);
  assert.ok(article.includes('data-article-slug="' + slug + '"'), "Article community must use its canonical slug: " + path);
  assert.ok(article.includes('/insights/community.css'), "Article must load community styles: " + path);
  assert.ok(article.includes('/insights/community.js'), "Article must load community interactions: " + path);
  assert.ok(article.includes('@supabase/supabase-js@2.120.1'), "Article must load the pinned Supabase client: " + path);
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


// Discovery, privacy controls and the Business Presence Check.
const presencePage = fs.readFileSync("insights/business-presence-check/index.html", "utf8");
const analyticsScript = fs.readFileSync("insights/analytics.js", "utf8");
const experienceScript = fs.readFileSync("insights/experience.js", "utf8");
const presenceScript = fs.readFileSync("insights/business-presence-check.js", "utf8");
const cookiePolicy = fs.readFileSync("cookie-policy/index.html", "utf8");
const privacyPolicy = fs.readFileSync("privacy-policy/index.html", "utf8");

assert.ok(insightsCss.includes(".publication-intro,.insights-tool-promo,.topic-nav,.latest-section,.insights-footer{width:min(1160px,calc(100% - 56px));margin-right:auto;margin-left:auto}"), "The Business Presence Check callout must align with the desktop content container.");
assert.ok(insightsCss.includes(".publication-intro,.insights-tool-promo,.topic-nav,.latest-section,.insights-footer,.article-shell{width:min(calc(100% - 48px),760px)}"), "The callout must align with the tablet content container.");
assert.ok(insightsCss.includes(".publication-intro,.insights-tool-promo,.topic-nav,.latest-section,.insights-footer,.article-shell{width:calc(100% - 40px)}"), "The callout must align with the mobile content container.");
assert.ok(page.includes('id="insights-search"'), "Insights needs an article search field.");
assert.equal((page.match(/data-insights-card/g) || []).length, 4, "Article search should include every published article.");
assert.ok(page.includes('data-insights-track="insights_presence_check_open"'), "Insights should expose and measure the self-check entry point.");
assert.ok(page.includes('id="insights-cookie-banner"'), "Insights landing page needs its own consent banner.");
assert.ok(page.includes('id="insights-cookie-preferences"'), "Insights footer must let readers reopen cookie preferences.");

assert.ok(presencePage.includes('rel="canonical" href="https://swayphics.co.za/insights/business-presence-check/"'), "The Business Presence Check needs a canonical URL.");
assert.equal((presencePage.match(/data-check-category=/g) || []).length, 8, "The Business Presence Check must contain eight scored areas.");
assert.ok(presencePage.includes("Your answers are calculated in this browser"), "The tool must explain where answers are processed.");
assert.ok(presencePage.includes("not a technical website audit, a Google ranking score"), "The result must not be presented as an official audit or ranking score.");
assert.ok(presencePage.includes('data-insights-track="insights_service_interest_click"'), "The tool should offer an optional, clearly labelled route to contact Swayphics.");
assert.ok(presencePage.includes('id="presence-copy"') && presencePage.includes('id="presence-reset"'), "The tool must allow readers to copy and reset the action plan.");
assert.doesNotMatch(presenceScript, /fetch\s*\(/, "Raw self-check answers must not be submitted to a server.");
assert.ok(presenceScript.includes('improvement_areas: gaps.join(",")'), "Only broad improvement categories may be included in the completion event.");
assert.ok(presenceScript.includes("result_band: band"), "The self-check should measure only the broad result band.");

assert.ok(analyticsScript.includes('var GA_MEASUREMENT_ID = "G-YNVEVHGFTZ"'), "Insights must reuse the existing GA4 property.");
assert.ok(analyticsScript.includes('var CONSENT_KEY = "swayphics_cookie_consent"'), "Insights must reuse the existing site-wide analytics preference.");
assert.ok(analyticsScript.includes('window["ga-disable-" + GA_MEASUREMENT_ID] = true'), "Rejecting analytics must disable GA4.");
assert.ok(analyticsScript.includes('id="insights-cookie-accept"') || analyticsScript.includes('insights-cookie-accept'), "Analytics consent must be opt-in.");
assert.ok(experienceScript.includes("insights_article_engaged"), "Article engagement should be measured.");
assert.ok(experienceScript.includes("insights_read_progress"), "Article reading progress should be measured.");
assert.ok(experienceScript.includes("insights_video_open"), "YouTube resource opens should be measured after consent.");
assert.ok(experienceScript.includes("insights_article_share"), "Article sharing should be measured after consent.");

for (const [articlePath] of articles) {
  const article = fs.readFileSync(articlePath, "utf8");
  assert.ok(article.includes('data-article-slug='), "Article needs a stable analytics slug: " + articlePath);
  assert.ok(article.includes('data-insights-share'), "Article needs a share control: " + articlePath);
  assert.ok(article.includes('/insights/analytics.js'), "Article must use the Insights consent-aware Analytics loader: " + articlePath);
  assert.ok(article.includes('id="insights-cookie-banner"'), "Article must provide the shared consent choice: " + articlePath);
  assert.ok(article.includes('id="insights-cookie-preferences"'), "Article footer must allow preference changes: " + articlePath);
}
for (const articlePath of [
  "insights/google-business-profile-local-visibility/index.html",
  "insights/website-checklist-for-small-business/index.html",
  "insights/how-to-ask-customers-for-google-reviews/index.html"
]) {
  const article = fs.readFileSync(articlePath, "utf8");
  assert.match(article, /class="article-video-resource"/, "Relevant article needs a supporting YouTube resource: " + articlePath);
  assert.match(article, /data-insights-video=/, "Video link needs an analytics event marker: " + articlePath);
  assert.match(article, /youtube\.com\/watch\?v=/, "Video must link to the cited YouTube destination: " + articlePath);
}
assert.ok(cookiePolicy.includes("Swayphics Insights pages"), "Cookie Policy must cover Insights analytics.");
assert.ok(cookiePolicy.includes("question-by-question Analytics values"), "Cookie Policy must explain the limited tool analytics.");
assert.ok(privacyPolicy.includes("Business Presence Check"), "Privacy Policy must disclose the self-check analytics.");
assert.ok(privacyPolicy.includes("not to connect reading activity to a community account"), "Privacy Policy must explain that page analytics are not tied to community identity.");
assert.ok(!homepage.includes("/insights/analytics.js") && !homepage.includes("insights-cookie-banner"), "The main Swayphics homepage must not load the Insights-specific analytics UI.");


// Public readers must not need EXECUTE on the admin-check function.
const communityPublicReadMigration = fs.readFileSync(
  "supabase/migrations/20261221022243_insights_discussion_public_read_rls_fix.sql",
  "utf8"
);
for (const table of ["insights_article_reviews", "insights_comments"]) {
  const publicPolicy = communityPublicReadMigration.match(
    new RegExp('create policy "[^"]+"\\s+on public\\.' + table + '[\\s\\S]*?for select\\s+to anon, authenticated\\s+using \\(status = \'published\'\\);', "i")
  );
  assert.ok(publicPolicy, table + " must expose published rows to public readers without an admin-function call.");

  const adminPolicy = communityPublicReadMigration.match(
    new RegExp('create policy "Admins can read all Insights [^"]+"\\s+on public\\.' + table + '[\\s\\S]*?for select\\s+to authenticated\\s+using \\(\\(select public\\.is_swayphics_admin\\(\\)\\)\\);', "i")
  );
  assert.ok(adminPolicy, table + " must retain a separate authenticated admin read policy.");
}
assert.doesNotMatch(
  communityPublicReadMigration,
  /grant\s+execute\s+on\s+function\s+public\.is_swayphics_admin\(\)\s+to\s+anon/i,
  "The admin-check function must remain unavailable to anonymous callers."
);
