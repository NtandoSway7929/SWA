# Admin and client uploaded-file security review

**Status:** Candidate-branch source review and regression checks. Not a penetration test, malware scan, production audit or release approval.

**Candidate:** `poc/bof-phase4-open-source-reconciled-main`

## Scope

This increment reviewed the client onboarding upload endpoint, the administrator onboarding-asset retrieval and preview module, bank-transfer proof upload/preview handling, and the client portal's signed-document preview policy.

No production Storage objects, production database records, service-role keys, or authenticated staging browser session were accessed. A connected browser context and verifiable staging backend were not available in this session.

## Confirmed upload-boundary changes

### Client onboarding assets

The candidate uploader now:

- Reads the multipart request body as a bounded stream before calling `formData()`, rejecting bodies above the 100 MB file-batch limit plus 1 MB of multipart overhead.
- Retains the existing limits of 20 files, 15 MB per file and 100 MB total file bytes.
- Removes SVG from the allow-list and from both client-portal file-input accept attributes.
- Checks the leading file signature against the declared MIME type before storing a file. The accepted types are PDF, JPEG, PNG, WEBP, GIF, ZIP, DOCX and legacy DOC.
- Uses the normalised, validated MIME type as the Storage content type and metadata value.
- Removes CR, LF and NUL characters from the stored display filename.

The byte-signature checks are format markers, not full document parsers. ZIP/DOCX validation checks the ZIP container signature, not the internal package structure. No antivirus, macro analysis, archive expansion or content-disarm/reconstruction service is implemented.

### Administrator asset preview and download

The admin onboarding-asset viewer now:

- Accepts signed URLs only from the expected Supabase origin and exact `swayphics-client-files` signed-object path.
- Rejects credentials and fragments in signed URLs.
- Shows previews only for PDF and raster JPEG/PNG/WEBP/GIF files.
- Requires the returned object MIME type to match the stored MIME type and checks the leading bytes before creating an image or PDF preview.
- Restricts signed URLs to the expected Supabase origin and the exact private storage bucket path, rejecting userinfo and fragments.
- Does not preview SVG, even if an older database row says `image/svg+xml`.
- Sanitises filenames passed as the signed download disposition name.

A failed or mismatched preview is refused; a download remains available through the signed storage response.

### Bank-transfer proof

The existing Edge Function already enforces a 5 MB limit, an allow-list of PDF/JPEG/PNG/WEBP, and leading-byte signature checks before storing proof into the private `swayphics-payment-proofs` bucket.

The administrator proof viewer now requires the exact bucket path on the expected Supabase origin, and rejects signed URLs containing credentials or fragments. The Edge Function returns the recorded proof MIME type with the signed link; the browser checks that the object response MIME matches and that the leading bytes match the PDF/JPEG/PNG/WEBP signature before rendering. The storage response remains a short-lived signed URL.

### Client portal shared documents

The browser and document Edge Function now classify previewable client documents using explicit MIME types only. Before preview, the browser fetches the signed object, checks that the returned MIME matches the stored MIME and validates the leading PDF/raster signature. It then renders from a temporary blob URL and revokes that URL when the preview closes or is replaced:

- PDF: `application/pdf`
- Images: `image/jpeg`, `image/png`, `image/webp`, `image/gif`

SVG, other image MIME types, unknown MIME types and a filename ending in `.pdf` without a PDF MIME type are treated as ordinary downloadable files, not previewable documents. The portal's signed-URL validation also requires the expected private bucket path and Supabase origin.

The administrator `client_documents` uploader was inspected at source level. Its regression checks and the database-side ownership/Storage tests now pass in isolated CI. The database workflow applies the actual document-storage SQL section from `supabase/swayphics-dashboard-upgrades.sql` to a disposable local Supabase stack; 25 pgTAP assertions cover client/project association, Storage path constraints, admin-only metadata access, the private bucket, its 20 MB limit and its allowed MIME list. This is not a signed-in browser upload, and existing stored objects have not been retroactively content-inspected.

## Regression coverage

The candidate adds or extends:

- `scripts/client-onboarding-assets.test.cjs` for upload MIME/signature checks, multipart request limits, filename normalisation and admin preview signatures.
- `scripts/bank-transfer-review.test.cjs` for bank proof upload/preview signatures, response MIME matching and exact signed-URL bucket boundaries.
- `scripts/client-portal-phase-5.test.cjs` for strict server/client MIME preview classification, response-byte/MIME checks, and the administrator client-document upload contract.
- `supabase/tests/admin-client-document-upload.test.sql` for 25 database assertions covering the document table, trigger, client/project ownership, Storage paths, admin-only access, bucket privacy, size limit and allowed MIME types.
- The disposable database workflow to apply the four Phase 4 evidence migrations and the actual document-storage SQL block, then execute all five pgTAP files.
- The open-source bridge workflow to execute the provider/privacy, uploader, bank-transfer, portal and BOF regression tests and Deno type-check the modified upload, admin-assets, bank-transfer and client-document Edge Functions.

**Verified CI evidence for candidate commit `b767e6f348ac7d4871414c1faada1ebd5f287f11`:** the open-source bridge workflow passed both jobs ([run 46844545535](https://github.com/NtandoSway7929/SWA/actions/runs/46844545535)); the isolated database QA workflow passed all five pgTAP files, 122 assertions total ([run 46844545581](https://github.com/NtandoSway7929/SWA/actions/runs/46844545581)). These runs used a disposable local Supabase stack and synthetic fixtures, not production or a cloud staging project.

## Remaining verification

1. **Signed-in browser/staging walkthrough:** not run. The connected browser service reported that the originating browser context was unavailable. No isolated staging backend or staging administrator session was verified.
2. **PDF browser behaviour:** iframe rendering, response headers, content disposition and object-preview lifecycle still require a real browser test against isolated Storage objects.
3. **Previously stored files:** the new onboarding upload signature checks do not retroactively inspect existing Storage objects. SVG and unsupported MIME types are no longer previewed in the reviewed admin asset component, but older stored documents still need a migration/retention decision if they should be reclassified or deleted.
4. **Malware and active document content:** signature validation does not establish that a PDF, Office document or ZIP is benign. ZIP/DOCX content is not unpacked or deeply parsed; files can still contain malicious payloads for a downstream application or end user.
5. **Administrator `client_documents` upload:** the actual `admin-workspace.js` path is source-reviewed and its regression contracts pass. It rejects empty or over-20-MB files, permits only PDF/JPEG/PNG/GIF/WEBP, checks leading signatures, validates client/project UUIDs, sanitises filenames and records the normalised MIME. The database trigger independently enforces same-client project ownership and a single-level client storage directory. The SQL explicitly revokes table privileges from `PUBLIC` and `anon`, then grants the required CRUD permissions to `authenticated` under admin-only RLS. The private `swayphics-client-files` bucket applies a 20-MB object limit and preserves DOC/DOCX/ZIP MIME metadata required by onboarding. Its object policies remain admin-only for read/insert/update/delete. **Residual limitation:** direct Storage calls by a valid administrator can bypass the dashboard's signature check; bucket MIME metadata is not proof of file content. No malware scanning or retroactive inspection is implemented.
6. **CI status:** verified on candidate commit `b767e6f348ac7d4871414c1faada1ebd5f287f11`. The bridge run `46844545535` and isolated database run `46844545581` both completed successfully. The database run executed 122 pgTAP assertions across the four BOF evidence suites and the new 25-test administrator upload suite. The signed-in browser/staging test is still outstanding.

No production deployment, merge, PR update, Storage policy change, migration, Edge Function deployment or production data operation was performed.
