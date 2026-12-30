"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const portal = fs.readFileSync(path.join(root, "client-portal", "index.html"), "utf8");
const styleEnd = portal.indexOf("</style>");
assert.ok(styleEnd > 0, "Client portal stylesheet must exist.");
const styles = portal.slice(0, styleEnd);
const gradientStyles = fs.readFileSync(path.join(root, "client-portal", "portal-gradient.css"), "utf8");
const requestLayoutStyles = fs.readFileSync(path.join(root, "client-portal", "request-section-layout.css"), "utf8");

assert.ok(styles.includes("--charcoal:#343A40"), "The portal must define its charcoal brand-neutral colour.");
assert.ok(styles.includes("--charcoal-deep:#252B31"), "The portal must define a deeper charcoal for headings and emphasis.");
assert.ok(styles.includes("rgba(248,249,250,.965)"), "The wallpaper must sit behind a near-opaque neutral overlay.");
assert.ok(styles.includes("background:rgba(250,251,252,.97)"), "The navigation surface must be substantially more opaque.");
assert.match(styles, /\.stat-card,\.portal-card\{[\s\S]*?rgba\(255,255,255,\.99\)/, "Dashboard cards must use nearly opaque surfaces.");
assert.match(styles, /\.project-item,\.financial-item\{[\s\S]*?background:#F6F7F8/, "Nested project and financial cards must use solid neutral surfaces.");
assert.match(styles, /\.onboarding-section\{[\s\S]*?background:rgba\(249,250,251,\.98\)/, "Onboarding sections must no longer look overly transparent.");
assert.match(styles, /\.onboarding-number\{[\s\S]*?linear-gradient\(145deg,#414A53,#293139\)[\s\S]*?color:#fff/, "Onboarding step markers must use the charcoal treatment with readable contrast.");
assert.match(styles, /\.modal-card\{[\s\S]*?background:linear-gradient\(145deg,#FFFFFF,#F5F7F8\)/, "Project detail modals must use the same opaque premium surface.");
assert.match(styles, /\.onboarding-form \.field input[\s\S]*?background:#fff/, "Form controls must remain clear and readable against the neutral surfaces.");
assert.ok(styles.includes("color:var(--blue)") && styles.includes("linear-gradient(135deg,var(--deep),var(--blue))"), "Swayphics blue must remain the accent and primary action colour.");
assert.ok(gradientStyles.includes("--portal-heading-gradient:linear-gradient(100deg,#002096 0%,#0031C5 48%,#2C91FC 100%)"), "The portal must use the established Swayphics blue heading gradient.");
assert.ok(gradientStyles.includes("--portal-action-gradient:var(--portal-heading-gradient)"), "Primary portal actions must reuse the established three-colour Swayphics gradient.");
assert.match(gradientStyles, /\.portal-button:not\(\.secondary\),\s*\.finance-payment-choice\.primary,\s*\.portal-section-nav a\.portal-request-shortcut\{[\s\S]*?background:var\(--portal-action-gradient\)[\s\S]*?color:#fff/);
assert.match(gradientStyles, /\.portal-button\.add-service\{[\s\S]*?border:0[\s\S]*?box-shadow:0 10px 24px/);
assert.match(styles, /\.portal-button\.secondary\{[\s\S]*?background:#F0F2F4/);
assert.match(gradientStyles, /\.portal-shell h2,\s*\.portal-shell h4\{\s*color:#0152F4;\s*background:none;\s*-webkit-text-fill-color:#0152F4/);
assert.match(gradientStyles, /\.portal-shell h3,\s*\.portal-shell h5\{\s*color:#343A40;\s*background:none;\s*-webkit-text-fill-color:#343A40/);
assert.match(gradientStyles, /\.portal-section-head p,[\s\S]*?\.card-head p,[\s\S]*?\.request-copy p/);
assert.match(gradientStyles, /\.portal-section-head p,[\s\S]*?\.card-head p,[\s\S]*?\.request-copy p/);
assert.ok(!gradientStyles.includes("background:var(--portal-heading-gradient)"), "General interface headings must not use the gradient treatment.");
assert.ok(styles.includes(".portal-section-nav a.active{background:#343A40;color:#fff"), "The active portal navigation must retain its charcoal-grey treatment.");
assert.ok(styles.includes("background:linear-gradient(125deg,#252B31 0%,#343A40 68%,#26394E 100%)"), "The financial overview must retain its charcoal-grey gradient.");
assert.ok(styles.includes("background:linear-gradient(145deg,#414A53,#293139)"), "Onboarding step markers must retain their charcoal treatment.");
assert.ok(portal.includes('href="/client-portal/portal-gradient.css?v=20261218-portal-gradient-5"'), "The standalone gradient stylesheet must be loaded with a refreshed versioned cache key.");
assert.ok(portal.includes("id=\"onboarding-form\""), "The existing onboarding form must remain present.");
assert.ok(portal.includes('href="/client-portal/request-section-layout.css?v=20261218-request-layout-3"'), "The request layout stylesheet must be versioned and loaded.");
assert.match(requestLayoutStyles, /#request-section>\.portal-section-head\{[\s\S]*?padding-inline:20px/);
assert.match(requestLayoutStyles, /#request-section>\.portal-section-head>div\{[\s\S]*?display:grid[\s\S]*?gap:5px/);
assert.match(requestLayoutStyles, /#request-section>\.portal-section-head h2\{[\s\S]*?margin:0[\s\S]*?line-height:1\.14/);
assert.match(requestLayoutStyles, /#request-section>\.portal-section-head p\{[\s\S]*?margin:0[\s\S]*?line-height:1\.55/);
assert.match(requestLayoutStyles, /#request-section>\.portal-card\.request-card\{[\s\S]*?width:100%[\s\S]*?min-width:0/);
assert.match(requestLayoutStyles, /@media\(max-width:680px\)\{[\s\S]*?padding-inline:16px/);
assert.ok(portal.includes("id=\"request-form\""), "The existing client request form must remain present.");


assert.match(requestLayoutStyles, /#projects-section>\.portal-section-head,[\s\S]*?#documents-section>\.portal-section-head\{[\s\S]*?padding-inline:20px/);
assert.match(requestLayoutStyles, /#finances-section>\.portal-section-head\{[\s\S]*?padding-inline:25px/);
assert.match(requestLayoutStyles, /#overview-section \.overview-stats>\.portal-section-head\{[\s\S]*?margin:0 0 8px[\s\S]*?padding-inline:17px/);
assert.match(requestLayoutStyles, /#overview-section \.overview-stats>\.portal-section-head>div\{[\s\S]*?display:grid[\s\S]*?gap:5px/);
assert.match(requestLayoutStyles, /#overview-section \.overview-stats>\.portal-section-head h2\{[\s\S]*?margin:0[\s\S]*?line-height:1\.14/);
assert.match(requestLayoutStyles, /#overview-section \.overview-stats>\.portal-section-head p\{[\s\S]*?margin:0[\s\S]*?line-height:1\.55/);
assert.match(requestLayoutStyles, /@media\(max-width:680px\)\{[\s\S]*?#overview-section \.overview-stats>\.portal-section-head\{[\s\S]*?margin-bottom:7px[\s\S]*?padding-inline:14px/);

assert.match(requestLayoutStyles, /#projects-section>\.portal-section-head>div,[\s\S]*?#finances-section>\.portal-section-head>div\{[\s\S]*?display:grid[\s\S]*?gap:5px/);
assert.match(requestLayoutStyles, /#projects-section>\.portal-section-head h2,[\s\S]*?#finances-section>\.portal-section-head h2\{[\s\S]*?margin:0[\s\S]*?line-height:1\.14/);
assert.match(requestLayoutStyles, /#projects-section>\.portal-section-head p,[\s\S]*?#finances-section>\.portal-section-head p\{[\s\S]*?margin:0[\s\S]*?line-height:1\.55/);
assert.match(requestLayoutStyles, /#finances-section>\.finance-overview-panel\{[\s\S]*?margin-top:0/);
assert.match(requestLayoutStyles, /#projects-section>\.portal-section-head\{[\s\S]*?padding-inline:16px/);
assert.match(requestLayoutStyles, /#documents-section>\.portal-section-head\{[\s\S]*?padding-inline:14px/);
assert.match(requestLayoutStyles, /#finances-section>\.portal-section-head\{[\s\S]*?padding-inline:18px/);

const footerStyles = fs.readFileSync(path.join(root, "client-portal", "footer.css"), "utf8");

assert.ok(portal.includes('href="/client-portal/footer.css?v=20261230-footer-1"'), "The portal footer stylesheet must be loaded as a versioned same-origin asset.");
assert.match(portal, /<footer class="portal-footer" aria-label="Client portal footer">[\s\S]*?<\/footer>/, "The portal must render the structured footer.");
assert.ok(portal.includes('href="#request-section">Send a request</a>'), "The footer support link must route to the existing client request form.");
assert.ok(portal.includes('href="https://swayphics.co.za/#services"'), "The footer must link directly to the verified services section.");
assert.ok(portal.includes('href="https://swayphics.co.za/privacy-policy/"') && portal.includes('href="https://swayphics.co.za/terms-and-conditions/"'), "The footer must expose both verified legal pages.");
assert.match(footerStyles, /\.portal-footer-main\{[\s\S]*?grid-template-columns:minmax\(220px/);
assert.match(footerStyles, /\.portal-footer-bottom\{[\s\S]*?border-top:1px solid rgba\(52,58,64,\.08\)/);
assert.match(footerStyles, /@media\(max-width:680px\)\{[\s\S]*?\.portal-footer-main\{grid-template-columns:1fr/);
assert.match(footerStyles, /@media\(prefers-reduced-motion:reduce\)/);
assert.doesNotMatch(footerStyles, /linear-gradient|radial-gradient|box-shadow/, "The footer should remain restrained and avoid decorative gradients or glows.");

console.log("Client portal premium charcoal styling contract tests passed.");
