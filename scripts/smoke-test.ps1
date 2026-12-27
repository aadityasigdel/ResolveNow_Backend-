param(
    [string]$BaseUrl = "http://localhost:3000"
)

$ErrorActionPreference = "Stop"

Write-Host "Checking ResolveNow API at $BaseUrl"

$health = Invoke-RestMethod "$BaseUrl/health"
$ready = Invoke-RestMethod "$BaseUrl/ready"
$metrics = Invoke-RestMethod "$BaseUrl/metrics"
$openApi = Invoke-WebRequest "$BaseUrl/docs/openapi.yaml" -UseBasicParsing

if ($health.status -ne "ok") { throw "Health check failed" }
if ($ready.status -ne "ready") { throw "Readiness check failed" }
if ($ready.dependencies.postgres -ne "ready") { throw "PostgreSQL is not ready" }
if ($openApi.StatusCode -ne 200) { throw "OpenAPI endpoint failed" }

Write-Host "Health: $($health.status)"
Write-Host "PostgreSQL: $($ready.dependencies.postgres)"
Write-Host "Redis: $($ready.dependencies.redis)"
Write-Host "Requests observed: $($metrics.metrics.requests)"
Write-Host "OpenAPI: available"
Write-Host "Smoke test passed"
