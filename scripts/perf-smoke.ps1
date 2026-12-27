param(
    [string]$BaseUrl = "http://localhost:3000",
    [int]$Requests = 20
)

$ErrorActionPreference = "Stop"

if ($Requests -lt 1) {
    throw "Requests must be at least 1."
}

$durations = @()
for ($i = 1; $i -le $Requests; $i++) {
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    $response = Invoke-RestMethod -Uri "$BaseUrl/ready" -UseBasicParsing
    $watch.Stop()
    if (-not $response.success) {
        throw "Readiness request $i failed."
    }
    $durations += $watch.ElapsedMilliseconds
}

$sorted = $durations | Sort-Object
$average = [math]::Round(($durations | Measure-Object -Average).Average, 2)
$p95Index = [math]::Min($sorted.Count - 1, [math]::Ceiling($sorted.Count * 0.95) - 1)
$p95 = $sorted[$p95Index]

Write-Output "ResolveNow performance smoke test"
Write-Output "Endpoint: $BaseUrl/ready"
Write-Output "Requests: $Requests"
Write-Output "Average: ${average}ms"
Write-Output "P95: ${p95}ms"
Write-Output "Min: $($sorted[0])ms"
Write-Output "Max: $($sorted[-1])ms"
