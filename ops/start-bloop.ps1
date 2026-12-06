# ============================================================
# start-bloop.ps1 - Bloop stack launcher
# Run from any PowerShell prompt: .\start-bloop.ps1
#
# What it does:
#   1. Detects & fixes a zombie Podman/WSL machine (the most
#      common reason pods won't start on Windows)
#   2. Ensures the Podman machine is healthy
#   3. Runs `podman compose up -d` for the full stack
#   4. Prints live container status
# ============================================================

Set-StrictMode -Off
$ErrorActionPreference = 'Continue'

$SCRIPT_DIR  = Split-Path -Parent $MyInvocation.MyCommand.Path
$COMPOSE_DIR = Join-Path (Split-Path -Parent $SCRIPT_DIR) 'infra'    # docker-compose.yml lives in ../infra

# -- helpers -------------------------------------------------
function Write-Step  ($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-OK    ($msg) { Write-Host "    [OK] $msg" -ForegroundColor Green }
function Write-Warn  ($msg) { Write-Host "    [!]  $msg" -ForegroundColor Yellow }
function Write-Fail  ($msg) { Write-Host "    [X]  $msg" -ForegroundColor Red }

# -- 1. Kill zombie WSL processes ----------------------------
Write-Step "Checking for zombie WSL processes"

$podmanMachineRunning = (wsl --list --verbose 2>$null) -match 'podman-machine-default\s+Running'
$sshOk = $false
if ($podmanMachineRunning) {
    # Quick SSH probe - if it succeeds, the machine is truly healthy
    $probe = podman version 2>&1
    $sshOk = $LASTEXITCODE -eq 0
}

if ($podmanMachineRunning -and -not $sshOk) {
    Write-Warn "Podman machine is in zombie state (WSL Running but SSH broken). Clearing..."
    # Kill all wsl.exe; ignore errors about non-existent PIDs
    taskkill /F /IM wsl.exe 2>$null | Out-Null
    Start-Sleep -Seconds 3
    Write-OK "Zombie processes cleared"
} elseif ($sshOk) {
    Write-OK "Podman machine is already healthy"
}

# -- 2. Start Podman machine ---------------------------------
Write-Step "Starting Podman machine"

$machineState = (podman machine list --format '{{.Running}}' 2>$null)
if ($machineState -eq 'true') {
    Write-OK "Machine already running"
} else {
    Write-Host "    Starting machine (may take ~15s)..." -ForegroundColor Gray
    $startOutput = podman machine start 2>&1
    if ($LASTEXITCODE -ne 0) {
        # One automatic retry: kill remaining WSL processes and try again
        Write-Warn "First start attempt failed - retrying after WSL cleanup..."
        taskkill /F /IM wsl.exe 2>$null | Out-Null
        Start-Sleep -Seconds 5
        $startOutput = podman machine start 2>&1
        if ($LASTEXITCODE -ne 0) {
            Write-Fail "Could not start Podman machine. Output:"
            Write-Host $startOutput -ForegroundColor Red
            Write-Host ""
            Write-Host "Manual fix: open Podman Desktop and click 'Start machine', then re-run this script." -ForegroundColor Yellow
            exit 1
        }
    }
    Write-OK "Machine started"
}

# -- 3. Verify podman is reachable ---------------------------
Write-Step "Verifying Podman connectivity"
$ver = podman version --format '{{.Client.Version}}' 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Fail "Podman still unreachable after machine start. Try restarting Podman Desktop."
    exit 1
}
Write-OK "Podman $ver is reachable"

# -- 4. Bring up the compose stack ---------------------------
Write-Step "Starting Bloop containers (podman compose up -d)"
Push-Location $COMPOSE_DIR

$composeUp = podman compose up -d 2>&1
if ($LASTEXITCODE -ne 0) {
    # Fallback: try docker-compose if podman compose isn't available
    $composeUp = docker-compose up -d 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Fail "Compose failed. Output:"
        Write-Host $composeUp -ForegroundColor Red
        Pop-Location
        exit 1
    }
}
Pop-Location
Write-OK "Compose stack started"

# -- 5. Show status ------------------------------------------
Write-Step "Container status"
podman compose ps 2>$null
if ($LASTEXITCODE -ne 0) { docker-compose ps 2>$null }

Write-Host ""
Write-Host "Stack is up." -ForegroundColor Green
Write-Host "  Frontend : http://localhost:3000"
Write-Host "  API      : http://localhost:5000"
Write-Host "  Postgres : localhost:5433"
Write-Host "  Redis    : localhost:6379"
Write-Host ""
Write-Host "To stop:  podman compose down"
Write-Host "To logs:  podman compose logs -f"