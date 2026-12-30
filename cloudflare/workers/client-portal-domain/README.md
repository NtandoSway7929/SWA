# Swayphics Client Portal subdomain

Serves the existing `client-portal/index.html` application from the existing
GitHub Pages origin through a dedicated Cloudflare Worker.

- Canonical URL: `https://clients.swayphics.co.za/`
- Origin page: `https://swayphics.co.za/client-portal/index.html`
- Worker route: `clients.swayphics.co.za/*`
- Worker name: `swayphics-client-portal-domain`

The Worker uses an explicit asset allowlist for the portal's hero, gradient,
request-section and footer styles, rejects unknown paths and methods, and never
forwards query strings, cookies, browser authorisation headers, referrers or
Origin headers to GitHub Pages. Capability tokens and payment
return parameters remain in the browser. Newly generated capability links put the token in the URL fragment; fragments are not sent in HTTP requests. The portal immediately removes the fragment after reading it. Legacy query-token links are still accepted during transition, and the Worker never forwards their query strings to GitHub Pages.

Portal HTML is always non-cacheable. Static assets have a one-hour browser
cache lifetime. Responses include HSTS, nosniff, frame denial, no-referrer,
noindex and restrictive permissions headers. Workers Logs and traces are
enabled, with query-string redaction enabled.

The portal uses a root base URL so in-page fragment navigation stays on the
canonical root. Its CSS assets are explicitly rooted under `/client-portal/`,
while existing `../` image references continue to resolve to the website root.


## Cloudflare zone protections prepared for this hostname

The zone-level rules for this future hostname have been added:

- The Free Managed WAF ruleset now includes `clients.swayphics.co.za`.
- A custom firewall rule blocks non-GET/HEAD methods and common `.git`, `.env`,
  WordPress-admin and phpMyAdmin probes.
- The Free-plan rate-limit rule blocks a source IP after 60 requests in 10
  seconds for the accepted 10-second mitigation window. This is scoped to the
  client portal hostname.
- A cache rule bypasses Cloudflare edge caching for every client portal request.
  The Worker separately allows one-hour browser caching for static assets and
  sends `no-store` for portal HTML.
- Response-header rules include the portal hostname, enforce the no-referrer
  policy and add a Report-Only CSP discovery baseline.

The Universal SSL certificate is already active for `*.swayphics.co.za`, so it
covers this first-level subdomain. The zone already forces HTTPS and has a
minimum TLS version of 1.2.

## Security boundary

The portal frontend currently calls Supabase directly for its data and Edge
Function operations. Those API requests do not pass through this hostname's
Cloudflare Worker, so the hostname WAF and edge rate-limit rule protect the
portal entry point and static assets, not the Supabase API host itself.

Sensitive data remains protected by the existing Supabase controls: portal
capability-token hash validation, active/expiry checks, client-scoped database
functions, RLS on client tables and private client-file storage with signed
access. A separate same-origin API gateway would be required if Cloudflare WAF
inspection and rate limiting are also required for the Supabase API traffic;
that is intentionally outside this no-workflow-rebuild migration.

The DNS record and Worker route remain a final deployment step after the
application and Edge Function code is merged and deployed.

Deploy only after the application PR is merged and DNS is prepared:
`npx wrangler deploy --config cloudflare/workers/client-portal-domain/wrangler.toml`.
