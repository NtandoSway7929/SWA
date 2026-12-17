[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$BackupDirectory,
    [string]$PostgresBin = (Join-Path $env:LOCALAPPDATA 'Swayphics\PostgreSQL-17.12\pgsql\bin'),
    [ValidateRange(1024,65535)][int]$Port = 55432
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
function Get-PgTool([string]$Name) {
    $path = Join-Path $PostgresBin ($Name + '.exe')
    if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    $command = Get-Command $Name -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    throw "$Name not found; set -PostgresBin."
}
function Invoke-LocalPg([string]$Path,[string[]]$Arguments,[string]$Log) {
    # Windows PowerShell 5.1 may promote redirected native stderr to a terminating error.
    # Capture it without terminating, then use the native process exit code as authority.
    $output = @()
    $code = -1
    $previousErrorActionPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        $output = @(& $Path @Arguments 2>&1)
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($output.Count) { $output | ForEach-Object { [string]$_ } | Add-Content -LiteralPath $Log -Encoding UTF8 }
    if ($code -ne 0) { throw "$(Split-Path -Leaf $Path) failed (exit $code). Review $Log." }
    return $output
}
$BackupDirectory = (Resolve-Path -LiteralPath $BackupDirectory).Path
& (Join-Path $PSScriptRoot 'verify-swayphics-backup.ps1') -BackupDirectory $BackupDirectory -PostgresBin $PostgresBin | Out-Null
$manifest = Get-Content (Join-Path $BackupDirectory 'backup-manifest.json') -Raw | ConvertFrom-Json
$roles = Get-Content (Join-Path $BackupDirectory 'role-inventory.json') -Raw | ConvertFrom-Json
$extensions = Get-Content (Join-Path $BackupDirectory 'extension-inventory.json') -Raw | ConvertFrom-Json
$initdb = Get-PgTool 'initdb'; $pgCtl = Get-PgTool 'pg_ctl'; $psql = Get-PgTool 'psql'
$createdb = Get-PgTool 'createdb'; $pgRestore = Get-PgTool 'pg_restore'
$probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$Port)
try { $probe.Start() } catch { throw "Local restore-test port $Port is already in use." } finally { $probe.Stop() }
$root = Join-Path $BackupDirectory ('restore-test-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssZ'))
New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
$data = Join-Path $root 'pgdata'
$serverLog = Join-Path $root 'postgres-server.log'
$controlLog = Join-Path $root 'pg-control.log'
$restoreLog = Join-Path $root 'pg_restore.log'
$checkLog = Join-Path $root 'checks.log'
$db = 'swayphics_restore_test'
$started = $false
$envKeys = @('PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGPASSFILE','PGSSLMODE','PGSERVICE','PGSERVICEFILE')
$savedEnvironment = @{}
foreach ($key in $envKeys) { $savedEnvironment[$key] = [Environment]::GetEnvironmentVariable($key,'Process') }
$env:PGSSLMODE = 'disable'
Remove-Item Env:PGPASSWORD,Env:PGPASSFILE,Env:PGSERVICE,Env:PGSERVICEFILE -ErrorAction SilentlyContinue
$result = [ordered]@{
    status='running'; database=$db; host='127.0.0.1'; port=$Port
    archiveSha256=$manifest.artifacts.'database.dump'.sha256
    expectedTables=[int]$manifest.dump.tableDefinitionCount
    expectedSequences=[int]$manifest.dump.sequenceDefinitionCount
    actualTables=$null; actualSequences=$null; invalidConstraints=$null; invalidIndexes=$null
    error=$null; completedAtUtc=$null
}
try {
    Invoke-LocalPg $initdb @('-D',$data,'--username=postgres','--encoding=UTF8','--auth-local=trust','--auth-host=trust') $controlLog | Out-Null
    Invoke-LocalPg $pgCtl @('-D',$data,'-l',$serverLog,'-o',"-h 127.0.0.1 -p $Port -c listen_addresses=127.0.0.1",'-w','start') $controlLog | Out-Null
    $started = $true
    $base = @('-X','-A','-t','-q','--no-password','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d','postgres')
    $available = Invoke-LocalPg $psql ($base + @('-c','SELECT name FROM pg_available_extensions ORDER BY name;')) $checkLog |
        ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ }
    $missing = @($extensions.extensions | Where-Object { $_ -notin $available })
    if ($missing.Count) { throw ('Missing local PostgreSQL extension packages: ' + ($missing -join ', ')) }
    foreach ($name in $roles.roles) {
        $role = [string]$name
        if ([string]::IsNullOrWhiteSpace($role) -or $role -eq 'postgres' -or $role.StartsWith('pg_')) { continue }
        $literal = $role.Replace("'","''")
        $identifier = '"' + $role.Replace('"','""') + '"'
        $found = Invoke-LocalPg $psql ($base + @('-c',"SELECT 1 FROM pg_roles WHERE rolname='$literal';")) $checkLog
        if ($found -notcontains '1') {
            Invoke-LocalPg $psql ($base + @('-c',"CREATE ROLE $identifier NOLOGIN;")) $checkLog | Out-Null
        }
    }
    Invoke-LocalPg $createdb @('-h','127.0.0.1','-p',[string]$Port,'-U','postgres',$db) $checkLog | Out-Null
    Invoke-LocalPg $pgRestore @('--exit-on-error','--single-transaction','--no-owner','--no-acl','--host','127.0.0.1','--port',[string]$Port,'--username','postgres','--dbname',$db,(Join-Path $BackupDirectory 'database.dump')) $restoreLog | Out-Null

    $tableSql = "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema');"
    $sequenceSql = "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname NOT IN ('pg_catalog','information_schema');"
    $result.actualTables = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c',$tableSql) $checkLog | Select-Object -Last 1).Trim())
    $result.actualSequences = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c',$sequenceSql) $checkLog | Select-Object -Last 1).Trim())
    $result.invalidConstraints = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c','SELECT count(*) FROM pg_constraint WHERE NOT convalidated;') $checkLog | Select-Object -Last 1).Trim())
    $result.invalidIndexes = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c','SELECT count(*) FROM pg_index WHERE NOT indisvalid;') $checkLog | Select-Object -Last 1).Trim())
    if ($result.actualTables -ne $result.expectedTables) { throw 'Restored table count does not match archive inventory.' }
    if ($result.actualSequences -ne $result.expectedSequences) { throw 'Restored sequence count does not match archive inventory.' }
    if ($result.invalidConstraints -gt 0 -or $result.invalidIndexes -gt 0) { throw 'Restore contains invalid constraints or indexes; inspect checks.log.' }
    $result.status = 'passed'
} catch {
    $result.status = 'failed'
    $result.error = $_.Exception.Message
    throw
} finally {
    if ($started) {
        try { Invoke-LocalPg $pgCtl @('-D',$data,'-m','fast','-w','stop') $controlLog | Out-Null }
        catch { $result.status='failed'; $result.error=$_.Exception.Message + '; local server stop failed. Inspect pg-control.log.' }
    }
    foreach ($key in $savedEnvironment.Keys) { [Environment]::SetEnvironmentVariable($key,$savedEnvironment[$key],'Process') }
    $result.completedAtUtc = [DateTime]::UtcNow.ToString('o')
    $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $root 'restore-test-result.json') -Encoding UTF8
}
if ($result.status -ne 'passed') { throw "Local restore test did not pass. Results: $root" }
Write-Host "Local isolated restore test passed. Results: $root" -ForegroundColor Green
