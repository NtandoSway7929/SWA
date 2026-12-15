# Phase 2 — Trusted Server Identity Validation Contract

**Version:** 1.0  
**Status:** implementation contract for an isolated proof of concept; not production code.  
**Scope:** funding-directory draft submission and revision publication endpoints only.

## 1. Security objective

The browser must never decide who the actor is, whether that actor is an administrator, or whether that actor may edit or publish. The trusted server derives the actor from a verified Supabase access token, checks current authorisation, and only then performs a narrowly scoped database operation.

This contract does not authorise changes to the existing Swayphics admin system.

## 2. Request contract

The Edge Function accepts:
- the caller's Supabase access token in the standard Authorization bearer header;
- a narrowly defined action and the minimum required programme/revision fields;
- an idempotency key for state-changing requests where retry safety is required.

It must ignore or reject client-supplied fields such as:
- actor/user ID;
- administrator status;
- editor/publisher permission;
- approval identity;
- publication status;
- review timestamp;
- audit actor or audit timestamp.

The actor identity is never accepted from the request body.

## 3. Authentication sequence

For every request:

1. Require HTTPS and a valid bearer token.
2. Validate the token against the configured Supabase Auth service using the supported Auth server-side API (for example, resolve the token with `auth.getUser(token)`). Do not trust decoded JWT claims without signature and validity verification.
3. Reject missing, invalid, expired, or unverifiable tokens with a generic unauthenticated response.
4. Derive the immutable actor UUID from the verified Auth user response.
5. Do not log access tokens, refresh tokens, raw authorization headers, or sensitive request bodies.

The Edge Function must not accept a caller-provided actor UUID as a substitute for token validation.

## 4. Current authorisation sequence

After authentication, perform current server-side checks for every state-changing request:

1. Confirm the actor has an active entry in the existing Swayphics administrator registry, using the actual verified schema and current active-status semantics. Do not assume a role string or column name without inspecting the repository migration and hosted schema.
2. Confirm the actor has an active funding-directory-specific permission in the private funding membership registry.
3. For draft creation/edit/submission, require the feature-specific `editor` permission.
4. For approval/rejection/withdrawal, require the feature-specific `publisher` permission.
5. For approval, independently confirm the revision submitter differs from the verified actor.
6. Check revision state and permission again inside the database transaction to avoid relying only on a preflight check.
7. Fail closed if the administrator registry, membership record, Auth service, or permission query is unavailable or ambiguous.

Do not rely on a role claim embedded in an old JWT to establish current funding permission. Query current membership for every mutation so role revocation takes effect without waiting for token expiry.

## 5. Privilege separation

- The Supabase service-role credential exists only in the Edge Function's server-side secret store.
- No service-role credential is returned to the client, embedded in static assets, written to logs, or exposed in error messages.
- The database publication routine is SECURITY INVOKER, has a fixed empty search_path, and has EXECUTE revoked from PUBLIC, anon, and authenticated. The trusted service role is the only intended executor.
- The Edge Function calls the routine only after authentication and authorisation.
- The routine independently checks current feature membership, pending revision state, and submitter/reviewer separation.
- The Edge Function does not grant direct browser access to private funding tables.

A service-role database connection bypasses ordinary RLS protections. Therefore, the server function must use fixed queries and explicit field allowlists; it must not expose a generic SQL, table, or column proxy.

## 6. Error handling

Use consistent, non-revealing response classes:

| Condition | Response class |
|---|---|
| Missing/invalid/expired token | 401 unauthenticated |
| Authenticated user lacks active Swayphics admin status | 403 forbidden |
| Active admin lacks funding editor/publisher permission | 403 forbidden |
| Revision absent or unavailable to actor | generic 404/409 according to endpoint semantics |
| Invalid revision state or self-approval | 409 conflict |
| Validation failure | 400/422 with field-level safe messages |
| Auth/database dependency unavailable | 503; fail closed |
| Unexpected server failure | generic 500 with correlation ID |

Do not reveal private revision notes, source evidence, internal membership records, or whether a sensitive record exists to an unauthorised caller.

## 7. Audit requirements

For each accepted mutation, record:
- verified actor UUID;
- action;
- target programme/revision ID;
- outcome;
- server-generated timestamp;
- request correlation/idempotency identifier.

Audit rows are server-authored and not client-editable. Do not include bearer tokens, secrets, full private evidence payloads, or unnecessary personal information.

Failed authorisation attempts may be logged as security events, but logs must be rate-limited and must not disclose private data.

## 8. Required isolated endpoint tests

Use synthetic Auth users and a disposable local Supabase stack. Do not use real user credentials.

### Authentication
1. Missing Authorization header is rejected.
2. Malformed bearer token is rejected.
3. Invalid signature/unknown token is rejected.
4. Expired token is rejected.
5. A valid token resolves to the correct Auth user UUID.
6. A request body containing another actor UUID cannot change the derived actor.

### Existing administrator check
7. A valid Auth user with no active Swayphics admin entry is denied.
8. An inactive administrator is denied.
9. A currently active administrator can proceed only if feature permission is also present.
10. Admin lookup errors fail closed.

### Feature permission
11. Editor can submit a draft but cannot approve/publish.
12. Publisher can review a different editor's pending revision.
13. User with no feature membership is denied.
14. Inactive feature membership is denied immediately.
15. Revoking feature membership blocks the next request even when the Auth token remains valid.

### Approval integrity
16. Submitter cannot approve own revision, including when the same person holds both editor and publisher permissions.
17. Publisher cannot approve draft, rejected, or already-published revision.
18. Duplicate request/idempotency retry does not create duplicate decisions or audit events.
19. Browser-supplied reviewer ID, status, or timestamp is ignored/rejected.
20. The database routine independently rejects invalid actor/revision combinations.

### Secret and data boundaries
21. Service-role key is absent from browser bundles and client-visible responses.
22. Private notes and source evidence are never included in public response payloads.
23. Errors and logs do not contain tokens or private editorial data.
24. Ordinary anon/authenticated clients cannot call the private publication routine or access private tables.

## 9. Test harness design

Use the Supabase local Auth service to create synthetic users and obtain test access tokens. Invoke the Edge Function locally with those tokens. Keep the service-role key in the local function environment only. Verify the actor UUID inside server-side logs/test assertions, but never print tokens.

The endpoint tests must exercise the HTTP boundary, not just call the database routine as `service_role`. Keep the SQL pgTAP suite as a separate database-level control. Both layers are required.

## 10. Release gates

Before production implementation:
- inspect and document the exact current `admin_users` schema and active-status semantics;
- implement only in an isolated feature branch and local stack;
- run the full SQL suites and Edge Function HTTP tests;
- review service-role handling and all error/log paths;
- confirm current feature permission checks cannot be bypassed by stale claims or caller-supplied IDs;
- conduct an independent security review and Supabase advisor review;
- complete POPIA/legal review and source-verification requirements.

No production migration, hosted SQL, live Edge Function deployment, frontend integration, merge, or public launch is authorised by this contract.
