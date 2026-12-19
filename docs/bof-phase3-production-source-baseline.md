# BOF Phase 3 production source baseline

**Status:** restored as source history in PR #505; not deployed or applied.
**Captured:** 18 December 2026.
**Production project:** Swayphics Web (sqifhribgsqfaxgtobsa, eu-west-1).

## Purpose

This document records the provenance and boundaries of the recovered Phase 3 source. The objective is to restore a traceable repository baseline for the already-applied assessment schema and the already-deployed public submission function. It does not authorise a migration replay, function deployment, provider processing or production configuration change.

## Restored Phase 3 migration sources

The following historical migration files were recovered from PR #447, head commit e01be289a4e346f5671fbd7f19fb87c809af8b60:

| Repository path | Source blob | Production migration ledger |
|---|---|---|
| supabase/migrations/20261126162735_business_opportunity_assessments.sql | b3eee86e3f98293504a734454b53d5e220d2cb0f | 20261126162735 — applied |
| supabase/migrations/20261126181839_business_assessment_lead_conversion.sql | 914a782908d945e01bd6df1e2d9afa8771714f2f | 20261126181839 — applied |

Supabase records migration versions, not the original SQL file bytes. Therefore, the ledger confirms that these migration versions were applied, but cannot independently prove the exact historical file bytes used at deployment. A read-only comparison of live `pg_proc.prosrc` bodies with the restored migration sources on 18 December 2026 confirmed that `convert_business_assessment_to_lead` and `request_business_assessment_contact` match their respective migration bodies after whitespace normalisation. The visible INSERT column-list difference in the contact function is formatting only. The original Phase 3 `take_business_assessment_rate_limit` body is expected to differ because a later migration expanded its scope allowlist; the live body matches the current `20261218103000_newsletter_rate_limit_scopes.sql` source after whitespace normalisation. The production ledger records that later migration as `20261218141848`, so the filename/version provenance mismatch remains unresolved.

**Do not replay either migration against production.** The live schema already contains the Phase 3 assessment tables, constraints, indexes, relationships, RLS and grants. Use a disposable local/staging database for migration tests.

## Restored deployed submission-function snapshot

The following source files were retrieved from the active production Edge Function bundle, rather than copied from the #447 candidate:

- supabase/functions/submit-business-assessment/index.ts
- supabase/functions/submit-business-assessment/rules.mjs

Captured deployment metadata:

| Field | Value |
|---|---|
| Function | submit-business-assessment |
| Status | ACTIVE |
| Version | 12 |
| Gateway JWT verification | false |
| Bundle SHA-256 metadata | 1a448cddd6128a08060ca6fa959284b340811fb4ff281c56515c588e20b6ec74 |

The SHA-256 value above is Supabase's deployment-bundle metadata, not an independently computed hash for either individual source file. The deployed bundle contained exactly the two source files listed above.

Because gateway JWT verification is disabled, this is a public endpoint. Its handler performs its own origin, request, validation and rate-limit checks and writes using the server-side service-role key. Keep this security boundary explicit in future changes.

## Later rate-limit scope evolution

The original Phase 3 migration defines the assessment and contact scopes. Production currently allows six scopes:

- assessment_ip
- contact_ip
- contact_email
- testimonial_ip
- newsletter_ip
- newsletter_email

The current main branch contains supabase/migrations/20261218103000_newsletter_rate_limit_scopes.sql. Its replacement take_business_assessment_rate_limit() body matches the current production function after whitespace normalisation.

There is, however, a migration-ledger version mismatch: production records 20261218141848 (newsletter_rate_limit_scopes), while the current repository file is named 20261218103000_newsletter_rate_limit_scopes.sql. The repository file is useful evidence for the later six-scope behaviour, but its filename/version is not the same as the applied ledger version. Do not rename, duplicate or replay it until the migration provenance is reconciled.

## Differences from the #447 candidate

The deployed source snapshot is intentionally preserved as the production baseline; it is not silently replaced with the candidate implementation.

Candidate v13 under PR #505 adds a separate request-security.mjs module and changes request handling:

- Uses the platform-controlled cf-connecting-ip value rather than falling back to caller-controlled x-real-ip or x-forwarded-for.
- Fails closed when a trusted client IP is unavailable, rather than skipping IP rate limiting.
- Reads request bodies with a bounded streaming reader rather than reading the entire body before checking its size.
- Uses stricter JSON content-type validation.

The #447 rules.mjs also adds public-presence URL normalisation and inspection-consent version handling. Those fields are not part of the captured production submission contract.

These are candidate improvements to review and test separately. The restored production snapshot is not a security endorsement and must not be redeployed without a fresh review. In particular, the #447 URL normalisation alone is not sufficient SSRF protection for any future crawler.

## Deployment configuration reconciliation

The current mainline supabase/config.toml has been preserved and now contains one narrowly scoped entry:

```toml
[functions.submit-business-assessment]
verify_jwt = false
```

This matches the live function metadata captured during the read-only audit. It is a repository configuration baseline only: no Supabase config was pushed, no function was redeployed and no production gateway setting was changed. The source regression test asserts that this section exists exactly once and remains `verify_jwt = false`.

Before any future deployment, review the complete config diff and verify the deployed gateway setting after deployment. The function remains a public endpoint whose origin, payload, rate-limit and idempotency controls must be enforced in its handler; `verify_jwt = false` is not an authentication control.

## Known dependency exception

The captured production handler imports npm:@supabase/supabase-js@2, a legacy floating Supabase SDK import. The repository's supply-chain policy requires exact SDK versions. Replacing the import during source recovery would make this snapshot differ from the deployed production source, so the policy test now permits this one exact path and continues to reject every other floating Edge Function SDK reference.

This is a documented, temporary exception, not a recommendation or deployment approval. Before any future function deployment, review SDK compatibility, pin an exact stable version, run the submission/contact/idempotency/security regression suites and update the source baseline deliberately.

## Phase 3 hardening test coverage and remaining trust boundary

The candidate-v13 source now includes additional synthetic regression coverage:

- `scripts/business-assessment-submission-security.test.mjs` checks trusted-header selection, IP syntax, streamed body-byte limits and cancellation, exact JSON content type, CORS allowlisting, rate-limit failure handling, 429/Retry-After behaviour, and that valid assessment attempts are rate-limited before idempotency replay lookup.
- `supabase/tests/business-assessment-contact-idempotency.test.sql` verifies first submission, identical replay, one-enquiry uniqueness, and changed-payload replay. The current RPC is first-write-wins: a later request with different contact details returns the existing enquiry ID and leaves the original contact row unchanged.
- The restored production-source baseline and the single-section `verify_jwt = false` config regression also passed the full site-validation workflow **50368490898** (4/4 BOF baseline tests).

The disposable PostgreSQL conversion QA run **50366902657** passed all 13 contact-replay assertions plus the existing conversion, conversion-concurrency and rate-limit-concurrency tests. The evidence QA run **50367368342** passed the submission security test suite and the evidence migration/RLS suite on its tested revision. These are synthetic isolated-run results, not production probes.

The admin-helper migration conflict has also been reconciled at source level: the #447 search_path-hardening migration now retains the same AAL2 predicates as PR #496 for both `is_swayphics_admin()` and `is_swayphics_owner()`. The conversion DB test now includes 68 assertions for AAL1 denial, AAL2 allowlist access and RLS. On run **50369069053**, the 68 conversion assertions and 13 contact-replay assertions passed, but the two-session concurrency script failed because its synthetic sessions did not present AAL2 claims to the RPC. Run **50369495834** still failed with the same authorization error despite session-level claim settings. The script now sets both JWT subject and AAL2 claims transaction-locally inside explicit transactions for both preview and concurrent sessions. Fresh disposable database QA run **50369988405** completed successfully: migrations applied, all 68 conversion/AAL2 assertions and 13 contact-replay assertions passed, both concurrency suites passed, and local Supabase cleanup completed. No production function or migration was changed.

**Important unresolved ingress trust boundary:** candidate v13 reads only `cf-connecting-ip` and fails closed if it is missing or malformed, but the function cannot prove that the header came from Supabase's managed ingress. Supabase's current documentation says the platform sets this header on requests, while Cloudflare's documentation explains its edge-to-origin meaning and warns that visitor-IP headers must not be trusted unless the origin connection is authenticated. Neither source gives BOF a formal guarantee covering caller-supplied header overwrite and the absence of alternate public ingress. A runtime probe can establish observed behaviour for the tested route and date, but cannot replace a platform guarantee. Parser unit tests do not establish header provenance.

## Additional read-only source reconciliation (18 December 2026)

The active production Edge Function was fetched directly from the Swayphics Web project without reading respondent records or changing configuration. The live metadata reports version 12, status ACTIVE, gateway JWT verification false, and bundle SHA-256 metadata `1a448cddd6128a08060ca6fa959284b340811fb4ff281c56515c588e20b6ec74`. Both repository files in this PR were compared directly with the live bundle contents:

| File | Repository blob SHA | Live content comparison |
|---|---|---|
| `index.ts` | `981c2c04dc476af29d6bd1f9b326fee077ee6915` | Byte-for-byte match |
| `rules.mjs` | `ddc0580ed7b72c81afa850b25da40bffaf50d9e5` | Byte-for-byte match |

This confirms the two restored files are the current deployed version-12 source, not merely a similar candidate. The bundle SHA remains Supabase deployment metadata, not an independently computed per-file hash.

### Candidate hardening branch boundary

The selected request-security candidate was ported into PR #505 under `supabase/functions/submit-business-assessment/candidate-v13/`. The old PR #447 was closed as superseded and its branch retained for reference; do not merge or transplant it wholesale. PR #505 deliberately retains the byte-exact deployed handler at the function root and keeps candidate v13 isolated in its nested directory.

The candidate helper removes fallback to caller-controlled `x-real-ip` and `x-forwarded-for`, validates `cf-connecting-ip`, fails closed when it is absent, reads request bodies with a streaming byte limit, and requires the exact JSON media type. Its unit tests establish helper behaviour for synthetic Request objects, not the provenance of that header on hosted Supabase Edge Function ingress. That trust boundary remains an explicit release blocker and requires a synthetic probe against an isolated Supabase project before the candidate handler can be considered deployable.

### Current PR #505 validation snapshot

On code-validation head `366304eacfd5ab063490bc96d4935f0afc833169`, Validate Swayphics site (`50374424961`) and Dependency/security policy (`50374424958`) passed. BOF lead-conversion database QA passed on push and PR (`50374414781`, `50374425172`), and InnerMe Chat Browser Smoke (`50374424894`) plus Admin Table Controls Isolated Browser Preview (`50374424851`) passed. These checks cover source/static and synthetic local test paths only; they do not validate hosted ingress header provenance or production migration application.

## Explicit safety boundary

- No production database schema, migration history, Edge Function, secret, setting or deployment was changed during this recovery.
- No assessment rows or real respondent data were read or transmitted.
- External discovery/crawling providers remain disabled for respondent data.
- Future testing must use synthetic data and isolated local/staging resources.
- Any later production change requires a separately reviewed plan and explicit approval.

## Next reconciliation work

1. Obtain an isolated no-op Supabase ingress probe target and run the synthetic spoof test. The current Phase 4 Staging project is active, but its deployed `submit-business-assessment` function is version 5 and uses the legacy `cf-connecting-ip` / `x-real-ip` / `x-forwarded-for` fallback. It has no dedicated header-observation probe, so it cannot safely establish candidate-v13 header provenance as-is. No new function was deployed and no live request was sent during this audit. This remains a release blocker.
2. Finish reviewing the latest evidence/database QA runs after the trust-boundary documentation update.
3. Reconcile the newsletter migration-ledger filename/version mismatch without changing the already-applied production migration.
4. The candidate helper definitions now preserve both the pinned search_path and AAL2 predicate from PR #496; complete the updated concurrency QA and review PR #496's separate wrapper/RLS changes after its branch is synchronized.
5. Keep the candidate security changes undeployed until the full test review, privacy/security review and explicit owner approval are complete.


## Phase 3 source reconciliation and hardening candidate (18 December 2026)

### Conversion RPC contract mismatch

The recovered production conversion function has the five-argument signature from migration `20261126181839`, while the current BOF admin workspace sends the additional `p_confirmed_match_ids` argument after reviewing possible duplicate leads. Without a forward migration, PostgREST cannot resolve that six-argument call. This is a verified source-to-client mismatch and a release blocker.

The branch adds `20261218193000_bof_conversion_relationship_integrity.sql`, a forward-only migration that upgrades the RPC to the six-argument contract, verifies assessment/enquiry lead relationships, rechecks the administrator-reviewed match-ID snapshot before separate-lead creation, and rejects a NULL conversion action. It does not change the shared admin helper or production data. It is source-only and has not been applied.

### Rate-limit RPC hardening

The live rate-limit RPC accepts six scopes, but housekeeping deletes buckets after two days while the function permits windows up to seven days. Parameter validation also lacks explicit NULL checks. The branch adds `20261218195000_harden_business_assessment_rate_limit.sql` after the current mainline newsletter-scope migration. It preserves all six scopes, rejects NULL/out-of-range parameters, retains buckets for eight days, keeps `SECURITY INVOKER` with an empty search path, and preserves service-role-only execution. It does not rename or replay the newsletter migration whose production ledger version differs from the repository filename.

### Submission handler v12 and candidate v13

The root `submit-business-assessment/index.ts` and `rules.mjs` remain the byte-exact captured production v12 snapshot. A stricter candidate is isolated under `submit-business-assessment/candidate-v13/`: it uses a pinned SDK, exact JSON media-type validation, bounded streaming request reads, rate limiting before idempotency replay, and fail-closed IP rate limiting using only `cf-connecting-ip`.

Candidate v13 is not deployable from its current nested path and is not approved for promotion. Its trust assumption remains unverified: Supabase has not published a formal guarantee that hosted Edge Function ingress always overwrites caller-supplied `cf-connecting-ip`. A synthetic spoofed-header probe in an isolated Supabase project is required before promotion. Unit tests do not establish header provenance.

### MFA dependency and release boundary

The current production `is_swayphics_admin()` helper has an empty search path and checks the active administrator allowlist, but the live definition does not require AAL2. PR #496 contains the separate AAL2 login/database enforcement work; it remains unmerged and first-admin TOTP enrollment has not been confirmed. This Phase 3 reconciliation does not duplicate or apply that migration. Production MFA/AAL2 rollout remains a separate release gate.

### Synthetic verification

The branch adds disposable Supabase QA for conversion integrity, contact idempotency, six-scope rate-limit validation, bucket retention and two-session concurrency. The synthetic test fixture models the stricter AAL2 helper contract; it is not evidence that production MFA is enabled. No production migrations, Edge Functions, secrets, settings or respondent records were changed.


## Hosted ingress source audit (19 December 2026)

A read-only Supabase project/function inventory confirmed:

| Project | Function version | Gateway JWT verification | Relevance |
|---|---:|---|---|
| Swayphics Web (`sqifhribgsqfaxgtobsa`) | 12 | false | Production baseline; unchanged. Its captured handler reads `cf-connecting-ip`, then falls back to `x-real-ip` and `x-forwarded-for`; IP rate limiting is conditional on a value being present. |
| Swayphics Phase 4 Staging (`rmulofpvoxsezydqvfoq`) | 5 | false | Active staging project, but its deployed handler also uses the legacy caller-header fallback. It is not a dedicated no-op ingress probe. |

The Phase 4 Staging handler contains a synthetic honeypot branch that returns before database-client creation when a non-empty `website` field is submitted. That branch is not a header-observation endpoint: it cannot tell whether the gateway overwrote, stripped or forwarded a forged `cf-connecting-ip` value. No probe request was sent.

### Documentation evidence and limits

- Supabase's current Query Logs documentation says API Gateway logs run through Cloudflare and lists `cf-connecting-ip` among gateway headers. Supabase's Query Plans guide says the platform sets the header on every request. These statements establish intended platform behaviour, not an explicit security guarantee against spoofing or alternate ingress.
- Cloudflare's current HTTP-header documentation says `CF-Connecting-IP` represents the client IP reaching Cloudflare at the origin, and warns that visitor-IP headers must not be used for access restrictions/rate limiting unless the Cloudflare-to-origin connection is authenticated.
- A recent Supabase community discussion (#54958, unanswered) describes a reported spoof test returning Cloudflare Error 1000, but this is community evidence, not a Supabase guarantee.

A safe conclusive runtime test needs a temporary, no-op diagnostic function on an explicitly authorised isolated project. It should return only booleans (for example, whether the handler observed the reserved spoof value), never the actual client IP, and must not access the database, secrets, respondent data or external providers. Test both a baseline request and a forged-header request, capture status/headers/request IDs, then remove the diagnostic function after evidence capture. Even a passing probe establishes observed behaviour only; obtain written Supabase confirmation before treating this as a durable platform contract.

No production or staging function, database, secret, setting, deployment or respondent record was changed or accessed for this audit.
