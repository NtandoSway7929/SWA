# Swayphics Client Portal subdomain

Serves the existing `client-portal/index.html` application from the existing
GitHub Pages origin through a dedicated Cloudflare Worker.

- Canonical URL: `https://clients.swayphics.co.za/`
- Origin page: `https://swayphics.co.za/client-portal/index.html`
- Worker route: `clients.swayphics.co.za/*`
- Worker name: `swayphics-client-portal-domain`

The Worker uses an explicit asset allowlist, rejects unknown paths and methods,
and never forwards query strings, cookies, browser authorisation headers,
referrers or Origin headers to GitHub Pages. Capability tokens and payment
return parameters remain in the browser.

Portal HTML is always non-cacheable. Static assets have a one-hour browser
cache lifetime. Responses include HSTS, nosniff, frame denial, no-referrer,
noindex and restrictive permissions headers. Workers Logs and traces are
enabled, with query-string redaction enabled.

The portal uses a root base URL so in-page fragment navigation stays on the
canonical root. Its CSS assets are explicitly rooted under `/client-portal/`,
while existing `../` image references continue to resolve to the website root.

Deploy only after the application PR is merged and DNS is prepared:
`npx wrangler deploy --config cloudflare/workers/client-portal-domain/wrangler.toml`.
