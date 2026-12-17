# Phase 2 — Editorial Lifecycle POC: Next-Step Specification

**Prepared:** 15 December 2026  
**Status:** scoped for isolated implementation; not production approval.

## 1. Why this is the next tranche

The current isolated POC has a verified private-membership authorization boundary and a working, independently reviewed publication transaction. CI run #89 passed the read model, private authorization, gateway, publisher and concurrency suites.

The publisher fixture currently exercises a narrow publication path. It does not yet implement the complete editorial lifecycle described in the controlled publisher workflow design. In particular, the POC does not provide complete server-side operations for draft creation/editing, submission, rejection, requesting changes, creation of a replacement revision, or withdrawal.

Do not describe the funding directory as having a complete editorial workflow until these transitions are implemented and tested.

## 2. Scope

Implement the following as a separate, disposable local POC tranche:

1. Editor creates a private draft against a programme.
2. Editor edits only a draft they are authorised to manage.
3. Editor submits a draft for review. Submission freezes the revision's public fields and evidence snapshot; the actor is derived from verified Supabase Auth.
4. Publisher rejects a pending revision with a required private reason.
5. Publisher requests changes to a pending revision with a required private reason. The reviewed revision remains immutable and preserved.
6. The authorised editor creates a new draft revision after a changes-requested decision. Do not reopen or overwrite the submitted revision.
7. Publisher withdraws a currently published programme through a separately audited transaction.
8. Public read model hides withdrawn programmes immediately after the withdrawal transaction commits.

The existing publish action remains separate and must continue to require a different active publisher from the submitting editor.

## 3. Canonical lifecycle

Use explicit state names and transitions:

- `draft -> pending_review` — editor submits an immutable revision.
- `pending_review -> published` — independent publisher approves and publishes atomically in the current POC model.
- `pending_review -> rejected` — publisher rejects; terminal for that revision.
- `pending_review -> changes_requested` — publisher requests corrections; terminal for that submitted revision.
- `changes_requested -> new draft revision` — editor creates a new revision number; the prior revision and review decision remain immutable.
- `published -> withdrawn` — publisher withdraws the public programme through an audited transaction.

The POC currently combines approval and publication in one transaction. Do not introduce an intermediate `approved` state unless a later design decision explicitly separates approval from publication and defines the resulting failure/retry semantics.

## 4. Required transaction boundaries

Each state-changing operation must be one database transaction. It must:

- use `SECURITY INVOKER`, a fixed empty `search_path`, and execute grants restricted to `service_role`;
- re-check the caller's active Swayphics administrator status and current feature permission inside the transaction;
- derive actor identity from the verified Auth user in the Edge Function, never from request JSON;
- lock the target revision/programme and the relevant administrator/membership rows;
- reject stale or invalid state transitions;
- preserve prior revisions, decisions, and audit history;
- append an audit event in the same transaction;
- expose no private notes, evidence snapshots, reviewer comments, or internal actor metadata through the public read model;
- fail closed and avoid returning raw database errors to clients.

For withdrawal, lock the programme/public row and ensure a concurrent publish/update cannot restore an outdated revision after withdrawal. Define and test the lock ordering before implementation to avoid deadlocks.

## 5. Data-model changes to test locally

Review the current fixture constraints before changing them. The existing revision status check allows `draft`, `pending_review`, `published`, and `rejected`; add `changes_requested` only in the disposable fixture for this POC.

The review decision constraint currently permits only `approved` and `rejected`; extend the disposable fixture to include `changes_requested`. Reviewer decisions must require a non-empty private note for rejection and changes requested.

Add append-only audit action values for:
- `draft_created`
- `draft_updated`
- `submitted`
- `rejected`
- `changes_requested`
- `revision_created`
- `withdrawn`

Do not make audit records editable by browser roles. Any fixture helper used to seed or revoke test membership must remain test-only and unavailable in production code.

## 6. Minimum acceptance tests

### Draft and submission
- Active editor can create a draft.
- Non-editor, inactive administrator, and unauthenticated caller are denied.
- Editor cannot edit another editor's draft unless an explicit reassignment policy is designed.
- Draft cannot be publicly read.
- Only a draft can be submitted.
- Submission records verified actor, timestamp, and immutable revision snapshot.
- Submitted revision cannot be edited.

### Review
- Publisher can reject a pending revision submitted by another editor.
- Publisher can request changes on a pending revision submitted by another editor.
- Self-review is denied even if the actor has both memberships.
- Missing/inactive administrator or publisher membership is denied.
- Draft, rejected, changes-requested, published, and withdrawn revisions cannot be reviewed again.
- Rejection/changes-requested without a reason is denied.
- Each decision is recorded exactly once and is append-only.

### New revision
- A changes-requested revision remains preserved.
- An authorised editor can create a new draft revision with the next revision number.
- The new draft is a separate record and does not mutate the old revision.
- Duplicate or concurrent revision-number allocation cannot create two revisions with the same number.

### Withdrawal
- Active publisher can withdraw a published programme.
- Editor without publisher permission cannot withdraw.
- Submitter cannot bypass publisher review by withdrawing or publishing directly.
- Withdrawal updates public visibility atomically and creates exactly one audit event.
- Repeated withdrawal is rejected without duplicate audit events.
- Anonymous and ordinary authenticated clients no longer see the withdrawn programme after commit.
- Historical revisions, review decisions, source evidence, and audit records remain preserved.

### Regression and race conditions
- Full 237-test CI suite passes (run #124).
- Concurrent submit/withdraw and publish/withdraw scenarios do not produce stale public state.
- Revocation committed before the protected transaction is observed and denied; revocation racing after row locks waits until the operation commits.
- Duplicate requests do not duplicate revisions, decisions, public records, or audit events.
- Public-field allowlist remains explicit and private data remains absent.

## 7. Implementation sequence

1. Extend only the synthetic fixture constraints and private audit model.
2. Implement private transaction routines for review decision, new revision creation, and withdrawal.
3. Add narrow public service-role-only wrappers.
4. Extend the Edge Function with fixed actions and strict request validation.
5. Add handler unit tests for identity derivation, payload validation, status mapping, and fail-closed behavior.
6. Add local Auth/PostgREST and real gateway integration tests.
7. Add pgTAP state-transition and privilege assertions.
8. Add two-session concurrency tests for revision allocation and withdrawal/publication interaction.
9. Run the full isolated workflow and inspect logs, including the pgTAP assertion output.
10. Update the test instructions and workflow plan only after CI passes.

## 8. Non-goals and release gates

This tranche does not include production schema migrations, hosted SQL, live Edge Function deployment, frontend/admin UI integration, supplier network, applicant intake, or public launch.

Before any production implementation, separately inspect the live administrator schema and lifecycle, complete independent security review, complete legal/privacy review, verify source and programme facts, and obtain explicit release authorization. No production action is authorised by this specification.


## 9. Implementation checkpoint — CI run #106

The first two editorial-lifecycle slices have been implemented in the disposable local POC:

**Completed and verified**
- Active editors can create private drafts.
- Only the submitting editor can edit an existing draft.
- Submission records the timestamp, transitions to `pending_review`, appends an audit event, and prevents later content edits to that revision.
- A different active publisher can reject a pending revision or request changes, with a mandatory private reason.
- The review transaction rechecks the active administrator and feature memberships for both editor and reviewer while locking their membership rows.
- Self-review is denied. Review decisions and audit records are append-only, and review notes do not enter the public read model.
- The approval/publication action remains separate and retains its explicit public-field allowlist.

GitHub Actions [run #106](https://github.com/NtandoSway7929/SWA/actions/runs/49575409122) passed all **178 tests/assertions**, including the real local Supabase Auth and JWT-verified Edge Function gateway tests. The disposable local Supabase stack was stopped and discarded.

**Remaining implementation**
1. Create a new draft revision after a `changes_requested` decision. Preserve the reviewed revision and its decision; allocate the next revision number under a programme-row lock. The default POC rule should allow the original submitting editor to create the replacement revision, with reassignment treated as a separate policy decision.
2. Implement publisher withdrawal of a published programme with an atomic public read-model removal and an immutable audit event.
3. Add two-session tests for revision-allocation races and publish/review/withdraw interactions, alongside repeated-request and access-revocation coverage.
4. Re-run the full isolated workflow and update this specification only after all new assertions pass.

No production migration, hosted SQL, live Edge Function deployment, frontend integration, merge, or public launch is authorised by this checkpoint. Legal/privacy review, source verification and explicit release approval remain outstanding.


## 10. Follow-up revision and withdrawal checkpoint — CI run #124

The full disposable editorial lifecycle is now implemented and verified:

**Follow-up revisions**
- Only the original submitting editor can create a follow-up for a revision in `changes_requested` state.
- A unique self-reference links the new draft to its reviewed parent, preventing more than one follow-up for the same parent.
- The previous revision, review decision and reviewer reason remain immutable and preserved.
- The new draft clones the previous content and private editorial context into a separate private revision.
- The programme row is locked before revision-number allocation. A real local-gateway test creates two follow-up revisions concurrently for different parents in the same programme and confirms distinct sequential revision numbers.

**Withdrawal**
- Only an active publisher can withdraw a currently published programme.
- A private reason is mandatory and length-limited.
- Programme and revision locks serialize withdrawal against publication using the same lock order.
- The public read-model row is deleted, the historical revision is marked withdrawn, withdrawal actor/time/reason are recorded, and one audit event is appended in the same transaction.
- Repeated withdrawal is rejected. The original approval decision and private revision snapshot remain preserved.
- Anonymous/public reads no longer return the withdrawn record.

**Validation result**

GitHub Actions [run #124](https://github.com/NtandoSway7929/SWA/actions/runs/50054451138) passed **237 tests/assertions** on commit `5bda9a8558b128946780d399aa4e7f98a99873e1`:
- 34 Edge Function handler unit tests.
- 200 pgTAP assertions across the read model, private membership, publisher workflow, draft lifecycle, review lifecycle, follow-up/withdrawal and publication-concurrency suites.
- 3 local Auth, Data API and real JWT-verified Edge Function gateway integration tests.

The end-to-end gateway test covers concurrent follow-up revision allocation, a publish-versus-withdrawal race, a dedicated publish-then-withdraw sequence, repeated withdrawal rejection, concurrent duplicate publication and publisher revocation. The CI run completed all steps and discarded its disposable local Supabase stack.

**Remaining work is outside this local editorial lifecycle tranche.** Before any production implementation, inspect the live administrator schema and lifecycle, design a reviewed production migration and exposure boundary, complete independent security and legal/privacy reviews (including POPIA section 72 assessment as applicable), validate official funder source data and obtain explicit release authorization. The isolated POC does not authorise hosted SQL, production migrations, live Edge Function deployment, frontend integration, merge or public launch.
