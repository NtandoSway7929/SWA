# Supabase Storage access-control review

**Project:** Swayphics Web (sqifhribgsqfaxgtobsa)  
**Review date:** 14 December 2026  
**Method:** Read-only database inspection, current main-branch source inspection and current Supabase documentation review  
**Production writes:** None

## Executive finding

The six Storage bucket access flags match the intended design: the portfolio bucket is public and the other five buckets are private. Row-level security is enabled on both `storage.objects` and `storage.buckets`.

The review found no `anon` or `PUBLIC` Storage object policies. The eight policies currently present target `authenticated` users and are scoped to named buckets or a portfolio folder. Two sensitive payment-document buckets have no direct user policies; current application code uses server-side service-role operations for those buckets instead.

This is a read-only configuration and source review. It does **not** prove access behavior through a live anonymous HTTP request, inspect the content of the public files, or replace a full application penetration test.

## Bucket inventory and exposure

| Bucket | Flag | Objects | Content summary from metadata | Access conclusion |
|---|---|---:|---|---|
| `portfolio` | Public | 11 | 7 JPEG, 2 PNG, 1 WebP, 1 QuickTime video; all objects are under the `projects/` prefix | Anyone with an object URL can retrieve files. Confirm every stored item is intended for public display. |
| `swayphics-client-files` | Private | 2 | Not inspected at content level | Authenticated administrator policies govern direct object access. |
| `swayphics-email-attachments` | Private | 4 | Not inspected at content level | Authenticated administrator read policy; server-side ingestion uses the service role. |
| `swayphics-payment-proofs` | Private | 1 | Not inspected at content level | No direct user policy; server-side bank-transfer function handles upload and administrator-authorised short-lived signed URL retrieval. |
| `swayphics-payment-receipts` | Private | 2 | Not inspected at content level | No direct user policy; server-side receipt delivery function stores PDFs and emails them as attachments. |
| `swayphics-budget-receipts` | Private | 0 | Empty at review time | Authenticated owner-only policies govern read, upload and delete. |

The portfolio bucket contains 20,773,708 bytes, including one 14,439,568-byte QuickTime video. The video is public because the bucket is public. Its actual content was not opened or classified in this review, so the owner should confirm it is approved for public distribution.

Supabase's current documentation explains that public buckets bypass access controls for retrieval and serving. Private buckets enforce RLS for downloads and can alternatively be accessed through time-limited signed URLs.

Sources:
- [Supabase Storage Buckets: public and private access models](https://supabase.com/docs/guides/storage/buckets/fundamentals)
- [Supabase Storage Access Control](https://supabase.com/docs/guides/storage/security/access-control)

## Database enforcement inspected

The live project returned:

- RLS enabled on `storage.objects`.
- RLS enabled on `storage.buckets`.
- RLS is not forced on either table.
- Eight policies on `storage.objects`; all are `PERMISSIVE` policies scoped to the `authenticated` role.
- No policies on `storage.buckets`.
- No `anon` or `PUBLIC` policies on either Storage table.

The current policies are:

| Policy scope | Operations | Predicate |
|---|---|---|
| Portfolio project files | SELECT, INSERT | The `portfolio` bucket, `projects/` prefix and one designated administrator user ID |
| Client files | SELECT, INSERT, UPDATE, DELETE | The `swayphics-client-files` bucket and `is_swayphics_admin()` |
| Email attachments | SELECT | The `swayphics-email-attachments` bucket and `is_swayphics_admin()` |
| Budget receipts | SELECT, INSERT, DELETE | The `swayphics-budget-receipts` bucket and `is_swayphics_owner()` |

The two role-check helper functions were inspected. They are SQL `SECURITY DEFINER` functions with an empty search path; each checks the current `auth.uid()` against an active row in `public.admin_users`. The administrator helper requires an active administrator; the owner helper additionally requires `role = 'owner'`.

The PostgreSQL privilege check reports table-level SELECT, INSERT, UPDATE and DELETE grants for `anon`, `authenticated` and `service_role` on the Storage tables. This must not be interpreted as unrestricted effective access: RLS remains enabled and applies policies to row operations, while public-bucket retrieval intentionally bypasses RLS. The service role is trusted server-side and bypasses RLS. Do not revoke Storage table grants as an ad-hoc remediation without checking Supabase's Storage service requirements and testing uploads, upserts, downloads, deletes and bucket management.

## Application access paths inspected

### Payment proofs

The `bank-transfer` Edge Function creates its privileged client from the server-side `SUPABASE_SERVICE_ROLE_KEY`. It validates the client portal token before accepting a proof upload. The proof-review action calls the administrator authorization routine before creating a signed URL, which expires after 300 seconds.

The `bank_transfer_submissions` migration sets the bucket to private. The dedicated database table has RLS enabled and grants direct table access only to the service role. The corresponding SQL regression test verifies those table grants and the private bucket flag.

### Payment receipts

The `deliver-payment-receipt` Edge Function uses its service-role client to upload receipt PDFs into the private bucket and sends the PDF as an email attachment. The function authorizes either a server-internal request using the secret service key or a valid active administrator session before the delivery path.

The receipt bucket is private and is not exposed through an anonymous object policy.

### Email attachments

The `sync-email-inbox` Edge Function uses a service-role client to ingest and store attachment bytes. The dashboard reads private attachment files with the administrator's authenticated session; the Storage RLS policy checks `is_swayphics_admin()`.

### Budget receipts

The admin dashboard sends the signed-in user's JWT with its publishable key. The Storage RLS policies require `is_swayphics_owner()` for read, upload and delete operations. The linked receipt metadata table also has owner-specific policies.

### Client files and portfolio media

Client files require the active administrator helper on each relevant Storage operation. Portfolio upload and metadata policies are scoped to the designated administrator and the `projects/` prefix. The portfolio bucket remains public for retrieval, so a private-file path must never be placed in that bucket.

## Findings and actions

| Finding | Severity | Action |
|---|---|---|
| Portfolio bucket is publicly readable by URL | Expected design, with content-classification requirement | Manually confirm all 11 items, especially the QuickTime video, are approved for public release. Move any confidential file to a private bucket through a reviewed migration if one is found. |
| Payment proof and payment receipt buckets have no direct user policies | Expected server-mediated design based on current code | Retain the server-side access model. Do not add broad authenticated or anonymous policies. Keep service-role keys server-side. |
| Storage tables have broad table-level role grants but RLS is enabled | Requires careful interpretation, not an automatic finding | Retain RLS and existing scope. Any grant changes must be reviewed against the Storage API and tested in an isolated environment first. |
| Storage RLS functions depend on active admin/owner rows | Expected authorization model | Keep tests for inactive admins, non-owner admins, unauthenticated access and users outside the designated portfolio uploader. |
| This review did not make authenticated/anonymous live HTTP access attempts or inspect file contents | Verification limitation | Include access-denial and approved-access tests in the isolated restore drill and review the portfolio media manually. |

## Required isolated restore/access tests

After the database archive is restored to a disposable project and the Storage bytes are restored:

1. Confirm unauthenticated requests cannot list or download files from each private bucket.
2. Confirm a non-admin authenticated user cannot read or mutate client files or email attachments.
3. Confirm an active admin can read client files and email attachments as intended.
4. Confirm an admin who is not an owner cannot access budget receipts, and an active owner can perform the intended read/upload/delete operations.
5. Confirm bank-transfer proof submission still requires a valid client portal token, and proof retrieval requires an active administrator; the returned signed URL should expire after its configured five-minute lifetime.
6. Confirm payment receipt generation and email delivery work without exposing the bucket or a permanent object URL.
7. Confirm public portfolio objects can be retrieved without authentication and that all 11 files are intentionally public.
8. Confirm no private client, financial or email material has been stored under the public `portfolio` bucket.

Record actual HTTP response codes, test identities by role rather than personal identifiers, target project reference, timestamp, and pass/fail results. Do not run these tests against production using guessed or live customer file paths.

## Conclusion

No Storage policy or bucket setting was changed during this review. The current design separates the public portfolio from five private buckets, uses RLS for user-scoped direct access, and uses service-role functions for the two payment-document buckets. The main unresolved exposure check is manual confirmation that every item in the public portfolio bucket is suitable for public release, followed by the isolated access tests.

This review does not clear the database/Storage backup and restore release gate. Actual data-bearing backup, independent Storage export, encrypted off-site copies and isolated restore validation remain outstanding.
