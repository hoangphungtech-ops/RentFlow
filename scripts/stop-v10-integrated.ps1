$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
foreach ($item in @(@{ name = 'api'; file = '.rentflow-v10-integrated-api.pid'; command = 'dist/src/main.js' }, @{ name = 'web'; file = '.rentflow-v10-integrated-web.pid'; command = 'standalone/server.js' })) {
  $path = Join-Path $root $item.file
  if (-not (Test-Path -LiteralPath $path)) { continue }
  $record = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$($record.pid)" -ErrorAction SilentlyContinue
  if ($process -and $process.ExecutablePath -eq 'E:\Node\node.exe' -and $process.CommandLine.Contains($item.command)) {
    Stop-Process -Id $record.pid
  }
  Remove-Item -LiteralPath $path -Force
}
Write-Output 'RentFlow V10 Integrated API/Web processes stopped. The dedicated MySQL container and its volume were preserved.'
