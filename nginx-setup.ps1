param(
    [int]$FrontendPort = 3000,
    [int]$BackendPort  = 5000,
    [int]$NginxPort    = 80,
    [string]$NginxDir  = "C:\nginx"
)

# -- 1. Download & extract nginx ------------------------------------
$version = "1.26.2"
$zip     = "$env:TEMP\nginx.zip"
$url     = "https://nginx.org/download/nginx-$version.zip"

if (-not (Test-Path "$NginxDir\nginx.exe")) {
    Write-Host "Downloading nginx $version..." -ForegroundColor Cyan
    Invoke-WebRequest $url -OutFile $zip
    Expand-Archive $zip -DestinationPath "C:\" -Force
    Rename-Item "C:\nginx-$version" $NginxDir -Force
    Write-Host "nginx extracted to $NginxDir" -ForegroundColor Green
} else {
    Write-Host "nginx already at $NginxDir, skipping download." -ForegroundColor Yellow
}

# -- 2. Write nginx.conf --------------------------------------------
$conf = @"
worker_processes 1;
events { worker_connections 1024; }

http {
    include       mime.types;
    default_type  application/octet-stream;
    sendfile      on;
    keepalive_timeout 65;

    # Increase for file uploads / long polls
    client_max_body_size 50m;
    proxy_read_timeout   300s;
    proxy_send_timeout   300s;

    server {
        listen $NginxPort;
        server_name localhost;

        # Backend API
        location /api/ {
            proxy_pass         http://127.0.0.1:$BackendPort/api/;
            proxy_http_version 1.1;
            proxy_set_header   Upgrade `$http_upgrade;
            proxy_set_header   Connection "upgrade";
            proxy_set_header   Host `$host;
            proxy_set_header   X-Real-IP `$remote_addr;
            proxy_set_header   X-Forwarded-For `$proxy_add_x_forwarded_for;
        }

        # Socket.IO
        location /socket.io/ {
            proxy_pass         http://127.0.0.1:$BackendPort/socket.io/;
            proxy_http_version 1.1;
            proxy_set_header   Upgrade `$http_upgrade;
            proxy_set_header   Connection "upgrade";
            proxy_set_header   Host `$host;
        }

        # Frontend
        location / {
            proxy_pass         http://127.0.0.1:$FrontendPort;
            proxy_http_version 1.1;
            proxy_set_header   Upgrade `$http_upgrade;
            proxy_set_header   Connection "upgrade";
            proxy_set_header   Host `$host;
        }
    }
}
"@

$conf | Set-Content "$NginxDir\conf\nginx.conf" -Encoding ASCII
Write-Host "nginx.conf written." -ForegroundColor Green

# -- 3. Test config -------------------------------------------------
Write-Host "Testing config..." -ForegroundColor Cyan
$nginxPrefix = [System.IO.Path]::GetFullPath($NginxDir).TrimEnd('\') + '\'
$test = & "$NginxDir\nginx.exe" -p $nginxPrefix -c "conf\nginx.conf" -t 2>&1
$testExitCode = $LASTEXITCODE
if ($testExitCode -ne 0) {
    Write-Error "nginx config test FAILED:`n$test"
    exit 1
}
Write-Host "Config OK." -ForegroundColor Green

# -- 4. Install as Windows service via NSSM -------------------------
$nssmCommand = Get-Command nssm -ErrorAction SilentlyContinue
$nssmPath = if ($nssmCommand) { $nssmCommand.Source } else { $null }
$nssmLink = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\nssm.exe'
if (-not $nssmPath -and (Test-Path $nssmLink)) {
    $nssmPath = $nssmLink
}
if (-not $nssmPath) {
    Write-Host "Installing NSSM via winget..." -ForegroundColor Cyan
    winget install --id NSSM.NSSM -e --silent
    if ($LASTEXITCODE -ne 0) {
        throw "NSSM installation via winget failed."
    }

    $nssmCommand = Get-Command nssm -ErrorAction SilentlyContinue
    if ($nssmCommand) {
        $nssmPath = $nssmCommand.Source
    } elseif (Test-Path $nssmLink) {
        $nssmPath = $nssmLink
    }
}
if (-not $nssmPath) {
    throw "NSSM was not found after installation. Install NSSM and rerun this script."
}

$svcName = "nginx"
$existing = Get-Service $svcName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "Stopping existing nginx service..." -ForegroundColor Yellow
    & $nssmPath stop $svcName | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to stop the existing nginx service."
    }
    & $nssmPath remove $svcName confirm | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to remove the existing nginx service."
    }
}

Write-Host "Installing nginx as Windows service..." -ForegroundColor Cyan
& $nssmPath install $svcName "$NginxDir\nginx.exe"
if ($LASTEXITCODE -ne 0) {
    throw "NSSM failed to install the nginx service."
}
& $nssmPath set     $svcName AppDirectory $NginxDir
if ($LASTEXITCODE -ne 0) {
    throw "NSSM failed to set the nginx service working directory."
}
& $nssmPath set     $svcName DisplayName  "nginx reverse proxy"
if ($LASTEXITCODE -ne 0) {
    throw "NSSM failed to set the nginx service display name."
}
& $nssmPath set     $svcName Start        SERVICE_AUTO_START
if ($LASTEXITCODE -ne 0) {
    throw "NSSM failed to configure nginx to start automatically."
}
& $nssmPath start   $svcName
if ($LASTEXITCODE -ne 0) {
    throw "NSSM failed to start the nginx service."
}

Write-Host ""
Write-Host "Done! nginx running on http://localhost:$NginxPort" -ForegroundColor Green
Write-Host "  Frontend -> http://127.0.0.1:$FrontendPort" -ForegroundColor Gray
Write-Host "  Backend  -> http://127.0.0.1:$BackendPort" -ForegroundColor Gray
Write-Host ""
Write-Host "Useful commands:" -ForegroundColor Cyan
Write-Host "  Reload config : nssm restart nginx"
Write-Host "  Stop          : nssm stop nginx"
Write-Host "  View logs     : Get-Content $NginxDir\logs\error.log -Tail 50 -Wait"

# Run it (PowerShell as Administrator):
# Set-ExecutionPolicy Bypass -Scope Process
# .\nginx-setup.ps1
#
# Or with custom ports:
# .\nginx-setup.ps1 -FrontendPort 3000 -BackendPort 5000 -NginxPort 80
