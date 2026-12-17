# Admin TOTP and database AAL2 release runbook

**Assessment date:** 18 December 2026  
**Related change:** PR #496, `fix/p2-01-admin-mfa-totp-20261217`  
**Status:** implementation and CI validation complete; production enablement and migration are not complete.

## Production preflight (read-only)

The production project `sqifhribgsqfaxgtobsa` was queried on 18 December 2026. The query confirmed:

- Migration `20261217182000_enforce_aal2_admin_authorization` is **not applied**.
- There are **zero verified MFA factors** in `auth.mfa_factors`.
- `public.is_swayphics_admin()` currently authorizes an active `admin_users` row without requiring the JWT `aal` claim to be `aal2`.
- `public.is_swayphics_owner()` currently authorizes an active owner row without requiring the JWT `aal` claim to be `aal2`.

The current connected Supabase tools do not expose the project's Auth MFA configuration settings. Therefore, the state of the TOTP enrollment, challenge, and verification switches **cannot be confirmed from this audit**. Do not infer that the API is enabled merely because the application flow has been implemented.

## What PR #496 changes

The branch contains:

- A TOTP enrollment and sign-in challenge flow in `admin/admin-mfa-login.js`.
- Tests for enrollment, challenge, verification, and session handling.
- A cross-tab session invalidation guard.
- Migration `20261217182000_enforce_aal2_admin_authorization.sql`, which makes the shared admin and owner helpers require `auth.jwt() ->> 'aal' = 'aal2'`.
- Replacements for five InnerMe administrator policies that previously bypassed the shared admin helper.
- A replacement for `generate_admin_due_notifications()` so its privileged RPC delegates to the AAL2-gated helper.

The migration is a database-wide authorization change for paths using those helpers. It should be applied only after the first administrator has a verified TOTP factor and a working AAL2 session.

## Required release sequence

### Gate 1 — verify Supabase Auth configuration

In the Supabase Dashboard for the production project, inspect Authentication > Multi-Factor Authentication. Confirm that TOTP enrollment is enabled and that challenge and verification are not disabled. Supabase documents that disabling verification disables both the challenge and verification APIs. Do not change the setting until the current state and the intended policy are recorded.

Reference: https://supabase.com/docs/guides/auth/auth-mfa

### Gate 2 — enrol and verify the first administrator

1. Confirm the first administrator can still sign in through the current production process.
2. Enable the MFA flow only after Gate 1 is confirmed.
3. Enrol a TOTP factor using a trusted authenticator app.
4. Complete the challenge and verification step.
5. Confirm that Supabase issues a session JWT whose signed `aal` claim is `aal2`.
6. Sign out and complete a fresh password-plus-TOTP sign-in. Confirm that the dashboard loads and privileged operations work.
7. Verify that the user has a secure recovery method for loss of the authenticator. Do not store the TOTP secret or recovery codes in this repository, chat, issue, or logs.

The first verified factor must belong to an administrator who can perform the production smoke test. The current database audit found no verified factors, so this is a mandatory precondition rather than a routine check.

### Gate 3 — apply the AAL2 database migration

Only after Gate 2 succeeds:

1. Review the exact migration in this branch and the production migration history.
2. Take/confirm a current backup and record the rollback owner and recovery path.
3. Apply migration `20261217182000_enforce_aal2_admin_authorization` through the approved Supabase migration process.
4. Immediately verify:
   - The migration is present in `supabase_migrations.schema_migrations`.
   - An active administrator using an AAL1 session is denied by both shared helpers.
   - The same administrator using a verified AAL2 session is allowed.
   - A non-admin using AAL2 is still denied.
   - The five InnerMe policy definitions call `public.is_swayphics_admin()`.
   - `generate_admin_due_notifications()` delegates authorization to the shared helper.
5. Re-run the production admin smoke test in the same verified AAL2 session.

Do not use a direct SQL edit outside the migration history as a shortcut.

### Gate 4 — verify operational recovery

Before considering release complete, test and record the process for:

- Authenticator device loss or replacement.
- Revoked or expired sessions.
- Admin account suspension.
- AAL1-only sign-in attempts.
- A failed TOTP challenge.
- A second administrator onboarding, if a second active admin account exists.

Keep at least one tested owner recovery path. Do not bypass the AAL2 gate by creating broad database grants or weakening the shared authorization helpers.

## Known residual issue: browser token storage

The PR's TOTP flow and cross-tab invalidation guard do **not** resolve the existing browser-token storage risk. The admin access and refresh tokens are still stored in `localStorage`. Any same-origin JavaScript execution with sufficient access can potentially read them. The cross-tab guard is a consistency/logout safeguard, not an XSS mitigation.

A separate BFF/server-managed session migration remains necessary: move token handling server-side, use `HttpOnly; Secure; SameSite` cookies, and implement CSRF protection. PR #458 was only a prototype and must not be treated as ready for deployment; it previously lacked an AAL2 check before issuing its cookie.

## Go / no-go decision

**Current decision: NO-GO for the production migration.**

Reason: there are no verified production MFA factors and the Auth MFA enablement/verification settings are not yet confirmed. PR #496's GitHub Actions checks passing does not satisfy either production prerequisite.

This runbook is documentation only. It does not enable MFA settings, enrol a factor, apply the migration, modify production data, or deploy the admin app.
