# Admin BFF budget receipt permission audit

**Reviewed:** 18 December 2026  
**Target:** Production Supabase project sqifhribgsqfaxgtobsa (Swayphics Web), current release branch and admin dashboard module.  
**Method:** Source inspection plus SELECT-only PostgreSQL catalog, privilege, RLS, policy, trigger and aggregate consistency queries.  
**Change boundary:** No database, function, auth, storage, Cloudflare, secret, DNS or production setting was changed.

## 1. Decision

Budget receipt access is an **active-owner-only** capability, not a normal active-admin route. The production database defines public.is_swayphics_owner() as a SECURITY DEFINER function with an empty search_path. It returns true only when auth.uid() has an active admin_users row whose role is owner. The function is executable by authenticated users; it does not rely on browser-supplied role metadata.

The BFF already has a server-side requireSwayphicsOwner() guard that calls this function with the session user token. New budget receipt routes must use that guard for every operation, then continue to use the same user JWT for PostgREST and Storage requests so the database and Storage RLS policies remain an independent authorization layer. Do not use a service-role key for this workflow.

A narrow read-only slice is now implemented in the isolated BFF prototype:
- GET /api/admin/budget/expenses-and-receipts — fixed read of the latest operating expenses and their linked receipt metadata.
- GET /api/admin/budget/receipts/:receipt_id/download — resolve the storage path from the metadata row, verify the linked expense and folder binding, then request a 120-second signed URL from the fixed private bucket.

Both handlers call requireSwayphicsOwner() before protected data access and forward the current user JWT so RLS remains active. The list strips storage_path; the download route accepts only a receipt UUID and returns a validated signed URL plus display metadata.

Upload and deletion are **not** included. They need separate idempotency, streaming request-size/MIME validation, object/metadata compensation and retry handling.

## 2. Production table permissions and RLS

The read-only production catalog query on 18 December 2026 confirmed:

| Table | RLS enabled | anon SELECT | authenticated SELECT | authenticated INSERT | authenticated UPDATE | authenticated DELETE |
|---|---:|---:|---:|---:|---:|---:|
| public.budget_entries | Yes | No | Yes | Yes | Yes | No |
| public.budget_entry_receipts | Yes | No | Yes | Yes | No | Yes |

The actual policy definitions are:
- budget_entries: one ALL policy for authenticated users whose current database identity passes public.is_swayphics_owner().
- budget_entry_receipts: SELECT and DELETE policies require public.is_swayphics_owner(); INSERT also requires uploaded_by = auth.uid().

The table grants alone are not the permission boundary; RLS and the owner predicate are essential. Never add a generic read/write proxy or widen grants to solve the browser migration.

### Budget ledger trigger invariants

The live database has trg_guard_budget_entry_ledger on budget_entries. It:
- rejects DELETE;
- permits a posted entry to transition only once to void;
- rejects changes to the original posted transaction fields;
- sets voided_at and voided_by using database time/auth.uid(), not browser identity.

The receipt metadata table has trg_validate_budget_entry_receipt. On INSERT it requires:
- an existing linked budget entry;
- entry_type = expense;
- status = posted;
- uploaded_by = auth.uid().

The metadata table also has a foreign key to budget_entries with ON DELETE RESTRICT, unique storage_path, filename length 1–255, MIME allowlist and size between 1 and 10,485,760 bytes. The budget ledger itself restricts currency to ZAR, requires positive amounts and has immutable posted-entry semantics.

## 3. Production Storage bucket and policies

The live bucket row is:

| Property | Production value |
|---|---|
| Bucket ID/name | swayphics-budget-receipts |
| Public | false |
| File size limit | 10,485,760 bytes (10 MiB) |
| Allowed MIME types | application/pdf, image/jpeg, image/png, image/webp |

storage.objects has RLS enabled. The complete production policy listing contained only bucket-scoped policies for portfolio, client files, email attachments and budget receipts. The budget bucket policies are:
- SELECT: bucket_id = swayphics-budget-receipts and public.is_swayphics_owner().
- INSERT: same fixed bucket and owner predicate.
- DELETE: same fixed bucket and owner predicate.

There is no anon-specific policy for this bucket. Although the storage.objects relation has broad SQL table grants at the role level, RLS remains enabled and the applicable policies are role-scoped to authenticated. Do not infer public access from table grants alone; preserve RLS and use the authenticated session token.

An aggregate consistency check found zero objects in the budget receipt bucket and zero budget_entry_receipts metadata rows at the time of review. There were no current unmatched object/metadata records to reconcile.

## 4. Current browser workflow and integrity gaps

Source: admin-dashboard/admin-budget-receipts.js.

The module currently:
1. reads up to 200 expense rows from budget_entries;
2. reads up to 1,000 budget_entry_receipts metadata rows;
3. uploads PDF/JPEG/PNG/WebP files up to 10 MiB directly to the fixed bucket;
4. creates metadata rows after the Storage upload;
5. generates 120-second signed URLs for preview/download;
6. deletes the Storage object and then deletes the metadata row.

The client generates a path using the budget_entry_id folder and a random unique filename. The database validates the metadata row's linked expense and uploader but does **not** validate that storage_path starts with the linked budget_entry_id folder. A BFF download route must therefore read the storage path from the metadata row, confirm the linked expense, validate the path prefix and only then ask Storage to sign the object. A browser-supplied storage path or signed URL is never acceptable.

There are also non-atomic multi-resource sequences:
- Upload writes the object first, then inserts metadata. If metadata insertion fails it attempts to remove the object, but cleanup failure is only logged and can leave an orphaned object.
- Delete removes the object first, then deletes metadata. If the metadata DELETE fails, the row remains but its object is already gone. Retrying should be able to treat an already-missing object as success and complete the metadata deletion, but the current UI does not implement a durable cleanup state machine.

For those reasons, the first BFF slice exposes no upload or delete operation. Before enabling either, implement and test a fixed owner-only workflow with a server-generated object path, binary 10 MiB cap, allowed-MIME verification, metadata ownership, idempotent retry and safe partial-failure recovery. Do not bypass the existing immutable budget-entry ledger.

## 5. Proposed read-only BFF contract

### GET /api/admin/budget/expenses-and-receipts

- Call requireSwayphicsOwner("budget receipts") before any data request.
- Reject all caller query parameters.
- Use fixed PostgREST projections and filters only:
  - budget_entries: ID, description, category, amount, transaction_date, status, entry_type; entry_type = expense; order by transaction_date and created_at descending.
  - budget_entry_receipts: ID, budget_entry_id, original_filename, mime_type, size_bytes, uploaded_at. Do not return storage_path.
- Bound the server projections to 200 expenses and 1,000 receipt metadata rows; query one sentinel row beyond each cap and fail rather than silently truncate.
- Return only valid expense rows and receipt metadata linked to the returned entry IDs. Validate UUIDs, statuses, MIME types, filename lengths and size values before serializing.
- Do not return Storage object paths, access/refresh tokens, or signed URLs in the list.

### GET /api/admin/budget/receipts/:receipt_id/download

- Bind the receipt UUID to the route; no query parameters or body.
- Call requireSwayphicsOwner("budget receipt").
- Read one receipt row by ID using a fixed select. Read its linked budget entry using a fixed select and require entry_type = expense; allow posted or void so historical evidence on a voided entry remains accessible.
- Verify storage_path is a single relative object path whose first folder exactly equals budget_entry_id. Reject absolute URLs, leading slash, backslashes, dot segments, control characters, overlength paths and any mismatch.
- Call Storage create-signed-URL only for the fixed swayphics-budget-receipts bucket and the path retrieved from metadata, with expiresIn = 120.
- Verify the returned signed URL uses HTTPS, the configured Supabase origin, and the exact /storage/v1/object/sign/swayphics-budget-receipts/ path. Return URL, filename, MIME type, size and expiry only; never return storage_path.

## 6. BFF prototype implementation status

The two GET routes described in section 5 are implemented in the isolated BFF core and exact router allowlist. Node tests cover owner rejection, fixed query projections, storage-path omission, metadata-to-expense folder binding, private bucket signing, 120-second expiry and rejection of signed URLs outside the configured Supabase origin. A local Workerd runtime test covers owner-only list and preview using synthetic data. These routes are not deployed, and the existing admin-budget-receipts.js UI is not migrated.


- The production permission audit is read-only. No production schema, policy, trigger, bucket or Storage setting changed.
- The budget receipt UI remains on the prior localStorage bearer-token architecture and has not been migrated.
- The first BFF implementation slice should contain reads and signed preview only. Upload/delete remain proposed until their binary transport and partial-failure semantics are designed.
- Any future owner-only mutation must verify is_swayphics_owner() on the server for every request, not trust the user/role value returned to the browser.
- Hosted Preview with a synthetic owner/non-owner session, Storage object-not-found, malformed path and signed-URL origin cases remains a separate release gate.
