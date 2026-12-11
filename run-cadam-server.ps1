<#
.SYNOPSIS
  Keeps the CADAM dev server running for local hosting.

.DESCRIPTION
  Started by the "CADAM Local Dev Server" scheduled task (or manually).
  Runs `npm run dev`, appends its output to a log, and restarts it if it
  exits. Refuses to start when port 3000 is already served, so duplicate
  supervisors can't fight over the port.

  Log: %LOCALAPPDATA%\CADAM\logs\dev-server.log
#>

$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

$logDir = Join-Path $env:LOCALAPPDATA 'CADAM\logs'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logPath = Join-Path $logDir 'dev-server.log'

function Write-ServerLog([string]$Message) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  [System.IO.File]::AppendAllText(
    $logPath,
    $line + [Environment]::NewLine,
    [System.Text.Encoding]::UTF8
  )
}

# Keep the log from growing without bound across restarts.
if ((Test-Path $logPath) -and ((Get-Item $logPath).Length -gt 5MB)) {
  Move-Item $logPath "$logPath.old" -Force
}

if (Get-NetTCPConnection -State Listen -LocalPort 3000 -ErrorAction SilentlyContinue) {
  Write-ServerLog 'Port 3000 is already in use; supervisor exiting.'
  exit 0
}

Write-ServerLog "Supervisor started (PID $PID) in $PSScriptRoot."

$failures = 0
while ($true) {
  $started = Get-Date
  Write-ServerLog 'Starting npm run dev...'

  try {
    # cmd.exe writes Node's UTF-8 output straight to the log (no UTF-16
    # PowerShell redirection), so supervisor lines and server lines match.
    & cmd.exe /c ('npm run dev >> "{0}" 2>&1' -f $logPath)
    Write-ServerLog "Dev server exited with code $LASTEXITCODE."
  } catch {
    Write-ServerLog "Dev server failed to start: $($_.Exception.Message)"
  }

  # Back off when the server dies immediately (port conflict, OOM, ...),
  # but restart quickly after a healthy run.
  $ranFor = (Get-Date) - $started
  if ($ranFor.TotalSeconds -lt 60) {
    $failures++
    $delay = [Math]::Min(60, 5 * $failures)
  } else {
    $failures = 0
    $delay = 5
  }

  Write-ServerLog "Restarting in $delay seconds."
  Start-Sleep -Seconds $delay
}
