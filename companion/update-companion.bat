@echo off
title Presentation Studio Companion - Update
cd /d "%~dp0"
set "PS_SELF=%~f0"
set "PS_MARK=rem POWERSHELL-START"
set "PS_TMP=%TEMP%\ps-companion-update-%RANDOM%-%RANDOM%.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$lines = @(Get-Content -LiteralPath $env:PS_SELF); $i = [Array]::IndexOf($lines, $env:PS_MARK); if ($i -lt 0 -or $i -ge $lines.Count - 1) { exit 1 }; $lines[($i + 1)..($lines.Count - 1)] | Set-Content -LiteralPath $env:PS_TMP -Encoding ASCII"
if not exist "%PS_TMP%" goto :prepare_failed
powershell -NoProfile -ExecutionPolicy Bypass -File "%PS_TMP%"
set "PS_RC=%ERRORLEVEL%"
del "%PS_TMP%" >nul 2>nul
exit /b %PS_RC%
:prepare_failed
echo Could not prepare the updater script.
echo Put update-companion.bat inside the companion folder and run it again.
pause
exit /b 1
rem POWERSHELL-START
$ErrorActionPreference = 'Stop'
# The .bat header passes its own path in PS_SELF before running this,
# so the companion folder is the folder this updater lives in.
$companionDir = Split-Path -Parent $env:PS_SELF
if (-not (Test-Path (Join-Path $companionDir 'server.js'))) {
  Write-Host 'server.js was not found next to this updater.'
  Write-Host 'Put update-companion.bat inside the companion folder and run it again.'
  Read-Host 'Press Enter to close'
  exit 1
}
$tempDir = Join-Path $env:TEMP ('ps-companion-update-' + [guid]::NewGuid().ToString('N'))
try {
  Write-Host 'Downloading the latest companion from GitHub...'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  New-Item -ItemType Directory -Path $tempDir | Out-Null
  $zipPath = Join-Path $tempDir 'presentation-studio.zip'
  Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/shaulkatz/presentation-studio/archive/refs/heads/main.zip' -OutFile $zipPath
  Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force
  $newDir = Join-Path $tempDir 'presentation-studio-main\companion'
  $newServer = Join-Path $newDir 'server.js'
  if (-not (Test-Path $newServer)) { throw 'The download did not contain companion\server.js. Nothing was changed.' }
  $match = [regex]::Match((Get-Content -Raw $newServer), 'COMPANION_VERSION\s*=\s*(\d+)')
  if (-not $match.Success) { throw 'Could not read the new companion version. Nothing was changed.' }
  $newVersion = $match.Groups[1].Value
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { throw 'Node.js was not found on this computer. Install Node.js 18 or newer from https://nodejs.org and run again.' }
  & node --check $newServer
  if ($LASTEXITCODE -ne 0) { throw 'The downloaded server.js failed its syntax check. Nothing was changed.' }
  Write-Host ("Downloaded companion version " + $newVersion + '.')

  $backupDir = Join-Path $companionDir ('backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
  New-Item -ItemType Directory -Path $backupDir | Out-Null
  $files = @('server.js','start-companion.bat','install-autostart.bat','uninstall-autostart.bat','README.md','cloudflare-worker.js','wrangler.toml.example')
  foreach ($file in $files) {
    $current = Join-Path $companionDir $file
    if (Test-Path $current) { Copy-Item $current (Join-Path $backupDir $file) -Force }
  }
  Write-Host ('Current files backed up to ' + $backupDir)

  $listeners = @(Get-NetTCPConnection -LocalPort 17321 -State Listen -ErrorAction SilentlyContinue)
  foreach ($listener in $listeners) {
    $procId = $listener.OwningProcess
    if ($procId -and $procId -ne $PID) {
      $parentId = $null
      try {
        $proc = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $procId)
        if ($proc) { $parentId = $proc.ParentProcessId }
      } catch {}
      Write-Host 'Stopping the old companion server...'
      Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
      if ($parentId) {
        try {
          $parent = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $parentId)
          if ($parent -and $parent.Name -eq 'cmd.exe' -and $parent.CommandLine -like '*start-companion*') {
            Stop-Process -Id $parentId -Force -ErrorAction SilentlyContinue
          }
        } catch {}
      }
    }
  }
  Start-Sleep -Milliseconds 700

  foreach ($file in $files) {
    $source = Join-Path $newDir $file
    if (Test-Path $source) { Copy-Item $source (Join-Path $companionDir $file) -Force }
  }
  Write-Host 'Companion files updated. Starting the new server minimized...'
  Start-Process -FilePath (Join-Path $companionDir 'start-companion.bat') -WorkingDirectory $companionDir -WindowStyle Minimized

  $health = $null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 750
    try {
      $health = Invoke-RestMethod -Uri 'http://127.0.0.1:17321/health' -TimeoutSec 3
      if ($health -and $health.version) { break }
    } catch { $health = $null }
  }
  if ($health -and $health.version) {
    Write-Host ('Done. Companion version ' + $health.version + ' is running.')
    Write-Host 'Now hard-refresh the studio with Ctrl+Shift+R.'
  } else {
    Write-Host 'Files were updated, but the server did not answer yet.'
    Write-Host 'Open start-companion.bat in this folder and check its window.'
  }
} catch {
  Write-Host ''
  Write-Host ('Update failed: ' + $_.Exception.Message)
  Write-Host 'Your previous companion files were not replaced unless a backup folder was printed above.'
} finally {
  if (Test-Path $tempDir) { Remove-Item $tempDir -Recurse -Force -ErrorAction SilentlyContinue }
}
Read-Host 'Press Enter to close'
