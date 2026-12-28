const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('database backup uses native custom format and rejects incomplete dumps', () => {
  const source = read('scripts/backup-swayphics-database.ps1');
  assert.match(source, /pg_dump/);
  assert.match(source, /--format=custom/);
  assert.match(source, /--lock-wait-timeout=15s/);
  assert.match(source, /Select-String[\s\S]*?warning/);
  assert.match(source, /same major version as or newer/);
  assert.match(source, /consistent snapshot/i);
  assert.doesNotMatch(source, /--schema(?:=|\s+)public\b/i);
});

test('native PostgreSQL stderr is handled across backup, verification and restore in Windows PowerShell 5.1', () => {
  const cases = [
    ['scripts/backup-swayphics-database.ps1', 'exitCode'],
    ['scripts/verify-swayphics-backup.ps1', 'exitCode'],
    ['scripts/restore-test-swayphics-backup.ps1', 'code'],
  ];
  for (const [file, exitVariable] of cases) {
    const source = read(file);
    assert.ok(source.includes('$previousErrorActionPreference = $ErrorActionPreference'), file);
    assert.ok(source.includes("$ErrorActionPreference = 'Continue'"), file);
    assert.ok(source.includes('$' + exitVariable + ' = $LASTEXITCODE'), file);
    assert.ok(source.includes('$ErrorActionPreference = $previousErrorActionPreference'), file);
    assert.ok(source.includes('$' + exitVariable + ' -ne 0'), file);
  }
  assert.ok(read('scripts/backup-swayphics-database.ps1').includes('.Length -le 0'));
});

test('Windows PowerShell 5.1 native stderr regression test is wired into CI', () => {
  const workflow = read('.github/workflows/backup-recovery-validation.yml');
  const probe = read('scripts/test-powershell-5.1-native-stderr.ps1');
  assert.match(probe, /param\(\[string\]\$ProjectRoot\)/);
  assert.match(probe, /if \(\[string\]::IsNullOrWhiteSpace\(\$ProjectRoot\)\)/);
  assert.match(probe, /\$ProjectRoot = Split-Path -Parent \$PSScriptRoot/);
  assert.doesNotMatch(probe, /param\(\[string\]\$ProjectRoot\s*=/);
  assert.ok(workflow.includes('shell: powershell'));
  assert.ok(workflow.includes('test-powershell-5.1-native-stderr.ps1'));
  assert.ok(probe.includes('[System.Management.Automation.Language.Parser]::ParseFile'));
  assert.ok(probe.includes('last built-in OID is 16383'));
  assert.ok(probe.includes('Non-zero native exit was accepted'));
});

test('backup credentials use hidden input and a restricted temporary PGPASSFILE', () => {
  const source = read('scripts/backup-swayphics-database.ps1');
  assert.match(source, /Read-Host[^\n]*-AsSecureString/);
  assert.match(source, /PGPASSFILE/);
  assert.match(source, /SetAccessRuleProtection\(\$true,\$false\)/);
  assert.match(source, /SetEnvironmentVariable\('SWAYPHICS_DATABASE_URL',\$null,'Process'\)/);
  assert.doesNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(source, /Password\s*=\s*\$connection\.Password/);
  assert.match(source, /storageObjectBytesIncluded=\$false/);
  assert.match(source, /completePlatformRecovery=\$false/);
});

test('source archive includes functions, migrations and Supabase config', () => {
  const source = read('scripts/backup-swayphics-database.ps1');
  for (const value of ['supabase\\functions', 'supabase\\migrations', 'supabase\\config.toml']) {
    assert.ok(source.includes(value), 'missing source path ' + value);
  }
  assert.match(source, /platform-source\.zip/);
  assert.match(source, /deployedFunctionParityVerified=\$false/);
});

test('integrity verifier checks SHA-256, archive entries and source ZIP', () => {
  const source = read('scripts/verify-swayphics-backup.ps1');
  assert.match(source, /Get-FileHash[^\n]*SHA256/);
  assert.match(source, /--list/);
  assert.match(source, /--file/);
  assert.match(source, /'NUL'/);
  assert.match(source, /ZipFile\]::OpenRead/);
  assert.match(source, /sequenceDefinitionCount/);
  assert.match(source, /extensionCount/);
  assert.match(source, /FullName -eq 'config.toml'/);
});

test('restore test is isolated and records bounded, stage-aware recovery results', () => {
  const source = read('scripts/restore-test-swayphics-backup.ps1');
  assert.match(source, /initdb/);
  assert.match(source, /pg_ctl/);
  assert.match(source, /127\.0\.0\.1/);
  assert.match(source, /pg-control\.log/);
  assert.match(source, /--single-transaction/);
  assert.match(source, /restore-test-/);
  assert.match(source, /function Save-RestoreResult/);
  assert.match(source, /function Set-RestoreStage/);
  assert.match(source, /restore-test-result\.json/);
  assert.match(source, /WaitForExit\(1000\)/);
  assert.match(source, /-TimeoutSeconds 1800/);
  assert.match(source, /--verbose/);
  assert.match(source, /\[switch\]\$InheritOutput/);
  assert.match(source, /-TimeoutSeconds 120 -InheritOutput/);
  assert.match(source, /if \(-not \$InheritOutput\)/);
  assert.match(source, /failureStage=\$null/);
  assert.match(source, /cleanupStage='not_required'/);
  assert.match(source, /\$result\.failureStage = \$failureStage/);
  assert.match(source, /\$result\.cleanupStage = 'stopping_cluster'/);
  assert.match(source, /\$result\.cleanupStage = 'completed'/);
  assert.match(source, /\$result\.cleanupStage = 'failed'/);
  assert.match(source, /cleanupError=\$null/);
  assert.match(source, /Execution was interrupted before completion/);
  assert.match(source, /Restore validation checks passed, but the isolated PostgreSQL server could not be stopped/);
  assert.doesNotMatch(source, /SWAYPHICS_DATABASE_URL|SUPABASE_SERVICE_ROLE_KEY|supabase\.co/i);
});

test('runbook documents non-database exclusions and validation steps', () => {
  const docs = read('docs/disaster-recovery-backup-runbook.md');
  assert.match(docs, /rejects non-zero exits and any warning in the pg_dump log/i);
  assert.match(docs, /Storage object bytes/i);
  assert.match(docs, /deployed Edge Function/i);
  assert.match(docs, /do not restore to production/i);
  assert.match(docs, /verify-swayphics-backup\.ps1/);
  assert.match(docs, /restore-test-swayphics-backup\.ps1/);
});

test('managed backup inventory uses only the read-only Management API', () => {
  const source = read('scripts/get-supabase-backup-inventory.ps1');
  assert.match(source, /api\.supabase\.com\/v1\/projects/);
  assert.match(source, /database\/backups/);
  assert.match(source, /-Method Get/);
  assert.match(source, /database:read/);
  assert.match(source, /backups_read/);
  assert.match(source, /Read-Host[^\n]*-AsSecureString/);
  assert.match(source, /readOnly = \$true/);
  assert.match(source, /pointInTimeRecoveryEnabled/);
  assert.match(source, /latestCompletedBackupUtc/);
  assert.doesNotMatch(source, /-Method Post|restore-pitr|SUPABASE_SERVICE_ROLE_KEY/i);
});

test('managed backup inventory is included in PowerShell parsing and runbook instructions', () => {
  const workflow = read('.github/workflows/backup-recovery-validation.yml');
  const docs = read('docs/disaster-recovery-backup-runbook.md');
  assert.match(workflow, /get-supabase-backup-inventory\.ps1/);
  assert.match(docs, /get-supabase-backup-inventory\.ps1/);
  assert.match(docs, /read-only Supabase Management API token/i);
  assert.match(docs, /does not download a backup, create a backup, enable PITR, restore a project or connect to Postgres/i);
});
