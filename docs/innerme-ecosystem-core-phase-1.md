# InnerMe ecosystem core — Phase 1

**Status:** Foundation implementation in review.  
**Primary gateway:** Supabase Edge Function `swayphics-ai`.  
**Scope:** Shared ecosystem request context, server-derived identity, permission boundaries, and memory policy.

## Objective

InnerMe is one intelligence service used by multiple Swayphics experiences. Each surface provides a small, versioned context envelope; the backend remains responsible for identity, permissions, model routing, knowledge retrieval, and any future memory access.

Phase 1 does not create a second AI gateway. The existing `swayphics-ai` Edge Function remains the single inference and orchestration entry point.

## Ecosystem surfaces

| Surface | Canonical origin | Current role |
| --- | --- | --- |
| Main website | `https://swayphics.co.za` and `https://www.swayphics.co.za` | Public guidance and service discovery |
| Insights | `https://insights.swayphics.co.za` | Editorial and practical resources; FBO opportunity catalogue |
| Booking | Main website origin | Appointment assistance |
| Admin | Main website origin | Private, administrator-authorised operations |

The versioned context contract recognises all four surfaces. This does not mean every frontend integration or task is live yet. Insights, Booking and the other future integrations remain follow-on work.

## Context contract

Frontend callers may send only:

- `surface`: `website`, `insights`, `booking`, or `admin`.
- `task`: an allowlisted task such as `general_chat`, `article_summary`, `article_question`, `funding_discovery`, `service_guidance`, `booking_assistance`, or `admin_assistance`.
- `page.type` and a root-relative `page.path`.
- An optional resource descriptor containing an allowlisted resource type and stable identifier.

The backend rejects invalid surface/task combinations and surface/origin mismatches. Query strings and fragments are removed from paths. Arbitrary URLs, article bodies, prompts, user IDs, roles, permissions, and tenant IDs are not accepted as context.

Specific rules:
- Article summary and article Q&A require an Insights article resource.
- Funding discovery requires an Insights FBO opportunity resource. The FBO section remains the primary catalogue for Phase 4; official provider sources may be used to verify current details, not to replace FBO as the catalogue.
- Admin assistance requires the admin surface.

Client context is an untrusted navigation hint. It is not evidence, content, identity, or authority.

## Identity and authorisation

Identity must be resolved on the server:

1. For signed-in users, validate the bearer token using Supabase Auth `getUser(token)`.
2. Resolve active Swayphics administrator status through the existing server-side `is_swayphics_admin()` RPC.
3. Pass only the resulting authenticated user ID and database-confirmed admin result to the principal resolver.
4. Never use client-supplied `role`, `isAdmin`, `permissions`, `user_metadata`, or tenant identifiers for authorisation.
5. Guests receive only a session-scoped principal from a SHA-256 hash generated on the server. Raw session tokens are not accepted as memory keys.

The existing private `swayphics-ai` route continues to require a valid Supabase user and an active Swayphics administrator for private workspace actions. The public chat route remains separate from private workspace access.

## Memory policy

The Phase 1 contract defines:
- A user memory namespace keyed by the validated Supabase Auth user ID, allowing the same account to be recognised across Swayphics surfaces after each surface has established its own authenticated session.
- Guest memory scoped to a surface and a server-hashed session identifier.
- A default-deny memory policy. Persistent user memory is policy-eligible only when consent is read from a trusted server-side preference record.

**Persistent memory is not enabled by this foundation change.** Before enabling storage, Swayphics must implement and test consent capture/revocation, access and deletion, retention limits, purpose limitation, and appropriate privacy notices. Guest memory remains session-only. No conversation content is added to provider telemetry.

## Authentication across subdomains

The main website and Insights use the same Supabase project, which provides a common user identity system. Browser storage is origin-scoped, however, so a session stored on `swayphics.co.za` is not automatically available to `insights.swayphics.co.za`. Users must authenticate on each surface until a deliberate cross-surface sign-in flow is implemented and tested. Do not copy access or refresh tokens between origins.

## Model routing and provider boundary

The current gateway retains its existing provider-routing policy, quota guard, prompt-size limits, telemetry, retrieval and streaming implementation. Phase 1 does not activate the separate Cloudflare proof of concept, perform live inference for that provider, or change production provider routing.

## Explicitly out of scope

- Frontend integrations in the Insights and Booking repositories (Phase 2).
- Article summarisation, article Q&A, and action-plan generation (Phase 3).
- Funding matching against the FBO catalogue (Phase 4).
- Persistent conversation or user-memory storage.
- New production tables or migrations.
- Production Supabase deployment or Cloudflare deployment.

## Verification and release criteria

The new contract test suite verifies:
- Valid and invalid surface/task/resource combinations.
- Origin binding and safe relative-path handling.
- Ignoring client-supplied identity and permission fields.
- Server-derived member/admin/guest principals.
- Surface isolation for guest memory scopes.
- Persistent-memory default deny and consent gating.
- Prompt hints contain only allowlisted navigation metadata.

Passing unit tests validates the contract module, not a production deployment or end-to-end ecosystem integration. Phase 1 is complete only after the matching CI run passes and the backend integration is reviewed. Production deployment remains a separate, explicit release step.
