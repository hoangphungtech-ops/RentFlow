$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$localConfig = Join-Path $root '.env.v10-integrated-local'
$apiEnv = Join-Path $root 'backend/.env'
$webEnv = Join-Path $root 'web/.env.integrated'
foreach ($file in @($localConfig, $apiEnv, $webEnv)) {
  if (-not (Test-Path -LiteralPath $file)) { throw "Required local-only config is missing: $file" }
}
$apiPidFile = Join-Path $root '.rentflow-v10-integrated-api.pid'
$webPidFile = Join-Path $root '.rentflow-v10-integrated-web.pid'
function Test-OwnedProcess($port, $pidFile, $expectedCommand) {
  if (-not (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)) { return $false }
  if (-not (Test-Path -LiteralPath $pidFile)) { throw "Port $port is in use by a process not recorded for this workspace. Nothing was stopped." }
  $record = Get-Content -Raw -LiteralPath $pidFile | ConvertFrom-Json
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($record.pid)" -ErrorAction SilentlyContinue
  if (-not $process -or $process.ExecutablePath -ne 'E:\Node\node.exe' -or -not $process.CommandLine.Contains($expectedCommand)) {
    throw "Port $port is in use by a process not verified as RentFlow V10 Integrated. Nothing was stopped."
  }
  return $true
}
$apiRunning = Test-OwnedProcess 3005 $apiPidFile 'dist/src/main.js'
$webRunning = Test-OwnedProcess 3004 $webPidFile 'standalone/server.js'
if (-not (Test-Path (Join-Path $root 'backend/dist/src/main.js')) -or -not (Test-Path (Join-Path $root 'web/.next/standalone/server.js'))) {
  throw 'Build artifacts are missing. Build Backend and Web before starting.'
}
$compose = Join-Path $root 'compose.integrated.yml'
& docker compose --env-file $localConfig -f $compose up -d mysql
if ($LASTEXITCODE -ne 0) { throw 'Could not start the isolated MySQL service.' }
$deadline = (Get-Date).AddMinutes(3)
do {
  $state = & docker inspect --format '{{.State.Health.Status}}' rentflow-v10-integrated-mysql-1 2>$null
  if ($state -eq 'healthy') { break }
  Start-Sleep -Seconds 3
} while ((Get-Date) -lt $deadline)
if ($state -ne 'healthy') { throw 'Isolated MySQL did not become healthy.' }
$artifact = Join-Path $root 'artifacts/v10-integrated'
New-Item -ItemType Directory -Path $artifact -Force | Out-Null
$apiLog = Join-Path $artifact 'backend.log'
$webLog = Join-Path $artifact 'web.log'
$apiErrorLog = Join-Path $artifact 'backend-error.log'
$webErrorLog = Join-Path $artifact 'web-error.log'
$api = if (-not $apiRunning) { Start-Process -FilePath 'E:\Node\node.exe' -ArgumentList @('--env-file=.env','dist/src/main.js') -WorkingDirectory (Join-Path $root 'backend') -WindowStyle Hidden -RedirectStandardOutput $apiLog -RedirectStandardError $apiErrorLog -PassThru }
$web = if (-not $webRunning) { Start-Process -FilePath 'E:\Node\node.exe' -ArgumentList @('--env-file=.env.integrated','.next/standalone/server.js') -WorkingDirectory (Join-Path $root 'web') -WindowStyle Hidden -RedirectStandardOutput $webLog -RedirectStandardError $webErrorLog -PassThru }
if ($api) { @{ pid = $api.Id; started = $api.StartTime.ToUniversalTime().ToString('o'); command = 'dist/src/main.js' } | ConvertTo-Json | Set-Content -LiteralPath $apiPidFile -NoNewline }
if ($web) { @{ pid = $web.Id; started = $web.StartTime.ToUniversalTime().ToString('o'); command = 'standalone/server.js' } | ConvertTo-Json | Set-Content -LiteralPath $webPidFile -NoNewline }
Write-Output 'RentFlow V10 Integrated is starting. Health: http://127.0.0.1:3004 and http://127.0.0.1:3005/api/health'
