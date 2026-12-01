# Business Opportunity Finder Phase 4 — security and operational code review

**Status:** Candidate-branch code review completed; production and signed-in staging verification not performed.  
**Reviewed:** 1 December 2026  
**Candidate:** `poc/bof-phase4-open-source-reconciled-main`

This review checks the candidate implementation and its tests. It is not a penetration test, production security audit, POPIA legal opinion or evidence that the feature is safe to release.

## Controls verified in candidate code

### Authentication and authorisation

- The assessment admin page uses the Supabase publishable key and the signed-in administrator's bearer token. It does not embed a service-role or secret key.
- The admin login and dashboard persist the Supabase access and refresh tokens in same-origin `localStorage`; multiple dashboard modules consume those shared keys. The candidate now loads a cross-tab guard before authenticated dashboard code on both `admin-dashboard/index.html` and `admin-dashboard/business-assessments.html`. It watches for changes to either token or a full storage clear. When the token pair changes but remains present, the tab reloads and re-verifies using the latest pair; when either token is absent, it clears tab-local welcome markers and redirects to sign-in. This prevents other open tabs from continuing with stale in-memory tokens after logout, refresh or a new login.
- Before loading assessment records, the page verifies the Supabase user and calls `is_swayphics_admin`. Its admin content remains hidden while access is unverified.
- The `business_assessments` table has RLS enabled. Its browser SELECT grant is limited by an authenticated-admin policy.
- The manual evidence ledger grants authenticated browser users SELECT and INSERT only. RLS requires the Swayphics admin predicate, `captured_by = auth.uid()`, the current manual consent version and a matching assessment consent record.
- The withdrawal ledger has RLS and grants authenticated users SELECT and INSERT only. The policy requires an active Swayphics admin, `recorded_by = auth.uid()`, `identity_verified = true`, the current consent version and the assessment's current consent.
- Browser clients have no UPDATE or DELETE grant for manual evidence or withdrawals. The service-role grant is confined to database/backend use; it is not included in the browser code.

### Evidence integrity and lifecycle

- The database owns evidence `created_at`, `observed_at` and `expires_at` values. Browser-supplied timestamps cannot backdate the evidence or extend its expiry.
- Evidence corrections are new rows. A database trigger requires a correction reason, checks that the referenced row belongs to the same assessment and rejects self-reference; a unique index prevents multiple direct corrections of the same row.
- A verified withdrawal is append-only and blocks subsequent evidence inserts through the database policy. The admin viewer checks the withdrawal ledger before the current consent snapshot, so changing or losing the snapshot cannot hide the recorded withdrawal. The viewer hides source links after withdrawal. Where the current consent flag/version is absent or outdated without a withdrawal row, it still shows previously recorded evidence read-only for authorised audit/request handling, hides source links, and exposes no new-capture form. Existing evidence is not automatically deleted by the withdrawal record.
- The 90-day retention function deletes only expired manual evidence rows, in batches, and excludes active documented holds. Its execution is revoked from public/anon/authenticated and granted to `service_role`; the daily `pg_cron` job is recorded in the candidate migration.

### URL and provider boundaries

- The manual evidence page accepts only HTTP/HTTPS URLs, rejects credentials, IP-address literals and common local/internal hostname suffixes (`.localhost`, `.local`, `.lan`, `.corp`, `.home`, `.intranet`, `.internal`, `.test` and `.home.arpa`), removes query strings/fragments before storing or opening the URL, and opens links with `noopener,noreferrer`.
- The database independently enforces the source URL boundary for authenticated direct inserts. It rejects IPv4/IPv6 literal hosts, decimal-integer/hexadecimal/octal-style IP literals, reserved local/internal suffixes, userinfo, query/fragment values and terminal DNS root dots. It also requires the source group and platform to agree with the URL domain (website, Google Maps/Business Profile, or the selected social platform), including when no URL was supplied. Google Maps/Profile matching uses a hostname/path pattern for Google-domain-form destinations plus known Maps short-link hosts. It rejects arbitrary `maps.*` hosts and lookalike suffix domains (for example, `maps.google.com.attacker.example`); it is a string-shape check, not proof of domain ownership or a network firewall. Reviewers must still verify the loaded destination and stop on unexpected redirects. This prevents bypassing the admin form by calling PostgREST directly. Domain-name DNS resolution can still change over time; this is a browser-only destination safety filter, not a network firewall or guarantee that a valid public hostname cannot resolve to a private address.
- Review found that a terminal DNS root dot could bypass some local-host suffix checks. The candidate now canonicalises root-dot hostnames before validation and rejects `.home.arpa` as well. Regression tests cover `localhost.`, metadata hosts, `home.arpa.` and canonical public URLs.
- The shared URL normaliser applies the same canonicalisation and strips non-essential query parameters. These checks reduce accidental unsafe destinations; they are not a guarantee against malicious DNS, deceptive public domains or unsafe content at a legitimate URL. A reviewer must still stop when a destination is unexpected or restricted.
- The automated inspection Edge Function verifies a JWT and administrator membership, restricts browser origins, bounds request size and fails closed because `RESPONDENT_DATA_PROVIDER_PROCESSING_APPROVED` is a compile-time `false`. Provider-driven inspection is not enabled by these candidate changes.
- Direct manual review still sends an ordinary browser request to the destination. The destination and resources it loads can receive normal request metadata; browser cookies/session state can also be sent if the reviewer uses a profile that is signed in to that destination.

### Preview-to-production isolation

The admin page previously contained the live Supabase endpoint and publishable key as unconditional constants. That meant a static preview could have called the production backend despite being hosted separately.

The candidate now uses the existing production project only when the page origin is exactly `https://swayphics.co.za` or `https://www.swayphics.co.za`. A non-production origin must supply `window.SWAYPHICS_SUPABASE_CONFIG` before the admin script loads, with a separate HTTPS Supabase project URL and publishable key. The resolver explicitly rejects the production project on preview origins. Without a valid configuration, the admin page stops before requesting assessment data.

This resolver is covered by contract tests. The staging bootstrap that injects an actual staging project's public configuration has not yet been created or tested.

## Test evidence

- URL/browser boundary bridge CI: [GitHub Actions run 46722903115](https://github.com/NtandoSway7929/SWA/actions/runs/46722903115) passed the synthetic provider/privacy/inspection contracts, manual and shared URL boundary tests, admin evidence viewer tests, BOF/CRM regressions and Edge Function type check. It includes Google-host lookalike rejection and decimal/hex/octal IP URL normalisation tests.
- Consent-history viewer bridge CI: [GitHub Actions run 46723835077](https://github.com/NtandoSway7929/SWA/actions/runs/46723835077) passed the synthetic provider, privacy, admin viewer, BOF and CRM checks after moving the withdrawal lookup before the current-consent guard and adding read-only history when current manual consent is absent.
- Latest disposable-database QA: [GitHub Actions run 46722892037](https://github.com/NtandoSway7929/SWA/actions/runs/46722892037) passed all four suites: inspection evidence (32 assertions), manual evidence RLS (17), retention (11) and governance/source-platform/URL boundary (37), for 97 assertions total. The tests cover private/local hostnames, IPv4/IPv6 literals, decimal-integer, hexadecimal and octal-style IP representations, credential-bearing URLs, query/fragment values, DNS root dots, source/platform mismatches, Google-host lookalikes, consent/withdrawal, corrections and retention. The disposable Supabase stack was stopped successfully. The SQL migrations have not been applied to production.
- These tests establish source-level and isolated-database contracts. They do not establish browser rendering, authenticated user experience, production Supabase configuration or provider-side backup/log behaviour.

## Residual risks and release checks

1. **Signed-in staging walkthrough:** not run. It must verify admin and non-admin access, current/old/missing consent, evidence writes, corrections, withdrawal, post-withdrawal RLS and mobile usability against a separate backend.
2. **Token storage and XSS:** access and refresh tokens remain in `localStorage`; the cross-tab guard synchronises session changes but does not protect tokens from same-origin JavaScript. A targeted audit found stored-XSS sinks in admin portfolio and testimonial card rendering, plus an unescaped backend error message in the public enquiry form. The candidate now escapes the admin card fields and public enquiry error output, validates admin/public media URLs as HTTP(S) and rejects credential-bearing URLs, escapes bank-reconciliation option IDs and pagination count, and tightens the client-portal signed-storage URL origin/path/userinfo/fragment checks. Regression tests cover these paths in the bridge workflow. This is a targeted fix, not a complete dashboard/public-site/client-portal DOM source-to-sink audit; other paths remain unverified. PDF iframe behaviour remains a staging-browser check. The login/dashboard also relies on inline scripts and a third-party Supabase JS CDN include; a strict CSP, dependency pinning/SRI or a server-managed HttpOnly cookie/BFF architecture has not been implemented. The committed test has not yet been confirmed by a completed GitHub Actions result. See [Admin session security review](admin-session-security-review.md).
3. **Logs and backups:** the candidate migrations do not establish the Supabase provider's backup, log or platform-retention lifecycle. Supabase's published daily-backup windows vary by plan (Pro 7 days, Team 14 days, Enterprise up to 30 days); PITR is a separate add-on with configured recovery windows; published API/database log retention also varies by plan (Free 1 day, Pro 7 days, Team 28 days, Enterprise 90 days). An external log drain can add another destination and retention policy. See [provider backup and log retention verification](business-opportunity-finder-phase4-provider-retention-verification.md) and the linked Supabase documentation. The actual Swayphics project plan and settings have not been checked and remain unknown.
4. **Operational procedure:** the candidate reviewer procedure is recorded in [Phase 4 manual reviewer operating procedure](business-opportunity-finder-phase4-manual-reviewer-operating-procedure.md). The dedicated browser profile, reviewer training, request-handling ownership and escalation procedures still need owner/privacy approval.
5. **Production configuration and access:** no production Supabase API, database, secrets, logs or live respondent data were accessed for this review. No production migration, Edge Function deployment, merge or release action was performed.

## Review conclusion

**Candidate code controls: reviewed, with the URL and preview-backend isolation fixes tested.**  
**Release status: not approved.** Signed-in staging verification, owner approval, privacy/legal review, platform backup/log confirmation and production change review remain separate gates.
