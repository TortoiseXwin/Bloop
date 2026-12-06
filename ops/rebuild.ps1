$ErrorActionPreference = "Continue"
$PROJECT = "C:\Users\kotha\Documents\Projects\Bloop"

Write-Host ""
Write-Host "=======================================" -ForegroundColor Magenta
Write-Host "  Bloop - Full Rebuild" -ForegroundColor Magenta
Write-Host "=======================================" -ForegroundColor Magenta
Write-Host ""

# Step 1: Tear down everything
Write-Host "=== [1/7] Tearing down old containers ===" -ForegroundColor Cyan
podman stop DA_ui DA_api DA_db DA_redis 2>$null
podman rm -f DA_ui DA_api DA_db DA_redis 2>$null
Write-Host "  Old containers removed." -ForegroundColor DarkGray

# Step 2: Remove old app images
Write-Host ""
Write-Host "=== [2/7] Removing old app images ===" -ForegroundColor Cyan
podman rmi localhost/projecta_api:latest localhost/projecta_ui:latest 2>$null
podman rmi da_api:latest da_ui:latest 2>$null
podman image prune -f 2>$null
Write-Host "  Stale images cleaned." -ForegroundColor DarkGray

# Step 3: Clean stale networks
Write-Host ""
Write-Host "=== [3/7] Cleaning networks ===" -ForegroundColor Cyan
podman network prune -f 2>$null
Write-Host "  Networks pruned." -ForegroundColor DarkGray

# Step 4: Build API image
Write-Host ""
Write-Host "=== [4/7] Building API image ===" -ForegroundColor Cyan
Set-Location $PROJECT
podman-compose build --no-cache api
if ($LASTEXITCODE -ne 0) {
    Write-Host "  API BUILD FAILED" -ForegroundColor Red
    exit 1
}
Write-Host "  API image built." -ForegroundColor Green

# Step 5: Build UI image
Write-Host ""
Write-Host "=== [5/7] Building UI image ===" -ForegroundColor Cyan
podman-compose build --no-cache ui
if ($LASTEXITCODE -ne 0) {
    Write-Host "  UI BUILD FAILED" -ForegroundColor Red
    exit 1
}
Write-Host "  UI image built." -ForegroundColor Green

# Step 6: Start everything
Write-Host ""
Write-Host "=== [6/7] Starting all services ===" -ForegroundColor Cyan
podman-compose up -d
if ($LASTEXITCODE -ne 0) {
    Write-Host "  COMPOSE UP FAILED" -ForegroundColor Red
    exit 1
}
Write-Host "  Waiting 12s for services to initialize..." -ForegroundColor DarkGray
Start-Sleep -Seconds 12

# Step 7: Health check
Write-Host ""
Write-Host "=== [7/7] Health Check ===" -ForegroundColor Cyan
$allGood = $true

foreach ($c in @("DA_db","DA_redis","DA_api","DA_ui")) {
    $status = podman inspect --format "{{.State.Status}}" $c 2>$null
    if ($status -eq "running") {
        Write-Host "  $c - running" -ForegroundColor Green
    }
    else {
        Write-Host "  $c - $status (PROBLEM)" -ForegroundColor Red
        $allGood = $false
    }
}

Write-Host ""

# Test API
try {
    $null = Invoke-WebRequest -Uri "http://localhost:5000/api/auth/verify" -Method GET -UseBasicParsing -TimeoutSec 5
    Write-Host "  API health - OK" -ForegroundColor Green
}
catch {
    $code = 0
    if ($_.Exception.Response) {
        $code = [int]$_.Exception.Response.StatusCode
    }
    if ($code -eq 401) {
        Write-Host "  API health - OK (auth guard working)" -ForegroundColor Green
    }
    else {
        Write-Host "  API health - ERROR (HTTP $code)" -ForegroundColor Red
        $allGood = $false
    }
}

# Test UI
try {
    $uiResp = Invoke-WebRequest -Uri "http://localhost:3000" -Method GET -UseBasicParsing -TimeoutSec 5
    Write-Host "  UI health - OK (200)" -ForegroundColor Green
}
catch {
    Write-Host "  UI health - ERROR (not responding)" -ForegroundColor Red
    $allGood = $false
}

# Summary
Write-Host ""
Write-Host "=======================================" -ForegroundColor Magenta
if ($allGood) {
    Write-Host "  ALL SYSTEMS GO" -ForegroundColor Green
    Write-Host "  UI:  http://localhost:3000" -ForegroundColor White
    Write-Host "  API: http://localhost:5000" -ForegroundColor White
}
else {
    Write-Host "  SOME SERVICES HAVE ISSUES" -ForegroundColor Red
    Write-Host ""
    Write-Host "  Check logs with:" -ForegroundColor Yellow
    Write-Host "    podman logs DA_api --tail 50" -ForegroundColor DarkGray
    Write-Host "    podman logs DA_ui --tail 50" -ForegroundColor DarkGray
    Write-Host "    podman logs DA_db --tail 50" -ForegroundColor DarkGray
}
Write-Host "=======================================" -ForegroundColor Magenta
Write-Host ""