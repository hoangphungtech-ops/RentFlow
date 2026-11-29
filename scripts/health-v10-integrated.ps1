$ErrorActionPreference = 'Stop'
$checks = @(
  @{ name = 'API health'; url = 'http://127.0.0.1:3005/api/health' },
  @{ name = 'Swagger'; url = 'http://127.0.0.1:3005/swagger' },
  @{ name = 'Web'; url = 'http://127.0.0.1:3004/login' }
)
foreach ($check in $checks) {
  try {
    $response = Invoke-WebRequest -Uri $check.url -TimeoutSec 8 -UseBasicParsing
    Write-Output "$($check.name): HTTP $([int]$response.StatusCode)"
  } catch {
    Write-Output "$($check.name): FAIL ($($_.Exception.Message))"
    exit 1
  }
}
$container = & docker inspect --format '{{.State.Health.Status}}' rentflow-v10-integrated-mysql-1
Write-Output "Isolated MySQL: $container"
if ($container -ne 'healthy') { exit 1 }
