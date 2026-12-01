param([ValidateRange(1024,65535)][int]$Port = 3443)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if (!([Security.Principal.WindowsPrincipal]::new($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Administrator approval is required to configure Windows Firewall.'
}
$profile = Get-NetConnectionProfile | Where-Object { $_.NetworkCategory -eq 'Private' -and $_.IPv4Connectivity -ne 'Disconnected' }
if (!$profile) { throw 'Connect to a trusted Private Wi-Fi network first.' }
$name = "RentFlow-LAN-HTTPS-$Port"
if (!(Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -Name $name -DisplayName "RentFlow LAN HTTPS $Port" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private -InterfaceType Wireless -RemoteAddress LocalSubnet | Out-Null
}
Get-NetFirewallRule -Name $name | Select-Object Name,Enabled,Profile,Direction,Action
