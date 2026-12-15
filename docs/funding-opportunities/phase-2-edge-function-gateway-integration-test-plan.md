# Phase 2: Edge Function gateway integration test plan

## Status

Implemented and passed in isolated CI run #30 (commit `6309a2ab2778ae03c14acf874416a99bac24aace`). The function was invoked over HTTP through the local Supabase gateway with JWT verification enabled. The run also passed the read-model, publisher, unit-handler, and local Auth/PostgREST integration suites.

This validates only the disposable POC. It does not authorize a production deployment, hosted SQL, a production migration, frontend integration, merge, or public launch.

## Objective

The objective was achieved in the disposable CI environment: the local Supabase Edge Function was invoked through the gateway while preserving gateway JWT verification and the handler's server-side identity checks.

## Required test topology

1. Start a disposable local Supabase stack with Auth, PostgREST, API gateway, and Edge Runtime enabled.
2. Apply only the synthetic POC fixtures already maintained under `supabase/tests/`.
3. Start `funding-directory-poc` using the local Supabase CLI and the disposable local environment.
4. Keep the gateway's JWT verification enabled. Do not add a `verify_jwt = false` override to `config.toml` or pass a bypass flag.
5. Create synthetic Auth users through the local Auth admin API, sign them in through the local Auth token endpoint, and assign fixture-only administrator and feature memberships.
6. Invoke the function using HTTP through the local gateway URL, not by importing `createHandler` in the gateway test.
7. Remove synthetic memberships and Auth users, then stop and discard the local stack even when a test fails.

## Gateway test cases

| Case | Request | Expected outcome |
|---|---|---|
| Valid editor | POST with a valid editor JWT and supported editor action | Accepted identity/permission response |
| Valid publisher | POST with a valid publisher JWT and supported publisher action | Accepted identity/permission response |
| Missing bearer token | POST without Authorization | Rejected |
| Invalid/expired token | POST with an invalid token | Rejected |
| Ordinary authenticated user | POST with valid Auth JWT but no administrator membership | Rejected |
| Administrator without feature permission | POST with valid admin JWT but no active feature membership | Rejected |
| Forged actor identifier | Valid JWT plus a different client-supplied actor ID | Actor remains the Auth-verified user |
| Unsupported method | GET | Rejected |
| Unsupported action | POST with an unknown action | Rejected |
| Gateway verification | Request without a valid JWT at the gateway boundary | Rejected before a successful handler response |

The exact HTTP status and response body assertions must match the function's documented contract. Do not weaken authorization to make a test pass.

## Security assertions

- The gateway performs JWT verification; the function independently validates the bearer token against Supabase Auth.
- The actor UUID is derived only from the verified Auth response.
- Existing Swayphics administrator status and active feature permission are checked server-side on every protected request.
- Failures in Auth, administrator lookup, or feature-membership lookup fail closed.
- The service-role key is available only to the local function process and never to browser code, test output, or logs.
- The POC public-schema membership mirror remains a disposable local fixture. It is not an approved production membership design.
- No production authorization schema, existing admin role constraint, or unrelated Edge Function is changed by this test.

## CI acceptance criteria

- The gateway test runs against the disposable local stack in GitHub Actions.
- The function is invoked over HTTP through the local gateway endpoint.
- The test fails on any unexpected 2xx response for a denied case.
- The test fails if a denied case returns a successful identity/permission payload.
- Synthetic users and fixture rows are removed in a `finally`/cleanup path.
- The local stack is stopped with `if: always()`.
- Existing Deno unit tests, read-model pgTAP tests, Auth/PostgREST handler integration test, and publisher pgTAP tests remain enabled and passing.
- CI logs contain no secrets, access tokens, passwords, or service-role key values.

## Implementation cautions

- First inspect the installed Supabase CLI 3.0.0 command help and local project configuration in the CI environment. Confirm the supported `functions serve` flags rather than assuming CLI syntax.
- Determine the exact local gateway function URL from `supabase status` output and the CLI's documented local function routing. Do not hardcode a guessed port or URL.
- Confirm whether the gateway expects the anon key and user access token in the standard Supabase headers for this local version.
- Keep the Edge Runtime enabled in the local stack for this job. Do not change unrelated production project configuration.
- If the local CLI cannot provide a faithful gateway path, document that limitation and use a separately isolated integration environment; do not relabel direct-handler testing as gateway coverage.

## Recorded result

GitHub Actions run #30 completed successfully on 15 December 2026 (commit `6309a2ab2778ae03c14acf874416a99bac24aace`). The local Edge Function was invoked over HTTP through the Supabase gateway with JWT verification enabled. The gateway integration test passed, including missing-token rejection, invalid-token rejection, valid synthetic editor identity, forged actor-ID resistance, permission denial, unsupported action, and method rejection.

The full workflow completed successfully:

- identity HTTP-handler tests: 10/10;
- funding read-model RLS tests: 18/18;
- local Auth/PostgREST identity integration: 1/1;
- Edge Function gateway integration: 1/1;
- controlled publisher workflow pgTAP tests: 28/28.

The disposable local Supabase stack was stopped and discarded after all tests completed. The diagnostic-on-failure step was skipped because no failure occurred.

Passing this gate validates only the isolated POC. It does not certify production security or authorize production migration, hosted SQL, live Edge Function deployment, frontend integration, merge, or public launch. Production implementation still requires the private membership architecture review, exact existing-admin semantics verification, expanded mutation tests, independent security review, legal/privacy review, and explicit release authorization.
