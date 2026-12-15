# Phase 2: Edge Function gateway integration test plan

## Status

Implemented and passed in isolated CI runs #30, #38, #44, #46, #50, #59 and #68. Run #68 is the latest full validation and includes private-schema authorization plus an end-to-end publication action through the JWT-verified gateway. The function was invoked over HTTP through the local Supabase gateway; the disposable CI project explicitly enables gateway JWT verification.

This validates only the disposable POC. It does not authorize a production deployment, hosted SQL, a production migration, frontend integration, merge, or public launch.

## Objective

The objective was achieved in the disposable CI environment: the local Supabase Edge Function was invoked through the gateway while preserving gateway JWT verification and the handler's server-side identity checks.

## Required test topology

1. Start a disposable local Supabase stack with Auth, PostgREST, API gateway, and Edge Runtime enabled.
2. Apply only the synthetic POC fixtures already maintained under `supabase/tests/`.
3. Start `funding-directory-poc` using the local Supabase CLI and the disposable local environment.
4. Explicitly set `[functions.funding-directory-poc] verify_jwt = true` in the generated disposable CI project's `config.toml`. Do not add a `verify_jwt = false` override or pass a bypass flag. The repository's production `supabase/config.toml` is not altered by this POC workflow.
5. Create synthetic Auth users through the local Auth admin API, sign them in through the local Auth token endpoint, and assign fixture-only administrator and feature memberships.
6. Invoke the function using HTTP through the local gateway URL, not by importing `createHandler` in the gateway test.
7. Remove synthetic memberships and Auth users, then stop and discard the local stack even when a test fails.

## Gateway test cases

| Case | Request | Expected outcome |
|---|---|---|
| Valid editor | POST with a valid editor JWT and supported editor action | Accepted identity/permission response |
| Valid publisher | POST with a valid publisher JWT and supported publisher action | Accepted identity/permission response |
| Publish revision | POST with a valid publisher JWT, revision UUID and reviewer notes | Transaction publishes the approved revision and returns its ID; anonymous read path can see the public row |
| Missing bearer token | POST without Authorization | Rejected |
| Invalid/expired token | POST with an invalid token | Rejected |
| Ordinary authenticated user | POST with valid Auth JWT but no administrator membership | Rejected |
| Administrator without feature permission | POST with valid admin JWT but no active feature membership | Rejected |
| Forged actor identifier | Valid JWT plus a different client-supplied actor ID | Actor remains the Auth-verified user |
| Unsupported method | GET | Rejected |
| Unsupported action | POST with an unknown action | Rejected |
| Gateway verification | Request without a valid JWT at the gateway boundary | Rejected before a successful handler response |

The missing-bearer 401 is asserted by the workflow's curl readiness probe against the gateway. Other gateway cases are asserted by the Deno HTTP integration test. A duplicate missing-token request via Deno fetch returned a 502 from the local gateway even though the curl probe returned the expected 401; therefore that duplicate assertion was removed from the Deno test rather than accepting 502 as a valid authorization response. Do not weaken authorization to make a test pass.

## Security assertions

- The gateway performs JWT verification; the function independently validates the bearer token against Supabase Auth.
- The actor UUID is derived only from the verified Auth response.
- Existing Swayphics administrator status and active feature permission are checked server-side on every protected request.
- Failures in Auth, administrator lookup, or feature-membership lookup fail closed.
- The service-role key is available only to the local function process and never to browser code, test output, or logs.
- Feature memberships are stored in the non-exposed private POC schema. The Edge Function calls the narrow public RPC using service-role credentials; the public membership mirror has been removed from the synthetic fixture.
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

GitHub Actions run #30 was the first successful gateway POC on 15 December 2026 (commit `6309a2ab2778ae03c14acf874416a99bac24aace`). It validated the original public-mirror-based handler. That historical result has since been superseded by the private-RPC integration documented below.

The full workflow completed successfully:

- identity HTTP-handler tests: 10/10;
- funding read-model RLS tests: 18/18;
- local Auth/PostgREST identity integration: 1/1;
- Edge Function gateway integration: 1/1;
- controlled publisher workflow pgTAP tests: 28/28.

The disposable local Supabase stack was stopped and discarded after all tests completed. The diagnostic-on-failure step was skipped because no failure occurred.

Passing this gate validates only the isolated POC. It does not certify production security or authorize production migration, hosted SQL, live Edge Function deployment, frontend integration, merge, or public launch. Production implementation still requires the private membership architecture review, exact existing-admin semantics verification, expanded mutation tests, independent security review, legal/privacy review, and explicit release authorization.


## Latest verified result — run #38

[GitHub Actions run #38](https://github.com/NtandoSway7929/SWA/actions/runs/49539447366) completed successfully on 15 December 2026 (commit `c4de0ea93e2853bc7f94bd0d3e568164d7903a3b`). The disposable project's generated configuration explicitly set gateway JWT verification to true. The workflow's curl probe received HTTP 401 without a bearer token. The Deno gateway integration then passed authenticated editor access, verified Auth actor identity despite a forged client actor ID, invalid-token rejection, denial for an editor requesting publisher permission, denial for a non-administrator, unsupported action rejection, and GET rejection. The private membership fixture, its 17 pgTAP assertions, PostgREST integration, existing read-model tests, local Auth integration, and 28 publisher pgTAP assertions also passed. The disposable Supabase stack was stopped and discarded.

**Important test boundary:** the current gateway POC calls the private-schema authorization RPC, but its schema and administrator registry are synthetic. No production migration, hosted SQL, deployment, frontend integration, merge, or public launch is authorized by this result.


## Private authorization RPC integration — run #44

In run [#44](https://github.com/NtandoSway7929/SWA/actions/runs/49540382570), the Edge Function's authorization path was changed from direct reads of a public-schema membership mirror to a call to `public.funding_directory_authorize_poc`. The handler sends the actor UUID obtained from Supabase Auth and the mapped editor/publisher permission, authenticated with the server-side service-role credential. The RPC checks the active administrator fixture and private membership record, then returns only a boolean. The handler fails closed unless the result is exactly `true`.

The local Auth/PostgREST and gateway tests now seed private memberships through a service-role-only helper in the disposable fixture. That helper is test-only and must not be deployed. Run #44 passed the private membership suite, the RPC-backed Auth integration, the RPC-backed gateway integration, and the publisher workflow suite. A follow-up run validates removal of the obsolete public membership mirror table and grants from the fixture/workflow.


## Latest complete validation — run #50

[GitHub Actions run #50](https://github.com/NtandoSway7929/SWA/actions/runs/49542035824) completed successfully on 15 December 2026 (commit `601ecead1e79ba860af107a37b077114971086fa`). It passed the 10 identity-handler tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, private membership PostgREST integration, local Auth/PostgREST integration through the private RPC, gateway integration through the private RPC, and 33 publisher pgTAP assertions. The public membership mirror was removed from the synthetic publisher fixture. The local stack was stopped and discarded. No failures were reported.

The private-RPC-backed Edge Function now validates Auth identity first, derives the actor UUID from the verified Auth response, and calls the narrowly scoped RPC with the mapped permission. The RPC returns a boolean and fails closed for inactive/missing admin or membership records. A local-only helper seeds test memberships and is restricted to service_role; it must not be copied into production.


## Latest verified run — #50

[GitHub Actions run #50](https://github.com/NtandoSway7929/SWA/actions/runs/49542035824) completed successfully on 15 December 2026 (commit `601ecead1e79ba860af107a37b077114971086fa`). It passed the full private-RPC-backed workflow: 10 identity-handler unit tests; 18 read-model pgTAP assertions; 20 private-membership pgTAP assertions; private-membership PostgREST integration; local Auth/PostgREST identity integration; gateway HTTP integration with JWT verification enabled; and 28 publisher-workflow pgTAP assertions. The gateway's missing-bearer rejection is verified by the curl readiness probe; authenticated gateway cases passed through Deno fetch. The disposable local Supabase stack was stopped and discarded. Total: 84 passing tests/assertions across seven suites, no failures.

The current fixture aligns synthetic administrator rows with the verified hosted `admin_users` column shape. This is schema-shape verification only; it does not authorize production SQL, migrations, deployment, frontend integration, merge, or public launch. Production transaction, revocation, concurrency, idempotency, security, and legal/privacy gates remain open.


Run #50 additionally validated the production-shaped synthetic `admin_users` fixture, including `full_name`, `email`, `role`, `active`, and `created_at`, with the same `owner` / `team_member` role constraint as the live hosted table. All workflow steps passed and the local stack was discarded.


## Latest gateway and publisher transaction validation — run #59

[GitHub Actions run #59](https://github.com/NtandoSway7929/SWA/actions/runs/49543460233) passed on 15 December 2026. The workflow now waits for the Edge Runtime's `Serving functions on` log as well as the gateway's missing-token 401 before starting authenticated requests. This fixes a readiness race in which the gateway could return 401 before the Edge Runtime was ready, followed by 502 for a valid JWT. The authenticated gateway test passed with JWT verification enabled.

The same run passed the publisher transaction suite at 33/33. The transaction now re-checks active administrator and private feature membership for both submitter and reviewer, with `FOR SHARE` locks, before publication. Full CI total: 84 passing tests/assertions across seven suites. The local stack was stopped and discarded.

Concurrent-session revocation races, idempotency, duplicate approvals, and remaining publication state transitions are not yet verified. This is POC evidence only, not production approval.


## End-to-end publication gateway test — run #68

[GitHub Actions run #68](https://github.com/NtandoSway7929/SWA/actions/runs/49544599260) passed on 15 December 2026. The Deno gateway integration now creates a synthetic publisher, obtains a real local Auth JWT, calls the `publish-revision` action through the local Supabase gateway, and verifies the published programme through the anonymous public read endpoint. The handler derives reviewer identity from Auth and sends a fixed RPC payload; the database transaction rechecks admin and feature permissions and enforces reviewer separation. Gateway JWT verification remains enabled.

The full workflow passed 14 identity-handler tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership API integration, 1 Auth/PostgREST integration, 1 gateway publication integration, and 36 publisher pgTAP assertions: 91 total. The disposable local stack was stopped and discarded. Draft editing/submission, rejection, changes-requested, withdrawal, idempotency-key handling and concurrent-session race tests remain open. A sequential duplicate-publication request check was added and passed in run #70. This does not authorize production deployment.


## Duplicate-publication guard — run #70

[GitHub Actions run #70](https://github.com/NtandoSway7929/SWA/actions/runs/49546244085) passed the expanded 37-assertion publisher suite. After a successful publication, the same revision is submitted again through the public wrapper inside pgTAP; the transaction rejects it because the revision is no longer pending review. Existing assertions then confirm exactly one public programme, one approval decision, and one publication audit event. The complete workflow passed 93 tests/assertions and discarded the local stack.

This is sequential duplicate protection, not a concurrency or idempotency-key guarantee. Simultaneous requests and two-session revocation races remain untested.


## Concurrent publication integration — run #75

[GitHub Actions run #75](https://github.com/NtandoSway7929/SWA/actions/runs/49547504228) passed on 15 December 2026. The gateway test now sends two simultaneous `publish-revision` requests for the same pending revision. The database row lock serializes them: exactly one returns HTTP 200, the other returns HTTP 409 after observing the published revision state. A local-only audit trigger delay widens the overlap window for this test.

A post-gateway pgTAP suite passed 3/3 assertions, confirming one public read-model row, one approval decision and one publication audit event. The full CI workflow passed 95 tests/assertions and discarded the local Supabase stack.

This covers one concurrent duplicate-publication scenario only. It does not yet test a simultaneous administrator/feature-membership revocation, a broader idempotency-key protocol, or other state transitions.


## Latest verified gateway result — run #89

[GitHub Actions run #89](https://github.com/NtandoSway7929/SWA/actions/runs/49561701453) completed successfully on 15 December 2026 (commit `370fe6dd0d4fe24624518a1d13c1176a434f6b7a`). The gateway test passed after separating the Edge Function runtime entrypoint from its importable handler. The deployed-style `index.ts` now calls `Deno.serve` unconditionally, while unit and direct-handler tests import `handler.ts`. This resolved the valid-JWT HTTP 502 observed when the Edge Runtime had no registered handler.

The full disposable workflow passed 14 identity-handler tests, 18 read-model pgTAP assertions, 26 private-membership pgTAP assertions, 1 private-membership PostgREST integration, 1 local Auth/PostgREST integration, 1 gateway integration, 37 publisher pgTAP assertions, and 8 concurrency/revocation-boundary pgTAP assertions: **106 total, zero failures**. The local Supabase stack was stopped and discarded. No production configuration or hosted resources were changed.

This does not establish production readiness. Remaining gates include independent security and legal/privacy review, verification against the real administrator lifecycle, remaining editorial state transitions, and production migration/release approval.
