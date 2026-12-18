# Swayphics Admin Session BFF (staging foundation)

**State: un-deployed foundation only.** This Worker is separate from the InnerMe AI Gateway. It is not yet wired into the static dashboard. It exposes only a narrow GET-only PostgREST allowlist for 28 named workspace resources; it does not provide generic REST, mutation, RPC, Edge Function or Storage proxy access.

## Included in this foundation

- Server-side Supabase password exchange, `/auth/v1/user` identity verification, and active-admin validation against `public.admin_users` using the user's own JWT and the existing RLS policy.
- Opaque `__Host-swayphics_admin_session` cookie with Secure, HttpOnly, SameSite=Lax, Path=/, no Domain.
- A 256-bit random session handle. Only its SHA-256 digest is used to locate the per-session Durable Object.
- A SQLite-backed Durable Object storing one AES-256-GCM-encrypted session record through its storage API.
- Server-side access and refresh tokens; browser responses never contain either token.
- Login and session bootstrap return only the verified public identity projection `{ id, email? }`. Supabase `user_metadata`, `app_metadata` and arbitrary Auth claims are not exposed.
- A per-session serialized refresh transition. Supabase refresh is performed inside the Durable Object's narrow concurrency gate, and the rotated token pair is persisted atomically as one encrypted value.
- 8-hour absolute and 30-minute idle session limits (proposed policy; requires owner approval before staging).
- Hashed CSRF-token history so multiple open tabs can bootstrap without invalidating each other's in-memory token.
- Exact-origin credentialed CORS, strict preflight header/method handling, origin checks, bounded login body, no-store responses and generic upstream errors.
- An account-keyed Cloudflare Worker Rate Limiting binding: five login attempts per 60-second window per normalized email in each Cloudflare location. The key is an HMAC using a separate server-side secret; raw email is not sent as the rate-limit key.
- Server-side Supabase logout followed by local Durable Object invalidation. Local invalidation still occurs when upstream logout fails.

## Frontend adapter status

`admin-dashboard/admin-session-client.js` is a tested but non-activated browser transport contract. It keeps CSRF state in memory, uses credentialed same-origin-family requests, rejects caller-supplied Authorization/apikey/Cookie headers, and broadcasts only non-secret session event names. `admin-dashboard/admin-session-startup.js` is a separate, tested identity adapter loaded before the dashboard's inline authentication check and workspace module. Both scripts are inert: neither creates a client nor makes a BFF request; no live login, bootstrap, API or logout path is switched. `admin-dashboard/admin-session-startup.js` is a separate identity adapter loaded before the dashboard workspace module. It maps only the BFF's verified `id`/optional `email` into the current-user shape; it is not instantiated automatically, and BFF errors propagate without a legacy-auth fallback. Neither file replaces live authentication yet: the BFF supports only the named GET-only workspace REST allowlist. Mutations, RPC, Edge Function and Storage routes remain unimplemented.

See `docs/admin-session-frontend-request-inventory.md` for the source-derived migration inventory and request contract.

## Routes currently implemented

| Route | Method | Behaviour |
|---|---|---|
| /v1/session/login | POST | Supabase password exchange, identity verification, create session, set cookie |
| /v1/session | GET | Validate session and active-admin status, re-verify the Supabase identity, return `{ id, email? }` plus a CSRF token |
| /v1/session/refresh | POST | Validate session and CSRF; refresh is handled by the shared session store |
| /v1/session/logout | POST | Validate session and CSRF, attempt Supabase logout, delete local session, clear cookie |
| /v1/rest/v1/{workspace-table} | GET | Strictly allowlisted main-workspace read-only PostgREST tables; active-admin check, restricted query parameters, row/response-size limits |

Unknown paths and methods fail closed. A deliberately read-only PostgREST slice now supports 28 explicitly allowlisted main-workspace resources, including the primary/deferred refresh reads plus lead-stage history and a metadata-only client-portal-token projection. The portal-token projection excludes the stored token hash. Onboarding records/assets and mailbox messages remain excluded pending field-level data review. RPC, Edge Function and Storage proxy routes remain unimplemented.

## Local checks

From this directory:

    npm test
    npm run check

The test suite uses Node's built-in test runner and mocked Supabase responses. The `test/browser-boundary.test.mjs` harness loads the real browser client in an isolated VM, simulates credentialed browser fetch and CORS preflight, keeps the `__Host-` cookie in a browser-only HttpOnly cookie jar, and runs login, session bootstrap and allowlisted workspace reads against the real BFF handler. All credentials and records are synthetic. This is a deterministic browser-boundary simulation, not a full Chromium/WebKit cookie-engine test. It does not contact Supabase, Cloudflare APIs, or run model inference.

## Browser-boundary harness

Run the isolated flow with:

    node --test test/browser-boundary.test.mjs

The harness verifies that the client never accesses `localStorage` or `sessionStorage`, never sends a browser Authorization/apikey/cookie header, receives no Supabase tokens, and does not fall back to direct Supabase when the BFF session or upstream read is unavailable. A simulated browser injects only the HttpOnly BFF cookie on credentialed requests. Real-browser cookie and CORS acceptance on the final staging origins remains a separate release gate.

## Chromium browser acceptance

The separate `browser-chromium-smoke.mjs` test launches Chromium against two ephemeral local HTTPS origins using an ephemeral self-signed certificate. The browser loads the real shared session client, performs credentialed CORS login and bootstrap, stores the real `__Host-` HttpOnly/Secure/SameSite=Lax cookie in Chromium, reads the two allowlisted resources, checks that JavaScript cannot see the cookie or Web Storage credentials, and verifies logout clears the cookie. Separate browser contexts verify missing-session and upstream-outage responses do not cause a direct Supabase fallback. The BFF handler and Auth/database responses are synthetic and entirely local; the test is not a deployment or a live staging acceptance test. Run it after installing Playwright Chromium and setting `PLAYWRIGHT_PACKAGE_ROOT`, `TLS_CERT_PATH` and `TLS_KEY_PATH`.

## Required configuration before an approved staging deployment

wrangler.toml contains non-functional placeholders. Replace them only with values for a dedicated isolated Supabase test project and an approved staging admin origin.

Set SESSION_ENCRYPTION_KEY and LOGIN_RATE_LIMIT_HMAC_KEY as separate Worker secrets, never as source-controlled variables. Generate each as a separate 32-byte key using an approved secure method, for example:

    openssl rand -base64 32

Then store it with Wrangler against the staging Worker only. Do not run secret or deploy commands against production.

The current Worker config sets workers_dev = false and has no custom domain, route or production zone binding.

## Blocking gaps before staging

1. Verify the Cloudflare zone/custom-domain capability and Workers/Durable Objects/Rate Limiting plan, limits and projected costs for this account.
2. Confirm the Rate Limiting namespace ID is unique within the Cloudflare account. The configured binding is a first-layer control only: Cloudflare documents its counters as approximate and local to each Cloudflare location, so it is not a strict global lockout. Review account-level Supabase Auth throttling and consider a stronger global control if the risk profile requires it.
3. Expand the read-only PostgREST allowlist only after tracing the required source calls. The current 28-resource allowlist covers primary/deferred workspace refresh reads and two secondary reads. Onboarding records/assets, mailbox messages and InnerMe-specific resources remain out of scope pending field-level minimisation; RPC, Edge Function and Storage calls remain unsupported.
4. Add admin authorization to each future BFF data route, preserving Supabase RLS and each existing Edge Function's own authorization. Login and session bootstrap already verify the user's active public.admin_users row.
5. Add browser integration tests, CSRF threat review, logout/revocation tests and token-leak scans.
6. Review cookie SameSite/CORS behaviour against the final real HTTPS frontend and API subdomains.
7. Review logs, Sentry and telemetry to verify that passwords, cookies, session handles, CSRF tokens and Supabase tokens are never recorded.

## Security notes

- The BFF does not use the Supabase service-role key and does not impersonate administrators.
- The BFF exposes only the named read-only workspace resources listed in `WORKSPACE_READ_POLICIES`. It does not support business-data mutations, RPCs, Edge Functions or Storage.
- The session encryption key and login rate-limit HMAC key are separate, must be independent from Supabase keys and each other, and must remain outside version control.
- A BFF reduces direct token extraction from browser storage, but XSS can still make authenticated requests through the administrator's live browser session. CSP, dependency integrity and DOM-XSS remediation remain complementary controls.
- Supabase refresh tokens are single-use by default, with a short reuse interval for retry/concurrency tolerance. The Durable Object serializes refreshes to avoid simultaneous reuse.
- No production code, Supabase project, secret, DNS record, Worker deployment or browser auth flow was modified.


### Incremental workspace write policies

The BFF now includes a deliberately small write slice in addition to the GET-only read allowlist:

- `POST /v1/rest/v1/admin_user_preferences?on_conflict=user_id`: upsert only the authenticated user's `greeting_name` (maximum 60 characters); fixed conflict target and fixed `Prefer` behaviour.
- `DELETE /v1/rest/v1/admin_user_preferences?user_id=eq.<session-user-id>`: delete only the authenticated user's own preference.
- `POST /v1/rest/v1/activity_log`: append one activity event; `actor_id` must equal the authenticated session user and the payload has an exact four-field schema.

All write operations require the HttpOnly BFF session, a current active-admin check and a valid in-memory CSRF token. The BFF constructs upstream URLs, HTTP methods, headers and preference directives; caller-supplied authorization, API key, cookie, origin and forwarding headers are never forwarded. The original user JWT is forwarded so database RLS remains authoritative. JSON bodies are capped at 64 KiB and responses use the existing 2 MiB bounded JSON reader. Every other table write, every RPC, Function and Storage operation remains rejected.

These routes are code-only and do not switch the existing dashboard modules to BFF transport. The existing browser Supabase flow remains active until a separately reviewed coordinated migration.


### Owner-only workspace write slice

The next explicit server policies add:

- `POST/PATCH /v1/rest/v1/admin_users` only for active owners; creation requires an existing Auth user UUID, full name, role and active state. Updates are pinned to one non-current `user_id`; the submitted identity field, when present, must match the path and is stripped before forwarding. The owner cannot demote or deactivate their own current account through this route.
- `POST/PATCH/DELETE /v1/rest/v1/services` only for active owners; create accepts one service object or a bounded array of up to 50, patch/delete require exactly one UUID target, and the body is restricted to the service-catalogue schema.

The BFF performs an additional role lookup using the current user's JWT before forwarding these requests. The underlying Supabase RLS policies are still expected to enforce owner-only inserts/updates/deletes. No generic CRUD method is enabled for any other resource.


### Owner-only invoice identity settings

The BFF also supports exactly one update: `PATCH /v1/rest/v1/invoice_settings?id=eq.1`. It is owner-verified server-side and restricted to the business identity, contact, address, banking, payment-instruction and VAT columns actually used by the existing business-settings form. The route rejects any other row/filter, unknown field, malformed email/website, non-boolean VAT flag, and enabling VAT without a VAT number. Banking account numbers are treated as strings to preserve leading zeroes. The request continues to use the caller's JWT so the database's owner-only RLS policy remains in force.


### Expanded Settings module transport policies

The BFF's Settings module slice now includes fixed reads for `workflow_settings`, `communication_templates`, `admin_notification_preferences` and `admin_dashboard_preferences`. Per-user preferences are pinned to the authenticated session user. The shared template read exposes only the columns used by the form.

Writes are limited to:
- owner-only `PATCH workflow_settings?id=eq.1` for the exact performance, commercial, project-delivery and review-link fields used by the current form;
- self-only POST upserts for notification and dashboard preferences, with fixed conflict target and enums/booleans validated;
- owner-only POST upsert for an existing communication template key, with the canonical template name, session-pinned `updated_by`, body/subject bounds and fixed conflict target.

These are server routes only; the settings module has not been switched from direct Supabase requests. Its other RPC, audit, governance and account/security requests remain outside this transport slice.


### Governance RPC and settings audit read

Two named, read-only governance RPCs are now available through exact POST routes: `get_swayphics_automation_status` (empty JSON object only) and `get_swayphics_automation_run_history` (integer `p_limit` from 1 to 20 only). Both require the active-admin BFF session and CSRF token, forward the user's JWT, and accept only bounded JSON-array responses. Unknown RPC names, additional arguments and arbitrary query parameters are rejected. The BFF also exposes the settings audit log through its fixed projection and sort; database RLS continues to limit non-owner administrators to their own entries.


### Settings query-shape compatibility and governance response minimisation

The BFF read policies include the exact current Settings governance admin projections and the three monthly scorecard projections/filters. Date filters are limited to the exact lower-bound ISO/date shapes used by the module, and invoice scorecard reads permit only `archived=eq.false`. Row caps remain 1,000 and the common 2 MiB bound still applies.

The automation-status RPC response is projected to `job_name`, `schedule`, `active`, `last_run` and `last_status`. The SQL function also returns `last_message` from cron execution output, but that raw field is deliberately stripped at the BFF boundary because the Settings UI does not require it. The run-history response is independently projected to its seven documented summary fields and checked against the four named job IDs/statuses and safe result summaries.


### Explicit stale-lead follow-up scan RPC

The BFF exposes the single authenticated action already used by the Settings sales-automation control: `POST /v1/rest/v1/rpc/process_swayphics_stale_leads` with an empty JSON object. It requires the BFF active-admin session and CSRF token, forwards the user's JWT, and accepts only a non-negative safe integer result.

The database function is explicitly idempotent: it skips leads with a pending follow-up, respects the two-stage sequence, uses row locks with `SKIP LOCKED`, and inserts only due pending follow-up records. It updates the lead's `next_follow_up` field when a new record is created. It does not send email or WhatsApp messages. This is a separately named, state-changing action; no other RPC is enabled.


The invoice identity read policy also accepts the exact explicit column projection used by `admin-settings-expanded.js` for the single `id=1` row; it does not require a wildcard selection.


### Main workspace task, follow-up and lead-status writes

Three active-admin PATCH policies are now available for the existing main-workspace actions:
- task completion: exact `id=eq.<uuid>` with `status=completed` and a valid `completed_at`;
- follow-up completion: the same fixed status/timestamp shape;
- lead transitions: only `dormant`, `lost`, `new`, the documented reactivation to `contacted`, and the narrow contact-clock update used after follow-up completion.

All require the BFF session and CSRF token, use a fixed ID filter and return-minimal directive, and preserve the user's JWT for RLS and existing database triggers. The BFF does not open generic task, follow-up or lead CRUD.


### Explicit Not Interested lead transition RPC

The BFF also exposes the existing lead action as one exact operation: `POST /v1/rest/v1/rpc/mark_swayphics_lead_not_interested` with only `p_lead_id` (UUID). It requires the active-admin session and CSRF token, forwards the user's JWT, and returns only a valid ISO date string.

The SQL function locks the selected lead, rejects won/lost leads, marks the lead Not Interested, supersedes its other pending reminders, and creates or updates one pending six-month re-engagement follow-up. It sends no outbound message. No general RPC forwarding is enabled.


### Lead and enquiry conversion RPCs

Two more exact conversion routes are available:
- `POST /v1/rest/v1/rpc/convert_swayphics_enquiry_to_lead` with only `p_enquiry_id` (UUID), returning a UUID;
- `POST /v1/rest/v1/rpc/convert_swayphics_lead_to_client` with only `p_lead_id` (UUID), returning a UUID.

Both require an active-admin BFF session and CSRF token. The SQL functions themselves check `is_swayphics_admin()`, lock the source row and perform their conversion atomically. Enquiry conversion reuses a matching existing lead and is safe to retry after a successful conversion. Lead conversion reuses a matching client or creates one, then records the client link and marks the lead won. The BFF only permits these two fixed RPC names and validates UUID arguments and results.


### Manual lead contact clock RPC

The BFF exposes `POST /v1/rest/v1/rpc/set_swayphics_lead_manual_contact` with exactly `p_lead_id` (UUID) and `p_contacted` (boolean). It requires active-admin session and CSRF. The SQL function checks active-admin access and locks the lead. Setting true marks the lead manually contacted and starts its two-business-day contact clock; setting false clears the manual marker and recalculates the clock from outbound communication history. The RPC returns a lead row, but the BFF projects only the ID, contact flag/actor/timestamps, next follow-up date, status and update time. Other lead PII is stripped.


### Main workspace task create/edit

The BFF now supports task creation and edit using the task form's exact fields: title, description, assignee, priority, status, due date, and optional client/project/lead IDs. POST has no query string; PATCH targets one UUID row. Dates are calendar-validated, empty due dates are normalized to null, UUID references and enumerated status/priority values are checked, and unapproved fields are rejected. Task deletion remains unavailable. Task completion continues to use the separate exact completion route.


### Main workspace follow-up create/edit

The BFF now supports follow-up creation and edit with the exact form fields: linked lead, linked client, assignee, scheduled date, channel, status and note. At least one of lead/client must be selected; both are allowed to preserve the existing schema. The scheduled date is mandatory and calendar-validated. Channel and status are enumerated, assignee/link IDs are UUID-or-null, and notes are bounded. The existing completion route remains a separate exact PATCH so its database trigger continues to calculate the next lead follow-up date. Follow-up deletion remains unavailable.


**Completion integrity:** generic follow-up POST may only create `pending` items. Generic PATCH may retain `pending` or move an item to `skipped`; it cannot mark an item completed. Completion must use the dedicated exact PATCH with both `status=completed` and `completed_at`, preserving the database trigger's completion timestamp and lead-clock effects.
