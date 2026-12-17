# Phase 2 — Controlled Publisher Workflow Design

**Version:** 1.0  
**Prepared:** 15 December 2026  
**Status:** design baseline plus isolated publisher-transaction and gateway publication POC; no production schema, application code, or hosted project changed.

## 1. Purpose

Define a controlled workflow for moving verified funding-programme information from private editorial records into the public read model. Publication must be revision-specific, independently approved, allowlist-based, and auditable.

Release 1 remains informational and read-only. Applicants use the funder's official application channel. No applicant personal information or uploaded funding documents are collected.

## 2. Existing authorization baseline

The repository's existing Swayphics administrator model is based on `public.admin_users` and `public.is_swayphics_admin()`.

The inspected `admin_users` table has a role constraint of `owner` and `team_member`. The helper identifies active administrators; it does not distinguish funding-directory editors from funding-directory publishers. The existing admin helper is SECURITY DEFINER and has broad application scope. It must not be repurposed as the sole funding publication authorization rule.

Consequences:

- An active general administrator is not automatically a funding-directory publisher.
- The feature must not change the existing `admin_users` role constraint, admin helper, dashboard authorization, or unrelated admin RLS.
- Funding-directory permissions must be separately assigned and revocable.
- A submitter must not approve their own revision, even if that person has both editor and publisher memberships.

## 3. Proposed workflow

1. **Draft:** An authorised editor creates or edits a private programme draft. Internal notes and source evidence remain private.
2. **Evidence completion:** The editor records the official source URLs, accessed dates, evidence for material public claims, and a verification status.
3. **Submit:** The editor submits a specific immutable revision. Submission captures the submitter identity and revision checksum/snapshot.
4. **Independent review:** A separately authorised publisher reviews the submitted revision, evidence, dates, eligibility, geography, amount, official links, and public wording.
5. **Decision:** The publisher approves or rejects that exact revision. Approval is forbidden when reviewer and submitter are the same user.
6. **Publish:** A trusted server-side operation copies only the approved public-field allowlist to the public read model in one database transaction and records the publication audit event.
7. **Update:** Any material change creates a new revision and repeats review. An approved revision is never edited in place.
8. **Withdraw:** Withdrawal is a separate audited action. It removes or marks the public record unavailable without erasing the historical revision or evidence.

A revision must never be published merely because a programme's parent record has an approved flag. Approval applies to one exact revision.

## 4. Permission model

Use a feature-specific membership mapping, logically equivalent to:

| Permission | Capabilities |
|---|---|
| `editor` | Create and update drafts; attach source evidence; submit revisions; view own submission status |
| `publisher` | Review submitted revisions; approve/reject revisions submitted by another person; request corrections; withdraw a published programme |
| `reader` | Read the public directory only |
| `service_role` | Execute the trusted server-side publication transaction; never exposed to browser code |

Membership must be assigned by an existing authorised Swayphics owner through a protected administrative process. The feature-specific role does not replace or widen existing Swayphics administrator access.

The permission mapping and internal review records belong in a non-exposed private schema. Client roles must have no direct read/write access to these tables. The server must validate both (a) the user's current active Swayphics administrator membership and (b) the feature-specific permission before accepting a write or review action.

## 5. Trusted publication boundary

Preferred first implementation: a narrowly scoped server-side Edge Function validates the caller's Supabase access token, resolves the caller with Auth, checks active administrator status and the feature-specific permission, then calls one database transaction routine using the service-role credential held only in the Edge Function environment.

The transaction routine should be SECURITY INVOKER, executable only by `service_role`, and unavailable to `PUBLIC`, `anon`, and `authenticated`. It must:

- accept an immutable revision identifier and verified actor identifiers from the trusted server;
- independently re-check revision state, editor/publisher separation, and feature membership;
- reject revisions not in the pending-review state;
- reject duplicate approval or publication;
- copy a fixed, explicit list of public columns only;
- never copy internal notes, reviewer comments, source snapshots, private contact details, or internal user identifiers;
- write the approval and publication audit records in the same transaction;
- transition the revision to an immutable approved/published state;
- fail atomically if any validation or insert/update fails.

The server-side caller must derive actor identity from the validated JWT, not from a browser-supplied user ID. Never put a service-role key in frontend JavaScript, public environment variables, or a client request.

Avoid introducing a new SECURITY DEFINER function. If later testing proves one is unavoidable, stop for a separate security design review: fixed search_path, minimal owner privileges, explicit execute revocations/grants, strict actor validation, and Supabase advisor review are mandatory.

## 6. Logical records and state transitions

### Draft programme
Contains working editorial fields and private notes. Editors may revise it while it is a draft.

### Programme revision
Contains a frozen snapshot of all proposed public fields, a source-evidence reference set, submitter, submission timestamp, content checksum, and state.

Allowed state transitions:

- `draft -> pending_review`
- `pending_review -> approved`
- `pending_review -> rejected`
- `pending_review -> changes_requested`
- `changes_requested -> draft` (new revision required; submitted revision remains preserved)
- `approved -> published` (within the publication transaction)
- `published -> withdrawn` (audited withdrawal; no destructive history rewrite)

No transition from approved/published back to editable. A change requires a new revision.

### Review decision
Records the revision ID, reviewer ID, decision, timestamp, and private review notes. Reviewer notes are never copied to the public read model.

### Publication audit
Records the revision ID, programme ID, actor, action, timestamp, and public read-model identifier. It is append-only to ordinary application roles.

## 7. Public-field allowlist

The publication routine must explicitly select and map only approved fields, for example:

- stable public programme ID and slug;
- funder display name and official website;
- programme name and approved plain-language summary;
- funding instrument;
- supported funding amount/range and currency, only when verified;
- approved geography, sectors, and applicant types;
- concise eligibility summary and exclusions;
- opportunity status and relevant opening/closing dates;
- official programme/application URL;
- last-verified date and public disclaimer.

The allowlist must be coded as explicit column names, not `SELECT *`, JSON passthrough, or dynamic field copying. New columns must not become public automatically.

## 8. Required security and integrity tests

The disposable local proof of concept must demonstrate:

1. An editor can create and submit a draft but cannot publish directly.
2. A submitter cannot approve their own revision, even if separately assigned publisher permission.
3. A publisher can approve a pending revision submitted by a different authorised editor.
4. An unauthorised or inactive administrator cannot submit, approve, publish, or withdraw.
5. A publisher cannot approve a revision that is not pending review.
6. An approved revision cannot be edited in place.
7. A new revision is required for every material change.
8. Only explicit allowlisted public fields reach the public read model.
9. Private notes, reviewer comments, source evidence snapshots, and internal actor metadata never appear in the public model.
10. Approval, publication, and withdrawal create append-only audit events.
11. Repeated approval/publication requests do not duplicate or silently overwrite records.
12. Anonymous and ordinary authenticated users can read only published public fields.
13. Anonymous and ordinary authenticated users cannot read private editorial, review, membership, or audit records.
14. Existing Insights community and admin authorization workflows remain unchanged.

Tests must use synthetic users and data in a disposable local Supabase environment. They do not establish production readiness.

## 9. Unresolved implementation gates

- Confirm current branch migration state and local Supabase CLI/runtime availability before creating any POC fixture.
- Confirm whether a trusted Edge Function can call a SECURITY INVOKER transaction routine with service_role-only EXECUTE under the current local Supabase configuration.
- Confirm the exact Data API exposed schemas and grants in the isolated test environment.
- Review role revocation and stale-session behavior for publisher actions.
- Run pgTAP and browser-independent security tests; report tests as pending until actually executed.
- Obtain legal/privacy review before public launch.
- No production migration, hosted SQL, deployment, merge, or public launch is authorised by this design document.

## 10. Decision

Adopt the feature-specific editor/publisher model and trusted server-side publication boundary for the isolated proof of concept. Keep the existing Swayphics admin model unchanged. Do not begin production implementation until the isolated tests pass and the security review confirms the exact permission and transaction behavior.


## 11. Isolated publisher transaction POC — run #59

The disposable publisher fixture now checks active administrator status and feature-specific membership for both the submitting editor and reviewing publisher inside the publication transaction. It uses the shared private membership fixture, locks administrator and membership rows with `FOR SHARE`, rejects self-approval, rejects inactive administrators and missing feature permissions, and leaves revisions pending when authorization fails. Publication remains atomic across the review decision, allowlisted public read-model insert, revision state update, and audit event.

GitHub Actions [run #59](https://github.com/NtandoSway7929/SWA/actions/runs/49543460233) passed all 33 publisher pgTAP assertions. The full isolated suite passed 84 tests/assertions and the local stack was discarded. The workflow additionally waits for the Edge Runtime to report that it is serving before executing authenticated gateway requests, preventing an early 401 gateway response from being mistaken for runtime readiness.

This does not yet prove race behavior under concurrent sessions. Explicit revocation-race, duplicate/idempotency, concurrent approval, rejection, changes-requested, withdrawal, and full mutation coverage remain required. No production schema, Edge Function, hosted project, frontend, or release workflow was changed.


## 12. End-to-end publication POC — run #68

The isolated Edge Function now accepts the fixed `publish-revision` action, resolves the reviewer through Supabase Auth, ignores caller-supplied reviewer/actor identifiers, validates the revision UUID and reviewer-note length, and invokes the server-only public wrapper for the private publication transaction. The database transaction rechecks administrator and feature membership for the submitting editor and reviewer, prevents self-approval, locks authorization rows, and atomically records review, publication, revision state and audit event.

GitHub Actions [run #68](https://github.com/NtandoSway7929/SWA/actions/runs/49544599260) passed the end-to-end gateway test: a synthetic publisher authenticated through the local gateway, published a synthetic pending revision, and the test confirmed that the resulting record was visible through the anonymous public read path. The full suite passed 91 tests/assertions (14 handler, 18 read-model, 20 private membership, 1 private membership API integration, 1 Auth integration, 1 gateway integration, 36 publisher pgTAP). The disposable stack was discarded.

The publication path is still a POC and is not production-ready. Other editorial state transitions, idempotency, concurrent duplicate requests, revocation races, independent security/legal review and explicit release approval remain outstanding.


## 13. Sequential duplicate-publication guard — run #70

The publisher pgTAP suite now calls the public publication wrapper a second time for the same revision after successful publication. The second request is rejected because the revision is no longer pending review. Subsequent assertions confirm there is still exactly one public record, approval decision, and publication audit event. GitHub Actions [run #70](https://github.com/NtandoSway7929/SWA/actions/runs/49546244085) passed all 37 publisher assertions and 93 total workflow tests/assertions.

This confirms sequential duplicate rejection only. Concurrent duplicate requests, an explicit idempotency-key mechanism, and two-session revocation races remain open.


## 14. Concurrent duplicate-publication test — run #75

The local gateway integration now issues two simultaneous publication requests for the same pending revision while a test-only trigger holds the first transaction open briefly. Exactly one request succeeds and one receives HTTP 409. A subsequent pgTAP suite verifies exactly one public programme row, approval decision and publication audit event. GitHub Actions [run #75](https://github.com/NtandoSway7929/SWA/actions/runs/49547504228) passed all 95 workflow tests/assertions.

This validates the tested concurrent duplicate-publication path only. Revocation racing with publication, other concurrency patterns, idempotency keys and the rest of the editorial workflow remain open.


## 15. Draft and independent review lifecycle POC — run #106

The disposable POC now implements the first editorial lifecycle transitions:

- An active editor creates a private draft against a programme. Programme-row locking serializes revision-number allocation.
- Only the submitting editor can edit that draft. The revision row is locked and active administrator/editor membership is rechecked inside the transaction.
- Submission changes the draft to `pending_review`, records `submitted_at`, and appends an audit event. Submitted revision content cannot be edited in place.
- An independent active publisher can reject a pending revision or request changes. Both outcomes require a non-empty private reason of at most 1,000 characters.
- The reviewer must be a current active Swayphics administrator with active publisher membership; the submitting editor must also remain active. Self-review is denied.
- The review decision, revision state update and audit event are written atomically. The decision and audit tables are append-only even for the service role, and reviewer notes remain outside the public read model.
- Publication remains a separate action. The approval/publication transaction is unchanged and still writes the public allowlisted record atomically.

GitHub Actions [run #106](https://github.com/NtandoSway7929/SWA/actions/runs/49575409122) passed all **178 tests/assertions**, including 26 handler unit tests, the 35 review-lifecycle pgTAP assertions, the 25 draft-lifecycle pgTAP assertions, the real JWT-verified gateway test, and the existing concurrent-publication/revocation suites. The disposable local stack was discarded successfully.

The implemented workflow is still incomplete. Creating a new draft revision after a changes-requested decision, publisher withdrawal, and concurrency tests for review-versus-publication/withdrawal remain outstanding. Production security review, legal/privacy review, source verification and explicit release approval remain separate gates. No production schema, hosted database, live Edge Function, frontend, or release workflow was changed.


## 16. Follow-up revision and programme withdrawal POC — run #124

The disposable POC now completes the principal editorial lifecycle after a changes-requested review:

- The original submitting editor can create one follow-up revision for a parent revision whose immutable review decision is `changes_requested`.
- The follow-up is a separate draft linked by a unique `supersedes_revision_id`. The parent revision, original review decision and reviewer reason remain unchanged.
- Follow-up creation locks the programme row before allocating the next revision number. Two concurrent follow-up requests for different reviewed parent revisions are verified to receive distinct revision numbers.
- A follow-up draft copies the reviewed revision's data, including private editorial context, only into another private revision. It is not made public.
- A current active publisher can withdraw a published revision with a mandatory private reason. The operation locks programme then revision, deletes the matching public read-model row, marks the historical revision withdrawn, stores publisher/time/reason metadata, and appends an audit event atomically.
- Repeated withdrawal is rejected. The prior approval decision, source evidence and private revision snapshot remain preserved.
- Publication and withdrawal use the same programme-before-revision lock order. A gateway test exercises their concurrent interaction and verifies the final public visibility agrees with the serialized outcome.

GitHub Actions [run #124](https://github.com/NtandoSway7929/SWA/actions/runs/50054451138) passed all **237 tests/assertions**: 34 handler tests, 200 pgTAP assertions and 3 local Auth/Data API/gateway integration tests. This includes the 51 new follow-up/withdrawal assertions, concurrent follow-up revision-number allocation, concurrent publication/withdrawal, the existing concurrent duplicate-publication test, and publisher revocation racing with publication. The disposable local Supabase stack was stopped and discarded.

The lifecycle POC now covers draft creation/editing/submission, rejection, change requests, follow-up drafts, publication and withdrawal. It remains an isolated synthetic proof of concept. It is not production-ready, and does not authorise production schema changes, live Edge Function deployment, frontend/admin UI integration, merge or public launch. Independent security review, legal/privacy review, POPIA cross-border assessment, production schema/migration review, source verification and explicit release approval remain required.
