param([switch]$Lan, [switch]$Rebuild, [string]$LanIp)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env.lite'
$readyFile = Join-Path $root '.env.lite.ready'
if ($LanIp -and !$Lan) { throw 'Use -Lan with -LanIp.' }
if (!(Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install and start Docker Desktop.' }
$engine = docker info --format '{{.OSType}}' 2>$null
if ($LASTEXITCODE -ne 0 -or $engine -ne 'linux') { throw 'Start Docker Desktop in Linux container mode.' }
$drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($root))
$systemDrive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($env:SystemRoot))
Write-Host ('CPU {0} threads | project drive {1:N1} GiB free | system drive {2:N1} GiB free' -f
    [Environment]::ProcessorCount, ($drive.AvailableFreeSpace / 1GB), ($systemDrive.AvailableFreeSpace / 1GB))
try {
    $ram = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
    Write-Host ('RAM {0:N0} MiB free' -f ($ram.FreePhysicalMemory / 1KB))
} catch {
    Write-Host 'Windows memory counter unavailable.'
}

function New-LiteSecret {
    $bytes = New-Object byte[] 24
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
}

if (!(Test-Path -LiteralPath $envFile)) {
    $mysqlPassword = New-LiteSecret
    $project = 'rentflow-lite-demo-' + (New-LiteSecret).Substring(0, 10)
    $config = @(
        "COMPOSE_PROJECT_NAME=$project"
        "MYSQL_ROOT_PASSWORD=$(New-LiteSecret)"
        "MYSQL_PASSWORD=$mysqlPassword"
        "DATABASE_URL=mysql://rentflow:${mysqlPassword}@mysql:3306/rentflow_v10_demo"
        "DEMO_PASSWORD=$(New-LiteSecret)"
        'RENTFLOW_LITE_DEMO=1'
        'RENTFLOW_LITE_DB_NAME=rentflow_v10_demo'
        'RENTFLOW_LITE_NODE_ENV=development'
        'RENTFLOW_LITE_API_IMAGE=rentflow-api:lite-v11'
        'RENTFLOW_LITE_WEB_IMAGE=rentflow-web:lite-v11'
    )
    $file = [IO.File]::Open($envFile, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    try {
        $content = [Text.Encoding]::UTF8.GetBytes(($config -join "`n") + "`n")
        $file.Write($content, 0, $content.Length)
    } finally { $file.Dispose() }
}
$demo = [bool](Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_DEMO=1$' -Quiet)

$previousIp = $env:RENTFLOW_LITE_LAN_IP
$previousOrigin = $env:RENTFLOW_LITE_ORIGIN
$compose = @('compose', '--parallel', '1', '--env-file', $envFile, '-f', (Join-Path $root 'compose.lite.yml'), '--profile', 'lan')

function Invoke-LiteCompose {
    docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw ('Docker Compose failed: ' + ($args -join ' ')) }
}

function Test-LiteImage([string]$image) {
    $ErrorActionPreference = 'Continue'
    docker image inspect $image 2>$null | Out-Null
    return $LASTEXITCODE -eq 0
}

try {
    if ($Lan) {
        if (!$LanIp) {
            $adapters = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
                Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -in @('Wireless80211', 'Ethernet') } |
                Sort-Object { $_.NetworkInterfaceType -ne 'Wireless80211' }
            foreach ($adapter in $adapters) {
                $properties = $adapter.GetIPProperties()
                $gateway = $properties.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' }
                if (!$gateway) { continue }
                $address = $properties.UnicastAddresses | Where-Object {
                    $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.ToString() -notlike '169.254.*'
                } | Select-Object -First 1
                if ($address) {
                    $LanIp = $address.Address.ToString()
                    break
                }
            }
        }
        $parsedIp = $null
        if (!$LanIp -or ![System.Net.IPAddress]::TryParse($LanIp, [ref]$parsedIp) -or
            $parsedIp.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork -or
            $parsedIp.ToString() -ne $LanIp -or [System.Net.IPAddress]::IsLoopback($parsedIp) -or
            $LanIp -eq '0.0.0.0') {
            throw 'No LAN IPv4 found. Supply the Windows Wi-Fi IPv4 with -LanIp.'
        }
        $env:RENTFLOW_LITE_LAN_IP = $LanIp
        $env:RENTFLOW_LITE_ORIGIN = "https://${LanIp}:3444"
    } else {
        $env:RENTFLOW_LITE_LAN_IP = '127.0.0.1'
        $env:RENTFLOW_LITE_ORIGIN = $null
    }
    $services = @('mysql', 'api', 'web')
    if ($Lan) { $services += 'edge' }
    $ports = @(32513)
    if ($Lan) { $ports += 3444 }
    $listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    $managed = Invoke-LiteCompose ps --status running --services
    foreach ($port in $ports) {
        $service = if ($port -eq 3444) { 'edge' } else { 'web' }
        if (($listeners | Where-Object Port -eq $port) -and $service -notin $managed) {
            throw "Port $port is already in use."
        }
    }
    if (!$Lan) { Invoke-LiteCompose stop edge }
    $resolved = Invoke-LiteCompose config --format json | ConvertFrom-Json
    foreach ($service in @('api', 'web')) {
        $image = $resolved.services.$service.image
        if ($Rebuild -or !(Test-LiteImage $image)) { Invoke-LiteCompose build $service }
    }
    foreach ($image in @('mysql:8.0') + $(if ($Lan) { @('caddy:2') })) {
        if (!(Test-LiteImage $image)) {
            docker pull $image
            if ($LASTEXITCODE -ne 0) { throw "Unable to pull $image." }
        }
    }
    if ($demo -and (!(Test-Path -LiteralPath $readyFile) -or $Rebuild)) {
        Invoke-LiteCompose --profile tools build migrate
        Invoke-LiteCompose up -d --no-build --pull never --wait mysql
        Invoke-LiteCompose --profile tools run --rm --no-deps migrate
        if (!(Test-Path -LiteralPath $readyFile)) {
            Invoke-LiteCompose --profile tools run --rm --no-deps initialize-demo
            [IO.File]::WriteAllText($readyFile, "initialized`n")
        }
    }
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-LiteCompose up -d --no-build --pull never --wait --wait-timeout 120 @services
    $timer.Stop()
    $localUrl = 'http://127.0.0.1:32513/login'
    $url = $localUrl
    Write-Host ("PC: {0} | healthy in {1:N1} s" -f $localUrl, $timer.Elapsed.TotalSeconds)
    if ($Lan) {
        $url = "$env:RENTFLOW_LITE_ORIGIN/login"
        Write-Host "Wi-Fi: $url (trust the local Caddy CA on client devices)"
    }
    if ($demo) { Write-Host 'Demo accounts: see docs/DEMO_ACCOUNTS.md. Password: DEMO_PASSWORD in .env.lite.' }
    if ($env:RENTFLOW_NO_BROWSER -ne '1') { Start-Process $url }
} finally {
    $env:RENTFLOW_LITE_LAN_IP = $previousIp
    $env:RENTFLOW_LITE_ORIGIN = $previousOrigin
}
