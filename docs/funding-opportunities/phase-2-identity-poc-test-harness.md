# Funding directory identity POC: HTTP-boundary test harness

**Status:** isolated proof of concept; not production-ready and not deployed.

## What was added

- `supabase/functions/funding-directory-poc/index.ts`: authorization and publication probe.
- `supabase/functions/funding-directory-poc/index_test.ts`: fourteen Deno tests against the HTTP handler with a mocked Auth/REST boundary.
- `supabase/functions/funding-directory-poc/local_auth_integration_test.ts`: local-stack integration using synthetic Auth users, real password sign-in tokens, and real local Auth/PostgREST requests.
- `supabase/functions/funding-directory-poc/gateway_integration_test.ts`: HTTP integration through the local Supabase function gateway, with gateway JWT verification left enabled.
- `supabase/tests/funding-directory-poc-private-membership-baseline.sql` creates a non-exposed private membership table and a narrow public authorization RPC. The Edge Function calls this RPC server-side using the service-role credential. A separate service-role-only helper exists solely to seed synthetic memberships in the disposable local test stack; it is not production API.
- No existing Edge Function is modified. No production database objects, secrets, or user records are touched.

## Security behaviour exercised

1. Requires a bearer access token.
2. Resolves the token through Supabase Auth's `/auth/v1/user` endpoint; it does not decode JWTs itself.
3. Derives the actor UUID from the verified Auth response. A body-supplied `actor_id` is ignored.
4. Calls `public.funding_directory_authorize_poc` through PostgREST using the service-role credential, passing only the verified actor UUID and the mapped editor/publisher permission.
5. The RPC is `SECURITY INVOKER`, has an explicitly empty `search_path`, verifies the effective database role is `service_role`, and joins the existing administrator fixture to the non-exposed private membership table.
6. The RPC returns only a boolean; the Edge Function denies unless the response is exactly `true` and fails closed on dependency errors.

The `editor-check` and `publisher-check` actions are read-only permission probes. The separate `publish-revision` action performs one fixed, allowlisted publication transaction through a service-role-only wrapper; it is not a generic data mutation endpoint.

## Deliberate limits

- The fourteen unit tests use mocked network responses. They cover request parsing, actor derivation, permission query construction, publication argument validation, fixed RPC routing, error mapping, and fail-closed handling.
- The local integration test creates two synthetic users through the local Auth Admin API, obtains real access tokens through password sign-in, and invokes the same handler against real local Auth and PostgREST endpoints. It checks verified actor derivation, admin allowlisting, editor permission, wrong-permission denial, non-admin denial, and invalid-token rejection. It does not use hosted credentials or real user accounts.
- Feature membership records remain in the non-exposed `funding_membership_private_poc` schema. The exposed RPC returns only a boolean decision. A separate service-role-only test helper is included for creating/deactivating synthetic memberships; it must not be copied into production.
- CI runs the mocked-handler suite before starting the disposable stack, then runs the synthetic-user Auth/PostgREST integration test and the real gateway HTTP integration test after applying the local-only fixture.
- The original public-mirror gateway POC passed in run #30; the private RPC integration passed in run #50 (commit `9b915edd05db12a549b53c41344afef79be5db74`). The obsolete public membership mirror was subsequently removed from the publisher fixture.
- The function uses the project service-role secret only on the server to query the private membership registry. Never place it in client code or logs.
- Gateway JWT verification remains enabled by default; do not add a `verify_jwt = false` override for this function.

## Local test

From the repository root, with Deno installed:

```sh
deno test --allow-env supabase/functions/funding-directory-poc/index_test.ts
```

The mocked unit tests use stubbed fetch responses and require no credentials or network access. The integration test requires the disposable local Supabase stack and CI-provided local API keys; it creates and deletes its own synthetic Auth users. Neither suite uses hosted project credentials.

## Release boundary

Do not deploy this function, add it to the frontend, create a production membership table, or run production SQL based on this POC. Before production work, confirm the deployed admin schema and semantics, replace all synthetic fixture objects with reviewed production objects, and complete security/legal review. Passing the isolated tests is not production authorization.


## Private RPC integration result

The Edge Function calls the private-schema authorization RPC for permission checks and a separate fixed publication wrapper for the publish action; it no longer queries a public membership mirror. The local Auth/PostgREST integration and gateway integration tests both create synthetic active administrator rows, seed the non-exposed membership table through a service-role-only test helper, and exercise the same RPC-backed handler path. The local helper is confined to the disposable fixture. Run #44 passed the full suite after this integration; run #46 also validates removal of the now-obsolete public membership mirror fixture.


## Latest full CI validation — run #50

[GitHub Actions run #50](https://github.com/NtandoSway7929/SWA/actions/runs/49542035824) passed on 15 December 2026 (commit `601ecead1e79ba860af107a37b077114971086fa`). The complete isolated suite passed: 10 mocked identity-handler tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership Data API integration test, 1 local Auth/PostgREST integration test, 1 gateway integration test, and 28 publisher pgTAP assertions. The gateway JWT verification remained enabled. The local Supabase stack was stopped and discarded. This validates the POC and synthetic fixtures only, not production authorization.


## End-to-end publication integration — run #68

The Edge Function POC now supports `publish-revision` in addition to editor/publisher permission checks. It validates the Auth token, derives the reviewer UUID from Auth, validates the revision identifier and reviewer-note size, ignores caller-supplied reviewer/actor IDs, and calls the fixed service-role-only transaction RPC. The transaction rechecks active administrator status and private feature membership for both submitter and reviewer and performs the publication atomically.

The gateway integration uses a synthetic publisher JWT to publish the fixture's pending revision through the local Supabase gateway and confirms the public record is visible anonymously. GitHub Actions [run #68](https://github.com/NtandoSway7929/SWA/actions/runs/49544599260) passed the full suite (91 tests/assertions). This is an isolated POC only; no production data or deployment was involved.


## End-to-end publication POC — run #68

The gateway test creates a synthetic publisher, assigns active administrator and private publisher membership, and invokes `publish-revision` through the local JWT-verified gateway. The Edge Function derives the reviewer UUID from the verified Auth response and calls `public.funding_directory_publish_revision_poc`; the private transaction rechecks authorization, state and reviewer separation, then atomically publishes the allowlisted fields and audit records. The test confirms the public row is visible to anonymous visitors. GitHub Actions [run #68](https://github.com/NtandoSway7929/SWA/actions/runs/49544599260) passed 91 tests/assertions. This is local synthetic POC evidence only.
