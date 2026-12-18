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

function ConvertTo-WindowsCommandLineArgument([string]$Argument) {
    if ($null -eq $Argument) { return '""' }
    $builder = New-Object System.Text.StringBuilder
    [void]$builder.Append('"')
    $backslashes = 0
    for ($index = 0; $index -lt $Argument.Length; $index++) {
        $character = $Argument[$index]
        if ($character -eq [char]92) {
            $backslashes++
            continue
        }
        if ($character -eq [char]34) {
            for ($count = 0; $count -lt (2 * $backslashes + 1); $count++) {
                [void]$builder.Append([char]92)
            }
            [void]$builder.Append([char]34)
        } else {
            for ($count = 0; $count -lt $backslashes; $count++) {
                [void]$builder.Append([char]92)
            }
            [void]$builder.Append($character)
        }
        $backslashes = 0
    }
    for ($count = 0; $count -lt (2 * $backslashes); $count++) {
        [void]$builder.Append([char]92)
    }
    [void]$builder.Append('"')
    return $builder.ToString()
}

function Invoke-LocalPg {
    param(
        [Parameter(Mandatory=$true)][string]$Path,
        [Parameter(Mandatory=$true)][string[]]$Arguments,
        [Parameter(Mandatory=$true)][string]$Log,
        [ValidateRange(1,86400)][int]$TimeoutSeconds = 300,
        [switch]$InheritOutput
    )

    $toolName = Split-Path -Leaf $Path
    $startedAt = Get-Date
    Write-Host "[$($startedAt.ToString('HH:mm:ss'))] Running $toolName (timeout: $TimeoutSeconds seconds)." -ForegroundColor Cyan

    # The .cmd branch is used only by the Windows PowerShell 5.1 regression probe.
    # Real PostgreSQL tools are .exe files and use the bounded process runner below.
    if ([IO.Path]::GetExtension($Path) -in @('.cmd','.bat')) {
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
        if ($output.Count) {
            $output | ForEach-Object { [string]$_ } | Add-Content -LiteralPath $Log -Encoding UTF8
        }
        $global:LASTEXITCODE = $code
        if ($code -ne 0) { throw "$toolName failed (exit $code). Review $Log." }
        return $output
    }

    $process = $null
    $output = @()
    $code = -1
    $timedOut = $false
    try {
        $argumentString = (($Arguments | ForEach-Object {
            ConvertTo-WindowsCommandLineArgument ([string]$_)
        }) -join ' ')

        "[$($startedAt.ToString('o'))] START $toolName timeout=$TimeoutSeconds seconds" | Add-Content -LiteralPath $Log -Encoding UTF8

        $startInfo = New-Object System.Diagnostics.ProcessStartInfo
        $startInfo.FileName = $Path
        $startInfo.Arguments = $argumentString
        $startInfo.UseShellExecute = $false
        $startInfo.CreateNoWindow = -not $InheritOutput
        $startInfo.RedirectStandardOutput = -not $InheritOutput
        $startInfo.RedirectStandardError = -not $InheritOutput

        $process = New-Object System.Diagnostics.Process
        $process.StartInfo = $startInfo
        if (-not $process.Start()) { throw "Could not start $toolName." }

        # Do not redirect output for commands that launch detached child processes.
        # pg_ctl start can pass inherited pipe handles to the background postgres server,
        # which keeps ReadToEndAsync pending after pg_ctl itself has exited.
        $stdoutTask = $null
        $stderrTask = $null
        if (-not $InheritOutput) {
            $stdoutTask = $process.StandardOutput.ReadToEndAsync()
            $stderrTask = $process.StandardError.ReadToEndAsync()
        }
        $watch = [System.Diagnostics.Stopwatch]::StartNew()
        $nextHeartbeat = 15
        while (-not $process.WaitForExit(1000)) {
            if ($watch.Elapsed.TotalSeconds -ge $TimeoutSeconds) {
                $timedOut = $true
                try {
                    $process.Kill()
                    if (-not $process.WaitForExit(10000)) {
                        throw "$toolName did not terminate after the timeout kill request."
                    }
                } catch {
                    "[$([DateTime]::UtcNow.ToString('o'))] WARNING: Termination after timeout failed: $($_.Exception.Message)" | Add-Content -LiteralPath $Log -Encoding UTF8
                    throw "$toolName timed out after $TimeoutSeconds seconds and process termination could not be confirmed. Review $Log."
                }
                break
            }
            if ($watch.Elapsed.TotalSeconds -ge $nextHeartbeat) {
                Write-Host "$toolName is still running ($nextHeartbeat seconds elapsed)." -ForegroundColor DarkCyan
                $nextHeartbeat += 15
            }
        }
        $process.WaitForExit()
        $stdoutText = ''
        $stderrText = ''
        if (-not $InheritOutput) {
            $stdoutText = $stdoutTask.GetAwaiter().GetResult()
            $stderrText = $stderrTask.GetAwaiter().GetResult()
        }
        if (-not $timedOut) { $code = $process.ExitCode }

        $stdout = @()
        $stderr = @()
        if (-not [string]::IsNullOrEmpty($stdoutText)) { $stdout = @($stdoutText -split '\r?\n' | Where-Object { $_ -ne '' }) }
        if (-not [string]::IsNullOrEmpty($stderrText)) { $stderr = @($stderrText -split '\r?\n' | Where-Object { $_ -ne '' }) }
        $output = @($stdout) + @($stderr)

        if ($stdout.Count) { $stdout | ForEach-Object { "[stdout] $_" } | Add-Content -LiteralPath $Log -Encoding UTF8 }
        if ($stderr.Count) { $stderr | ForEach-Object { "[stderr] $_" } | Add-Content -LiteralPath $Log -Encoding UTF8 }
        if ($timedOut) {
            "[$([DateTime]::UtcNow.ToString('o'))] TIMEOUT $toolName after $TimeoutSeconds seconds." | Add-Content -LiteralPath $Log -Encoding UTF8
            throw "$toolName timed out after $TimeoutSeconds seconds. Review $Log."
        }

        "[$([DateTime]::UtcNow.ToString('o'))] EXIT $toolName code=$code elapsed=$([Math]::Round($watch.Elapsed.TotalSeconds,2))s" | Add-Content -LiteralPath $Log -Encoding UTF8
        $global:LASTEXITCODE = $code
        if ($code -ne 0) { throw "$toolName failed (exit $code). Review $Log." }
        return $output
    }
    finally {
        if ($process) {
            try { if (-not $process.HasExited) { $process.Kill(); [void]$process.WaitForExit(10000) } } catch { }
            $process.Dispose()
        }
    }
}

function Save-RestoreResult {
    $resultPath = Join-Path $root 'restore-test-result.json'
    $temporaryPath = $resultPath + '.tmp'
    $json = $result | ConvertTo-Json -Depth 8
    [IO.File]::WriteAllText($temporaryPath,$json,(New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $temporaryPath -Destination $resultPath -Force | Out-Null
}

function Set-RestoreStage([string]$Stage,[string]$Message) {
    $result.stage = $Stage
    Save-RestoreResult
    Write-Host "[$Stage] $Message" -ForegroundColor Cyan
}

$BackupDirectory = (Resolve-Path -LiteralPath $BackupDirectory).Path
Write-Host '[validate] Verifying backup artifacts before creating the isolated cluster.' -ForegroundColor Cyan
& (Join-Path $PSScriptRoot 'verify-swayphics-backup.ps1') -BackupDirectory $BackupDirectory -PostgresBin $PostgresBin | Out-Null

$manifest = Get-Content (Join-Path $BackupDirectory 'backup-manifest.json') -Raw | ConvertFrom-Json
$roles = Get-Content (Join-Path $BackupDirectory 'role-inventory.json') -Raw | ConvertFrom-Json
$extensions = Get-Content (Join-Path $BackupDirectory 'extension-inventory.json') -Raw | ConvertFrom-Json
$initdb = Get-PgTool 'initdb'
$pgCtl = Get-PgTool 'pg_ctl'
$psql = Get-PgTool 'psql'
$createdb = Get-PgTool 'createdb'
$pgRestore = Get-PgTool 'pg_restore'

$probe = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$Port)
try { $probe.Start() } catch { throw "Local restore-test port $Port is already in use." } finally { $probe.Stop() }

$root = Join-Path $BackupDirectory ('restore-test-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssfffZ'))
New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
$data = Join-Path $root 'pgdata'
$serverLog = Join-Path $root 'postgres-server.log'
$controlLog = Join-Path $root 'pg-control.log'
$restoreLog = Join-Path $root 'pg_restore.log'
$checkLog = Join-Path $root 'checks.log'
$db = 'swayphics_restore_test'
$started = $false
$restoreChecksPassed = $false
$failureStage = $null

$envKeys = @('PGHOST','PGPORT','PGDATABASE','PGUSER','PGPASSWORD','PGPASSFILE','PGSSLMODE','PGSERVICE','PGSERVICEFILE')
$savedEnvironment = @{}
foreach ($key in $envKeys) { $savedEnvironment[$key] = [Environment]::GetEnvironmentVariable($key,'Process') }
$env:PGSSLMODE = 'disable'
Remove-Item Env:PGPASSWORD,Env:PGPASSFILE,Env:PGSERVICE,Env:PGSERVICEFILE -ErrorAction SilentlyContinue

$result = [ordered]@{
    status='running'; stage='preparing'; database=$db; host='127.0.0.1'; port=$Port
    archiveSha256=$manifest.artifacts.'database.dump'.sha256
    expectedTables=[int]$manifest.dump.tableDefinitionCount
    expectedSequences=[int]$manifest.dump.sequenceDefinitionCount
    actualTables=$null; actualSequences=$null; invalidConstraints=$null; invalidIndexes=$null
    error=$null; failureStage=$null; cleanupStage='not_required'; cleanupError=$null; completedAtUtc=$null
}
Save-RestoreResult

try {
    Set-RestoreStage 'initialising_cluster' 'Creating a fresh local PostgreSQL cluster.'
    Invoke-LocalPg $initdb @('-D',$data,'--username=postgres','--encoding=UTF8','--auth-local=trust','--auth-host=trust') $controlLog -TimeoutSeconds 180 | Out-Null

    Set-RestoreStage 'starting_cluster' "Starting PostgreSQL on 127.0.0.1:$Port."
    # Mark startup as attempted so cleanup also checks/stops a server if pg_ctl times out after spawning it.
    $started = $true
    Invoke-LocalPg $pgCtl @('-D',$data,'-l',$serverLog,'-o',"-h 127.0.0.1 -p $Port -c listen_addresses=127.0.0.1",'-w','start') $controlLog -TimeoutSeconds 120 -InheritOutput | Out-Null

    $base = @('-X','-A','-t','-q','--no-password','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d','postgres')
    Set-RestoreStage 'checking_extensions' 'Checking that every required extension is available locally.'
    $available = Invoke-LocalPg $psql ($base + @('-c','SELECT name FROM pg_available_extensions ORDER BY name;')) $checkLog -TimeoutSeconds 60 | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ }
    $missing = @($extensions.extensions | Where-Object { $_ -notin $available })
    if ($missing.Count) { throw ('Missing local PostgreSQL extension packages: ' + ($missing -join ', ')) }

    Set-RestoreStage 'recreating_roles' 'Creating NOLOGIN placeholders for archived role names.'
    foreach ($name in $roles.roles) {
        $role = [string]$name
        if ([string]::IsNullOrWhiteSpace($role) -or $role -eq 'postgres' -or $role.StartsWith('pg_')) { continue }
        $literal = $role.Replace("'","''")
        $identifier = '"' + $role.Replace('"','""') + '"'
        $found = Invoke-LocalPg $psql ($base + @('-c',"SELECT 1 FROM pg_roles WHERE rolname='$literal';")) $checkLog -TimeoutSeconds 60
        if ($found -notcontains '1') {
            Invoke-LocalPg $psql ($base + @('-c',"CREATE ROLE $identifier NOLOGIN;")) $checkLog -TimeoutSeconds 60 | Out-Null
        }
    }

    Set-RestoreStage 'creating_database' "Creating isolated database $db."
    Invoke-LocalPg $createdb @('-h','127.0.0.1','-p',[string]$Port,'-U','postgres',$db) $checkLog -TimeoutSeconds 120 | Out-Null

    Set-RestoreStage 'restoring_archive' 'Restoring database.dump transactionally. Verbose progress is recorded in pg_restore.log.'
    Invoke-LocalPg $pgRestore @('--verbose','--exit-on-error','--single-transaction','--no-owner','--no-acl','--host','127.0.0.1','--port',[string]$Port,'--username','postgres','--dbname',$db,(Join-Path $BackupDirectory 'database.dump')) $restoreLog -TimeoutSeconds 1800 | Out-Null

    $tableSql = "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema');"
    $sequenceSql = "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='S' AND n.nspname NOT IN ('pg_catalog','information_schema');"

    Set-RestoreStage 'validating_objects' 'Checking restored table and sequence counts, constraints and indexes.'
    $result.actualTables = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c',$tableSql) $checkLog -TimeoutSeconds 60 | Select-Object -Last 1).Trim())
    $result.actualSequences = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c',$sequenceSql) $checkLog -TimeoutSeconds 60 | Select-Object -Last 1).Trim())
    $result.invalidConstraints = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c','SELECT count(*) FROM pg_constraint WHERE NOT convalidated;') $checkLog -TimeoutSeconds 60 | Select-Object -Last 1).Trim())
    $result.invalidIndexes = [int]((Invoke-LocalPg $psql @('-X','-A','-t','-q','-h','127.0.0.1','-p',[string]$Port,'-U','postgres','-d',$db,'-c','SELECT count(*) FROM pg_index WHERE NOT indisvalid;') $checkLog -TimeoutSeconds 60 | Select-Object -Last 1).Trim())

    if ($result.actualTables -ne $result.expectedTables) { throw 'Restored table count does not match archive inventory.' }
    if ($result.actualSequences -ne $result.expectedSequences) { throw 'Restored sequence count does not match archive inventory.' }
    if ($result.invalidConstraints -gt 0 -or $result.invalidIndexes -gt 0) { throw 'Restore contains invalid constraints or indexes; inspect checks.log.' }
    $restoreChecksPassed = $true
    $result.stage = 'restore_validated'
    Save-RestoreResult
} catch {
    $result.status = 'failed'
    $failureStage = [string]$result.stage
    $result.failureStage = $failureStage
    $result.error = $_.Exception.Message
    Write-Host "Restore test failed at stage '$failureStage': $($result.error)" -ForegroundColor Red
} finally {
    if ($result.status -eq 'running' -and -not $restoreChecksPassed) {
        $result.status = 'failed'
        $failureStage = [string]$result.stage
        $result.failureStage = $failureStage
        $result.error = "Execution was interrupted before completion at stage '$failureStage'."
    }

    if ($started) {
        try {
            $result.cleanupStage = 'stopping_cluster'
            Save-RestoreResult
            Write-Host '[cleanup] Stopping the isolated PostgreSQL cluster.' -ForegroundColor Cyan
            Invoke-LocalPg $pgCtl @('-D',$data,'-m','fast','-w','stop') $controlLog -TimeoutSeconds 120 | Out-Null
            $started = $false
            $result.cleanupStage = 'completed'
            Save-RestoreResult
        } catch {
            $result.cleanupStage = 'failed'
            $result.cleanupError = $_.Exception.Message
            if ($restoreChecksPassed -and $result.status -eq 'running') {
                $result.status = 'failed'
                $result.stage = 'cleanup'
                $failureStage = 'cleanup'
                $result.failureStage = $failureStage
                $result.error = 'Restore validation checks passed, but the isolated PostgreSQL server could not be stopped.'
            }
            Write-Host "Cleanup warning: $($result.cleanupError)" -ForegroundColor Yellow
        }
    } else {
        $result.cleanupStage = 'not_required'
    }

    foreach ($key in $savedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($key,$savedEnvironment[$key],'Process')
    }
    if ($result.status -eq 'running' -and $restoreChecksPassed -and -not $result.cleanupError) {
        $result.status = 'passed'
    }
    $result.completedAtUtc = [DateTime]::UtcNow.ToString('o')
    if ($result.status -eq 'passed') {
        $result.stage = 'completed'
    } elseif ($result.failureStage) {
        $result.stage = $result.failureStage
    }
    Save-RestoreResult
}

if ($result.status -ne 'passed') {
    throw "Local isolated restore test FAILED at stage '$($result.stage)'. Error: $($result.error). Results: $root"
}
Write-Host "Local isolated restore test passed. Results: $root" -ForegroundColor Green
