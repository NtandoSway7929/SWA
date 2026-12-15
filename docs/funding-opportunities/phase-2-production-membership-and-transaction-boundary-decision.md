# Phase 2 — Production Membership and Transaction Boundary Decision

**Version:** 1.0  
**Prepared:** 15 December 2026  
**Status:** architecture decision for review; the private-RPC-backed POC is implemented and passes isolated CI, but this is not production implementation or authorization.

## 1. Decision required

The first isolated proof of concept used a disposable membership mirror in the `public` schema. That arrangement has now been removed. The current POC keeps feature membership in a non-exposed schema and exposes only a narrowly scoped boolean authorization RPC.

Production funding-directory membership records, editorial revisions, review decisions, source evidence, and publication audit records must remain inaccessible to `anon` and ordinary `authenticated` clients.

## 2. Recommended production boundary

Adopt a three-part boundary:

1. **Edge Function authentication:** Validate the bearer token with Supabase Auth (for example, `auth.getUser(token)`). Derive the actor UUID only from the verified Auth response. Keep gateway JWT verification enabled.
2. **Server-only authorization and mutation:** Use one narrowly scoped database transaction routine, callable only by the server-side service role, to re-check current administrator status, feature membership, revision state, submitter/reviewer separation, and idempotency, then perform the requested state transition atomically.
3. **Public read model:** Expose only explicitly allowlisted published programme fields through the public read model. Public clients receive read-only SELECT access and cannot access editorial or authorization records.

The service-role credential remains exclusively in the Edge Function's server-side secret environment. The Edge Function must not provide generic table, SQL, schema, or arbitrary RPC proxying.

## 3. Membership storage

Production feature membership belongs in a non-exposed schema. Do not create a public-schema membership mirror, even with browser grants revoked, merely to simplify application queries.

The production authorization routine should read membership records from that private schema using the invoking server role's narrowly granted privileges. The routine must be `SECURITY INVOKER`, use a fixed empty `search_path`, and have EXECUTE revoked from `PUBLIC`, `anon`, and `authenticated`; only the service role receives EXECUTE.

If the current Supabase Data API cannot invoke a routine in a non-exposed schema, use a narrowly scoped server-only entry point in an exposed schema with EXECUTE restricted to the service role. That entry point must remain `SECURITY INVOKER`, must not expose private rows or generic query capability, and must delegate only to fixed, explicit operations. Do not expose the private schema or grant browser roles access as a workaround.

Before selecting the exact implementation, verify current Supabase Data API schema exposure, RPC behavior, grants, and local runtime behavior against current documentation and a disposable local stack.

## 4. Existing administrator registry

The Edge Function/transaction boundary must continue to require both:

- an active entry in the existing Swayphics administrator registry; and
- a current active feature-specific permission (editor or publisher).

Do not change the existing `admin_users` role constraint, `is_swayphics_admin()` helper, admin dashboard, or unrelated authorization policies.

A repository source review on 15 December 2026 found the following definitions in `supabase/swayphics-admin-workspace.sql` and `supabase/swayphics-admin-workspace-security-fix.sql`, corroborated by the `admin_users` definition and role constraint in `supabase/tests/yoco-production-schema-baseline.sql`:

- `public.admin_users.user_id`: UUID primary key referencing `auth.users(id)` with cascade delete.
- `full_name`: required text; `email`: nullable text.
- `role`: required text defaulting to `team_member`, constrained to `owner` or `team_member`.
- `active`: boolean defaulting to true; `created_at`: timestamp.
- `public.is_swayphics_admin()` is a stable `SECURITY DEFINER` SQL function with `search_path = public`; it returns true when the row for `auth.uid()` exists and `active = true`. It does not separately test the role value.
- `public.is_swayphics_owner()` additionally requires `role = 'owner'`.

The repository's `delete-email-messages` Edge Function also queries `admin_users` for `active = true` and checks the role is one of the two allowed values.

A read-only inspection of the hosted Supabase project on 15 December 2026 independently confirmed:

- The live `public.admin_users` table has the columns `user_id`, `full_name`, `email`, `role`, `active`, and `created_at`; its primary key is `user_id`, with a foreign key to `auth.users(id)`.
- The live role check is exactly `owner` or `team_member`; `active` defaults to true.
- RLS is enabled. Authenticated SELECT uses `is_swayphics_admin()`; INSERT, UPDATE, and DELETE policies are owner-only through `is_swayphics_owner()`.
- `service_role` has SELECT on `admin_users`, which is sufficient for the current read-only authorization RPC. No service-role write grant was observed in the live grant listing.
- The live `is_swayphics_admin()` is stable, SECURITY DEFINER, and has an empty `search_path`; it returns true when `auth.uid()` has an `admin_users` row with `active = true`. It does not separately test role.
- The live `is_swayphics_owner()` additionally requires `role = 'owner'`. Both helper functions are executable by `authenticated`, not by `anon` or `service_role`.

The POC fixture has now been aligned to the live table's column and role-check shape, while remaining synthetic and local-only. The hosted inspection was read-only and did not retrieve administrator row contents or modify the project. A separate read-only check also confirmed that the hosted database has none of the POC-only funding schemas or the POC authorization/read-model objects. The disposable fixtures have not been applied to the hosted project.

The transaction routine must re-check authorization at mutation time. A preflight check in the Edge Function alone is insufficient because permission can be revoked between the check and the write.

## 5. Transaction contract

Use explicit, typed operations rather than a generic mutation endpoint. At minimum, define distinct operations for:

- create/update a draft;
- submit a frozen revision;
- approve or reject a pending revision;
- request changes;
- withdraw a published programme.

For each operation, the database transaction must validate the verified actor, current administrator and feature permissions, allowed state transition, revision ownership/separation rules, and idempotency key. It must write the state change and its audit event atomically.

Approval applies to one immutable revision. Publication copies only explicit public columns. Any material update requires a new revision and independent review. Withdrawal must preserve historical evidence and audit history.

The Edge Function must reject client-supplied actor IDs, permission claims, reviewer IDs, timestamps, approval states, and audit metadata. The database routine must not trust these values even if the function passes them.

## 6. Public read-model safeguards

- Keep RLS enabled on the public read model.
- Grant public roles SELECT only; no INSERT, UPDATE, DELETE, or TRUNCATE.
- Publish explicit columns only; never use `SELECT *` or JSON passthrough.
- Do not include source evidence snapshots, internal notes, reviewer comments, membership records, private contact details, or internal actor identifiers.
- Verify both grants and RLS using anonymous and ordinary authenticated roles.
- If a view is selected, verify Postgres version and use `security_invoker = true`; otherwise prefer a dedicated public table maintained by the trusted publication transaction.

## 7. POC evidence and limits

The disposable POC has passed these suites in GitHub Actions run #68:

- identity HTTP-handler tests: 14/14;
- read-model RLS tests: 18/18;
- private membership authorization pgTAP tests: 20/20;
- private membership PostgREST integration: 1/1;
- local Auth/PostgREST identity integration through the private RPC: 1/1;
- Edge Function gateway integration through the private RPC with JWT verification enabled: 1/1;
- controlled publisher workflow pgTAP tests: 36/36.

The obsolete public membership mirror was removed from the POC fixture. The publisher transaction now re-checks active Swayphics administrator status and feature-specific membership for both the submitting editor and reviewing publisher inside the transaction. It takes `FOR SHARE` locks on those authorization rows so concurrent revocation/update operations are serialized against publication. The Edge Function's fixed `publish-revision` action invokes the service-role-only public transaction wrapper, and the local gateway test completes a publication then reads the resulting public record. The full CI run completed successfully and discarded the local stack.

These results validate the test fixtures and the POC path only. They do not validate a production membership schema, the exact production administrator semantics, production secrets configuration, hosted database grants, POPIA compliance, or the full production endpoint set.

## 8. Required next verification

Before implementing production-shaped code:

1. Inspect current Supabase documentation/changelog for private schema RPC, Data API exposure, Edge Function Auth validation, and service-role behavior.
2. Inspect exact existing admin registry migrations and current hosted schema without changing it.
3. The disposable private-membership lookup path has now been tested with browser roles denied and service-role execution only. Before production, repeat the proof against the actual hosted schema only after an explicitly approved read-only inspection; do not apply the synthetic fixture there.
4. Test revocation between preflight and transaction, stale access tokens, inactive admin status, duplicate idempotency requests, and concurrent approval attempts.
5. Add tests for every mutation operation, including withdrawal and changes-requested paths.
6. Run database and Edge Function security reviews, Supabase advisors, and the full existing Insights regression suite.
7. Complete legal/privacy review and funder source-verification procedures.

## 9. Explicit exclusions

This decision does not authorize a production migration, hosted SQL, changes to the live Supabase project, production Edge Function deployment, frontend integration, modification of existing admin/community workflows, merge, or public launch.


## 10. Current POC implementation boundary

The current isolated Edge Function supports read-only `editor-check` and `publisher-check` actions, plus a fixed `publish-revision` action. It validates the bearer token with Supabase Auth and derives the actor/reviewer UUID from the Auth response. For publication, it validates the revision UUID and reviewer-note length, ignores caller-supplied actor/reviewer IDs, and invokes the fixed public wrapper for the private publication transaction using the server-side service-role credential.

The publication transaction re-checks active administrator status, editor membership for the submitter, publisher membership for the reviewer, pending revision state, and reviewer/submitter separation. It takes `FOR SHARE` locks on the administrator and membership rows and atomically writes the review decision, allowlisted public read-model record, revision status, and audit event. The gateway POC confirms the resulting record is readable anonymously.

The POC does not yet implement draft creation/update, revision submission, rejection, changes-requested, or withdrawal. It also does not yet prove two-session revocation races, concurrent duplicate approvals, or idempotency. The local test-only membership seeding helper must not be deployed.


The production-shaped synthetic administrator fixture and end-to-end gateway publication were validated in CI run #68 (commit `27cfe0fdc942bbfea92bd7ddb70c77d9a2c78c42`); all POC suites passed. This confirms compatibility with the inspected live table shape and exercises authorization checks in the disposable publication transaction, not production release readiness.


## 11. Latest publisher transaction POC validation — run #59

[GitHub Actions run #59](https://github.com/NtandoSway7929/SWA/actions/runs/49543460233) passed on 15 December 2026. The publisher transaction now reads editor and publisher memberships from the same non-exposed synthetic membership registry used by the authorization RPC. It re-checks active administrator status and feature permission for both submitter and reviewer inside the publication transaction, locks those rows with `FOR SHARE`, rejects self-approval, and retains explicit public-field allowlisting plus atomic review/publication/audit writes. The expanded publisher suite passed 33/33 assertions. Full CI total: 84 passing tests/assertions across seven suites. The workflow also waits for the Edge Runtime listening log as well as the gateway's 401 probe before running authenticated gateway tests; this removes a startup race that previously produced intermittent 502 responses.

The concurrency behavior is not yet race-tested with two simultaneous sessions. Revocation-versus-publication ordering, concurrent duplicate approval, idempotency, rejection, changes-requested, withdrawal, and the complete mutation surface remain open verification items. This is still a disposable POC, not production authorization or deployment approval.


## 12. End-to-end gateway publication validation — run #68

[GitHub Actions run #68](https://github.com/NtandoSway7929/SWA/actions/runs/49544599260) passed on 15 December 2026 (commit `27cfe0fdc942bbfea92bd7ddb70c77d9a2c78c42`). The isolated Edge Function now supports a fixed `publish-revision` action. It validates the caller through Supabase Auth, derives the reviewer ID from the verified Auth user, validates the revision UUID and reviewer-note length, and calls only the fixed `funding_directory_publish_revision_poc` transaction RPC with the server-side service-role key. It ignores caller-supplied actor/reviewer IDs. The database transaction rechecks active admin status, editor/publisher membership, revision state and reviewer separation while holding authorization row locks; it writes the review decision, allowlisted public record, revision status and audit event atomically.

The local gateway integration created a synthetic publisher, invoked the publication action through the JWT-verified Supabase gateway, and then read the published programme through the anonymous public read path. The expanded test suite passed: 14 handler tests, 18 read-model pgTAP assertions, 20 private-membership pgTAP assertions, 1 private-membership Data API integration, 1 Auth/PostgREST integration, 1 gateway end-to-end integration, and 36 publisher pgTAP assertions: 91 total. The local Supabase stack was stopped and discarded.

This still covers publication only. Draft create/update, submit, reject, changes-requested, withdrawal, idempotency, concurrent duplicate approval, and a two-session revocation race remain unimplemented or unverified. The POC has not been deployed or connected to the frontend; no production schema or live data was changed.


## 13. Duplicate publication guard — run #70

[GitHub Actions run #70](https://github.com/NtandoSway7929/SWA/actions/runs/49546244085) passed the expanded publisher suite (37 pgTAP assertions) and the full workflow (93 passing tests/assertions). A second sequential request to publish the same revision is rejected after the first succeeds; the suite confirms no duplicate public record, approval decision or audit event is created. The Edge Function gateway publication test also passed, and the disposable stack was discarded.

This is not proof of concurrent idempotency. A second simultaneous request, an idempotency-key contract, and a two-session permission-revocation race remain to be tested. The rest of the editorial state transitions also remain outside the current POC.


## 14. Concurrent duplicate-publication test — run #75

[GitHub Actions run #75](https://github.com/NtandoSway7929/SWA/actions/runs/49547504228) passed the full isolated suite (95 tests/assertions). The gateway integration issued two simultaneous publication requests for the same revision; one succeeded and one received HTTP 409. A local-only audit trigger delay increased overlap. Three post-gateway pgTAP assertions confirmed one public programme row, one review decision and one publication audit event.

The transaction's revision row lock therefore passed this specific concurrent duplicate-publication test. A concurrent revocation of administrator or feature membership, broader idempotency-key semantics, and other state transitions remain untested. No production SQL or deployment was performed.
