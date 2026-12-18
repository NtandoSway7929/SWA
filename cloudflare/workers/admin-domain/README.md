# Swayphics Admin subdomain

The Cloudflare Worker serves only the existing private administration surfaces from the
GitHub Pages origin:

- `https://admin.swayphics.co.za/` redirects to `/admin/` (sign-in).
- `/admin-dashboard/` serves the existing dashboard.
- `/admin-dashboard/bank-reconciliation.html` serves the standalone reconciliation tool.
- The Worker allows only the specific root assets required by the admin shell and the
  Sentry tunnel endpoint. Other paths and methods are rejected.

The login and dashboard remain on the same origin so Supabase session tokens held in
`localStorage` continue to be shared between those pages. A first sign-in on this new
subdomain is required because browser storage is origin-scoped.

## Cloudflare

- Zone: `swayphics.co.za`
- DNS: proxied CNAME `admin` -> `swayphics.co.za`
- Worker route: `admin.swayphics.co.za/*`
- Worker script: `swayphics-admin-domain`

Deploy with Wrangler from this directory:

```sh
npx wrangler deploy
```
