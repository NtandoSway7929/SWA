# Swayphics Sentry tunnel

This Cloudflare Worker is a narrowly scoped, first-party relay for the Swayphics
admin dashboard's Sentry browser events.

## Security properties

- Handles only `POST /18gn2xp` (plus CORS preflight for local verification).
- Accepts only the one Swayphics Sentry DSN: fixed ingest host, project ID and
  public key.
- Rejects any envelope whose first-line DSN does not exactly match that project.
- Accepts the browser SDK's cross-origin `text/plain` envelope and the same-origin `application/x-sentry-envelope` type; normalises both to the required upstream content type.
- Adds only the fixed Sentry `sentry_version` and allowlisted public `sentry_key` query parameters when forwarding.
- Does not forward cookies, authorization headers, visitor IP, referrer, or
  arbitrary request headers.
- Rejects requests from origins outside the production site and the two local
  test origins.
- Limits envelopes to 1 MiB and disables caching.
- Does not expose a generic URL parameter or host that could turn this into an
  open proxy.

The envelope DSN and Sentry public key are public client identifiers, not
authentication secrets. No Sentry auth token belongs in this directory.

## Why this path

Sentry's JavaScript SDK derives the managed tunnel path from the public DSN
using its stable FNV-1a hash. For the current Swayphics DSN the path is
`/18gn2xp`. The Cloudflare route is restricted to that path only, so normal
GitHub Pages traffic does not pass through this Worker.

If the Sentry DSN is rotated, recalculate the SDK's DSN-derived tunnel path and
update both this Worker's `TUNNEL_PATH` and the route pattern in
`wrangler.toml` before deploying.

## Test locally

From the repository root:

```powershell
node --test sentry-tunnel/tests/worker.test.js
```

## Deploy

Prerequisites:
- The `swayphics.co.za` zone is active in the Cloudflare account.
- The apex DNS record for `swayphics.co.za` is proxied through Cloudflare
  (orange cloud). Cloudflare Worker Routes require a proxied DNS record.
- Wrangler is authenticated to the intended Cloudflare account.

Authenticate once if necessary:

```powershell
npx wrangler login
```

Deploy from the repository root:

```powershell
Set-Location "C:\Users\Admin\Documents\Codex\2026-10-16\files-mentioned-by-the-user-swayphics\work\SWA\sentry-tunnel"
npx wrangler deploy
```

The configured route affects only `swayphics.co.za/18gn2xp*`. It does not
replace the site's GitHub Pages origin or intercept other page paths.

After deployment, test from the local Sentry verification page. Its local mode
sends to `https://swayphics.co.za/18gn2xp`, and the Worker allows only
`127.0.0.1:5500` and `localhost:5500` as development origins.
