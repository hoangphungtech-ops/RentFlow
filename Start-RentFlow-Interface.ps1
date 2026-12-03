[CmdletBinding()]
param(
    [switch]$SkipBrowser
)
$ErrorActionPreference = 'Stop'
$docker = (Get-Command docker -ErrorAction Stop).Source
$origin = 'http://127.0.0.1:32512'
& $docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    & $docker desktop start --detach *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot start Docker Desktop.' }
    $engineReady = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        & $docker info --format '{{.ServerVersion}}' *> $null
        if ($LASTEXITCODE -eq 0) { $engineReady = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $engineReady) { throw 'Docker Desktop did not become ready.' }
}
$expectedNetwork = 'rentflow-v10-phung-demo_default'
$expectedPort = '127.0.0.1:32512'

$services = 'rentflow-v10-phung-demo-mysql-1', 'rentflow-interface-api', 'rentflow-interface-web'
foreach ($service in $services) {
    $state = & $docker inspect --format '{{.State.Status}}' $service
    if ($LASTEXITCODE -ne 0) { throw "Missing existing service $service." }
    $networks = & $docker inspect --format '{{json .NetworkSettings.Networks}}' $service
    if ($LASTEXITCODE -ne 0 -or ($networks | ConvertFrom-Json).PSObject.Properties.Name -notcontains $expectedNetwork) {
        throw "Service $service is outside the product network."
    }
    if ($service -eq 'rentflow-interface-web') {
        $binding = & $docker inspect --format '{{json .HostConfig.PortBindings}}' $service
        if ($LASTEXITCODE -ne 0) { throw "Cannot read port bindings for $service." }
        $ports = ($binding | ConvertFrom-Json).'3000/tcp' | ForEach-Object { "$($_.HostIp):$($_.HostPort)" }
        if ($ports -notcontains $expectedPort) {
            throw "Service $service is not configured for $expectedPort."
        }
    }
    if ($state -ne 'running') {
        & $docker start $service | Out-Null
        if ($LASTEXITCODE -ne 0) { throw "Cannot start $service." }
    }
}
$ready = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
    try {
        $health = Invoke-WebRequest -Uri "$origin/api/health" -UseBasicParsing -TimeoutSec 3
        $login = Invoke-WebRequest -Uri "$origin/login" -UseBasicParsing -TimeoutSec 3
        if ($health.StatusCode -eq 200 -and $login.StatusCode -eq 200) {
            $ready = $true
            break
        }
    } catch {}
    Start-Sleep -Seconds 2
}
if (-not $ready) { throw 'RentFlow interface did not become healthy.' }
Write-Host "RentFlow is ready at $origin/login"
if (-not $SkipBrowser) { Start-Process "$origin/login" }
