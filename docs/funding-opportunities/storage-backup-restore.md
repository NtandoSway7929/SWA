# Supabase Storage backup and restore runbook

**Project:** Swayphics Web (sqifhribgsqfaxgtobsa)  
**Scope:** Storage bucket definitions and object bytes  
**Status:** Procedure documented; no Storage objects have been exported by this commit.

## Why this is separate from the database dump

A PostgreSQL dump contains the storage.buckets and storage.objects metadata, but it does not contain the actual file bytes served by the Storage API. A recoverable project therefore needs both:

1. A full, data-bearing database archive, including Storage metadata.
2. A separate copy of every object in every Storage bucket.

Do not treat the earlier schema-only export as a database backup. Do not treat this object export as a substitute for the database archive.

## Verified inventory baseline

A read-only query of the hosted project on **14 December 2026** returned this inventory:

| Bucket | Access | Objects | Bytes |
|---|---|---:|---:|
| portfolio | Public | 11 | 20,773,708 |
| swayphics-budget-receipts | Private | 0 | 0 |
| swayphics-client-files | Private | 2 | 7,874,066 |
| swayphics-email-attachments | Private | 4 | 4,618,613 |
| swayphics-payment-proofs | Private | 1 | 749,671 |
| swayphics-payment-receipts | Private | 2 | 3,955 |
| **Total** | **6 buckets** | **20** | **34,020,013** |

Total object data is approximately **32.44 MiB**. The private buckets contain client files, email attachments, payment proofs and receipts. Treat the complete export and its manifest as confidential.

The inventory baseline is deliberately embedded in the utility below. If the bucket inventory, object count or total bytes change before the export, the script will stop or mark the result as requiring review rather than silently calling it a clean backup.

## Export procedure on Windows

The utility is a local-only script. It is not an Edge Function, browser script or deployed application feature. It uses the Supabase JavaScript Storage API to list objects recursively and download each original object without applying transformations.

### 1. Create a separate working directory

Open PowerShell:

~~~powershell
$toolDir = Join-Path $env:LOCALAPPDATA "Swayphics\storage-backup-tool"
New-Item -ItemType Directory -Force -Path $toolDir | Out-Null
Set-Location $toolDir

node --version
npm.cmd --version

npm.cmd init -y
npm.cmd install --save-exact @supabase/supabase-js
~~~

The folder is under %LOCALAPPDATA%\Swayphics, not inside either Git repository. The exact package version and dependency lockfile are recorded locally by npm.

### 2. Download the reviewed utility

~~~powershell
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/NtandoSway7929/SWA/feat/funding-business-opportunities/docs/funding-opportunities/storage-backup.mjs" -OutFile ".\backup-storage.mjs"
~~~

Review the script on GitHub before running it. To record the downloaded copy's SHA-256 locally, run Get-FileHash .\\backup-storage.mjs -Algorithm SHA256. The script contains the project reference and inventory baseline, but no credentials.

### 3. Supply the server key only to this PowerShell process

Use the project’s server-side service_role key from Supabase. Do **not** use the publishable/anon key. Do not paste the key into this chat, a source file, a command argument, Git, or a public repository.

The following PowerShell prompt accepts the key as a secure string and then exposes it only as an environment variable to the local Node process:

~~~powershell
$env:SUPABASE_URL = "https://sqifhribgsqfaxgtobsa.supabase.co"

$secureKey = Read-Host "Enter the Supabase service_role key" -AsSecureString
$keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
    $env:SUPABASE_SERVICE_ROLE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
    Remove-Variable secureKey
}

node .\backup-storage.mjs

Remove-Item Env:SUPABASE_SERVICE_ROLE_KEY, Env:SUPABASE_URL -ErrorAction SilentlyContinue
~~~

The script checks that the URL belongs to the expected project and that the six expected bucket names are present. It downloads each object one at a time, verifies its size against the Storage listing when available, calculates SHA-256, reads the saved file back to verify the local checksum, and writes a JSON manifest. The manifest records available content-type and cache-control details as well as the object paths, and it is checkpointed during the export.

### 4. Locate and inspect the output

The backup is written under:

~~~text
%LOCALAPPDATA%\Swayphics\Backups\storage-<timestamp>\
~~~

The directory contains:

- objects/<bucket>/<sha256-of-object-path>.blob: the original file bytes. The opaque filename avoids Windows path-character and path-length problems.
- manifest.json: each bucket’s settings, original object path, local file path, byte count, content type and cache-control metadata where available, timestamps and SHA-256.

A successful run should report:

~~~text
status: complete
objectCount: 20
totalBytes: 34020013
inventoryMatchesPreflight: true
~~~

The script can also report:

- complete_inventory_mismatch: files were downloaded, but the object count or downloaded byte totals differ from the 14 December inventory. Re-run the inventory query below, establish why it changed, update the baseline deliberately, and repeat or formally reconcile the export.
- incomplete: the export failed. Do not treat that directory as a completed backup. Preserve the partial manifest for diagnosis and run a fresh export after correcting the cause.

Do not rename or manually edit object files. The manifest maps each stored object back to its exact bucket and original Storage path.

## Reconcile the export against the live project

Run this read-only query in the Supabase SQL editor or through the connected SQL tool before and after the export:

~~~sql
select
  b.name as bucket_name,
  b.public as is_public,
  count(o.id)::bigint as object_count,
  coalesce(sum(
    case
      when o.metadata->>'size' ~ '^[0-9]+$'
        then (o.metadata->>'size')::bigint
      else 0
    end
  ), 0)::bigint as total_bytes,
  max(o.updated_at) as latest_object_update
from storage.buckets b
left join storage.objects o on o.bucket_id = b.id
group by b.name, b.public
order by b.name;
~~~

The before/after bucket names, object counts and total bytes should match. Avoid uploads, replacements and deletions while the export is running. Storage listing and downloading are not a single atomic snapshot; any object changes during the run can make the copy inconsistent. If the pre- and post-export inventories differ, investigate and repeat the export during a quiet period.

## Protect the backup

Supabase announced Object Versioning and Lifecycle Policies as a public alpha on 1 December 2026. This procedure does not depend on that alpha feature; it maintains an independent, downloadable copy of the original objects.

1. Keep the raw export directory private and outside Git.
2. Encrypt the complete directory, including manifest.json, using an approved AES-256 backup/archive method before sending it off-device.
3. Store a second encrypted copy in a separate, approved off-site location.
4. Keep the encryption password/key separately from both copies.
5. Calculate and record the encrypted archive’s size and SHA-256. Do not upload the raw backup or manifest to a public issue, chat, or repository.

The encrypted archive must be tested before the backup is considered protected. A checksum confirms file integrity, not that a restore works.

## Restore test required before release

The export is not a proven recovery path until it has been restored in an isolated Supabase project. Do not test by overwriting the live project.

The required order is:

1. Create a separate, disposable Supabase project for the restore drill. Record its project reference.
2. Restore the matching full database archive into that project first. This restores the Storage bucket definitions and object metadata. Supabase documents that after database restoration, bucket and file metadata appears in the new project's dashboard, but the underlying files in object storage are still absent.
3. Download the reviewed [restore-storage.mjs utility](https://github.com/NtandoSway7929/SWA/blob/feat/funding-business-opportunities/docs/funding-opportunities/restore-storage.mjs) into the same private working directory as the export utility. It is a local-only tool and is not deployed:

~~~powershell
Invoke-WebRequest -Uri "https://raw.githubusercontent.com/NtandoSway7929/SWA/feat/funding-business-opportunities/docs/funding-opportunities/restore-storage.mjs" -OutFile ".\\restore-storage.mjs"
~~~

4. Set the restore environment variables in PowerShell. Use the **target project's** service_role key, never the source project's key:

~~~powershell
$env:STORAGE_BACKUP_DIR = "C:\Path\To\Your\storage-backup-folder"
$env:RESTORE_SUPABASE_URL = "https://YOUR-ISOLATED-PROJECT-REF.supabase.co"
$env:RESTORE_TARGET_PROJECT_REF = "YOUR-ISOLATED-PROJECT-REF"

$secureKey = Read-Host "Enter the isolated restore project's service_role key" -AsSecureString
$keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
    $env:RESTORE_SUPABASE_SERVICE_ROLE_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
    Remove-Variable secureKey
}

$env:CONFIRM_ISOLATED_RESTORE = "YES"
node .\restore-storage.mjs

Remove-Item Env:STORAGE_BACKUP_DIR, Env:RESTORE_SUPABASE_URL, Env:RESTORE_TARGET_PROJECT_REF, Env:RESTORE_SUPABASE_SERVICE_ROLE_KEY, Env:CONFIRM_ISOLATED_RESTORE -ErrorAction SilentlyContinue
~~~

Replace the example path and project reference with the actual isolated restore details. The script refuses the production source project reference, requires the explicit confirmation variable, validates every local file against the manifest, checks that the restored bucket definitions and object paths exactly match the manifest, and aborts before uploading if they do not. It does not create or alter buckets and will not proceed when the database's Storage metadata has not been restored.

5. The utility uploads the original bytes at the exact bucket and objectPath. It uses upsert because a database restore brings back the Storage metadata rows while the actual object bytes are absent. It then re-downloads every object, compares byte count and SHA-256, and checks final per-bucket object counts.
6. Test representative access paths: public portfolio retrieval and authenticated/private access to client, email and payment documents. Do not expose private objects just to make a test pass.
7. Record the target project, restore date, object count, byte total, checksum results, errors and operator.

The restore utility is write-capable. Run it only against the disposable isolated target after checking the project reference and reviewing the script. Its explicit guard is a defence in depth, not a substitute for verifying the target in the dashboard.

Do not clear the production backup/recovery gate until the full database restore, Storage-object checksum checks and access-path tests have all passed.

## Relevant Supabase documentation

- [JavaScript Storage list](https://supabase.com/docs/reference/javascript/file-buckets-list)
- [JavaScript Storage download](https://supabase.com/docs/reference/javascript/file-buckets-download)
- [JavaScript Storage list buckets](https://supabase.com/docs/reference/javascript/file-buckets-listbuckets)
- [JavaScript Storage upload](https://supabase.com/docs/reference/javascript/file-buckets-upload)
- [Supabase backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
- [Supabase platform backups](https://supabase.com/docs/guides/platform/backups)
