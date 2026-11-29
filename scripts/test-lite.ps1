$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env.lite'
if (!(Test-Path -LiteralPath $envFile)) { throw 'Start an isolated Lite demo first.' }
$demo = Select-String -LiteralPath $envFile -Pattern '^RENTFLOW_LITE_DEMO=1$' -Quiet
$project = Select-String -LiteralPath $envFile -Pattern '^COMPOSE_PROJECT_NAME=rentflow-lite-demo-[0-9a-f]{10}$' -Quiet
if (!$demo -or !$project) { throw 'These tests write records and require an isolated launcher-created Lite demo.' }
$password = Select-String -LiteralPath $envFile -Pattern '^DEMO_PASSWORD=([0-9a-f]{48}|Demo@2026!)$' | Select-Object -First 1
if (!$password) { throw 'Isolated demo password is unavailable.' }
$previousPassword = $env:DEMO_PASSWORD
$env:DEMO_PASSWORD = $password.Matches[0].Groups[1].Value
$compose = @('compose', '--env-file', $envFile, '-f', (Join-Path $root 'compose.lite.yml'))
$files = @('booking-release.test.cjs', 'vu-billing.test.cjs', 'integration.test.cjs')
try {
    foreach ($file in $files) {
        $source = Join-Path $root "backend/test/$file"
        docker @compose cp $source "api:/tmp/$file"
        if ($LASTEXITCODE -ne 0) { throw "Cannot copy $file into the demo API container." }
    }
    $paths = $files | ForEach-Object { "/tmp/$_" }
    docker @compose exec -T -e DEMO_PASSWORD -e NODE_PATH=/app/node_modules -e RENTFLOW_TEST_ORIGIN=http://web:3000 api node --test --test-concurrency=1 @paths
    if ($LASTEXITCODE -ne 0) { throw 'Lite database regression failed.' }
} finally {
    $env:DEMO_PASSWORD = $previousPassword
}
