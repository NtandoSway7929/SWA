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

The Phase 1 contracts define:
- A user namespace keyed by the validated Supabase Auth user ID. The same account can be recognised across surfaces after the user has authenticated on each origin.
- Guest state scoped to one surface and a server-generated SHA-256 session hash.
- A default-deny policy in `innerme-memory-governance.mjs` requiring a server-read, user-bound, purpose-specific, versioned, unrevoked and unexpired consent record, approved retention, an expiry-cleanup mechanism, user deletion and revocation controls.

**Persistent memory is not released.** The code-level release switch is hard-disabled. Even a valid-looking consent record cannot enable persistence while the storage release gate is false. A boolean, request-body flag, profile value, or cookie-analytics decision is never sufficient.

The dedicated memory-governance helper has an internal policy version (`2026-12-v1`), but that string is not evidence that a user has accepted a published notice. There is no released consent notice or production memory-consent record, and the `INNERME_MEMORY_PERSISTENCE_RELEASED` switch remains hard-disabled. A version string or client-provided field cannot satisfy this gate.

### Verified database boundary (17 December 2026)

Read-only schema and policy inspection was performed against the active production project (`sqifhribgsqfaxgtobsa`) and the active InnerMe Test project (`ofqofhnlzbouclvvrmzd`).

- Production `insights_profiles` stores only a user's display name and timestamps. Its profile is publicly readable; authenticated users can create/update their own profile. It is not a private memory or consent record.
- Production `admin_user_preferences` stores the admin greeting name and is protected by own-user RLS policies. It is tied to `admin_users` and is not a general member preference store.
- Production `innerme_preferences` is an administrator-managed workspace preference table, not a per-user consent ledger.
- Production `swayphics_cookie_consent_events` records analytics-cookie decisions without a user identity column. Those decisions do not authorise InnerMe conversation retention.
- Production `innerme_feedback` is governed by an administrator-only policy and is a feedback workflow, not a personal memory store.
- InnerMe Test also has an administrator-only `innerme_preferences` table, with no user-owned memory records.

No per-user InnerMe memory table, dedicated memory-consent ledger, user memory export/deletion operation, or scheduled memory-expiry cleanup was found in either inspected schema. The existing tables must not be repurposed for memory.

### Consent and storage release requirements

The branch now implements the database and gateway controls below. They remain release-gated and are not deployed to a live Edge Function. Persistent memory cannot be enabled until the approved notice, retention period, deployment evidence and management release decision are in place:

1. A dedicated consent record bound to `auth.users.id`, storing purpose, policy version, grant timestamp, revocation timestamp, and a server-set expiry timestamp.
2. A separate memory-entry store with a strict owner relationship, explicit structured fields, content-size limits, and no raw conversation transcript persistence.
3. RLS and grants that prevent anon or ordinary authenticated clients from reading/writing the private memory store directly. Server-side operations must still validate the Supabase user and bind every read/write/delete to that user.
4. Consent revocation that blocks new writes immediately and makes existing memories inaccessible/deleted according to the approved deletion policy.
5. User-visible access, export and deletion workflows, plus a verified retention-cleanup mechanism.
6. Tests for cross-user access, revoked consent, expired consent, account deletion, expiry cleanup, and non-interference with ordinary chat.

The dedicated memory schema and gateway implementation now exist in this PR; the original three migrations are applied to Swayphics InnerMe Test, while the fourth allowlist migration has passed in disposable CI only. The Edge Function changes have not been deployed, and persistent memory remains hard-disabled. Guest memory remains session-only. Provider telemetry continues to exclude prompts and completions.

## Authentication across subdomains

The main website and Insights use the same Supabase project, which provides a common user identity system. Browser storage is origin-scoped, however, so a session stored on `swayphics.co.za` is not automatically available to `insights.swayphics.co.za`. Users must authenticate on each surface until a deliberate cross-surface sign-in flow is implemented and tested. Do not copy access or refresh tokens between origins.

## Model routing and provider boundary

The current gateway retains its existing provider-routing policy, quota guard, prompt-size limits, telemetry, retrieval and streaming implementation. Phase 1 does not activate the separate Cloudflare proof of concept, perform live inference for that provider, or change production provider routing.

## Explicitly out of scope

- Frontend integrations in the Insights and Booking repositories (Phase 2).
- Article summarisation, article Q&A, and action-plan generation (Phase 3).
- Funding matching against the FBO catalogue (Phase 4).
- Persistent conversation or user-memory activation for real members.
- Production database migrations or production Edge Function deployment. The test/disposable memory schema is implemented and validated separately; no production schema change is included or authorised.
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
\n
## Memory lifecycle governance — current gate

The Phase 1 memory work now has a code-level governance contract, but **persistent memory remains disabled**.

Enablement requires every item below to be proven by server-side state or deployed controls:
- The authenticated user has actively opted in to the current notice version.
- Management has approved a retention period between 1 and 365 days.
- An automated expiry-cleanup mechanism is deployed and verified.
- The user can revoke consent and delete all stored entries.
- Revocation and deletion execute atomically; content-free evidence records only the revocation event and timestamp.

Memory writes are deliberately constrained to explicit user-confirmed structured fields. Full transcripts, prompts, model completions, credentials, contact details, and sensitive personal information are not accepted by the governance helper. The content filter is a reduction control, not a complete data-loss-prevention guarantee.

### Existing schema boundary

The InnerMe Test project contains `public.innerme_preferences`, but that table is an administrator-only workspace preference store (its current read policy checks `is_swayphics_admin()`). It is not a per-user consent or memory table and must not be repurposed.

Historical baseline: before the Phase 1 memory migrations were applied, the inspected InnerMe Test project had no per-user memory table, consent ledger, deletion RPC or scheduled expiry cleanup. The branch now adds those database objects, and the original three migrations have been applied to InnerMe Test. The fourth allowlist migration has passed in the disposable database workflow but has not been applied to hosted InnerMe Test. The gateway implementation calls the service-only RPCs in source and is covered by unit and disposable-database tests, but the updated Edge Function has not been deployed. Accordingly, no live member-memory workflow or production persistence is claimed.

### Security inventory note

The Supabase security scan flagged `innerme_private.phase30_test_results` in InnerMe Test and `innerme_private.yoco_test_payment_cleanup_audit` in production as tables with RLS disabled. Metadata checks found no `anon` schema access or `anon`/`authenticated` SELECT or INSERT table grants on either table at inspection time. The scan warning is therefore a control-hygiene issue, but the observed grants do not support a claim that these tables were directly readable through the Data API. Review their intended access model before adding RLS policies; do not enable RLS without the required service-role or test-harness policy.


## Database-backed memory lifecycle (17 December 2026)

A forward-only migration, `20261217202131_innerme_memory_consent_storage_lifecycle.sql`, is now included in this branch and has been applied to **Swayphics InnerMe Test only** for schema validation.

The migration creates a dedicated, non-exposed `innerme_memory_private` schema containing:
- A management-controlled release-policy row. It starts `approved=false`, with `notice_version=NULL` and `retention_days=NULL`.
- Per-user, purpose-specific consent history linked to `auth.users` with cascading account deletion, explicit grant/revoke/expiry states and server-set expiry timestamps.
- A separate structured memory-entry table with per-user field allowlists, constrained values, a 40-entry limit, and cascading deletion.
- Service-role-only public RPCs for consent state, grant, upsert, read/export and atomic revoke-and-delete. Direct table privileges are revoked from anon, authenticated and service_role; RLS is enabled on all three tables.
- A private expiry function scheduled through `pg_cron` every 15 minutes. It marks expired consent rows and deletes expired or consent-invalid entries.

**The storage release remains disabled.** There is no published user notice version or management-approved retention duration. The database cannot grant consent or store an entry until a reviewed policy row is approved. The Deno release switch also remains false. No production database or production Edge Function was changed, and no user memory rows were created.

Read-only verification on InnerMe Test confirmed all three tables have RLS, no API role has direct table access, only service_role can execute the gateway RPCs, the RPCs pin `search_path`, and the expiry job is scheduled. A rolled-back service-role test exercised grant, structured write, read isolation, PII rejection, revoke/delete and post-revocation write denial. Repeatable disposable-database coverage is added in `.github/workflows/validate-innerme-memory-db.yml`.

The member-facing consent and memory-management interface is now implemented on this feature branch. Remaining release work includes finalising and approving the published notice and retention duration, deploying the approved Edge Function/database changes through the release process, and completing the security/CI review. The storage layer is not yet wired into a live user-facing workflow.


### Member memory gateway boundary

The existing `swayphics-ai` Edge Function now recognises five member memory actions: state, grant consent, save a structured item, read/export entries, and revoke-and-delete. They run only after Supabase Auth `getUser(token)` succeeds, use the server-derived user ID, require a `memory_management` context on Website, Insights or Booking, and use a server-only service-role client. They execute before the administrator-only workspace guard, so ordinary signed-in members do not need admin access for their own memory settings.

Memory-management actions do not call Gemini. State can be read while persistence is disabled; grant/save/read are locked until the database release policy, current notice, expiry cleanup and code release switch all permit them. Revocation/deletion remains available as a safety control and requires explicit confirmation. The user ID, source surface and role are not accepted from client payload fields.

These actions are source-level and test-backed on the feature branch. They have not been deployed to the test or production Edge Function. The member page is wired to the state action; consent grant and save controls are intentionally not exposed in the UI, and read/export/revoke/delete depend on a backend-reported enabled memory state. No live member-memory workflow is claimed.

The follow-up concurrency migration serializes member writes with consent grant/revocation using a per-user transaction advisory lock, locks the active consent row during writes, and gates the state entry count on the currently approved policy and matching active consent. The disposable database test checks those function contracts as well as the access and expiry controls.


### Member-facing Memory & Privacy interface (17 December 2026)

A dedicated member Memory & Privacy status/management page is implemented at `/innerme/memory/` on the Phase 1 feature branch.

- The page reuses the existing Swayphics Supabase Auth project and supports the current email magic-link, Google and Facebook sign-in options.
- It calls the existing `swayphics-ai` Edge Function with the versioned `website / memory_management` context. It does not send a user ID, role, consent state or tenant identifier; the gateway derives the account owner from the validated bearer token.
- It displays the server-reported memory mode and consent state. While the release gate is false, it clearly reports session-only operation, does not offer an actionable consent grant, and does not request memory entries.
- It does not yet collect new consent or save new memory entries. Those UI actions are deliberately withheld because there is no approved, published notice version or retention policy. The backend grant/save actions remain release-gated and source-level.
- If the server later reports persistent memory as enabled, the page can list structured entries and export the current account's entries as JSON.
- The revoke-and-delete control requires a browser confirmation and also sends the explicit-confirmation flag expected by the gateway. It is enabled only where consent or saved items are reported.
- User-provided and server-returned strings are rendered with DOM text nodes. The page is excluded from search indexing and includes links to the Swayphics privacy and terms pages.
- The page includes a keyboard-visible skip link, a focusable main-content target, a named memory-settings region, live loading/status announcements and explicit busy-state updates. The Node regression suite checks these accessibility contracts and computes WCAG AA contrast for ten normal-text/control colour pairs; all ten passed. This is source/automated contract verification, not a substitute for manual browser, keyboard-only and screen-reader testing.
- The page is kept off public homepage navigation until InnerMe is approved for launch. The shared request builder accepts only the Website, Insights and Booking member surfaces so it can be reused as those surfaces are integrated.

The page is source-level only on this branch. The memory Edge Function changes have not been deployed to any live project. The page reads the server-side state, displays the locked/session-only mode, and is structured to display/export entries or revoke/delete them when enabled. It does not yet offer a consent-grant or save-entry UI; those actions remain withheld until the Information Officer and management approve the notice and retention policy. Persistent memory remains disabled, and no new consent or memory entries are collected.


### Member consent response minimisation

The member-facing memory status gateway now returns a purpose-limited consent summary only: purpose, notice version, status, grant time, expiry time and revocation time. It does not echo the database consent-row ID, authenticated owner UUID or internal policy version. The backend retains the full server-read row for owner, purpose, consent and expiry checks. Regression tests assert that these internal identifiers are absent from the member response. The status response also exposes only the enabled/session-only mode, not internal release-gate reason codes.

### Privacy governance preparation (17 December 2026)

An internal draft, `docs/innerme-memory-privacy-governance-review.md`, now records the proposed data flow, preliminary privacy impact/risk assessment, data-minimisation concerns, draft member notice and release checklist. It is explicitly marked **not approved and not for publication**.

Related governance work remains in separate open draft PRs: [PR #493](https://github.com/NtandoSway7929/SWA/pull/493) develops POPIA incident-response and governance registers, while [PR #491](https://github.com/NtandoSway7929/SWA/pull/491) develops backup verification and recovery tooling. Neither is merged or production evidence; PR #491 expressly records that no production dump/restore has been run. The InnerMe privacy review treats them as dependencies, not completed controls.\n\nThe draft identifies release facts that cannot be guessed: the responsible party's registered name/address, registered Information Officer, approved retention period, Supabase operator/sub-processor terms, backup and support locations, cross-border transfer basis, and initial child/third-party data scope. Supabase project metadata now confirms both Swayphics Web and InnerMe Test primary project regions are `eu-west-1` (West EU/Ireland). Supabase Edge Functions execute near the caller by default unless explicitly region-pinned; the member-memory page now sends `x-region: eu-west-1` and the gateway CORS policy permits it. This routing is source-level only; actual execution still needs to be verified from `x-sb-edge-region` in an approved test deployment. The linked Supabase DPA (Version 1, 1 August 2026) describes Supabase as processor and its customer as controller/business, permits processing at subprocessor facilities subject to its terms, and incorporates an updateable subprocessor list. The latest linked list available during review is dated 1 June 2026. The Swayphics Supabase organisation is on the Free tier, while Supabase's current backup documentation recommends manual/off-site exports for Free projects; Schedule 1 of the DPA separately describes daily backups by default. This conflict and the actual project backup inventory must be resolved before any retention/deletion claims are published. The DPA's EU SCC provisions are conditional and are not being treated as proof of a POPIA section 72 transfer basis. The draft also records the code-level change replacing free-text business-context values with finite options enforced in the Edge Function validator and proposed database migration. Product validation of the option taxonomy remains outstanding; selected values may still be personal information when linked to an identifiable account.

This is preparation work only. It is not a completed or approved PIIA, does not set a database notice version or retention duration, and does not authorise persistent-memory deployment. The public Swayphics Privacy Policy remains unchanged while the feature is unreleased.


### Business-context memory minimisation (17 December 2026)

The Phase 1 branch now restricts `business_industry`, `business_goal` and `primary_market` to finite values rather than arbitrary user-entered text. The same value sets are enforced in `innerme-memory-governance.mjs` and in the new `20261217213000_innerme_memory_context_allowlists.sql` migration through the RPC and a table CHECK constraint. The disposable Supabase memory workflow now copies and applies this fourth migration.

The member settings page resolves the internal choice codes to readable labels. The member-memory request explicitly sends `x-region: eu-west-1`; the gateway CORS allow-list accepts it. Actual runtime region verification is still required after test deployment. The option taxonomy still requires product review. Finite values reduce arbitrary text collection but do not establish anonymity or remove the values from POPIA where they relate to an identifiable member. The fourth migration and its allowlist rejection tests passed in the disposable Supabase database workflow on code head `272ae595bc13e7eac677e34747a6e5c87b5adbc6`. The hosted InnerMe Test migration history still contains only the original three memory migrations; the fourth has not been applied to the hosted test project or production. Read-only production migration history contains no InnerMe memory migrations.


### Latest verification snapshot (17 December 2026)

All eight GitHub Actions workflows passed on exact code head `5b11cb860b0b9520680a24ca002e205e642a882d`: InnerMe Edge Function (`50167091774`), Swayphics site (`50167091817`), disposable memory database lifecycle (`50167091837`), authenticated runtime smoke (`50167091761`), Memory & Privacy Chromium smoke (`50167091788`), Paystack (`50167091796`), Yoco (`50167092559`) and email/push (`50167091800`). The database job applied all four migrations in its isolated Supabase instance and passed lifecycle/access-boundary/expiry tests.

The Chromium workflow served the feature branch locally, blocked external requests, and used a mocked Supabase client only. Its six scenarios passed: locked state with no entry read; regional request header and disabled actions; keyboard skip-link navigation; mobile/desktop no-overflow; loading announcements and `aria-busy`; signed-out and sign-out-error states; cancelled deletion leaving memory untouched; and enabled-state read/export plus confirmed revoke/delete and post-delete refresh. Screenshots were uploaded as artifact `innerme-memory-browser-50167091788-1`.

On latest browser-tested head `4da3f4cd9671b4f82bfa664aacce98312aa7d5b0`, the Chromium workflow (`50169128895`) passed after the consent response minimisation and documentation updates. It uses a mocked Supabase client and validates the browser UI only; it does not call the Edge Function. The earlier Chromium run (`50167846583`) also validated the blue main-landmark focus colour (`rgb(0, 95, 204)`) and accessible name of the signed-in memory-settings section. On executable code snapshot `40cae77016cb1e263746df311bbf12e82a7c91ff`, the InnerMe Edge Function workflow (`50168965911`) passed, including the new consent-response minimisation service test, the memory-page Node contract suite and Edge Function type-check. Authenticated runtime smoke (`50168965829`) and email/push QA (`50168965847`) also passed. The disposable memory database workflow (`50168965896`) and site validation (`50168966000`) were still in progress; Paystack and Yoco were queued at the time of this update. The current PR tip `4da3f4cd...` adds documentation only after the executable code snapshot.

The automated browser test is not a manual screen-reader audit. Manual assistive-technology review remains outstanding. Neither the page nor the updated Edge Function is deployed; runtime-region verification and release approvals remain separate requirements.
