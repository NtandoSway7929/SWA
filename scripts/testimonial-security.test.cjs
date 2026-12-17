"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const renderer = require("../admin-dashboard/testimonial-renderer.js");

class FakeElement {
    constructor(tagName, ownerDocument) {
        this.tagName = tagName.toLowerCase();
        this.ownerDocument = ownerDocument;
        this.children = [];
        this.attributes = {};
        this.dataset = {};
        this.className = "";
        this.type = "";
        this._textContent = "";
        this._innerHTML = "";
        const classes = new Set();
        this.classList = {
            add: (...names) => names.forEach(name => classes.add(name)),
            remove: (...names) => names.forEach(name => classes.delete(name)),
            contains: name => classes.has(name),
        };
    }

    set textContent(value) {
        this._textContent = String(value ?? "");
        this.children = [];
    }

    get textContent() {
        return this._textContent + this.children.map(child => child.textContent).join("");
    }

    set innerHTML(value) {
        this._innerHTML = String(value);
        throw new Error("The renderer must never assign innerHTML.");
    }

    get innerHTML() {
        return this._innerHTML;
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
    }

    appendChild(child) {
        this._textContent = "";
        this.children.push(child);
        return child;
    }

    replaceChildren(...children) {
        this._textContent = "";
        this.children = children;
    }
}

const documentRef = {
    createElement(tagName) {
        return new FakeElement(tagName, documentRef);
    },
};

function walk(node) {
    return [node, ...node.children.flatMap(walk)];
}

const payload = '<img src=x onerror="alert(document.domain)">';
const container = new FakeElement("div", documentRef);
const rendered = renderer(container, [{
    id: "00000000-0000-4000-8000-000000000001",
    name: payload,
    business: payload,
    role: payload,
    quote: payload,
    rating: 5,
    image_url: 'javascript:alert(1)',
    approved: false,
}], documentRef);

assert.equal(rendered, 1, "one testimonial should be rendered");
assert.equal(container.children.length, 1, "one testimonial card should be present");

const nodes = walk(container);
assert.ok(nodes.every(node => node.tagName !== "img"), "untrusted image URLs must not create image elements");
assert.ok(nodes.every(node => node.innerHTML === ""), "the renderer must not set HTML strings");
assert.ok(
    nodes.some(node => node.tagName === "h3" && node.textContent === payload),
    "the client name must be inserted as literal text"
);
assert.ok(
    nodes.some(node => node.tagName === "p" && node.textContent === "“" + payload + "”"),
    "the testimonial quote must be inserted as literal text"
);
assert.ok(
    nodes.some(node => node.tagName === "span" && node.textContent === payload),
    "business and role fields must be inserted as literal text"
);

const actionButtons = nodes.filter(node => node.tagName === "button");
assert.deepEqual(
    actionButtons.map(button => button.dataset.testimonialAction),
    ["edit", "toggle-approval", "delete"],
    "existing testimonial actions must remain available"
);
assert.ok(
    actionButtons.every(button => button.dataset.testimonialId === "00000000-0000-4000-8000-000000000001"),
    "each action must retain the testimonial record identifier"
);

const emptyContainer = new FakeElement("div", documentRef);
assert.equal(renderer(emptyContainer, [], documentRef), 0, "empty lists should return zero");
assert.equal(
    emptyContainer.children[0].textContent,
    "No testimonials found.",
    "empty-state text should render without HTML parsing"
);

const adminHtml = fs.readFileSync(path.join(root, "admin-dashboard", "index.html"), "utf8");
const functionSource = fs.readFileSync(path.join(root, "supabase", "functions", "submit-testimonial", "index.ts"), "utf8");
const migration = fs.readFileSync(path.join(root, "supabase", "migrations", "20261217144848_testimonial_submission_security.sql"), "utf8");
const config = fs.readFileSync(path.join(root, "supabase", "config.toml"), "utf8");
const stagingFixture = fs.readFileSync(path.join(root, "supabase", "staging", "fixtures", "testimonial_baseline.sql"), "utf8");
const stagingSmoke = fs.readFileSync(path.join(root, "scripts", "testimonial-staging-smoke.mjs"), "utf8");

for (const page of ["testimonial/index.html", "testimonial.html"]) {
    const html = fs.readFileSync(path.join(root, page), "utf8");
    assert.ok(html.includes("/functions/v1/submit-testimonial"), page + " must use the server-side submission endpoint");
    assert.ok(!html.includes("/rest/v1/testimonials"), page + " must not insert directly into the table");
    assert.ok(!html.includes("publication_consent_source"), page + " must not choose server-owned consent metadata");
    assert.ok(!html.includes("approved:"), page + " must not choose the approval state");
    assert.ok(!html.includes('"Prefer"'), page + " must not send an unapproved CORS request header");
}

const rendererScriptIndex = adminHtml.search(
    /<script\s+src=["']testimonial-renderer\.js[^"']*["']\s*><\/script>/i
);
const dashboardScriptIndex = rendererScriptIndex < 0
    ? -1
    : adminHtml.indexOf("<script", rendererScriptIndex + 1);
assert.ok(
    rendererScriptIndex >= 0 && dashboardScriptIndex > rendererScriptIndex,
    "the safe renderer must load before the dashboard script"
);
assert.ok(
    adminHtml.includes("renderAdminTestimonialsList(testimonialsList, testimonials);"),
    "the dashboard must use the safe renderer"
);
assert.ok(
    !adminHtml.includes("testimonialsList.innerHTML =\n            testimonials.map("),
    "the unsafe testimonial template renderer must be removed"
);
assert.ok(
    !/testimonialsList\.innerHTML[\s\S]{0,180}\$\{error\.message\}/.test(adminHtml),
    "server error messages must not be interpolated into HTML"
);

assert.ok(functionSource.includes('p_scope: "testimonial_ip"'), "the endpoint must apply its dedicated server-side IP rate limit");
assert.ok(functionSource.includes("async function hmacIdentifier(value: string)"), "IP rate-limit identifiers must use a keyed HMAC");
assert.ok(functionSource.includes('name: "HMAC"'), "the rate-limit HMAC must use SHA-256");
assert.ok(functionSource.includes('hmacIdentifier("testimonial_ip:" + networkIdentifier)'), "testimonial IP identifiers must use a dedicated HMAC scope");
assert.ok(functionSource.includes('request.headers.get("cf-connecting-ip")'), "testimonial IP rate limiting must use the trusted Cloudflare client-IP header");
assert.ok(!functionSource.includes('request.headers.get("x-forwarded-for")'), "testimonial IP rate limiting must not trust client-supplied X-Forwarded-For values");
assert.ok(!functionSource.includes('crypto.subtle.digest("SHA-256"'), "plain SHA-256 IP hashing must not be used");
assert.ok(functionSource.includes('publication_consent_source: "website_form"'), "the server must set consent provenance");
assert.ok(functionSource.includes("approved: false"), "the server must keep submissions pending");
assert.ok(functionSource.includes("publication_consent_at: new Date().toISOString()"), "the server must timestamp consent");
assert.ok(!functionSource.includes("body.approved"), "the endpoint must not trust a client-supplied approval flag");
assert.ok(!functionSource.includes("body.image_url"), "the endpoint must not accept a public image URL");
assert.ok(config.includes("[functions.submit-testimonial]") && config.includes("verify_jwt = false"));
assert.ok(stagingFixture.includes("DO NOT apply this fixture to production"), "the Phase 4 schema fixture must be explicitly staging-only");
assert.ok(stagingFixture.includes('create policy "Admin can manage testimonials"'), "the fixture must recreate the legacy owner policy for removal testing");
assert.ok(stagingFixture.includes('create policy "Swayphics admins can manage testimonials"'), "the fixture must preserve active-admin policy coverage");
assert.ok(stagingFixture.includes("create table public.testimonials"), "the fixture must provide the testimonial table absent from the BOF-only staging baseline");
assert.ok(stagingSmoke.includes("SWAYPHICS_STAGING_SUPABASE_URL") && stagingSmoke.includes("SWAYPHICS_STAGING_PUBLISHABLE_KEY"), "the HTTP smoke test must require staging-only URL and public key inputs");
assert.ok(stagingSmoke.includes("publication_consent: false"), "the HTTP smoke test must use a rejected no-consent submission");
assert.ok(stagingSmoke.includes("automated-smoke-test"), "the HTTP smoke test must exercise the no-write honeypot path");
assert.ok(!stagingSmoke.includes("SUPABASE_SERVICE_ROLE_KEY"), "the HTTP smoke test must not require or use a service-role secret");

assert.ok(migration.includes('drop policy if exists "Public can submit testimonials"'), "direct public insert policy must be removed");
assert.ok(migration.includes('drop policy if exists "Admin can manage testimonials"'), "hard-coded administrator policy must be removed");
assert.ok(migration.includes("revoke all privileges on table public.testimonials from anon"), "anonymous table privileges must be reduced");
assert.ok(migration.includes("grant insert on table public.testimonials to service_role"), "server-side insertion must remain possible");
assert.ok(migration.includes("'testimonial_ip'::text"), "the dedicated rate-limit scope must be constrained");

console.log(JSON.stringify({
    result: "PASS",
    checks: [
        "untrusted text is rendered literally without innerHTML",
        "public image URLs are not rendered",
        "testimonial edit, approval and delete controls are preserved",
        "both public forms use the server-side submission function",
        "approval and consent metadata are set server-side",
        "anonymous direct table writes and excess privileges are removed",
        "server-side IP rate limiting is enabled"
    ]
}, null, 2));
