[CmdletBinding()]
param(
    [string[]]$ProjectRefs = @(
        'sqifhribgsqfaxgtobsa',
        'ofqofhnlzbouclvvrmzd'
    ),
    [string]$OutputRoot = (Join-Path $HOME 'Documents\Swayphics-BOF-Backups')
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Convert-UnixTimestampToUtc($Value) {
    if ($null -eq $Value) { return $null }
    $seconds = 0L
    if (-not [long]::TryParse([string]$Value,[ref]$seconds) -or $seconds -le 0) {
        return $null
    }
    try {
        return [DateTimeOffset]::FromUnixTimeSeconds($seconds).UtcDateTime.ToString('o')
    } catch {
        return $null
    }
}

$token = $null
$tokenSecure = $null
$tokenPointer = [IntPtr]::Zero
$headers = $null
try {
    $token = [Environment]::GetEnvironmentVariable('SUPABASE_ACCESS_TOKEN','Process')
    [Environment]::SetEnvironmentVariable('SUPABASE_ACCESS_TOKEN',$null,'Process')
    if ([string]::IsNullOrWhiteSpace($token)) {
        $tokenSecure = Read-Host 'Enter a read-only Supabase Management API token (input hidden)' -AsSecureString
        $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($tokenSecure)
        $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
    }
    if ([string]::IsNullOrWhiteSpace($token)) {
        throw 'A Supabase Management API token is required.'
    }
    $headers = @{
        Authorization = 'Bearer ' + $token
        Accept = 'application/json'
    }
    $token = $null

    $knownProjects = @{
        'sqifhribgsqfaxgtobsa' = 'Swayphics Web'
        'ofqofhnlzbouclvvrmzd' = 'Swayphics InnerMe Test'
    }
    $projectResults = @()
    foreach ($projectRef in $ProjectRefs) {
        $projectRef = ([string]$projectRef).Trim()
        if ($projectRef -notmatch '^[A-Za-z0-9_-]{3,64}$') {
            throw 'A project reference contains unsupported characters.'
        }

        $projectName = if ($knownProjects.ContainsKey($projectRef)) {
            $knownProjects[$projectRef]
        } else {
            $projectRef
        }
        $entry = [ordered]@{
            projectName = $projectName
            projectRef = $projectRef
            queryStatus = 'failed'
            region = $null
            walArchiveEnabled = $null
            pointInTimeRecoveryEnabled = $null
            totalBackups = $null
            completedBackups = $null
            latestCompletedBackupUtc = $null
            earliestPhysicalBackupUtc = $null
            latestPhysicalBackupUtc = $null
            backups = @()
            error = $null
        }

        try {
            $endpoint = 'https://api.supabase.com/v1/projects/{0}/database/backups' -f [Uri]::EscapeDataString($projectRef)
            $response = Invoke-RestMethod -Method Get -Uri $endpoint -Headers $headers -TimeoutSec 45 -ErrorAction Stop
            if ($null -eq $response.backups) {
                throw 'The Management API response did not include a backups array.'
            }

            $backupRows = @(
                foreach ($backup in $response.backups) {
                    [ordered]@{
                        id = [long]$backup.id
                        kind = if ([bool]$backup.is_physical_backup) { 'physical' } else { 'logical' }
                        status = [string]$backup.status
                        insertedAt = [string]$backup.inserted_at
                    }
                }
            )
            $completedRows = @($backupRows | Where-Object { $_.status -eq 'COMPLETED' } | Sort-Object insertedAt -Descending)

            $entry.queryStatus = 'success'
            $entry.region = [string]$response.region
            $entry.walArchiveEnabled = [bool]$response.walg_enabled
            $entry.pointInTimeRecoveryEnabled = [bool]$response.pitr_enabled
            $entry.totalBackups = $backupRows.Count
            $entry.completedBackups = @($backupRows | Where-Object { $_.status -eq 'COMPLETED' }).Count
            if ($completedRows.Count -gt 0) {
                $entry.latestCompletedBackupUtc = $completedRows[0].insertedAt
            }
            if ($null -ne $response.physical_backup_data) {
                $entry.earliestPhysicalBackupUtc = Convert-UnixTimestampToUtc $response.physical_backup_data.earliest_physical_backup_date_unix
                $entry.latestPhysicalBackupUtc = Convert-UnixTimestampToUtc $response.physical_backup_data.latest_physical_backup_date_unix
            }
            $entry.backups = $backupRows
        } catch {
            $statusCode = $null
            $responseProperty = $_.Exception.PSObject.Properties['Response']
            if ($responseProperty -and $null -ne $responseProperty.Value) {
                $statusProperty = $responseProperty.Value.PSObject.Properties['StatusCode']
                if ($statusProperty) {
                    try { $statusCode = [int]$statusProperty.Value } catch { $statusCode = $null }
                }
            }
            if ($statusCode -in @(401,403)) {
                $entry.error = 'Management API denied access. Use a scoped token with database:read and backups_read permission for this project.'
            } elseif ($statusCode) {
                $entry.error = 'Management API request failed with HTTP ' + $statusCode + '.'
            } else {
                $entry.error = 'Management API request failed. Check network access and the project reference.'
            }
        }
        $projectResults += [pscustomobject]$entry
    }

    New-Item -ItemType Directory -Path $OutputRoot -Force | Out-Null
    $reportPath = Join-Path $OutputRoot ('Supabase-Backup-Inventory-' + [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssZ') + '.json')
    $report = [ordered]@{
        schemaVersion = 1
        createdAtUtc = [DateTime]::UtcNow.ToString('o')
        source = 'Supabase Management API GET /v1/projects/{ref}/database/backups'
        readOnly = $true
        projectCount = $projectResults.Count
        projects = $projectResults
        limitations = @(
            'This report lists Supabase-managed backup metadata only; it does not download, create, restore or validate a backup.',
            'A completed managed backup does not replace a separate encrypted off-site logical export and restore test.',
            'Supabase Storage object bytes, project secrets, provider configuration and deployed Edge Function parity are outside this endpoint.'
        )
    }
    $report | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $reportPath -Encoding UTF8
    Write-Host 'Supabase managed backup inventory saved: ' $reportPath -ForegroundColor Green
    foreach ($project in $projectResults) {
        if ($project.queryStatus -eq 'success') {
            Write-Host ('{0}: {1} backup record(s), {2} completed; PITR={3}; region={4}' -f $project.projectName,$project.totalBackups,$project.completedBackups,$project.pointInTimeRecoveryEnabled,$project.region)
        } else {
            Write-Warning ('{0}: inventory query failed. {1}' -f $project.projectName,$project.error)
        }
    }
    if (@($projectResults | Where-Object { $_.queryStatus -ne 'success' }).Count -gt 0) {
        throw 'One or more project inventory queries failed. Review the partial report; no backup operation was performed.'
    }
} finally {
    if ($headers) { $headers.Clear() }
    $token = $null
    if ($tokenPointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer)
    }
    if ($tokenSecure) { $tokenSecure.Dispose() }
    [Environment]::SetEnvironmentVariable('SUPABASE_ACCESS_TOKEN',$null,'Process')
}
