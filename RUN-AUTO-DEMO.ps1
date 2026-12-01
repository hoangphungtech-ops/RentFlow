[CmdletBinding()]
param(
    [string]$Origin = $(if ($env:RENTFLOW_DEMO_ORIGIN) { $env:RENTFLOW_DEMO_ORIGIN } else { 'http://127.0.0.1:32516' }),
    [switch]$Verify,
    [string]$EvidenceDirectory
)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node -ErrorAction Stop).Source
$credential = Join-Path $env:LOCALAPPDATA 'RentFlow/demo-password.dpapi'

function Test-RentFlowHealth {
    try {
        (Invoke-WebRequest -Uri ($Origin.TrimEnd('/') + '/api/health') -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200
    } catch { $false }
}

if (-not (Test-RentFlowHealth)) {
    if ($Origin.TrimEnd('/') -ne 'http://127.0.0.1:32516') { throw 'RentFlow is unavailable at the requested origin.' }
    $docker = (Get-Command docker -ErrorAction Stop).Source
    & $docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) {
        & $docker desktop start --detach *> $null
        if ($LASTEXITCODE -ne 0) { throw 'Cannot start Docker Desktop.' }
    }
    $engineReady = $false
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        & $docker info --format '{{.ServerVersion}}' *> $null
        if ($LASTEXITCODE -eq 0) { $engineReady = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $engineReady) { throw 'Docker Desktop did not become ready.' }
    & $docker start rentflow-deepqa-1201-mysql-1 rentflow-deepqa-1201-api-1 rentflow-deepqa-1201-web-1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'The existing RentFlow QA containers are unavailable.' }
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        if (Test-RentFlowHealth) { break }
        Start-Sleep -Seconds 2
    }
    if (-not (Test-RentFlowHealth)) { throw 'RentFlow QA did not become healthy.' }
}

$env:RENTFLOW_DEMO_ORIGIN = $Origin
$passwordFromLocalStore = -not $env:DEMO_PASSWORD
try {
    if ($passwordFromLocalStore) {
        $secret = if (Test-Path -LiteralPath $credential) {
            (Get-Content -LiteralPath $credential -Raw).Trim() | ConvertTo-SecureString
        } else {
            Read-Host 'RentFlow demo password' -AsSecureString
        }
        try { $env:DEMO_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password }
        finally { $secret.Dispose() }
    }
    $arguments = @((Join-Path $PSScriptRoot 'scripts/auto-demo/run-auto-demo.cjs'))
    if ($Verify) { $arguments += '--verify' }
    if ($EvidenceDirectory) { $arguments += @('--evidence', $EvidenceDirectory) }
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { throw "RentFlow automatic demo failed (exit $LASTEXITCODE)." }
}
finally {
    if ($passwordFromLocalStore) { Remove-Item Env:DEMO_PASSWORD -ErrorAction SilentlyContinue }
}
