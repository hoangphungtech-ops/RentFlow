[CmdletBinding()]
param([switch]$Lan, [string]$LanIp, [switch]$Rebuild)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if ($LanIp -and !$Lan) { throw 'Use -Lan with -LanIp.' }
if (!(Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop first.' }
$engine = docker info --format '{{.OSType}}' 2>$null
if ($LASTEXITCODE -ne 0 -or $engine -ne 'linux') { throw 'Open Docker Desktop in Linux containers mode first.' }
$conflicting = @('COMPOSE_PROJECT_NAME','MYSQL_ROOT_PASSWORD','MYSQL_PASSWORD','DATABASE_URL','DEMO_PASSWORD','RENTFLOW_LITE_DEMO','RENTFLOW_LITE_DB_NAME','RENTFLOW_LITE_NODE_ENV','RENTFLOW_LITE_API_IMAGE','RENTFLOW_LITE_WEB_IMAGE','COMPOSE_FILE','COMPOSE_PROFILES') | Where-Object { Test-Path "Env:$_" }
if ($conflicting) { throw ('Open a fresh PowerShell; environment overrides found: ' + ($conflicting -join ', ')) }
function New-Secret {
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
}
$envFile = Join-Path $PSScriptRoot '.env.lite'
$ready = Join-Path $PSScriptRoot '.env.lite.ready'
if (!(Test-Path -LiteralPath $envFile)) {
    if (Test-Path -LiteralPath $ready) { throw 'Existing ready marker without configuration. Do not reset existing data.' }
    $dbPassword = New-Secret
    $project = 'rentflow-lite-demo-' + (New-Secret).Substring(0,10)
    $lines = @(
        "COMPOSE_PROJECT_NAME=$project"
        "MYSQL_ROOT_PASSWORD=$(New-Secret)"
        "MYSQL_PASSWORD=$dbPassword"
        "DATABASE_URL=mysql://rentflow:${dbPassword}@mysql:3306/rentflow_v10_demo"
        'DEMO_PASSWORD=Demo@2026!'
        'RENTFLOW_LITE_DEMO=1'
        'RENTFLOW_LITE_DB_NAME=rentflow_v10_demo'
        'RENTFLOW_LITE_NODE_ENV=development'
        'RENTFLOW_LITE_API_IMAGE=rentflow-api:lite-v12-72d30ad'
        'RENTFLOW_LITE_WEB_IMAGE=rentflow-web:lite-v12-72d30ad'
    )
    $stream = [IO.File]::Open($envFile,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes(($lines -join "`n") + "`n")
        $stream.Write($bytes,0,$bytes.Length)
    } finally { $stream.Dispose() }
}
if (!(Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_DEMO=1$' -Quiet) -or
    !(Select-String -LiteralPath $envFile -Pattern '^COMPOSE_PROJECT_NAME=rentflow-lite-demo-[0-9a-f]{10}$' -Quiet) -or
    !(Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_DB_NAME=rentflow_v10_demo$' -Quiet) -or
    !(Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_NODE_ENV=development$' -Quiet) -or
    !(Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_API_IMAGE=rentflow-api:lite-v12(-72d30ad)?$' -Quiet) -or
    !(Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_WEB_IMAGE=rentflow-web:lite-v12(-72d30ad)?$' -Quiet)) { throw 'Existing configuration is not an isolated V12 demo. It has not been overwritten.' }
$projectLine = Select-String -LiteralPath $envFile -Pattern '^COMPOSE_PROJECT_NAME=' | Select-Object -First 1
$project = $projectLine.Line.Split('=',2)[1]
if (Test-Path -LiteralPath $ready) {
    docker volume inspect "${project}_mysql_data" --format '{{.Name}}' 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Database volume missing; refusing to initialize or reset existing data.' }
}
if ($Lan) { Write-Warning 'Shared demo credentials: trusted private LAN only; never publish to the Internet.' }
$firstRun = !(Test-Path -LiteralPath $ready)
& (Join-Path $PSScriptRoot 'RUN-RENTFLOW.ps1') -Mode Lite -Lan:$Lan -LanIp $LanIp -Rebuild:($Rebuild -or $firstRun)
Write-Host 'Demo accounts: testnguoidung / testchutro / testquanly / testnhanvien / testketoan / testadmin' -ForegroundColor Green
if (Select-String -LiteralPath $envFile -Pattern '^DEMO_PASSWORD=Demo@2026!$' -Quiet) {
    Write-Host 'Demo password: Demo@2026! (local demo only)' -ForegroundColor Green
} else {
    Write-Host 'Existing demo credentials preserved. Read DEMO_PASSWORD in .env.lite locally.'
}
