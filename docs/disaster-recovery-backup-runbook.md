# Swayphics backup and local recovery test runbook

## Safety boundary

This workflow creates a logical PostgreSQL custom-format archive, verifies artifact hashes and archive readability, captures selected Supabase source files, and offers a local restore test. The backup reads the configured database but does not write to it. The restore test creates a new PostgreSQL cluster which listens only on 127.0.0.1 and restores into a fresh local database.

Do not use a production database or run this workflow until the proposed scripts have been reviewed and tested. No script in CI connects to Supabase or receives production credentials.

A successful database archive is **not** a complete Swayphics platform backup. The manifest records these omissions explicitly.

## Requirements

- Windows PowerShell 5.1 or PowerShell 7.
- PostgreSQL client and server binaries: pg_dump, pg_restore, psql, initdb, pg_ctl and createdb.
- A current Swayphics repository checkout containing supabase/functions, supabase/migrations and supabase/config.toml.
- A PostgreSQL connection URI for a database account with permission to read all objects intended for backup.

The scripts default to the PostgreSQL 17.12 binaries previously installed at %LOCALAPPDATA%\Swayphics\PostgreSQL-17.12\pgsql\bin. Use the -PostgresBin parameter to override this path. The backup script requires pg_dump from the same or a newer PostgreSQL major version than the server.

## Inspect Supabase-managed backup inventory (read-only)

The Swayphics Supabase organisation is currently on the Free plan. Supabase's current platform documentation states that automatic daily database backups are provided for Pro, Team and Enterprise projects, and recommends regular CLI exports plus off-site copies for Free projects. Do not assume that a managed daily backup exists for a Free project.

To inspect the backup metadata reported by Supabase for Swayphics Web and InnerMe Test, run:

    .\scripts\get-supabase-backup-inventory.ps1

The script requests a read-only Supabase Management API token through hidden input. A token can instead be provided in the current PowerShell process as `SUPABASE_ACCESS_TOKEN`; the script removes that process environment value before making requests. Use a scoped token that has `database:read` and the fine-grained `backups_read` permission for both project references. Do not store the token in the repository, command history, or inventory report.

The script calls only:

    GET https://api.supabase.com/v1/projects/{ref}/database/backups

It records the reported project region, WAL archive/PITR flags, backup record IDs, type, status and insertion time, plus the available physical-backup time window. The report is written under the selected output folder (by default Documents\Swayphics-BOF-Backups). HTTP 401/403 responses are reported as permission failures; they are not interpreted as proof that no backups exist.

**This is inventory, not backup creation or recovery evidence.** The endpoint returns metadata only. The script does not download a backup, create a backup, enable PITR, restore a project or connect to Postgres. A completed managed backup record does not prove that an off-site export exists or that a restore has succeeded. Treat the report as internal infrastructure evidence.

## 1. Create a database backup

Run from the repository root:

    .\scripts\backup-swayphics-database.ps1

The script prompts for the PostgreSQL URI with hidden input. Alternatively, set SWAYPHICS_DATABASE_URL only in the current PowerShell process. Do not pass the URI as a command-line argument, save it in the repository, or put it in logs.

The database password is written to a temporary PGPASSFILE restricted to the current Windows identity, then removed in the cleanup block. The script temporarily configures SSL and PostgreSQL connection environment variables and restores the previous values when it exits.

The archive is produced in PostgreSQL custom format using pg_dump's consistent-snapshot behaviour. The script rejects non-zero exits and any warning in the pg_dump log, requires a non-empty archive, reads the archive table of contents and extracts its payload to the Windows NUL device. It then writes a manifest with object counts, artifact sizes and SHA-256 digests.

The source ZIP contains the local checkout of supabase/functions, supabase/migrations and supabase/config.toml. It does not establish that deployed Edge Function code matches the checkout.

The archive may contain customer, financial, authentication and other sensitive records. Store the output encrypted, keep an off-device copy and restrict access. Never commit a backup directory to Git.

## 2. Verify the backup

Use the directory printed by the backup script:

    .\scripts\verify-swayphics-backup.ps1 -BackupDirectory "C:\path\to\Swayphics-Database-YYYYMMDD-HHMMSSZ"

The verifier recalculates each artifact's SHA-256 hash and size, checks PostgreSQL table/sequence/extension counts against the manifest, extracts the archive payload and checks that the source ZIP contains config.toml. Hash verification confirms that files match their manifest values; it does not prove source database completeness.

## 3. Run an isolated local restore test

    .\scripts\restore-test-swayphics-backup.ps1 -BackupDirectory "C:\path\to\Swayphics-Database-YYYYMMDD-HHMMSSZ"

The script verifies the backup first, checks that local extension packages are available, starts a new local database cluster bound only to 127.0.0.1, recreates database role names as NOLOGIN placeholders, and restores the archive in a single transaction. It then compares table and sequence counts and checks for invalid constraints and indexes. The server is stopped at the end; the restore-test directory and logs are retained for inspection.

The default local test port is 55432. Choose another port with -Port if it is already occupied. If an extension is unavailable locally, the restore test fails and lists the missing extension packages. A missing-extension result is not a successful restore.

The restore runner prints each stage and writes or refreshes restore-test-result.json throughout execution. In a failed run, `stage` and `failureStage` preserve the operation that failed; cleanup is reported separately in `cleanupStage` (`not_required`, `stopping_cluster`, `completed` or `failed`) and `cleanupError`. A successful run ends with `status=passed` and `stage=completed`. Native PostgreSQL commands run with explicit timeouts: 60 seconds for individual SQL checks, 120 seconds for server start/stop and database creation, 180 seconds for initdb, and 30 minutes for pg_restore. Long-running commands emit a heartbeat every 15 seconds; pg_restore runs in verbose mode and records its output in pg_restore.log. The test directory also contains pg-control.log, checks.log and postgres-server.log as applicable.

If execution is interrupted, inspect the newest restore-test directory and its restore-test-result.json before retrying. A result with status=running or status=failed is not a successful restore. Preserve the original error and any cleanupError separately. Do not delete the test directory until the cause has been reviewed and any temporary local PostgreSQL server has been confirmed stopped.

## Included and excluded coverage

| Component | Coverage |
|---|---|
| Database objects and rows visible to the backup account | PostgreSQL custom-format archive |
| Database extension definitions | In archive; matching extension binaries required for local restore |
| Database role names | Names inventoried; passwords, memberships and global grants excluded |
| Supabase function source, migrations and config | Local repository source ZIP |
| Supabase Storage object bytes | Not included; export and test separately |
| Supabase Storage metadata | Only to the extent stored in PostgreSQL and visible to the backup role |
| Deployed Edge Function parity | Not verified by local source ZIP |
| Supabase secrets, Auth signing secrets and provider credentials | Not included |
| Cloudflare, DNS, GitHub and hosting settings | Not included |

Storage objects require a separate authenticated export and restore exercise. Secret values must be managed through a secure inventory and re-provisioning/rotation procedure; do not place them in these backup artifacts.

## Operational controls

- Review the manifest after every backup and confirm that expected schemas and objects are present.
- Do not mark a backup as recovery-ready until the verifier and local restore test both pass.
- Retain multiple dated generations under an approved retention policy and keep an encrypted off-device copy.
- Periodically restore a recent generation and retain the restore result and logs.
- CI only parses the PowerShell scripts and runs Node contract tests. It never connects to Supabase.
- Do not restore to production from this workflow. Production recovery requires a separate reviewed procedure, a verified backup and explicit authorization.
