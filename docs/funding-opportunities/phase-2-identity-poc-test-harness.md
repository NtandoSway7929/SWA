# Funding directory identity POC: HTTP-boundary test harness

**Status:** isolated proof of concept; not production-ready and not deployed.

## What was added

- `supabase/functions/funding-directory-poc/index.ts`: read-only authorization probe.
- `supabase/functions/funding-directory-poc/index_test.ts`: ten Deno tests against the HTTP handler with a mocked Auth/REST boundary.
- `supabase/functions/funding-directory-poc/local_auth_integration_test.ts`: local-stack integration using synthetic Auth users, real password sign-in tokens, and real local Auth/PostgREST requests.
- `supabase/functions/funding-directory-poc/gateway_integration_test.ts`: HTTP integration through the local Supabase function gateway, with gateway JWT verification left enabled.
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

- The ten unit tests use mocked network responses. They prove request parsing, actor derivation, permission query construction, and fail-closed handling.
- The local integration test creates two synthetic users through the local Auth Admin API, obtains real access tokens through password sign-in, and invokes the same handler against real local Auth and PostgREST endpoints. It checks verified actor derivation, admin allowlisting, editor permission, wrong-permission denial, non-admin denial, and invalid-token rejection. It does not use hosted credentials or real user accounts.
- The public-schema membership mirror exists only to make the POC queryable through the local PostgREST API. Its browser-role grants are explicitly revoked. Production architecture should keep membership data in a non-exposed schema and use a narrowly scoped server-side database operation rather than copying this POC mirror.
- The feature membership table is the synthetic POC table from `funding-directory-poc-publisher-baseline.sql`; it is not a production schema.
- CI runs the mocked-handler suite before starting the disposable stack, then runs the synthetic-user Auth/PostgREST integration test and the real gateway HTTP integration test after applying the local-only fixture.
- The complete sequence passed in CI run #30 on commit `6309a2ab2778ae03c14acf874416a99bac24aace`; the disposable stack cleanup also completed successfully.
- The function uses the project service-role secret only on the server to query the private membership registry. Never place it in client code or logs.
- Gateway JWT verification remains enabled by default; do not add a `verify_jwt = false` override for this function.

## Local test

From the repository root, with Deno installed:

```sh
deno test --allow-env supabase/functions/funding-directory-poc/index_test.ts
```

The mocked unit tests use stubbed fetch responses and require no credentials or network access. The integration test requires the disposable local Supabase stack and CI-provided local API keys; it creates and deletes its own synthetic Auth users. Neither suite uses hosted project credentials.

## Release boundary

Do not deploy this function, add it to the frontend, create a production membership table, or run production SQL based on this POC. Before production work, confirm the deployed admin schema, replace the POC public-schema membership mirror with a private server-only design, and complete security/legal review. Passing the isolated tests is not production authorization.
