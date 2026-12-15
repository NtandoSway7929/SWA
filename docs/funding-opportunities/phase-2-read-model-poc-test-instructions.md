# Funding Directory Read-Model and Publisher POC — Test Instructions

**Status:** disposable proof-of-concept only.  
**Data:** synthetic records and identities only.  
**Production impact:** none; never run these files against a hosted project.

## Purpose

The isolated proof of concept has two sequential suites:

1. **Read-model boundary:** private editorial programme records are inaccessible to anonymous and ordinary authenticated roles; public read-model access is SELECT-only; RLS exposes only published rows.
2. **Controlled publisher boundary:** only the trusted service role can execute the narrowly scoped SECURITY INVOKER publication routine; an editor cannot publish directly; a submitter cannot approve their own revision; inactive publishers and non-pending revisions are rejected; only allowlisted public fields are copied; private notes/evidence/reviewer notes remain private; review and publication audit records are written.

## Files

### Read-model boundary
- `supabase/tests/funding-directory-poc-baseline.sql`: isolated schemas/tables, grants and synthetic records.
- `supabase/tests/funding-directory-poc.test.sql`: 18 pgTAP assertions.

### Controlled publisher boundary
- `supabase/tests/funding-directory-poc-publisher-baseline.sql`: isolated membership, programme, revision, review, audit and public read-model tables; synthetic identities; service-role-only publication routine.
- `supabase/tests/funding-directory-poc-publisher.test.sql`: 28 pgTAP assertions.

## Run locally

Use a fresh disposable local Supabase stack, never a linked production project:

1. Start a fresh local Supabase stack in a disposable work directory.
2. Obtain its local database connection string from `supabase status -o env`.
3. Apply `funding-directory-poc-baseline.sql`.
4. Run `funding-directory-poc.test.sql`.
5. Apply `funding-directory-poc-publisher-baseline.sql`.
6. Run `funding-directory-poc-publisher.test.sql`.
7. Confirm all assertions in both suites pass, then stop and discard the disposable stack.

The GitHub Actions workflow runs both suites sequentially in a newly created local stack. It also runs ten mocked Deno handler tests, a local Auth/PostgREST integration test using synthetic users, and an HTTP integration test through the local Supabase Edge Function gateway with JWT verification enabled. CI run #30 completed successfully, including stack cleanup.

Do not link this work directory to the hosted Swayphics project. The baseline fixtures commit synthetic objects inside the disposable database; each test suite rolls back its assertions. Discard the entire stack after testing.

## Important limits

- The publisher POC simulates trusted server calls by switching to the local `service_role` and supplying synthetic actor IDs. It tests database-side state and permission rules, **not** JWT validation or the Edge Function caller-authentication implementation.
- The POC does not establish that the production admin UI can assign funding roles safely.
- It does not validate Data API schema exposure settings, PostgREST behavior, production migration ordering, backups/restore, or legal/privacy approval.
- The public table uses an explicit fixed column allowlist. The POC does not prove that a production publisher will be secure until the server-side identity validation and membership lookup are implemented and independently tested.

## Safety

Never run these files against a hosted project. Never expose a service-role key to browser code. No production migration, hosted SQL, deployment, merge, or public launch is part of this test.

The publisher routine is SECURITY INVOKER and EXECUTE is revoked from PUBLIC, anon and authenticated. It is restricted to the service role in this disposable fixture. This does not remove the need for a separate security review before any production implementation.

## Completed POC validation

CI run #30 passed on commit `6309a2ab2778ae03c14acf874416a99bac24aace`. It completed the 18 read-model pgTAP assertions, 28 publisher pgTAP assertions, ten mocked handler tests, local Auth/PostgREST integration, real HTTP gateway integration with JWT verification enabled, and disposable stack cleanup.

## Next gate

The next work is production architecture review, not production SQL. Resolve the private membership storage and server-side publishing design against the actual deployed admin schema; verify Data API exposure, RLS and grants; obtain legal/privacy review; and prepare a separately reviewed migration and deployment plan. No production implementation is authorized by the POC test result.
