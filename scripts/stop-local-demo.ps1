<#
.SYNOPSIS
    Stops only the ClimateCast AI local demonstration processes started by start-local-demo.ps1.
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$PidFile = Join-Path $RepoRoot 'logs\local-demo-pids.json'

if (-not (Test-Path $PidFile)) {
    Write-Host "No active local demo PID manifest found at $PidFile. Nothing to stop." -ForegroundColor Yellow
    exit 0
}

$manifest = Get-Content -Path $PidFile -Raw -Encoding utf8 | ConvertFrom-Json
$services = @($manifest.services)

Write-Host '=== Stopping ClimateCast AI Local Demo Services ===' -ForegroundColor Cyan

foreach ($svc in $services) {
    $targetPid = [int]$svc.pid
    $proc = Get-Process -Id $targetPid -ErrorAction SilentlyContinue
    if ($null -eq $proc) {
        Write-Host "[SKIP] $($svc.name) (PID $targetPid) is not running." -ForegroundColor Gray
        continue
    }

    if ($svc.processName -and ($proc.ProcessName -ne $svc.processName)) {
        Write-Host "[WARN] PID $targetPid belongs to '$($proc.ProcessName)' instead of expected '$($svc.processName)'; skipping to avoid stopping an unrelated process." -ForegroundColor Yellow
        continue
    }

    try {
        # Terminate tracked process tree cleanly without touching unrelated python/node processes
        & taskkill.exe /PID $targetPid /T /F | Out-Null
        Start-Sleep -Milliseconds 300
        Write-Host "[STOPPED] $($svc.name) (PID $targetPid)" -ForegroundColor Green
    } catch {
        Write-Host "[ERROR] Could not stop $($svc.name) (PID $targetPid): $($_.Exception.Message)" -ForegroundColor Red
    }
}

Remove-Item -Path $PidFile -Force -ErrorAction SilentlyContinue

$stillOpen = Get-NetTCPConnection -LocalPort 8000,4000,5173 -State Listen -ErrorAction SilentlyContinue
if ($stillOpen) {
    Write-Host '[WARN] Some demo ports are still listening (may belong to external processes).' -ForegroundColor Yellow
} else {
    Write-Host '[OK] All demo ports (5173, 4000, 8000) are free.' -ForegroundColor Green
}
