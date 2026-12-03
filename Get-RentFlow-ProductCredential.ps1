[CmdletBinding()]
param(
    [ValidateSet('testnguoidung','testnguoidung2','testchutro','testchutro2','testquanly','testquanly2','testnhanvien','testketoan','testadmin')]
    [string]$CopyPasswordFor
)
$ErrorActionPreference = 'Stop'
$path = Join-Path $env:LOCALAPPDATA 'RentFlow/product-32512-credentials.dpapi.json'
$roles = [ordered]@{
    testnguoidung = 'RENTER'
    testnguoidung2 = 'RENTER'
    testchutro = 'OWNER'
    testchutro2 = 'OWNER'
    testquanly = 'MANAGER'
    testquanly2 = 'MANAGER'
    testnhanvien = 'STAFF'
    testketoan = 'ACCOUNTANT'
    testadmin = 'ADMIN'
}
if (-not $CopyPasswordFor) {
    $roles.GetEnumerator() | ForEach-Object {
        [pscustomobject]@{ Username = $_.Key; Role = $_.Value }
    }
    return
}
$stored = Get-Content -Raw -LiteralPath $path | ConvertFrom-Json
$entry = $stored.PSObject.Properties[$CopyPasswordFor]
if (-not $entry) { throw 'The product account is missing from the DPAPI file.' }
$secret = $entry.Value | ConvertTo-SecureString
try {
    Set-Clipboard -Value ([System.Net.NetworkCredential]::new('', $secret).Password)
    Write-Host "Password copied for $CopyPasswordFor. Paste into the RentFlow login form on port 32512, then clear the clipboard."
} finally {
    $secret.Dispose()
}
