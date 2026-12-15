# Funding directory identity POC: HTTP-boundary test harness

**Status:** isolated proof of concept; not production-ready and not deployed.

## What was added

- `supabase/functions/funding-directory-poc/index.ts`: read-only authorization probe.
- `supabase/functions/funding-directory-poc/index_test.ts`: ten Deno tests against the actual HTTP handler with a mocked Auth/REST boundary.
- The publisher SQL fixture creates `public.funding_directory_poc_memberships` as a disposable PostgREST-facing mirror. It has RLS enabled, no grants for browser roles, and SELECT only for `service_role`; the canonical private POC membership table remains separate.
- No existing Edge Function is modified. No production database objects, secrets, or user records are touched.

## Security behaviour exercised

1. Requires a bearer access token.
2. Resolves the token through Supabase Auth's `/auth/v1/user` endpoint; it does not decode JWTs itself.
3. Derives the actor UUID from the verified Auth response. A body-supplied `actor_id` is ignored.
4. Checks the existing `public.admin_users` allowlist using the repository's documented `active = true` semantics.
5. Checks an active feature-specific `funding_publisher_private.directory_memberships` permission for the requested editor or publisher check.
6. Fails closed on dependency errors and returns generic errors.

The endpoint performs no edits, approvals, publication, or programme-data reads. It is a permission probe only.

## Deliberate limits

- These are HTTP-handler tests with mocked network responses. They prove request parsing, Auth-user resolution flow, actor derivation, permission query construction, and fail-closed handling; they do **not** prove integration with a running local Supabase Auth/PostgREST instance.
- The public-schema membership mirror exists only to make the POC queryable through the local PostgREST API. Its browser-role grants are explicitly revoked. Production architecture should keep membership data in a non-exposed schema and use a narrowly scoped server-side database operation rather than copying this POC mirror.
- The feature membership table is the synthetic POC table from `funding-directory-poc-publisher-baseline.sql`; it is not a production schema.
- CI must run the Deno tests. A separate local-stack integration suite with synthetic Auth users remains required before implementation can be considered complete.
- The function uses the project service-role secret only on the server to query the private membership registry. Never place it in client code or logs.
- Gateway JWT verification remains enabled by default; do not add a `verify_jwt = false` override for this function.

## Local test

From the repository root, with Deno installed:

```sh
deno test --allow-env supabase/functions/funding-directory-poc/index_test.ts
```

The tests use stubbed fetch responses and require no credentials, network access, Docker, or hosted Supabase project. The GitHub Actions workflow now installs Deno and runs this suite before starting the disposable local Supabase stack.

## Release boundary

Do not deploy this function, add it to the frontend, create a production membership table, or run production SQL based on this POC. Before production work, add local Auth integration tests with synthetic users, confirm the deployed admin schema, and complete security/legal review.
