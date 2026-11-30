param(
  [ValidateRange(1024,65535)][int]$Port = 3443,
  [switch]$Once,
  [switch]$SkipBrowser,
  [switch]$OpenFirewall,
  [switch]$LocalOnly
)
$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'compose.demo-v10.yml'
$localWeb = 'http://127.0.0.1:32512'
$state = Join-Path $env:LOCALAPPDATA 'RentFlow LAN'
$lanName = 'rentflow.home.arpa'

function Require-Command([string]$Name) {
  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if (!$command) { throw "Missing required host command $Name." }
  return $command.Source
}

function Get-WifiAddress {
  foreach ($adapter in [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
    if ($adapter.NetworkInterfaceType -ne 'Wireless80211' -or $adapter.OperationalStatus -ne 'Up') { continue }
    $info = $adapter.GetIPProperties()
    if (!($info.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' })) { continue }
    $address = $info.UnicastAddresses | Where-Object {
      $_.Address.AddressFamily -eq 'InterNetwork' -and $_.Address.ToString() -notlike '169.254.*'
    } | Select-Object -First 1
    if ($address) { return [pscustomobject]@{ IP = $address.Address.ToString(); Adapter = $adapter.Name } }
  }
}

function Check-Http([string]$Url) {
  try { return (Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 4).StatusCode -eq 200 }
  catch { return $false }
}

function Test-Relay([string]$Base, [string]$IP) {
  try {
    $data = Invoke-RestMethod -Uri ($Base + '/rentflow-lan-health') -TimeoutSec 3
    return ($data.service -eq 'rentflow-lan' -and $data.ip -eq $IP)
  } catch { return $false }
}

function Publish-Links([string]$IP) {
  $ipUrl = 'https://{0}:{1}' -f $IP,$Port
  $dnsUrl = 'https://{0}:{1}' -f $lanName,$Port
  try { $dns = @(Resolve-DnsName -Name $lanName -Type A -DnsOnly -NoHostsFile -ErrorAction Stop | Where-Object IPAddress) }
  catch { $dns = @() }
  if (($dns.IPAddress -contains $IP) -and (Test-Relay $dnsUrl $IP) -and (Check-Http ($dnsUrl + '/api/health'))) {
    $entry = $dnsUrl
    Write-Host "PASS DNS from this PC: $dnsUrl"
  } else {
    $entry = $ipUrl
    Write-Host "DNS not verified. Router DNS A record: $lanName -> $IP"
  }
  Write-Host "PHONE / SECOND PC  $entry/login"
  Write-Host "IP FALLBACK       $ipUrl/login"
  Write-Host "DESKTOP DEMO      $localWeb/mobile-demo"
  Write-Host "TRUST CERTIFICATE $(Join-Path $state 'rentflow-root-ca.cer')"
  Write-Host "Check Wi-Fi access and certificate trust on each client."
  $qrCode = "require('qrcode').toString(process.argv[1],{type:'terminal',small:true}).then(text=>process.stdout.write(text))"
  & $docker compose -f $compose exec -T api node -e $qrCode "$entry/login"
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Could not render the launcher QR code.' }
}

$docker = Require-Command docker
$node = Require-Command node
& $docker info --format '{{.ServerVersion}}' | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop Linux engine is unavailable.' }
try {
  $ram = Get-CimInstance Win32_OperatingSystem
  Write-Host ('RAM {0:N1} GiB free / {1:N1} GiB total' -f ($ram.FreePhysicalMemory / 1MB), ($ram.TotalVisibleMemorySize / 1MB))
  if ($ram.FreePhysicalMemory -lt 1MB) { Write-Warning 'Less than 1 GiB of host RAM is available.' }
} catch { Write-Warning 'Host RAM could not be read.' }

if (!(Check-Http ($localWeb + '/api/health'))) {
  & $docker compose -f $compose up -d --no-build --no-deps mysql api web
  if ($LASTEXITCODE -ne 0) { throw 'Unable to start the existing RentFlow Docker services.' }
}
$healthy = $false
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  if ((Check-Http ($localWeb + '/login')) -and (Check-Http ($localWeb + '/api/health'))) {
    $healthy = $true
    break
  }
  Start-Sleep -Seconds 2
}
if (!$healthy) { throw 'MySQL/API/Web health checks failed.' }
Write-Host 'PASS Web / API / MySQL'
& $docker compose -f $compose ps mysql api web

if ($LocalOnly) {
  Write-Host "DESKTOP DEMO $localWeb/mobile-demo"
  if (!$SkipBrowser) { Start-Process "$localWeb/mobile-demo" }
  return
}

$mkcert = Require-Command mkcert

$wifi = Get-WifiAddress
if (!$wifi) { throw 'No Wi-Fi IPv4 address with a gateway was found.' }
New-Item -ItemType Directory -Force -Path $state | Out-Null
& $mkcert -install
if ($LASTEXITCODE -ne 0) { throw 'mkcert could not install the local CA.' }
$root = Join-Path ((& $mkcert -CAROOT).Trim()) 'rootCA.pem'
$rootCert = [Security.Cryptography.X509Certificates.X509Certificate2]::new($root)
[IO.File]::WriteAllBytes((Join-Path $state 'rentflow-root-ca.cer'), $rootCert.Export('Cert'))

if ($OpenFirewall) {
  $helper = Join-Path $PSScriptRoot 'scripts/rentflow-firewall.ps1'
  try {
    $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
    if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
      & $helper -Port $Port
    } else {
      $elevated = Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File', ('"' + $helper + '"'),'-Port',$Port) -WindowStyle Hidden -PassThru -Wait
      if ($elevated.ExitCode -ne 0) { throw 'The elevated firewall command failed.' }
    }
  } catch { Write-Warning ('Firewall rule was not applied. ' + $_.Exception.Message) }
}
try {
  $profile = Get-NetConnectionProfile -InterfaceAlias $wifi.Adapter
  $rule = Get-NetFirewallRule -Name "RentFlow-LAN-HTTPS-$Port" -ErrorAction SilentlyContinue
  Write-Host "Firewall Wi-Fi profile: $($profile.NetworkCategory); RentFlow inbound rule present: $([bool]$rule)"
  if ($profile.NetworkCategory -ne 'Private') { Write-Warning 'The optional RentFlow firewall rule applies only to Private networks.' }
} catch { Write-Warning 'Firewall policy could not be read.' }

$relay = $null
$current = ''
try {
  do {
    $wifi = Get-WifiAddress
    if (!$wifi) {
      if ($relay -and !$relay.HasExited) { Stop-Process -Id $relay.Id }
      $relay = $null
      $current = ''
    }
    if ($wifi -and ($wifi.IP -ne $current -or ($relay -and $relay.HasExited))) {
      $current = $wifi.IP
      $base = 'https://{0}:{1}' -f $current,$Port
      if ($relay -and !$relay.HasExited) { Stop-Process -Id $relay.Id }
      if (Test-Relay $base $current) {
        Publish-Links $current
        if (!$SkipBrowser) { Start-Process "$localWeb/mobile-demo" }
        $SkipBrowser = $true
        if ($Once) { break }
        Start-Sleep -Seconds 8
        continue
      }
      $listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -in @($current,'0.0.0.0','::') })
      if ($listeners) { throw "HTTPS port $Port is occupied. PID: $($listeners.OwningProcess -join ', ')." }
      $cert = Join-Path $state "$current.pem"
      $key = Join-Path $state "$current-key.pem"
      if (!(Test-Path $cert) -or !(Test-Path $key)) {
        & $mkcert -cert-file $cert -key-file $key $lanName $current
        if ($LASTEXITCODE -ne 0) { throw 'Could not generate the LAN HTTPS certificate.' }
      }
      $proxy = Join-Path $PSScriptRoot 'scripts/lan-proxy.cjs'
      $argsForNode = @('"' + $proxy + '"', $current, $Port, '"' + $cert + '"', '"' + $key + '"')
      $relay = Start-Process -FilePath $node -ArgumentList $argsForNode -WindowStyle Hidden -PassThru
      for ($attempt = 0; $attempt -lt 12; $attempt++) {
        if (Test-Relay $base $current) { break }
        if ($relay.HasExited) { throw 'LAN HTTPS proxy stopped. Check whether its port is already in use.' }
        Start-Sleep -Milliseconds 300
      }
      if (!(Test-Relay $base $current) -or !(Check-Http ($base + '/api/health'))) {
        throw 'Trusted LAN HTTPS or API health check failed.'
      }
      Write-Host "PASS local HTTPS handshake and API on $base"
      Publish-Links $current
      if (!$SkipBrowser) { Start-Process "$localWeb/mobile-demo"; $SkipBrowser = $true }
    }
    if (!$Once) { Start-Sleep -Seconds 8 }
  } while (!$Once)
} finally {
  if (!$Once -and $relay -and !$relay.HasExited) { Stop-Process -Id $relay.Id }
}
