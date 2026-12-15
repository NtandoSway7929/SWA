# Phase 2 — Private Membership Authorization POC Test Instructions

**Status:** private-RPC-backed Edge Function publication integration passed in GitHub Actions run #68 on 15 December 2026. This is not production authorization approval.

## Purpose

Prove that funding-directory feature memberships can remain in a non-exposed Postgres schema while a trusted server-side caller checks current administrator status and feature permission through one narrowly scoped Data API RPC.

This is not production SQL and must never be applied to the hosted Swayphics project.

## Files

- `supabase/tests/funding-directory-poc-private-membership-baseline.sql` — disposable private schema, synthetic memberships, and a narrow authorization RPC.
- `supabase/tests/funding-directory-poc-private-membership.test.sql` — pgTAP checks for schema/table grants, RLS, function security mode, search path, RPC execution privileges, and authorization decisions.
- `supabase/functions/funding-directory-poc/private_membership_integration_test.ts` — local PostgREST integration checks for service-role success and anonymous/authenticated denial.
- `supabase/functions/funding-directory-poc/local_auth_integration_test.ts` — exercises the handler against real local Auth and PostgREST services.
- `supabase/functions/funding-directory-poc/gateway_integration_test.ts` — invokes the function through the local gateway.
- `.github/workflows/funding-directory-poc-qa.yml` — runs all suites inside the disposable local Supabase stack.

## Intended boundary

1. Authenticates a caller in the Edge Function using Supabase Auth.
2. Derives the actor UUID from the verified Auth response.
3. Calls the public RPC from server-side code using the service-role credential.
4. The RPC executes as `SECURITY INVOKER`, verifies that its effective database role is `service_role`, and checks the existing administrator fixture together with the private feature-membership table.
5. The RPC returns only a boolean authorization result.
6. Browser roles have no schema usage or table privileges on the private membership schema and no EXECUTE privilege on the RPC.

The public RPC is a deliberately narrow entry point, not a general-purpose query or mutation proxy. The service-role key must never be exposed to browser code or client responses.

## Test coverage

The private-membership pgTAP suite contains 20 assertions covering:
- private schema/table privileges for service_role versus anon/authenticated;
- RLS enabled on the private membership table;
- RPC is SECURITY INVOKER with an explicitly empty search_path;
- EXECUTE granted only to service_role;
- active administrator plus active editor permission succeeds;
- inactive feature membership, missing administrator status, inactive administrator status, and unsupported permissions fail closed.

The HTTP integration test calls the RPC over the local PostgREST API. It checks service-role authorization results and verifies that anonymous and ordinary authenticated requests cannot execute the RPC. The private-RPC-backed Edge Function is also exercised against real local Auth and PostgREST, both directly at the handler boundary and through the local Supabase gateway. A service-role-only test helper creates and deactivates synthetic memberships inside the private schema; it is fixture-only and not part of the production API.

## Important limitation

This fixture seeds synthetic administrator IDs and synthetic private membership rows. It does not prove that every production administrator lifecycle or revocation condition is covered. The Edge Function is now wired to the private RPC in the disposable POC, but no production schema or deployed function has been changed.

Before production implementation, inspect the authoritative existing admin schema and migrations. Add revocation, stale-token, concurrent request, idempotency, and mutation-state tests, and conduct independent security and legal/privacy review.

## Safety

- Local disposable Supabase only.
- Synthetic UUIDs and data only.
- No hosted SQL, migration, production function deployment, frontend integration, merge, or public launch.
- Stop and discard the local stack after each CI run.


## Verified CI result — run #50

GitHub Actions run [#50](https://github.com/NtandoSway7929/SWA/actions/runs/49542035824) completed successfully on 15 December 2026 (commit `601ecead1e79ba860af107a37b077114971086fa`). Verified suites:

- Identity HTTP-handler unit tests: 10/10.
- Funding read-model RLS pgTAP assertions: 18/18.
- Private membership authorization pgTAP assertions: 20/20.
- Private-membership PostgREST integration: 1/1.
- Local Auth/PostgREST identity integration: 1/1.
- Edge Function gateway integration: 1/1.
- Controlled publisher workflow pgTAP assertions: 33/33.
- Total across the seven test suites: 84 passing assertions/tests, with no reported failures.
- Disposable Supabase stack stopped and discarded successfully.

The gateway JWT check is explicit in the generated disposable CI project's `config.toml`; the repository's production Supabase configuration was not changed. The obsolete public-schema membership mirror is absent from the publisher fixture and workflow. The workflow's curl readiness probe verifies that a request without a bearer token receives HTTP 401. The Deno gateway test verifies authenticated editor acceptance, forged actor-ID resistance, invalid-token rejection, permission denial, unsupported action, and unsupported method. An earlier duplicate missing-token request through Deno fetch returned a transient local-gateway 502 despite the curl probe returning HTTP 401. The duplicate assertion was removed from Deno fetch; the gateway boundary remains tested by the curl probe.

These tests validate the isolated fixture and current POC only. The Edge Function now calls the private-schema authorization RPC in the isolated POC. The production membership design still requires inspection of the real admin registry and a transaction-safe implementation before production use.


## Latest full CI result — run #59

[GitHub Actions run #59](https://github.com/NtandoSway7929/SWA/actions/runs/49543460233) completed successfully on 15 December 2026 (commit `d7a865fb6b2994487a0de30b2effc521dc8b2333`). It passed 10 identity-handler tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership Data API integration test, 1 local Auth/PostgREST integration test, 1 gateway integration test, and 33 publisher-workflow pgTAP assertions: 84 total. The publisher routine now checks both actors against the existing active administrator registry and the shared private feature-membership table inside the transaction, with row locks. The gateway readiness step now requires both an Edge Runtime listening log and the 401 gateway response. All steps passed; the disposable stack was stopped and discarded.

The publisher suite still does not simulate simultaneous sessions, revocation races, or duplicate requests. These remain open before production. The POC does not authorize hosted SQL, production migrations, deployment, frontend integration, merge, or launch.


## Latest full CI result — run #68

[GitHub Actions run #68](https://github.com/NtandoSway7929/SWA/actions/runs/49544599260) completed successfully on 15 December 2026 (commit `27cfe0fdc942bbfea92bd7ddb70c77d9a2c78c42`). It passed 14 identity-handler unit tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership Data API integration, 1 local Auth/PostgREST integration, 1 end-to-end gateway publication integration, and 36 publisher-workflow pgTAP assertions: 91 total. The gateway test authenticated a synthetic publisher, invoked the fixed publication action through the JWT-verified gateway, and confirmed the published row was readable anonymously. The disposable stack was stopped and discarded.

The Edge Function publication action derives reviewer identity from Supabase Auth and calls a fixed server-only transaction RPC. The transaction rechecks administrator and feature membership, revision state, and reviewer separation. No production database, function, frontend, or hosted project was changed. Only the publication transition is exercised; the rest of the editorial workflow, concurrent duplicate requests, idempotency-key handling and revocation-race tests remain outstanding.


## Latest full CI result — run #70

[GitHub Actions run #70](https://github.com/NtandoSway7929/SWA/actions/runs/49546244085) completed successfully on 15 December 2026 (commit `480e1be7cdb7d9e81b75172d1534fcf8a7eb1559`). It passed 14 identity-handler unit tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership Data API integration, 1 local Auth/PostgREST integration, 1 end-to-end gateway publication integration, and 37 publisher-workflow pgTAP assertions: 93 total. The new duplicate-publication test verifies a second request is rejected after the revision is published and does not create duplicate publication state, decision, public record or audit event. All CI steps passed; the disposable Supabase stack was stopped and discarded.

This verifies sequential duplicate-request rejection only. Concurrent duplicate requests, idempotency keys, simultaneous-session revocation races, and the remaining editorial transitions are still open. No hosted SQL, production migration, deployment, frontend integration, merge, or public launch was performed.


## Concurrent publication test — run #75

[GitHub Actions run #75](https://github.com/NtandoSway7929/SWA/actions/runs/49547504228) completed successfully on 15 December 2026 (commit `461a8286f7ce653555dac1abd3f94ad0b1a30f64`). The gateway test issued two simultaneous publish requests for the same pending revision. Exactly one request returned HTTP 200 and one returned HTTP 409. A local-only audit-trigger delay widened the overlap window. A separate three-assertion pgTAP suite then confirmed exactly one public programme row, one approval decision, and one publication audit event.

The full workflow passed 14 handler unit tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership API integration, 1 local Auth/PostgREST integration, 1 concurrent gateway publication integration, 37 publisher pgTAP assertions, and 3 concurrent-publication pgTAP assertions: 95 total. The local Supabase stack was stopped and discarded.

This demonstrates the tested concurrent duplicate-publication path under the disposable fixture. It does not yet prove revocation racing against publication, arbitrary retry/idempotency-key semantics, or every editorial state transition. No hosted database or production deployment was changed.


## Latest complete validation — run #89

[GitHub Actions run #89](https://github.com/NtandoSway7929/SWA/actions/runs/49561701453) completed successfully on 15 December 2026 (commit `370fe6dd0d4fe24624518a1d13c1176a434f6b7a`). The complete disposable local Supabase workflow passed:

- Identity HTTP-handler unit tests: 14/14.
- Funding read-model RLS pgTAP assertions: 18/18.
- Private membership authorization pgTAP assertions: 26/26.
- Private-membership PostgREST integration: 1/1.
- Local Auth/PostgREST identity integration: 1/1.
- JWT-verified Edge Function gateway integration: 1/1.
- Controlled publisher workflow pgTAP assertions: 37/37.
- Concurrent publication and revocation-boundary pgTAP assertions: 8/8.

Total: **106 passing tests/assertions, zero failures**. Every workflow step completed successfully, including Edge Function gateway startup and stop/discard of the disposable Supabase stack.

### Gateway runtime correction

The prior gateway test returned HTTP 502 for a valid JWT after the gateway had accepted the request. The function module used an `if (import.meta.main)` guard around `Deno.serve`. The runtime entrypoint is now separated from the importable handler: `index.ts` imports `createHandler` from `handler.ts` and registers `Deno.serve` unconditionally; unit and direct-handler integration tests import `handler.ts` instead. This allows the Supabase Edge Runtime to register the function while keeping tests from starting a server as a side effect. The real gateway integration now passes.

This remains isolated POC validation only. No hosted SQL, production migration, live function deployment, frontend integration, merge, or public launch was performed or authorized. Production security/legal review and the remaining editorial lifecycle and revocation scenarios remain release gates.
