# Admin BFF browser integration topology

**Status:** design decision for the isolated BFF prototype only. Not a deployment instruction or approval.

## Recommended origin and routing model

Keep the existing static site on GitHub Pages. Do not move the website or dashboard to a new hosting platform for this migration.

Use a narrowly scoped Cloudflare Worker Route for the BFF API only:

`https://swayphics.co.za/api/admin/*`

The Worker route should intercept only the admin API namespace. Normal website and dashboard page requests must continue to resolve to the existing GitHub Pages origin. The existing Sentry tunnel route remains separate and unchanged.

The browser client should call relative, same-origin paths such as:

- `/api/admin/session/login`
- `/api/admin/session`
- `/api/admin/session/logout`
- `/api/admin/bof/assessments`
- `/api/admin/bof/assessments/{assessmentId}`

This avoids cross-origin cookie handling and avoids enabling a permissive CORS policy. The BFF's `APP_ORIGIN` must be the exact canonical origin `https://swayphics.co.za`. The login/logout Origin checks must remain enabled.

## Cookie and page compatibility

The current BFF issues a host-only `__Host-swayphics_admin_session` cookie with `Secure`, `HttpOnly`, `SameSite=Lax`, and `Path=/`. A same-origin Worker Route allows the existing static admin pages to use that cookie without reading it from JavaScript.

The BOF page and its login entry point must migrate as one isolated feature slice:

1. Login posts credentials to the BFF; the browser must never call Supabase Auth directly or store Supabase access/refresh tokens.
2. The page checks `GET /api/admin/session` before rendering private records.
3. All BOF reads and mutations use the fixed `/api/admin/bof/*` contracts. No direct PostgREST or Supabase Auth fallback is permitted.
4. Logout posts to the BFF and then returns to the sign-in page.
5. If the BFF is unavailable, the page fails closed with a clear service-unavailable message. It must not fall back to the legacy localStorage token path.

Do not switch the live `admin/index.html` or `admin-dashboard/business-assessments.js` in this prototype increment. A separate pilot entry point and BOF page are required until hosted staging and browser regression checks pass.

## Infrastructure configuration still required

The prototype currently has no Wrangler deployment configuration. Before a hosted staging walkthrough, a reviewed configuration must define:

- The `AdminSessionDurableObject` binding and SQLite-class migration.
- The `/api/admin/*` Worker Route on an approved staging hostname first.
- `APP_ORIGIN`, `SUPABASE_URL`, and the Supabase publishable key as environment configuration.
- The Supabase service URL and publishable key as non-secret configuration only where appropriate; never place a service-role key in the Worker.
- The session Durable Object binding and any required secrets.
- Separate staging and production environments, with no production route in the staging environment.

The current source branch has no hosted staging Supabase project configured. Do not invent a staging hostname or connect this Worker to either existing Supabase project.

## Verification gates before any route is attached

- Confirm the Cloudflare zone and DNS proxy state for the selected staging hostname.
- Confirm the Worker Route does not overlap the existing Sentry route or another application route.
- Test the actual `__Host-` cookie in a browser on the exact same origin as the static admin page.
- Verify login, session introspection, admin/non-admin denial, expiry, refresh overlap, logout, CSRF/Origin rejection, and all BOF reads and writes.
- Verify the website, public forms, Insights, and unrelated admin modules continue to load from GitHub Pages.
- Complete security, privacy, session-policy, logging, backup, cost, rollback, and change-control approvals.

No Worker configuration, route, DNS record, secret, deployment, Supabase project, or production page was changed by adding this design document.
