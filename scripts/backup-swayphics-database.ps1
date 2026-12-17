[CmdletBinding()]
param(
    [string]$OutputRoot = (Join-Path $HOME 'Documents\Swayphics-BOF-Backups'),
    [string]$PostgresBin = (Join-Path $env:LOCALAPPDATA 'Swayphics\PostgreSQL-17.12\pgsql\bin'),
    [string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot)
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Run this script in Windows PowerShell 5.1+ or PowerShell 7+.' }

function Get-PgTool([string]$Name) {
    $path = Join-Path $PostgresBin ($Name + '.exe')
    if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    $cmd = Get-Command ($Name + '.exe') -ErrorAction SilentlyContinue
    if (-not $cmd) { $cmd = Get-Command $Name -ErrorAction SilentlyContinue }
    if ($cmd) { return $cmd.Source }
    throw "Cannot find $Name. Set -PostgresBin to the PostgreSQL bin directory."
}
function Invoke-Pg([string]$Tool,[string[]]$Arguments,[string]$Log) {
    # Windows PowerShell 5.1 can promote redirected native stderr to a
    # NativeCommandError that terminates the script when the preference is Stop.
    # PostgreSQL writes informational output to stderr too; capture it, then
    # decide success from the process exit code rather than the stream.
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
    if ($output.Count) { $output | ForEach-Object { [string]$_ } | Add-Content -LiteralPath $Log -Encoding UTF8 }
    if ($exitCode -ne 0) { throw "$(Split-Path -Leaf $Tool) failed (exit $exitCode). Review $Log." }
    return $output
}
function Escape-PgPass([string]$Value) { $Value.Replace('\','\\').Replace(':','\:') }

$pgDump = Get-PgTool 'pg_dump'
$pgRestore = Get-PgTool 'pg_restore'
$psql = Get-PgTool 'psql'
$secureUri = $null
$uriPointer = [IntPtr]::Zero
$passFile = $null
$connection = $null
$oldEnvironment = @{}
foreach ($key in @('PGPASSFILE','PGSSLMODE','PGCONNECT_TIMEOUT','PGAPPNAME','PGPASSWORD','SWAYPHICS_DATABASE_URL')) {
    $oldEnvironment[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
}
try {
    if ([string]::IsNullOrWhiteSpace($env:SWAYPHICS_DATABASE_URL)) {
        $secureUri = Read-Host 'Enter the PostgreSQL connection URI (input hidden)' -AsSecureString
        $uriPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUri)
        $connectionUri = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($uriPointer)
    } else { $connectionUri = $env:SWAYPHICS_DATABASE_URL }

    $uri = [Uri]::new($connectionUri)
    if ($uri.Scheme -notin @('postgres','postgresql') -or -not $uri.Host -or -not $uri.AbsolutePath.Trim('/')) {
        throw 'Use a valid postgres:// or postgresql:// connection URI with host and database.'
    }
    $parts = $uri.UserInfo -split ':',2
    if ($parts.Count -ne 2) { throw 'The connection URI must include username and password.' }
    $username = [Uri]::UnescapeDataString($parts[0])
    $password = [Uri]::UnescapeDataString($parts[1])
    foreach ($value in @($username,$password)) {
        if ($value.Contains([string][char]10) -or $value.Contains([string][char]13)) { throw 'Credentials cannot contain line breaks.' }
    }
    $sslMode = 'require'
    foreach ($part in ($uri.Query.TrimStart('?') -split '&')) {
        if ($part -match '^sslmode=(.+)$') { $sslMode = [Uri]::UnescapeDataString($Matches[1]) }
    }
    if ($sslMode -notin @('require','verify-ca','verify-full')) { throw 'SSL is mandatory; use sslmode=require, verify-ca or verify-full.' }
    $connection = [pscustomobject]@{
        Host = $uri.DnsSafeHost
        Port = $(if ($uri.Port -gt 0) { $uri.Port } else { 5432 })
        Database = [Uri]::UnescapeDataString($uri.AbsolutePath.Trim('/'))
        User = $username
        Password = $password
    }
    $uri = $null
    $connectionUri = $null
    [Environment]::SetEnvironmentVariable('SWAYPHICS_DATABASE_URL',$null,'Process')

    if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) { throw "Project root not found: $ProjectRoot" }
    foreach ($relative in @('supabase\functions','supabase\migrations','supabase\config.toml')) {
        if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot $relative))) { throw "Missing source path: $relative" }
    }

    New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
    $backup = Join-Path $OutputRoot ('Swayphics-Database-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssZ'))
    New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null

    $passFile = [IO.Path]::GetTempFileName()
    $passLine = '{0}:{1}:{2}:{3}:{4}' -f (Escape-PgPass $connection.Host),$connection.Port,(Escape-PgPass $connection.Database),(Escape-PgPass $connection.User),(Escape-PgPass $connection.Password)
    $acl = Get-Acl -LiteralPath $passFile
    $acl.SetAccessRuleProtection($true,$false)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $rule = [Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','Allow')
    $acl.SetAccessRule($rule)
    Set-Acl -LiteralPath $passFile -AclObject $acl
    [IO.File]::WriteAllText($passFile,$passLine + [Environment]::NewLine,[Text.UTF8Encoding]::new($false))
    $passLine = $null
    $password = $null
    $connection.Password = $null
    $env:PGPASSFILE = $passFile
    $env:PGSSLMODE = $sslMode
    $env:PGCONNECT_TIMEOUT = '30'
    $env:PGAPPNAME = 'Swayphics-Disaster-Recovery-Backup'
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue

    $dump = Join-Path $backup 'database.dump'
    $dumpLog = Join-Path $backup 'pg_dump.log'
    $validationLog = Join-Path $backup 'pg_restore-validation.log'
    $dumpVersion = ((& $pgDump --version 2>&1) -join ' ')
    if ($LASTEXITCODE -ne 0 -or $dumpVersion -notmatch '(\d+)\.\d+') { throw 'Cannot determine pg_dump version.' }
    $clientMajor = [int]$Matches[1]
    $serverLine = Invoke-Pg $psql @('-X','-A','-t','--no-password','-h',$connection.Host,'-p',[string]$connection.Port,'-U',$username,'-d',$connection.Database,'-c','SHOW server_version;') $validationLog
    $serverVersion = (($serverLine | Select-Object -Last 1) -as [string]).Trim()
    if ($serverVersion -notmatch '^(\d+)\.\d+') { throw "Cannot parse server version: $serverVersion" }
    if ($clientMajor -lt [int]$Matches[1]) { throw 'pg_dump must be the same major version as or newer than the server.' }

    Write-Host 'Creating PostgreSQL custom-format database archive...'
    Invoke-Pg $pgDump @('--no-password','--host',$connection.Host,'--port',[string]$connection.Port,'--username',$username,'--dbname',$connection.Database,'--format=custom','--compress=6','--verbose','--lock-wait-timeout=15s','--file',$dump) $dumpLog | Out-Null
    if (Select-String -LiteralPath $dumpLog -Pattern '(?i)\bwarning\b' -Quiet) {
        throw "pg_dump produced warnings. Do not accept this archive until they are reviewed: $dumpLog"
    }
    if (-not (Test-Path -LiteralPath $dump -PathType Leaf) -or (Get-Item -LiteralPath $dump).Length -le 0) {
        throw 'pg_dump did not produce a non-empty archive.'
    }
    $toc = Invoke-Pg $pgRestore @('--list',$dump) $validationLog
    $tocText = $toc -join [Environment]::NewLine
    $tableCount = ([regex]::Matches($tocText,'(?m)^\d+;\s+\d+\s+\d+\s+TABLE\s+(?!DATA\b)')).Count
    $sequenceCount = ([regex]::Matches($tocText,'(?m)^\d+;\s+\d+\s+\d+\s+SEQUENCE\s+(?!SET\b)')).Count
    $extensionCount = ([regex]::Matches($tocText,'(?m)^\d+;\s+\d+\s+\d+\s+EXTENSION\s')).Count
    if ($tableCount -eq 0) { throw 'The archive contains no table definitions; it is not accepted.' }
    Invoke-Pg $pgRestore @('--exit-on-error','--file','NUL',$dump) $validationLog | Out-Null

    $roleRows = Invoke-Pg $psql @('-X','-A','-t','--no-password','-h',$connection.Host,'-p',[string]$connection.Port,'-U',$username,'-d',$connection.Database,'-c',"SELECT rolname FROM pg_roles WHERE rolname <> 'postgres' AND left(rolname,3) <> 'pg_' ORDER BY rolname;") $validationLog
    $extensionRows = Invoke-Pg $psql @('-X','-A','-t','--no-password','-h',$connection.Host,'-p',[string]$connection.Port,'-U',$username,'-d',$connection.Database,'-c','SELECT extname FROM pg_extension ORDER BY extname;') $validationLog
    $roles = @($roleRows | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
    $extensions = @($extensionRows | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ })
    [IO.File]::WriteAllText((Join-Path $backup 'role-inventory.json'),(@{roles=$roles;note='Names only; passwords, memberships and global grants are excluded.'} | ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $backup 'extension-inventory.json'),(@{extensions=$extensions} | ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))

    $stage = Join-Path $backup 'source-stage'
    $stageSupabase = Join-Path $stage 'supabase'
    New-Item -ItemType Directory -Path $stageSupabase -Force | Out-Null
    Copy-Item (Join-Path $ProjectRoot 'supabase\functions') (Join-Path $stageSupabase 'functions') -Recurse
    Copy-Item (Join-Path $ProjectRoot 'supabase\migrations') (Join-Path $stageSupabase 'migrations') -Recurse
    Copy-Item (Join-Path $ProjectRoot 'supabase\config.toml') (Join-Path $stageSupabase 'config.toml')
    $sourceZip = Join-Path $backup 'platform-source.zip'
    Compress-Archive -Path (Join-Path $stageSupabase '*') -DestinationPath $sourceZip -CompressionLevel Optimal
    Remove-Item $stage -Recurse -Force

    $artifacts = @{}
    foreach ($name in @('database.dump','platform-source.zip','role-inventory.json','extension-inventory.json','pg_restore-validation.log')) {
        $file = Join-Path $backup $name
        $item = Get-Item -LiteralPath $file
        $artifacts[$name] = @{bytes=[long]$item.Length;sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()}
    }
    $manifest = [ordered]@{
        schemaVersion = 1
        backupId = [guid]::NewGuid().ToString()
        createdAtUtc = [DateTime]::UtcNow.ToString('o')
        database = @{host=$connection.Host;port=$connection.Port;name=$connection.Database}
        dump = @{format='PostgreSQL custom';consistency='pg_dump consistent snapshot';tableDefinitionCount=$tableCount;sequenceDefinitionCount=$sequenceCount;extensionCount=$extensionCount;clientVersion=$dumpVersion;serverVersion=$serverVersion}
        source = @{included=@('supabase/functions','supabase/migrations','supabase/config.toml');deployedFunctionParityVerified=$false}
        artifacts = $artifacts
        coverage = @{storageObjectBytesIncluded=$false;projectSecretValuesIncluded=$false;globalRolePasswordsOrGrantsIncluded=$false;completePlatformRecovery=$false}
        verification = @{archiveListRead=$true;archivePayloadExtractedToNull=$true;sha256Recorded=$true;status='archive_created_and_verified'}
    }
    [IO.File]::WriteAllText((Join-Path $backup 'backup-manifest.json'),($manifest | ConvertTo-Json -Depth 12),[Text.UTF8Encoding]::new($false))
    @"
SWAYPHICS DATABASE BACKUP
Created UTC: $($manifest.createdAtUtc)
Backup ID: $($manifest.backupId)
Read backup-manifest.json before relying on this package.

This is a database archive plus a local source snapshot, NOT a complete platform backup. Storage object bytes, secret values, global role passwords/grants, deployed function parity, DNS, Cloudflare and hosting settings are excluded. Never commit a backup directory to Git; it may contain sensitive customer, financial and authentication data. Store it encrypted and restrict access.
"@ | Set-Content -LiteralPath (Join-Path $backup 'README.txt') -Encoding UTF8
    Write-Host "Backup created and archive integrity checked: $backup" -ForegroundColor Green
}
finally {
    if ($passFile -and (Test-Path -LiteralPath $passFile)) { Remove-Item -LiteralPath $passFile -Force -ErrorAction SilentlyContinue }
    if ($connection) { $connection.Password = $null }
    if ($uriPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($uriPointer) }
    if ($secureUri) { $secureUri.Dispose() }
    foreach ($key in $oldEnvironment.Keys) { [Environment]::SetEnvironmentVariable($key,$oldEnvironment[$key],'Process') }
    Remove-Variable connectionUri,username,password,uri -ErrorAction SilentlyContinue
}
