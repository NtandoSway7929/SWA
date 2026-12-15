# Funding Directory Read-Model and Editorial POC — Test Instructions

**Status:** disposable proof-of-concept only.  
**Data:** synthetic records and identities only.  
**Production impact:** none; never run these files against a hosted project.

## What the POC covers

The isolated POC exercises the funding directory's private editorial boundary and its server-authorised publication lifecycle:

1. **Public read model:** anonymous and ordinary authenticated visitors receive SELECT-only access to explicitly allowlisted published programme facts. Private drafts and unpublished records are hidden.
2. **Private membership:** editor and publisher permissions are stored in a non-exposed schema. A narrow server-only Data API function returns only a boolean permission decision.
3. **Draft lifecycle:** an active editor can create and update only their own draft, then submit it for review. Submission freezes the revision against further editing and is audited.
4. **Publisher decisions:** an independent active publisher can reject a pending revision or request changes. Both decisions require a private reason. The submitting editor cannot review their own revision.
5. **Publication:** a separate active publisher can publish a pending revision atomically. Only allowlisted fields reach the public read model.
6. **Concurrency and revocation:** duplicate publication requests serialize to one publication; a publisher membership revoked before the protected transaction commits is denied.

Every state-changing routine is SECURITY INVOKER, uses a fixed empty `search_path`, and is executable only by the local `service_role`. The Edge Function validates the bearer token with Supabase Auth, derives the actor from the verified Auth response, and never trusts an actor/reviewer UUID in request JSON.

## Files and test counts

| Area | Fixture / test files | Assertions |
|---|---|---:|
| Read-model boundary | `funding-directory-poc-baseline.sql`, `funding-directory-poc.test.sql` | 18 |
| Private membership authorization | `funding-directory-poc-private-membership-baseline.sql`, `funding-directory-poc-private-membership.test.sql` | 26 |
| Controlled publication | `funding-directory-poc-publisher-baseline.sql`, `funding-directory-poc-publisher.test.sql` | 37 |
| Draft creation, editing and submission | `funding-directory-poc-draft-lifecycle.test.sql` | 25 |
| Rejection and change requests | `funding-directory-poc-review-lifecycle.test.sql` | 35 |
| Concurrent publication and revocation | `funding-directory-poc-concurrency-delay.sql`, `funding-directory-poc-concurrency.test.sql` | 8 |
| Edge Function handler | `supabase/functions/funding-directory-poc/index_test.ts` | 26 |
| Private membership Data API integration | `private_membership_integration_test.ts` | 1 |
| Local Auth/PostgREST identity integration | `local_auth_integration_test.ts` | 1 |
| Real Edge Function gateway integration | `gateway_integration_test.ts` | 1 |
| **Total in CI run #106** | | **178** |

The publisher baseline is applied once to a fresh database before its associated membership fixture. The pgTAP test files run in transactions and roll back their mutations so the later local gateway tests can use the pending synthetic fixtures.

## Run locally

Use a fresh disposable local Supabase stack. Never run these files against a linked or hosted project.

1. Start a local stack in a disposable work directory and obtain its local database URL, anon key and service-role key from `supabase status -o env`.
2. Run `deno test --allow-env supabase/functions/funding-directory-poc/index_test.ts`.
3. Apply `funding-directory-poc-baseline.sql`, then run `funding-directory-poc.test.sql`.
4. Apply `funding-directory-poc-publisher-baseline.sql`, then apply `funding-directory-poc-private-membership-baseline.sql`.
5. Run `funding-directory-poc-private-membership.test.sql` and `private_membership_integration_test.ts`.
6. Grant the disposable fixture's `public.admin_users` table the service-role CRUD permissions needed only for synthetic Auth-user cleanup.
7. Run `local_auth_integration_test.ts`.
8. Run `funding-directory-poc-publisher.test.sql`, `funding-directory-poc-draft-lifecycle.test.sql`, and `funding-directory-poc-review-lifecycle.test.sql`, in that order.
9. Start the `funding-directory-poc` Edge Function with gateway JWT verification enabled. Export the local `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` values for Deno.
10. Apply `funding-directory-poc-concurrency-delay.sql`, then run `gateway_integration_test.ts` and `funding-directory-poc-concurrency.test.sql`.
11. Stop and discard the entire disposable stack.

The repository workflow performs the same sequence in a newly created local stack, including gateway JWT verification and final stack cleanup. The workflow is triggered by changes to the POC SQL, Edge Function, or workflow itself.

## Verified result

GitHub Actions [run #106](https://github.com/NtandoSway7929/SWA/actions/runs/49575409122) passed on commit `b5f3bb9647a030e96e63c5a2ad30d7ac597d3319`.

The run passed all **178 tests/assertions**:
- 26 mocked Edge Function handler tests.
- 18 read-model pgTAP assertions.
- 26 private-membership pgTAP assertions.
- 37 controlled-publisher pgTAP assertions.
- 25 draft-lifecycle pgTAP assertions.
- 35 review-lifecycle pgTAP assertions.
- 8 concurrency/revocation pgTAP assertions.
- 3 local HTTP integration tests: private membership Data API, Auth/PostgREST identity, and the real JWT-verified Edge Function gateway.

The gateway integration exercised synthetic Auth users creating, editing and submitting a draft, followed by a publisher rejecting one pending revision and requesting changes on another. The suite also rechecked publication visibility, concurrent duplicate publication and publisher-revocation behavior. The isolated Supabase stack was stopped and discarded successfully.

## Important limits

- This is not a production schema or production deployment.
- The public read model and all editorial/membership tables are synthetic POC objects. They do not prove the production Data API exposure, RLS, grants, migration ordering, backup/restore, or production admin-role integration.
- The Edge Function and transaction routines have been exercised locally, but they have not undergone an independent production security review.
- A changes-requested revision is preserved, but the follow-on creation of its replacement revision is still a separate implementation tranche.
- Withdrawal and its interaction with concurrent publication/update remain unimplemented.
- Source verification, legal/privacy review, POPIA cross-border assessment, and explicit release approval remain outstanding.

## Safety

Never run these files against a hosted project. Never expose a service-role key to browser code. Do not run production migrations, hosted SQL, deploy the Edge Function, integrate the frontend, merge, or launch as a consequence of this POC result.
