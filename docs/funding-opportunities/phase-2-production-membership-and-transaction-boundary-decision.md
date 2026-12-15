# Phase 2 — Production Membership and Transaction Boundary Decision

**Version:** 1.0  
**Prepared:** 15 December 2026  
**Status:** architecture decision for review; not production implementation or authorization.

## 1. Decision required

The isolated proof of concept used a disposable membership mirror in the `public` schema because the local PostgREST test harness needed to query it. That arrangement is test scaffolding only. It must not be copied into production.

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

Before production implementation, inspect the exact current definition and active-status semantics of `public.admin_users` and the existing helper from the authoritative migration history and hosted schema. Do not infer a column name or active-state rule from the POC fixture.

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

The disposable POC has passed these suites in GitHub Actions run #30:

- identity HTTP-handler tests: 10/10;
- read-model RLS tests: 18/18;
- local Auth/PostgREST identity integration: 1/1;
- Edge Function gateway integration with JWT verification enabled: 1/1;
- controlled publisher workflow pgTAP tests: 28/28.

These results validate the test fixtures and the POC path only. They do not validate a production membership schema, the exact production administrator semantics, production secrets configuration, hosted database grants, POPIA compliance, or the full production endpoint set.

## 8. Required next verification

Before implementing production-shaped code:

1. Inspect current Supabase documentation/changelog for private schema RPC, Data API exposure, Edge Function Auth validation, and service-role behavior.
2. Inspect exact existing admin registry migrations and current hosted schema without changing it.
3. Build a disposable local test that proves the selected private-membership lookup path works with browser roles denied and service-role execution only.
4. Test revocation between preflight and transaction, stale access tokens, inactive admin status, duplicate idempotency requests, and concurrent approval attempts.
5. Add tests for every mutation operation, including withdrawal and changes-requested paths.
6. Run database and Edge Function security reviews, Supabase advisors, and the full existing Insights regression suite.
7. Complete legal/privacy review and funder source-verification procedures.

## 9. Explicit exclusions

This decision does not authorize a production migration, hosted SQL, changes to the live Supabase project, production Edge Function deployment, frontend integration, modification of existing admin/community workflows, merge, or public launch.
