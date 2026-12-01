param([switch]$SkipBrowser)
$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'compose.demo-v10.yml'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Cần cài Docker Desktop và mở Docker Engine trước khi chạy.' }
docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker Engine chưa chạy.' }
docker compose -f $compose config --quiet
if ($LASTEXITCODE -ne 0) { throw 'Cấu hình Docker Compose không hợp lệ.' }
docker compose -f $compose up --build -d
if ($LASTEXITCODE -ne 0) { throw 'Không thể khởi động RentFlow V10.' }
$port = if ($env:RENTFLOW_WEB_PORT) { [int]$env:RENTFLOW_WEB_PORT } else { 32512 }
$baseUri = "http://127.0.0.1:$port"
$uri = "$baseUri/login"
for ($i = 0; $i -lt 60; $i++) {
    try {
        $health = Invoke-RestMethod -Uri "$baseUri/api/health" -TimeoutSec 2 -UseBasicParsing
        $response = Invoke-WebRequest -Uri $uri -TimeoutSec 2 -UseBasicParsing
        if ($health.status -eq 'ok' -and $response.StatusCode -eq 200) {
            if (-not $SkipBrowser) { Start-Process $uri }
            Write-Host "RentFlow sẵn sàng: $uri"
            exit 0
        }
    } catch {}
    Start-Sleep -Seconds 2
}
docker compose -f $compose ps -a
docker compose -f $compose logs --tail 80
throw 'Web hoặc API chưa sẵn sàng sau khi chờ khởi động.'
