<#
.SYNOPSIS
    Starts the ClimateCast AI local demonstration environment on Windows:
      1. Python 3.12 (64-bit) FastAPI ML Service -> http://127.0.0.1:8000
      2. Node.js Express Backend API              -> http://localhost:4000
      3. React + Vite Frontend Dashboard         -> http://localhost:5173
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$LogsDir = Join-Path $RepoRoot 'logs'
$PidFile = Join-Path $LogsDir 'local-demo-pids.json'

$MlDir = Join-Path $RepoRoot 'ml-service'
$BackendDir = Join-Path $RepoRoot 'backend'
$FrontendDir = Join-Path $RepoRoot 'frontend'

New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

function Fail-And-Cleanup {
    param(
        [string]$Message,
        [System.Diagnostics.Process[]]$StartedProcs = @(),
        [string[]]$LogPaths = @()
    )
    Write-Host "`n[ERROR] $Message" -ForegroundColor Red
    foreach ($log in $LogPaths) {
        if ($log -and (Test-Path $log)) {
            Write-Host "--- Recent log: $log ---" -ForegroundColor Yellow
            Get-Content -Path $log -Tail 20 -ErrorAction SilentlyContinue
        }
    }
    foreach ($p in $StartedProcs) {
        if ($null -ne $p -and -not $p.HasExited) {
            try {
                & taskkill.exe /PID $p.Id /T /F 2>$null | Out-Null
            } catch {
                Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
            }
        }
    }
    if (Test-Path $PidFile) {
        Remove-Item -Path $PidFile -Force -ErrorAction SilentlyContinue
    }
    exit 1
}

function Test-PortFree {
    param([int]$Port)
    $listening = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    if ($listening) {
        $procIds = ($listening | Select-Object -ExpandProperty OwningProcess -Unique) -join ', '
        return [PSCustomObject]@{ Free = $false; Details = "PID(s): $procIds" }
    }
    return [PSCustomObject]@{ Free = $true; Details = '' }
}

function Wait-HttpReady {
    param(
        [string]$Url,
        [System.Diagnostics.Process]$Process,
        [string]$ServiceName,
        [int]$TimeoutSeconds = 35
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if ($Process.HasExited) {
            return [PSCustomObject]@{ Ready = $false; Reason = "$ServiceName exited prematurely with exit code $($Process.ExitCode)." }
        }
        try {
            $resp = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop
            if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 300) {
                return [PSCustomObject]@{ Ready = $true; Reason = '' }
            }
        } catch {
            # Wait briefly and retry
        }
        Start-Sleep -Milliseconds 500
    }
    return [PSCustomObject]@{ Ready = $false; Reason = "$ServiceName did not respond healthy at $Url within ${TimeoutSeconds}s." }
}

Write-Host '=== ClimateCast AI Local Demo Startup ===' -ForegroundColor Cyan

# 1. Check required environment files
$backendEnv = Join-Path $BackendDir '.env'
$mlEnv = Join-Path $MlDir '.env'
$frontendEnv = Join-Path $FrontendDir '.env'

if (-not (Test-Path $backendEnv)) {
    Fail-And-Cleanup "Missing required backend\.env. Copy backend\.env.example to backend\.env first."
}
if (-not (Test-Path $mlEnv)) {
    Fail-And-Cleanup "Missing required ml-service\.env. Copy ml-service\.env.example to ml-service\.env first."
}
if (-not (Test-Path $frontendEnv)) {
    Write-Host '[INFO] frontend\.env not found; Vite will use local defaults (VITE_API_BASE_URL=http://localhost:4000/api/v1).' -ForegroundColor Gray
}

# 2. Validate Python 3.12 (64-bit) venv and activate it cleanly
$mlActivate = Join-Path $MlDir '.venv\Scripts\Activate.ps1'
$mlPython = Join-Path $MlDir '.venv\Scripts\python.exe'
if (-not (Test-Path $mlActivate) -or -not (Test-Path $mlPython)) {
    Fail-And-Cleanup "Python 3.12 virtual environment not found at ml-service\.venv."
}

& $mlActivate
$pyCode = 'import sys; bits = 64 if sys.maxsize > 2**32 else 32; print(sys.version.split()[0] + chr(45) + str(bits) + chr(98) + chr(105) + chr(116)); assert sys.version_info[:2] == (3, 12) and bits == 64'
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$pyCheck = & $mlPython -c $pyCode 2>&1
$pyExit = $LASTEXITCODE
$ErrorActionPreference = $prevPref
if ($pyExit -ne 0) {
    Fail-And-Cleanup "Invalid Python interpreter in ml-service\.venv (expected Python 3.12 64-bit). Details: $pyCheck"
}
Write-Host "[OK] Python venv activated: $pyCheck" -ForegroundColor Green

# 3. Check required local artifacts & builds
$backendEntry = Join-Path $BackendDir 'dist\index.js'
$prismaDb = Join-Path $BackendDir 'prisma\dev.db'
$viteCli = Join-Path $FrontendDir 'node_modules\vite\bin\vite.js'

if (-not (Test-Path $prismaDb)) {
    Fail-And-Cleanup "SQLite database missing at backend\prisma\dev.db. Run 'npx prisma db push' inside backend\ without deleting existing data."
}
if (-not (Test-Path $backendEntry)) {
    Write-Host '[INFO] backend\dist\index.js missing; building TypeScript backend...' -ForegroundColor Yellow
    Push-Location $BackendDir
    npm.cmd run build
    $buildExit = $LASTEXITCODE
    Pop-Location
    if ($buildExit -ne 0 -or -not (Test-Path $backendEntry)) {
        Fail-And-Cleanup "Backend TypeScript build failed."
    }
}
if (-not (Test-Path $viteCli)) {
    Fail-And-Cleanup "Vite CLI not found at frontend\node_modules\vite\bin\vite.js. Run 'npm install' inside frontend\."
}

# Verify ML artifacts before launching uvicorn
$verifyScript = Join-Path $MlDir 'scripts\verify_artifacts.py'
if (Test-Path $verifyScript) {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $mlPython $verifyScript | Out-Null
    $verifyExit = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($verifyExit -ne 0) {
        Fail-And-Cleanup "ML artifact verification failed (verify_artifacts.py). Check models\ and data\processed\."
    }
    Write-Host '[OK] ML artifacts & cleaned dataset verified.' -ForegroundColor Green
}

# 4. Check ports 8000, 4000, 5173 are free
if (Test-Path $PidFile) {
    Write-Host "[WARN] Found existing $PidFile. If a prior demo is running, stop it first via .\scripts\stop-local-demo.ps1." -ForegroundColor Yellow
}

foreach ($port in @(8000, 4000, 5173)) {
    $status = Test-PortFree -Port $port
    if (-not $status.Free) {
        Fail-And-Cleanup "Port $port is already in use ($($status.Details)). Free the port or run .\scripts\stop-local-demo.ps1 first."
    }
}
Write-Host '[OK] Ports 8000, 4000, and 5173 are free.' -ForegroundColor Green

# Prepare log files (logs/ is gitignored)
$mlOutLog = Join-Path $LogsDir 'ml-service.out.log'
$mlErrLog = Join-Path $LogsDir 'ml-service.err.log'
$beOutLog = Join-Path $LogsDir 'backend.out.log'
$beErrLog = Join-Path $LogsDir 'backend.err.log'
$feOutLog = Join-Path $LogsDir 'frontend.out.log'
$feErrLog = Join-Path $LogsDir 'frontend.err.log'

$startedProcs = New-Object System.Collections.Generic.List[System.Diagnostics.Process]

# 5. Start Python ML Service (Port 8000)
Write-Host 'Starting Python FastAPI ML Service on http://127.0.0.1:8000 ...'
$mlProc = Start-Process -FilePath $mlPython `
    -ArgumentList '-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000' `
    -WorkingDirectory $MlDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $mlOutLog `
    -RedirectStandardError $mlErrLog `
    -PassThru
$startedProcs.Add($mlProc)

$mlReady = Wait-HttpReady -Url 'http://127.0.0.1:8000/health' -Process $mlProc -ServiceName 'ML Service' -TimeoutSeconds 40
if (-not $mlReady.Ready) {
    Fail-And-Cleanup $mlReady.Reason -StartedProcs $startedProcs.ToArray() -LogPaths @($mlErrLog, $mlOutLog)
}
Write-Host "[OK] ML Service healthy (PID $($mlProc.Id))." -ForegroundColor Green

# 6. Start Node.js Backend (Port 4000)
Write-Host 'Starting Node.js Express Backend on http://localhost:4000 ...'
$nodeExe = (Get-Command node -ErrorAction Stop).Source
$beProc = Start-Process -FilePath $nodeExe `
    -ArgumentList 'dist\index.js' `
    -WorkingDirectory $BackendDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $beOutLog `
    -RedirectStandardError $beErrLog `
    -PassThru
$startedProcs.Add($beProc)

$beReady = Wait-HttpReady -Url 'http://localhost:4000/api/v1/health/system' -Process $beProc -ServiceName 'Node Backend' -TimeoutSeconds 30
if (-not $beReady.Ready) {
    Fail-And-Cleanup $beReady.Reason -StartedProcs $startedProcs.ToArray() -LogPaths @($beErrLog, $beOutLog)
}
Write-Host "[OK] Backend healthy (PID $($beProc.Id))." -ForegroundColor Green

# 7. Start React + Vite Frontend (Port 5173)
Write-Host 'Starting React + Vite Frontend on http://localhost:5173 ...'
$feProc = Start-Process -FilePath $nodeExe `
    -ArgumentList 'node_modules\vite\bin\vite.js', '--host', 'localhost', '--port', '5173', '--strictPort' `
    -WorkingDirectory $FrontendDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $feOutLog `
    -RedirectStandardError $feErrLog `
    -PassThru
$startedProcs.Add($feProc)

$feReady = Wait-HttpReady -Url 'http://localhost:5173/health' -Process $feProc -ServiceName 'Frontend Vite' -TimeoutSeconds 30
if (-not $feReady.Ready) {
    Fail-And-Cleanup $feReady.Reason -StartedProcs $startedProcs.ToArray() -LogPaths @($feErrLog, $feOutLog)
}
Write-Host "[OK] Frontend healthy (PID $($feProc.Id))." -ForegroundColor Green

# 8. Persist tracked PIDs so stop-local-demo.ps1 terminates ONLY these exact processes
$pidManifest = [ordered]@{
    startedAtUtc = (Get-Date).ToUniversalTime().ToString('o')
    services = @(
        [ordered]@{ name = 'ml-service'; url = 'http://127.0.0.1:8000'; pid = $mlProc.Id; processName = $mlProc.ProcessName; outLog = $mlOutLog; errLog = $mlErrLog },
        [ordered]@{ name = 'backend';    url = 'http://localhost:4000'; pid = $beProc.Id; processName = $beProc.ProcessName; outLog = $beOutLog; errLog = $beErrLog },
        [ordered]@{ name = 'frontend';   url = 'http://localhost:5173'; pid = $feProc.Id; processName = $feProc.ProcessName; outLog = $feOutLog; errLog = $feErrLog }
    )
}
$pidJson = $pidManifest | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($PidFile, $pidJson, [System.Text.UTF8Encoding]::new($false))

Write-Host ''
Write-Host 'ClimateCast AI Local Demonstration Services Running:' -ForegroundColor Cyan
Write-Host '  * Frontend Dashboard : http://localhost:5173' -ForegroundColor White
Write-Host '  * Backend REST API   : http://localhost:4000/api/v1/health/system' -ForegroundColor White
Write-Host '  * Python ML Service  : http://127.0.0.1:8000/health' -ForegroundColor White
Write-Host ''
Write-Host 'To stop only these demo services cleanly, run:' -ForegroundColor Gray
Write-Host '  .\scripts\stop-local-demo.ps1' -ForegroundColor Yellow
