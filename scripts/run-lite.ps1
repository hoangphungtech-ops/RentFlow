param([switch]$Lan, [switch]$Rebuild, [string]$LanIp)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env.lite'
if (!(Test-Path -LiteralPath $envFile)) { throw 'Configure .env.lite from .env.lite.example first.' }
if ($LanIp -and !$Lan) { throw 'Use -Lan with -LanIp.' }

$previousIp = $env:RENTFLOW_LITE_LAN_IP
$previousOrigin = $env:RENTFLOW_LITE_ORIGIN
$compose = @('compose', '--parallel', '1', '--env-file', $envFile, '-f', (Join-Path $root 'compose.lite.yml'), '--profile', 'lan')

function Invoke-LiteCompose {
    docker @compose @args
    if ($LASTEXITCODE -ne 0) { throw ('Docker Compose failed: ' + ($args -join ' ')) }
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
    if (!$Lan) { Invoke-LiteCompose stop edge }
    if ($Rebuild) {
        Invoke-LiteCompose build api
        Invoke-LiteCompose build web
    }
    $services = @('mysql', 'api', 'web')
    if ($Lan) { $services += 'edge' }
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-LiteCompose up -d --no-build --pull never --wait --wait-timeout 120 @services
    $timer.Stop()
    $url = 'http://127.0.0.1:32513/login'
    if ($Lan) { $url = "$env:RENTFLOW_LITE_ORIGIN/login" }
    Write-Host ("{0} ({1:N1} s)" -f $url, $timer.Elapsed.TotalSeconds)
} finally {
    $env:RENTFLOW_LITE_LAN_IP = $previousIp
    $env:RENTFLOW_LITE_ORIGIN = $previousOrigin
}
