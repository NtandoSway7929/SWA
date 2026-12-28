[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$BackupDirectory,
    [string]$PostgresBin = (Join-Path $env:LOCALAPPDATA 'Swayphics\PostgreSQL-17.12\pgsql\bin')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
function Invoke-Pg([string]$Tool,[string[]]$Arguments) {
    # Windows PowerShell 5.1 may promote redirected native stderr to a terminating error.
    # Capture it without terminating, then use the native process exit code as authority.
    $output = @()
    $exitCode = -1
    $previousErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = @(& $Tool @Arguments 2>&1)
        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($exitCode -ne 0) { throw "$(Split-Path -Leaf $Tool) failed (exit $exitCode)." }
    return $output
}
$BackupDirectory = (Resolve-Path -LiteralPath $BackupDirectory).Path
$manifest = Get-Content -LiteralPath (Join-Path $BackupDirectory 'backup-manifest.json') -Raw | ConvertFrom-Json
if ($manifest.schemaVersion -ne 1) { throw 'Unsupported backup manifest schema version.' }
$required = @('database.dump','platform-source.zip','role-inventory.json','extension-inventory.json','pg_restore-validation.log')
foreach ($name in $required) {
    $artifact = $manifest.artifacts.$name
    if ($null -eq $artifact) { throw "Manifest entry missing: $name" }
    if ([IO.Path]::GetFileName($name) -ne $name) { throw "Unsafe artifact path: $name" }
    $path = Join-Path $BackupDirectory $name
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing artifact: $name" }
    $item = Get-Item -LiteralPath $path
    if ([long]$item.Length -ne [long]$artifact.bytes) { throw "Size mismatch: $name" }
    $hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($hash -ne ([string]$artifact.sha256).ToLowerInvariant()) { throw "SHA-256 mismatch: $name" }
}
$pgRestore = Join-Path $PostgresBin 'pg_restore.exe'
if (-not (Test-Path -LiteralPath $pgRestore -PathType Leaf)) {
    $command = Get-Command pg_restore -ErrorAction SilentlyContinue
    if ($command) { $pgRestore = $command.Source } else { throw 'pg_restore not found; set -PostgresBin.' }
}
$archive = Join-Path $BackupDirectory 'database.dump'
$toc = Invoke-Pg $pgRestore @('--list',$archive)
$tocText = $toc -join [Environment]::NewLine
$tables = ([regex]::Matches($tocText,'(?m)^\d+;\s+\d+\s+\d+\s+TABLE\s+(?!DATA\b)')).Count
$sequences = ([regex]::Matches($tocText,'(?m)^\d+;\s+\d+\s+\d+\s+SEQUENCE\s+(?!SET\b)')).Count
$extensions = ([regex]::Matches($tocText,'(?m)^\d+;\s+\d+\s+\d+\s+EXTENSION\s')).Count
if ($tables -ne [int]$manifest.dump.tableDefinitionCount -or $sequences -ne [int]$manifest.dump.sequenceDefinitionCount -or $extensions -ne [int]$manifest.dump.extensionCount) {
    throw 'Archive object counts do not match the manifest.'
}
Invoke-Pg $pgRestore @('--exit-on-error','--file','NUL',$archive) | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead((Join-Path $BackupDirectory 'platform-source.zip'))
try {
    if (-not ($zip.Entries | Where-Object FullName -eq 'config.toml')) { throw 'Source ZIP is missing config.toml.' }
    $entryCount = $zip.Entries.Count
} finally { $zip.Dispose() }
[pscustomobject]@{
    Status='verified'; BackupId=$manifest.backupId; ArtifactCount=$required.Count
    Tables=$tables; Sequences=$sequences; Extensions=$extensions
    SourceEntries=$entryCount; VerifiedAtUtc=[DateTime]::UtcNow.ToString('o')
}
