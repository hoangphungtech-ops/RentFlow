param(
  [ValidateRange(1024,65535)][int]$Port = 3443,
  [switch]$Once,
  [switch]$SkipBrowser,
  [switch]$OpenFirewall
)
& (Join-Path $PSScriptRoot 'RUN-RENTFLOW-DEMO.ps1') @PSBoundParameters
