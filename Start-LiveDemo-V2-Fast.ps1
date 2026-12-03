[CmdletBinding()]
param(
    [string]$Origin = $(if ($env:RENTFLOW_DEMO_ORIGIN) { $env:RENTFLOW_DEMO_ORIGIN } else { 'http://127.0.0.1:32516' }),
    [switch]$Verify,
    [string]$EvidenceDirectory
)
$ErrorActionPreference = 'Stop'
& python -c "import cv2"
if ($LASTEXITCODE -ne 0) { throw 'V2 requires Python with OpenCV to verify the displayed VietQR.' }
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

$uri = [uri]$Origin
if ($uri.Port -ne 32516 -or $uri.Scheme -ne 'http' -or $uri.Host -notin @('127.0.0.1','localhost')) {
    throw 'The booking demo may only write to the local QA Web on port 32516.'
}
$qaProject = & docker inspect --format '{{json .Config.Labels}}' rentflow-deepqa-1201-web-1
if ($LASTEXITCODE -ne 0 -or ($qaProject | ConvertFrom-Json).'com.docker.compose.project' -ne 'rentflow-deepqa-1201') { throw 'Cannot verify the QA project.' }
$qaBinding = & docker port rentflow-deepqa-1201-web-1 3000/tcp
if ($LASTEXITCODE -ne 0 -or $qaBinding -notcontains '127.0.0.1:32516') { throw 'The QA Web is not bound to port 32516.' }
$env:RENTFLOW_QA_VERIFIED = '1'
$env:RENTFLOW_DEMO_ORIGIN = $Origin
$passwordFromLocalStore = -not $env:DEMO_PASSWORD
$liveLock = $null
$ownsLiveLock = $false
try {
    $liveLock = New-Object System.Threading.Mutex($false, 'Local\RentFlow.LiveDemo.QA32516')
    try { $ownsLiveLock = $liveLock.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $ownsLiveLock = $true }
    if (-not $ownsLiveLock) { throw 'A RentFlow Live demo is already open.' }
    $freeMiB = [math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)
    Write-Host "Free physical RAM before launching Edge: $freeMiB MiB"
    if ($passwordFromLocalStore) {
        $secret = if (Test-Path -LiteralPath $credential) {
            (Get-Content -LiteralPath $credential -Raw).Trim() | ConvertTo-SecureString
        } else {
            Read-Host 'RentFlow demo password' -AsSecureString
        }
        try { $env:DEMO_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password }
        finally { $secret.Dispose() }
    }
    $arguments = @((Join-Path $PSScriptRoot 'scripts/auto-demo/run-auto-demo-v2-fast-final.cjs'))
    $arguments += '--live'
    if ($Verify) { $arguments += '--verify' }
    if (-not $EvidenceDirectory) {
        $EvidenceDirectory = Join-Path $PSScriptRoot ('evidence/live-demo-v2-fast-final/' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
    }
    $arguments += @('--evidence', $EvidenceDirectory)
    $env:RENTFLOW_FINAL_HISTORY = Join-Path $PSScriptRoot 'evidence/fast-final-rotation'
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { throw "RentFlow Live Demo V2 Fast failed (exit $LASTEXITCODE)." }
}
finally {
    if ($ownsLiveLock) { $liveLock.ReleaseMutex() }
    if ($liveLock) { $liveLock.Dispose() }
    if ($passwordFromLocalStore) { Remove-Item Env:DEMO_PASSWORD -ErrorAction SilentlyContinue }
    Remove-Item Env:RENTFLOW_FINAL_HISTORY -ErrorAction SilentlyContinue
    Remove-Item Env:RENTFLOW_QA_VERIFIED -ErrorAction SilentlyContinue
}
