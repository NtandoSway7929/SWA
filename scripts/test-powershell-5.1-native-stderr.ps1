[CmdletBinding()]
param([string]$ProjectRoot = (Split-Path -Parent $PSScriptRoot))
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
    # A caught probe failure leaves LASTEXITCODE non-zero; the test process itself passed.
    $global:LASTEXITCODE = 0
    Write-Host 'Windows PowerShell 5.1 native stderr regression test passed.' -ForegroundColor Green
} finally {
    Remove-Item -LiteralPath $temporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
}
