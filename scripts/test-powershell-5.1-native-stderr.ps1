[CmdletBinding()]
param([string]$ProjectRoot)
if ([string]::IsNullOrWhiteSpace($ProjectRoot)) {
    # Resolve this after the param block: Windows PowerShell 5.1 may not
    # populate $PSScriptRoot while evaluating parameter default expressions.
    $ProjectRoot = Split-Path -Parent $PSScriptRoot
}
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$temporaryRoot = Join-Path $env:TEMP ('Swayphics-NativeStderr-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporaryRoot -ErrorAction Stop | Out-Null
$successTool = Join-Path $temporaryRoot 'native-stderr-success.cmd'
$failureTool = Join-Path $temporaryRoot 'native-stderr-failure.cmd'
[IO.File]::WriteAllText($successTool, "@echo off`r
echo pg_dump: last built-in OID is 16383 1>&2`r
exit /b 0`r
", [Text.Encoding]::ASCII)
[IO.File]::WriteAllText($failureTool, "@echo off`r
exit /b 7`r
", [Text.Encoding]::ASCII)

$cases = @(
    @{File='scripts/backup-swayphics-database.ps1'; Function='Invoke-Pg'; Log=$true},
    @{File='scripts/verify-swayphics-backup.ps1'; Function='Invoke-Pg'; Log=$false},
    @{File='scripts/restore-test-swayphics-backup.ps1'; Function='Invoke-LocalPg'; Log=$true}
)
try {
    foreach ($case in $cases) {
        $scriptPath = Join-Path $ProjectRoot $case.File
        if (-not (Test-Path -LiteralPath $scriptPath -PathType Leaf)) { throw "Missing script: $scriptPath" }
        $tokens = $null
        $parseErrors = $null
        $ast = [System.Management.Automation.Language.Parser]::ParseFile($scriptPath,[ref]$tokens,[ref]$parseErrors)
        if ($parseErrors.Count -gt 0) { throw "Cannot parse $($case.File): $($parseErrors[0].Message)" }
        $functionAst = $ast.Find({
            param($node)
            $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $case.Function
        }, $true)
        if (-not $functionAst) { throw "Function $($case.Function) not found in $($case.File)." }
        if ($case.File -eq 'scripts/restore-test-swayphics-backup.ps1') {
            $argumentFunctionAst = $ast.Find({
                param($node)
                $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'ConvertTo-WindowsCommandLineArgument'
            }, $true)
            if (-not $argumentFunctionAst) { throw 'Windows command-line argument helper not found in restore script.' }
            Invoke-Expression $argumentFunctionAst.Extent.Text
        }
        Invoke-Expression $functionAst.Extent.Text

        $logPath = Join-Path $temporaryRoot (($case.File -replace '[^A-Za-z0-9]','_') + '.log')
        if ($case.File -eq 'scripts/backup-swayphics-database.ps1') {
            $successOutput = @(Invoke-Pg $successTool @('probe') $logPath)
        } elseif ($case.File -eq 'scripts/verify-swayphics-backup.ps1') {
            $successOutput = @(Invoke-Pg $successTool @('probe'))
        } else {
            $successOutput = @(Invoke-LocalPg $successTool @('probe') $logPath)
        }
        if ($LASTEXITCODE -ne 0) { throw "Successful native command was reported as exit $LASTEXITCODE in $($case.File)." }
        if (($successOutput -join [Environment]::NewLine) -notmatch 'last built-in OID is 16383') {
            throw "Native stderr was not captured by $($case.File)."
        }
        if ($case.Log -and -not (Select-String -LiteralPath $logPath -Pattern 'last built-in OID is 16383' -Quiet)) {
            throw "Native stderr was not written to the diagnostic log by $($case.File)."
        }

        $failedAsExpected = $false
        try {
            if ($case.File -eq 'scripts/backup-swayphics-database.ps1') {
                Invoke-Pg $failureTool @('probe') $logPath | Out-Null
            } elseif ($case.File -eq 'scripts/verify-swayphics-backup.ps1') {
                Invoke-Pg $failureTool @('probe') | Out-Null
            } else {
                Invoke-LocalPg $failureTool @('probe') $logPath | Out-Null
            }
        } catch {
            $failedAsExpected = $true
        }
        if (-not $failedAsExpected) { throw "Non-zero native exit was accepted by $($case.File)." }
    }
    # Exercise the .exe process runner used for PostgreSQL tools, including stderr,
    # non-zero exit handling, argument quoting, and command timeouts under Windows PowerShell 5.1.
    $nativePowerShell = Join-Path $PSHOME 'powershell.exe'
    $runnerLog = Join-Path $temporaryRoot 'restore-process-runner.log'
    $successCommand = "[Console]::Error.WriteLine('process-runner diagnostic stderr'); [Console]::WriteLine('process-runner stdout'); exit 0"
    $runnerOutput = @(Invoke-LocalPg $nativePowerShell @('-NoLogo','-NoProfile','-NonInteractive','-Command',$successCommand) $runnerLog -TimeoutSeconds 30)
    if ($global:LASTEXITCODE -ne 0) { throw "Successful .exe process runner returned exit $global:LASTEXITCODE." }

    # Exercise inherited console handles: this is required for pg_ctl start because
    # its detached postgres child otherwise inherits redirected stdout/stderr pipes.
    $inheritCommand = "[Console]::WriteLine('inherited-output process completed'); exit 0"
    Invoke-LocalPg $nativePowerShell @('-NoLogo','-NoProfile','-NonInteractive','-Command',$inheritCommand) $runnerLog -TimeoutSeconds 30 -InheritOutput | Out-Null
    if ($global:LASTEXITCODE -ne 0) { throw "Inherited-output process runner returned exit $global:LASTEXITCODE." }
    if (($runnerOutput -join [Environment]::NewLine) -notmatch 'process-runner diagnostic stderr') {
        throw 'The .exe process runner did not capture native stderr.'
    }
    if (-not (Select-String -LiteralPath $runnerLog -Pattern 'process-runner diagnostic stderr' -Quiet)) {
        throw 'The .exe process runner did not write stderr to its log.'
    }

    $runnerFailureCommand = "[Console]::Error.WriteLine('process-runner simulated failure'); exit 7"
    $runnerFailureCaught = $false
    try {
        Invoke-LocalPg $nativePowerShell @('-NoLogo','-NoProfile','-NonInteractive','-Command',$runnerFailureCommand) $runnerLog -TimeoutSeconds 30 | Out-Null
    } catch {
        $runnerFailureCaught = $true
    }
    if (-not $runnerFailureCaught -or $global:LASTEXITCODE -ne 7) {
        throw 'The .exe process runner did not reject the simulated non-zero exit.'
    }

    $timeoutCommand = 'Start-Sleep -Seconds 3'
    $timeoutCaught = $false
    try {
        Invoke-LocalPg $nativePowerShell @('-NoLogo','-NoProfile','-NonInteractive','-Command',$timeoutCommand) $runnerLog -TimeoutSeconds 1 | Out-Null
    } catch {
        $timeoutCaught = $_.Exception.Message -match 'timed out after 1 seconds'
    }
    if (-not $timeoutCaught -or -not (Select-String -LiteralPath $runnerLog -Pattern 'TIMEOUT powershell.exe after 1 seconds' -Quiet)) {
        throw 'The .exe process runner did not enforce and log its timeout.'
    }

    # A caught probe failure leaves LASTEXITCODE non-zero; the test process itself passed.
    $global:LASTEXITCODE = 0
    Write-Host 'Windows PowerShell 5.1 native stderr regression test passed.' -ForegroundColor Green
} finally {
    Remove-Item -LiteralPath $temporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
}
