<#
.SYNOPSIS
  Starts the CADAM development server on this machine.

.DESCRIPTION
  Verifies Node.js and installed dependencies, then runs the Vite dev server
  at http://localhost:3000/cadam. Opens the app in the default browser unless
  -NoBrowser is passed.

.EXAMPLE
  .\start-cadam.ps1

.EXAMPLE
  .\start-cadam.ps1 -NoBrowser
#>
param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
Set-Location -Path $PSScriptRoot

$url = 'http://localhost:3000/cadam'

function Test-AppReady {
  try {
    $response = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 3
    return ($response.StatusCode -eq 200)
  } catch {
    return $false
  }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js was not found. Install Node.js 20.19+ or 22.12+ first.' -ForegroundColor Red
  exit 1
}

if (-not (Test-Path (Join-Path $PSScriptRoot 'node_modules'))) {
  Write-Host 'Installing dependencies (first run)...' -ForegroundColor Cyan
  npm install
  if ($LASTEXITCODE -ne 0) {
    Write-Host 'npm install failed.' -ForegroundColor Red
    exit 1
  }
}

if (-not (Test-Path (Join-Path $PSScriptRoot '.env.local'))) {
  Write-Host 'Warning: .env.local is missing. Copy .env.local.template and fill in the keys.' -ForegroundColor Yellow
}

if (Test-AppReady) {
  Write-Host "CADAM is already running at $url" -ForegroundColor Green
  if (-not $NoBrowser) { Start-Process $url }
  exit 0
}

if (-not $NoBrowser) {
  Start-Job -ScriptBlock {
    param($target)
    Start-Sleep -Seconds 12
    Start-Process $target
  } -ArgumentList $url | Out-Null
}

Write-Host "Starting CADAM at $url" -ForegroundColor Green
Write-Host 'Press Ctrl+C to stop the server.'
npm run dev
