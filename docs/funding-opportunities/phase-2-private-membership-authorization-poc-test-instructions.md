# Phase 2 — Private Membership Authorization POC Test Instructions

**Status:** isolated test fixture and CI gate added; execution is pending the GitHub Actions run recorded below.

## Purpose

Prove that funding-directory feature memberships can remain in a non-exposed Postgres schema while a trusted server-side caller checks current administrator status and feature permission through one narrowly scoped Data API RPC.

This is not production SQL and must never be applied to the hosted Swayphics project.

## Files

- `supabase/tests/funding-directory-poc-private-membership-baseline.sql` — disposable private schema, synthetic memberships, and a narrow authorization RPC.
- `supabase/tests/funding-directory-poc-private-membership.test.sql` — pgTAP checks for schema/table grants, RLS, function security mode, search path, RPC execution privileges, and authorization decisions.
- `supabase/functions/funding-directory-poc/private_membership_integration_test.ts` — local PostgREST integration checks for service-role success and anonymous/authenticated denial.
- `.github/workflows/funding-directory-poc-qa.yml` — runs these tests inside the disposable local Supabase stack.

## Intended boundary

1. Authenticates a caller in the Edge Function using Supabase Auth.
2. Derives the actor UUID from the verified Auth response.
3. Calls the public RPC from server-side code using the service-role credential.
4. The RPC executes as `SECURITY INVOKER`, verifies that its effective database role is `service_role`, and checks the existing administrator fixture together with the private feature-membership table.
5. The RPC returns only a boolean authorization result.
6. Browser roles have no schema usage or table privileges on the private membership schema and no EXECUTE privilege on the RPC.

The public RPC is a deliberately narrow entry point, not a general-purpose query or mutation proxy. The service-role key must never be exposed to browser code or client responses.

## Test coverage

The pgTAP suite contains 17 assertions covering:
- private schema/table privileges for service_role versus anon/authenticated;
- RLS enabled on the private membership table;
- RPC is SECURITY INVOKER with an explicitly empty search_path;
- EXECUTE granted only to service_role;
- active administrator plus active editor permission succeeds;
- inactive feature membership, missing administrator status, inactive administrator status, and unsupported permissions fail closed.

The HTTP integration test calls the RPC over the local PostgREST API. It checks service-role authorization results and verifies that anonymous and ordinary authenticated requests cannot execute the RPC.

## Important limitation

This fixture seeds synthetic administrator IDs and synthetic private membership rows. It does not prove that the production Swayphics administrator registry has the same columns or active-state semantics. It also does not yet wire the RPC into the funding-directory Edge Function. The current function remains the earlier identity-check POC.

Before production implementation, inspect the authoritative existing admin schema and migrations, then connect the Edge Function to the private authorization RPC in a separate isolated test. Add revocation, stale-token, concurrent request, and mutation-state tests.

## Safety

- Local disposable Supabase only.
- Synthetic UUIDs and data only.
- No hosted SQL, migration, production function deployment, frontend integration, merge, or public launch.
- Stop and discard the local stack after each CI run.
